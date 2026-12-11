/**
 * api.js - Tous les appels API (IA + données publiques)
 */

// ========================================
// APPELS IA - Fonction générique avec retry
// ========================================

/**
 * Exécute un appel fetch avec retries automatiques.
 * @param {Function} fetchFn - Fonction async retournant la réponse brute
 * @param {number[]} delays - Délais entre les tentatives (ms)
 * @returns {Promise<string>} - Contenu texte de la réponse
 */
async function fetchWithRetry(fetchFn, delays = [2000, 5000, 10000, 15000]) {
  let lastError;
  for (let i = 0; i <= delays.length; i++) {
    try {
      return await fetchFn();
    } catch (e) {
      lastError = e;
      if (e?.noRetry) throw e; // l'appelant gère lui-même (ex. bascule de modèle)

      // Détecte si l'erreur est "retryable" — teste d'abord le MESSAGE car
      // "high demand" peut venir d'un status 400/429 avec message spécifique
      const messageIsRetryable = /high demand|temporarily unavailable|service unavailable|try again later/i.test(e.message || '');
      const statusIsRetryable = e?.status === 429 || e?.status === 503 || e?.status === 500;
      const isRetryable = messageIsRetryable || statusIsRetryable;

      // Erreur non-retryable → on remonte immédiatement sans attendre
      if (!isRetryable) throw e;

      if (i < delays.length) {
        // Sur limite de requêtes (429), on respecte le délai Retry-After
        // fourni par le serveur (souvent plusieurs secondes), sinon on utilise
        // le backoff exponentiel.
        const wait = e?.status === 429
          ? Math.max(e.retryAfterMs || 0, delays[i] * 2)
          : delays[i];
        console.warn(`[Retry ${i + 1}/${delays.length}] Tentative pour "${e.message.substring(0, 50)}..." — Attente ${wait}ms`);
        await new Promise(r => setTimeout(r, wait));
      }
    }
  }
  throw lastError;
}

// --- Google Gemini ---
async function callGeminiAPI(apiKey, prompt, systemInstruction, model) {
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    systemInstruction: { parts: [{ text: systemInstruction }] },
    // Note: responseMimeType "application/json" n'est pas fiable pour 3.6/3.5.
    // Laisser Gemini retourner du texte ; cleanJson() l'extrait robustement.
  };

  // Modèle demandé + repli automatique vers des modèles accessibles au tier
  // gratuit si le modèle choisi n'est pas disponible pour la clé.
  // gemini-2.0-flash est obsolète ; préférer 3.6/3.5/2.5 en cascade.
  const fallbacks = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-2.5-flash'];
  const chain = [model, ...fallbacks.filter(m => m !== model)];

  const callModel = (m) => fetchWithRetry(async () => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const msg = err.error?.message || err.message || `Erreur Gemini (${res.status})`;
      const tierError = res.status === 403 || res.status === 404
        || /subscription tier|not available|not found|not supported/i.test(msg);
      console.error(`[Gemini Error ${res.status}] ${msg}`); // Debug log
      // Google renvoie son message sans se nommer. Non préfixé, un quota
      // Gemini obtenu par repli ressemble à une erreur du moteur choisi.
      const e = new Error(`Gemini : ${msg}`);
      e.tierError = tierError;
      e.status = res.status; // Ajoute le status HTTP pour détection de retry
      throw e;
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Réponse Gemini vide.");
    return text;
  });

  let lastErr;
  for (const m of chain) {
    try {
      return await callModel(m);
    } catch (e) {
      lastErr = e;
      if (!e.tierError) throw e; // erreur réelle (réseau, quota) → on remonte
      console.warn(`[Gemini] ${m} indisponible pour cette clé, repli en cours…`);
    }
  }
  throw lastErr;
}

// --- Groq ---
// Groq retire ses modèles très fréquemment (décommissionnements réguliers).
// Désactivé : lance une exception switchable pour forcer la bascule automatique.
async function callGroqAPI(apiKey, prompt, systemInstruction) {
  const e = new Error(
    "Groq retire ses modèles fréquemment. Utilisez Gemini (gratuit), " +
    "Mistral ou OpenAI pour plus de stabilité."
  );
  e.status = 410; // Gone — force switchable
  throw e;
}

// --- OpenAI ---
async function callOpenAIAPI(apiKey, prompt, systemInstruction) {
  return callOpenAICompatible(
    "https://api.openai.com/v1/chat/completions",
    apiKey,
    "gpt-4o",
    prompt,
    systemInstruction,
    "OpenAI"
  );
}

// --- Mistral ---
// mistral-large n'est pas inclus dans le tier gratuit (« This model is not
// available in your subscription tier »). On privilégie les modèles
// accessibles au tier gratuit, avec repli automatique.
const MISTRAL_MODELS = ['mistral-small-latest', 'open-mistral-nemo', 'mistral-large-latest'];

async function callMistralAPI(apiKey, prompt, systemInstruction) {
  let lastErr;
  for (const model of MISTRAL_MODELS) {
    try {
      return await callOpenAICompatible(
        "https://api.mistral.ai/v1/chat/completions",
        apiKey, model, prompt, systemInstruction, "Mistral"
      );
    } catch (e) {
      lastErr = e;
      const tierError = /subscription tier|not available|not found|access|401|403|404/i.test(e.message || '');
      if (!tierError) throw e; // erreur réelle (réseau, quota) → on remonte
      console.warn(`[Mistral] ${model} indisponible pour cette clé, repli en cours…`);
    }
  }
  throw lastErr;
}

/**
 * Appel générique pour toute API compatible OpenAI (Groq, OpenAI, Mistral).
 */
async function callOpenAICompatible(url, apiKey, model, prompt, systemInstruction, label, opts = {}) {
  const body = {
    model,
    messages: [
      { role: "system", content: systemInstruction },
      { role: "user", content: prompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.2,
  };

  return fetchWithRetry(async () => {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      // Essaie plusieurs chemins pour extraire le message d'erreur
      const apiMsg = err.error?.message || err.message || err.detail || err.errors?.[0]?.message || '';
      const fullErrorMsg = apiMsg ? `${label}: ${apiMsg}` : `Erreur ${label} (${res.status})`;

      if (res.status === 429) {
        const headerRetry = parseInt(res.headers.get('retry-after') || '', 10);
        // Groq indique le délai exact dans le message : « try again in 7.7s »
        const msgMatch = apiMsg.match(/try again in ([\d.]+)\s*s/i);
        const retryMs = Number.isFinite(headerRetry) && headerRetry > 0
          ? headerRetry * 1000
          : (msgMatch ? Math.ceil(parseFloat(msgMatch[1]) * 1000) + 500 : 0);
        const wait = retryMs > 0 ? `${Math.ceil(retryMs / 1000)}s` : 'quelques instants';
        const hint = label.startsWith('Mistral')
          ? `Le tier gratuit Mistral renvoie souvent cette erreur tant que le workspace n'est pas activé (vérification n° de téléphone sur console.mistral.ai). Alternative immédiate : Groq ou Gemini.`
          : `Patientez ${wait} puis relancez, ou changez de moteur IA.`;
        const e = new Error(`Limite de requêtes ${label} atteinte. ${hint}`);
        e.status = 429;
        e.retryAfterMs = retryMs;
        // retry429:false → l'appelant bascule immédiatement de modèle
        if (opts.retry429 === false) e.noRetry = true;
        throw e;
      }

      // Détecte erreurs serveur (500, 503) et messages de surcharge
      console.error(`[${label} Error ${res.status}] ${fullErrorMsg}`); // Debug log
      const e = new Error(fullErrorMsg);
      e.status = res.status;
      throw e;
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error(`Réponse ${label} vide.`);
    return text;
  });
}

// --- OpenRouter (fallback multi-modèles gratuits) ---
// Catalogue de modèles gratuits OpenRouter changeant régulièrement : liste
// élargie pour maximiser les chances qu'au moins un modèle réponde.
const OPENROUTER_FREE_MODELS = [
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen-2.5-72b-instruct:free",
  "mistralai/mistral-nemo:free",
  "google/gemini-2.0-flash-exp:free",
  "deepseek/deepseek-chat:free",
  "meta-llama/llama-3.1-8b-instruct:free",
  "microsoft/phi-3-medium-128k-instruct:free",
];

async function callOpenRouterAPI(apiKey, prompt, systemInstruction) {
  let lastError;
  for (const modelId of OPENROUTER_FREE_MODELS) {
    try {
      const body = {
        model: modelId,
        messages: [
          { role: "system", content: systemInstruction },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
      };

      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://alo-geomarketing.fr",
          "X-Title": "Planificateur Géomarketing",
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error?.message || `Erreur OpenRouter (${res.status})`);
      }
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content;
      if (!text) throw new Error("Réponse vide.");
      return text;
    } catch (e) {
      lastError = e;
      await new Promise(r => setTimeout(r, 500));
    }
  }
  const msg = lastError?.message || "";
  if (/subscription tier|not available/i.test(msg)) {
    throw new Error("Modèles gratuits OpenRouter indisponibles pour ce compte (tier). Basculez sur Mistral AI dans le moteur d'IA.");
  }
  throw new Error(
    `Tous les modèles gratuits OpenRouter (${OPENROUTER_FREE_MODELS.length}) ont échoué. ` +
    `Dernière erreur : ${msg}. Essayez Gemini ou une clé Mistral valide.`
  );
}

// --- Dispatch vers le moteur actif ---
// Limiteur de débit global : les tiers gratuits (Mistral, Groq…) plafonnent
// souvent à ~1 requête/seconde. On sérialise TOUS les appels IA et on garantit
// un espacement minimal entre deux départs de requête pour éviter les 429.
const AI_MIN_INTERVAL_MS = 1300;
let _aiChain = Promise.resolve();
let _aiLastStart = 0;

function throttleAI(task) {
  const run = _aiChain.then(async () => {
    const since = Date.now() - _aiLastStart;
    if (since < AI_MIN_INTERVAL_MS) {
      await new Promise(r => setTimeout(r, AI_MIN_INTERVAL_MS - since));
    }
    _aiLastStart = Date.now();
    return task();
  });
  // La chaîne ne doit jamais rester rejetée, sinon les appels suivants échouent.
  _aiChain = run.then(() => {}, () => {});
  return run;
}

function dispatchAI(engine, key, prompt, systemInstruction, geminiModel) {
  switch (engine) {
    case 'groq':       return callGroqAPI(key, prompt, systemInstruction);
    case 'openai':     return callOpenAIAPI(key, prompt, systemInstruction);
    case 'mistral':    return callMistralAPI(key, prompt, systemInstruction);
    case 'openrouter': return callOpenRouterAPI(key, prompt, systemInstruction);
    default:           return callGeminiAPI(key, prompt, systemInstruction, geminiModel);
  }
}

async function callActiveAI(keys, prompt, systemInstruction, geminiModel) {
  // Moteur actif d'abord, puis bascule automatique sur les autres moteurs
  // dont une clé est renseignée, si le moteur actif est en limite de
  // requêtes / quota / modèle indisponible.
  // Groq et OpenRouter exclus du fallback auto (instabilité/modèles obsolètes)
  // — restent utilisables uniquement si explicitement sélectionnés.
  const order = ['gemini', 'mistral', 'openai'];
  const engines = [keys.activeEngine, ...order.filter(e => e !== keys.activeEngine)]
    .filter(e => keys[e])
    .filter(e => e === keys.activeEngine || e !== 'groq');
  console.log(`[IA] Moteur actif: ${keys.activeEngine}, ordre essai: [${engines.join(', ')}]`);
  if (engines.length === 0) {
    throw new Error(
      `Aucune clé API valide trouvée pour ${ENGINE_CONFIG[keys.activeEngine]?.label || keys.activeEngine}. ` +
      `Vérifiez que la clé est bien saisie ET validée (bouton « Vérifier » vert) dans le champ correspondant.`
    );
  }

  // Journal des échecs, moteur par moteur. Sans lui, un repli renvoyait le
  // message brut du DERNIER moteur essayé : l'utilisateur qui avait choisi
  // Mistral voyait un quota Gemini et croyait que l'appli ignorait son choix.
  const echecs = [];
  const libelle = (eng) => ENGINE_CONFIG?.[eng]?.label || eng;
  const noter = (eng, e) => {
    const lab = libelle(eng);
    // Les messages Mistral/Groq sont déjà préfixés par leur label, Gemini non :
    // on normalise pour ne pas écrire « Mistral AI : Mistral: … ».
    const brut = (e?.message || 'erreur inconnue')
      .replace(/^(Mistral|Groq|OpenAI|OpenRouter|Gemini)\s*(AI)?\s*:\s*/i, '')
      .trim();
    echecs.push(`${lab} : ${brut}`);
  };
  // Un seul moteur en cause → message direct. Plusieurs → on montre la chaîne
  // complète, le moteur choisi en premier, pour que la vraie cause soit lisible.
  const erreurFinale = (e) => {
    if (echecs.length <= 1) return e;
    const composite = new Error(
      `${echecs[0]}\nRepli automatique également en échec → ${echecs.slice(1).join(' | ')}`
    );
    composite.status = e?.status;
    composite.retryAfterMs = e?.retryAfterMs;
    return composite;
  };

  let lastErr;
  for (const engine of engines) {
    try {
      console.log(`[IA] Essai avec ${engine}…`);
      return await throttleAI(() => dispatchAI(engine, keys[engine], prompt, systemInstruction, geminiModel));
    } catch (e) {
      lastErr = e;
      noter(engine, e);
      // Ne basculer QUE sur les erreurs de TIER/ACCÈS, jamais sur quota/rate-limit/high-demand
      // Si l'utilisateur a choisi un moteur et il y a saturation temporaire, relancer l'erreur
      // pour que les retries automatiques (fetchWithRetry) la gèrent
      const isTierError = /subscription tier|not available|not found|does not exist|401|403|access denied/i.test(e?.message || '')
        && !/quota|429|rate limit|high demand/i.test(e?.message || '');
      const isLastEngine = engine === engines[engines.length - 1];

      console.error(`[IA] ${engine} erreur: ${(e?.message || '').slice(0, 100)}... isTierError=${isTierError}, isLastEngine=${isLastEngine}`);

      if (!isTierError || isLastEngine) {
        console.error(`[IA] Erreur non-basculable ou dernier moteur → RELANCE`);
        throw erreurFinale(e);
      }
      console.warn(`[IA] ${engine} indisponible (tier/accès) → bascule sur ${engines[engines.indexOf(engine) + 1]}…`);
    }
  }
  throw erreurFinale(lastErr);
}

// ========================================
// VALIDATION GÉNÉRIQUE DE CLÉ API
// ========================================

/**
 * Valide une clé API en envoyant une mini-requête.
 * @param {Object} config
 * @param {string} config.engine - nom du moteur (gemini, groq, openai, mistral, openrouter)
 * @param {string} config.key - la clé à tester
 * @param {string} [config.geminiModel] - modèle Gemini si applicable
 * @returns {Promise<{success: boolean, message: string, model?: string}>}
 */
async function validateApiKey({ engine, key, geminiModel }) {
  if (!key) return { success: false, message: "Veuillez d'abord saisir une clé." };

  try {
    if (engine === 'gemini') {
      await callGeminiAPI(key, "Réponds 'OK'.", "Tu es un assistant de test.", geminiModel || 'gemini-2.5-flash');
      return { success: true, message: "Clé API Gemini valide avec ce modèle !" };
    }

    if (engine === 'openrouter') {
      const testModels = [
        "meta-llama/llama-3.3-70b-instruct:free",
        "qwen/qwen-2.5-72b-instruct:free",
        "mistralai/mistral-nemo:free",
      ];
      for (const modelId of testModels) {
        try {
          const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${key}`,
              "Content-Type": "application/json",
              "HTTP-Referer": "https://alo-geomarketing.fr",
              "X-Title": "Planificateur Géomarketing",
            },
            body: JSON.stringify({
              model: modelId,
              messages: [{ role: "user", content: "Test" }],
              max_tokens: 5,
            }),
          });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error?.message || "Erreur");
          const usedModel = modelId.split('/')[1].split(':')[0];
          return { success: true, message: `Clé valide ! (Connecté via ${usedModel})`, model: usedModel };
        } catch { /* try next */ }
      }
      return { success: false, message: "Serveurs gratuits saturés." };
    }

    // Groq, OpenAI, Mistral - même pattern
    const configs = {
      groq:    { url: "https://api.groq.com/openai/v1/chat/completions",  model: "openai/gpt-oss-120b", label: "Groq" },
      openai:  { url: "https://api.openai.com/v1/chat/completions",       model: "gpt-4o-mini",          label: "OpenAI" },
      mistral: { url: "https://api.mistral.ai/v1/chat/completions",       model: "mistral-small-latest", label: "Mistral AI" },
    };

    const cfg = configs[engine];
    if (!cfg) return { success: false, message: "Moteur inconnu." };

    const res = await fetch(cfg.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: "user", content: "Test" }],
        max_tokens: 5,
      }),
    });

    // 429 = requête authentifiée mais limitée → la clé est valide, seulement
    // throttlée. Chez Mistral, un 429 immédiat vient souvent d'un workspace
    // gratuit non activé (vérification tél. sur console.mistral.ai requise).
    if (res.status === 429) {
      const mistralHint = engine === 'mistral'
        ? ' Si cela persiste, activez votre workspace sur console.mistral.ai (vérification n° de téléphone) ou utilisez Groq/Gemini (gratuits, sans activation).'
        : ' Patientez quelques instants, ou utilisez un autre moteur (Groq/Gemini).';
      return {
        success: true,
        message: `Clé ${cfg.label} valide, mais limite de requêtes atteinte.${mistralHint}`,
      };
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || err.message || `Code HTTP ${res.status}`);
    }

    return { success: true, message: `Clé ${cfg.label} valide !` };
  } catch (e) {
    return { success: false, message: e.message || "Erreur inconnue" };
  }
}

// ========================================
// APIs PUBLIQUES FRANÇAISES (sans clé)
// ========================================

async function geocodeAddressBAN(addressStr) {
  try {
    const res = await fetch(
      `https://data.geopf.fr/geocodage/search/?q=${encodeURIComponent(addressStr)}&limit=1`, { signal: AbortSignal.timeout(10000) }
    );
    const data = await res.json();
    if (data?.features?.length > 0) {
      const feat = data.features[0];
      return {
        lat: feat.geometry.coordinates[1],
        lng: feat.geometry.coordinates[0],
        display_name: feat.properties.label,
        city: feat.properties.city || feat.properties.name,
        insee: feat.properties.citycode,
        context: feat.properties.context,
      };
    }
  } catch { /* fallback OSM */ }
  return geocodeAddressOSM(addressStr);
}

// --- Nominatim : une requête par seconde au plus, pour toute l'appli ---
// Règle d'usage de Nominatim. Le secours « lieux » en envoyait 10 à 0,2 s d'intervalle et
// les recherches de magasins s'y ajoutaient : Nominatim répondait 429 (trop de requêtes) et
// bloquait la connexion de l'agence — d'où des recherches de concurrents à 0 partout.
let _nominatimFile = Promise.resolve();
let _nominatimDernier = 0;
function nominatimFetch(url, options) {
  const tour = _nominatimFile.then(async () => {
    const attente = _nominatimDernier + 1100 - Date.now();
    if (attente > 0) await new Promise(r => setTimeout(r, attente));
    _nominatimDernier = Date.now();
  });
  _nominatimFile = tour.catch(() => {});
  return tour.then(() => fetch(url, options));
}

async function geocodeAddressOSM(addressStr) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(addressStr)}&limit=1&addressdetails=1`;
  try {
    const res = await nominatimFetch(url, { headers: { 'Accept-Language': 'fr' } });
    const data = await res.json();
    if (data?.length > 0) {
      return {
        lat: parseFloat(data[0].lat),
        lng: parseFloat(data[0].lon),
        display_name: data[0].display_name,
        city: data[0].address?.city || data[0].address?.town || data[0].address?.village || addressStr.split(',')[0].trim(),
      };
    }
  } catch { /* throw below */ }
  throw new Error("Impossible de trouver l'adresse sur la carte.");
}

async function reverseGeocodeBAN(lat, lng) {
  try {
    const res = await fetch(`https://data.geopf.fr/geocodage/reverse/?lon=${lng}&lat=${lat}&limit=1`, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    if (data?.features?.length > 0) {
      const p = data.features[0].properties;
      return `${p.name}, ${p.city}`;
    }
  } catch { /* silent */ }
  return null;
}

async function fetchPopulation(inseeCode) {
  try {
    const res = await fetch(`https://geo.api.gouv.fr/communes?code=${inseeCode}&fields=population`);
    const data = await res.json();
    if (data?.length > 0) return data[0].population;
  } catch { /* silent */ }
  return null;
}

async function verifySIREN(brandName) {
  try {
    const res = await fetch(
      `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(brandName)}&per_page=1`
    );
    const data = await res.json();
    if (data?.results?.length > 0) return data.results[0];
  } catch { /* silent */ }
  return null;
}

async function verifyCompetitorSIREN(brandName, lat, lng, radiusKm) {
  try {
    const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(brandName)}&lat=${lat}&lon=${lng}&radius=${radiusKm}&per_page=1`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.results?.length > 0) {
      const etab = data.results[0].matching_etablissements?.[0] || data.results[0].siege;
      if (etab?.adresse && etab?.latitude) {
        return {
          name: data.results[0].nom_complet,
          address: etab.adresse,
          lat: parseFloat(etab.latitude),
          lng: parseFloat(etab.longitude),
        };
      }
    }
  } catch { /* silent */ }
  return null;
}

// ========================================
// OVERPASS API (OSM POIs) - avec fallback serveurs
// ========================================

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  // Hébergé hors Hetzner : répond quand les serveurs allemands bloquent la connexion.
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  // Instance indépendante (Allemagne, hors overpass-api.de) : répondait quand d'autres tombaient.
  "https://overpass.private.coffee/api/interpreter",
];

// --- Coupe-circuit Overpass ---
// Les serveurs sont bénévoles et tombent par périodes. Chaque requête attend
// alors son délai complet avant d'abandonner, et une génération en enchaîne
// une bonne dizaine : scan principal, secteurs INSEE, centres de peuplement,
// fiche de repérage. Résultat mesuré sur Mallemort pendant une panne : 42 s
// d'attente pour finir sur le repli Nominatim de toute façon. Après deux
// échecs totaux d'affilée on considère le service injoignable pendant une
// minute, et les requêtes suivantes rendent la main immédiatement.
const OVERPASS_REPOS_MS = 60000;
let _overpassEchecs = 0;
let _overpassSilenceJusqua = 0;

function overpassInjoignable() {
  if (Date.now() < _overpassSilenceJusqua) return true;
  if (_overpassSilenceJusqua) { _overpassSilenceJusqua = 0; _overpassEchecs = 0; }
  return false;
}

function signalerOverpassOK() {
  _overpassEchecs = 0;
  _overpassSilenceJusqua = 0;
}

function signalerOverpassEchec() {
  if (++_overpassEchecs >= 2) {
    _overpassSilenceJusqua = Date.now() + OVERPASS_REPOS_MS;
    console.warn(`[Overpass] Injoignable — requêtes suspendues ${OVERPASS_REPOS_MS / 1000}s.`);
  }
}

// Requête rapide : nodes uniquement, types essentiels pour le chauffeur
function buildEssentialQuery(lat, lng, radiusMeters) {
  return `[out:json][timeout:25];(` +
    `node["highway"="bus_stop"](around:${radiusMeters},${lat},${lng});` +
    `node["railway"~"station|tram_stop|halt"](around:${radiusMeters},${lat},${lng});` +
    `node["amenity"~"pharmacy|bakery|cafe|restaurant|fast_food|bank|post_office|townhall|place_of_worship|supermarket|marketplace|hospital|clinic|school"](around:${radiusMeters},${lat},${lng});` +
    `node["shop"~"bakery|pharmacy|supermarket|convenience|butcher|newsagent|hairdresser|optician|florist|tobacco|pastry|greengrocer|deli"](around:${radiusMeters},${lat},${lng});` +
    // Supermarchés et écoles sont cartographiés en polygones (le bâtiment),
    // pas en points : sans ces deux lignes, un hypermarché et une école
    // primaire n'existaient tout simplement pas pour la requête rapide.
    `way["shop"~"supermarket|mall|department_store"](around:${radiusMeters},${lat},${lng});` +
    `way["amenity"="school"](around:${radiusMeters},${lat},${lng});` +
    `);out center 700;`;
}

// Requête complète (plus lente) : tous types + way
function buildFullQuery(lat, lng, radiusMeters) {
  return `[out:json][timeout:45];(` +
    `node["highway"="bus_stop"](around:${radiusMeters},${lat},${lng});` +
    `node["railway"~"station|tram_stop|halt"](around:${radiusMeters},${lat},${lng});` +
    `node["shop"](around:${radiusMeters},${lat},${lng});` +
    `way["shop"](around:${radiusMeters},${lat},${lng});` +
    `node["amenity"~"pharmacy|bakery|cafe|restaurant|fast_food|bank|post_office|townhall|place_of_worship|cinema|library|hospital|clinic|dentist|doctors|marketplace|community_centre|school"](around:${radiusMeters},${lat},${lng});` +
    `way["amenity"~"pharmacy|bakery|supermarket|townhall|place_of_worship|hospital|clinic|marketplace|school"](around:${radiusMeters},${lat},${lng});` +
    `node["leisure"~"sports_centre|stadium|swimming_pool|fitness_centre|park"](around:${radiusMeters},${lat},${lng});` +
    `way["leisure"~"sports_centre|stadium|swimming_pool"](around:${radiusMeters},${lat},${lng});` +
    `node["tourism"~"museum|attraction"](around:${radiusMeters},${lat},${lng});` +
    `);out center 1200;`;
}

// ===========================================================================
// REPLI FRANÇAIS : IGN + SIRENE, quand Overpass ne répond pas
// ===========================================================================
// Overpass repose sur des serveurs bénévoles qui tombent par périodes entières.
// Ces deux sources-ci sont des services publics français, indépendants l'un de
// l'autre et d'OpenStreetMap :
//   - IGN BDTOPO (data.geopf.fr, le même service que les carreaux INSEE) pour
//     les équipements : écoles, places, mairies, postes, sport, culture, gares.
//     Chaque objet porte un état, et on ne garde que « En service ».
//   - SIRENE (recherche-entreprises.api.gouv.fr) pour les commerces, filtrés
//     sur les codes NAF qui reçoivent du public et sur l'état administratif
//     « A » (actif). C'est le registre officiel : meilleur signal que la carte
//     collaborative pour savoir si une enseigne existe encore.

// Nature BDTOPO → [type interne, score]. Tout ce qui n'est pas listé est
// écarté : stations d'épuration, centrales et zones industrielles n'intéressent
// personne. Les scores sont calés sur l'affluence réelle devant le véhicule,
// pas sur l'importance patrimoniale : une chapelle de campagne reste un repère
// utile mais ne fait passer personne, contrairement à un bureau de poste.
const IGN_NATURE_TYPE = {
  'Gare routière':                     ['transport', 14],
  'Gare voyageurs uniquement':         ['transport', 14],
  'Gare voyageurs et fret':            ['transport', 13],
  'Arrêt voyageurs':                   ['transport', 12],
  'Enseignement primaire':             ['school',    12],
  'Poste':                             ['culture',   12],
  'Mairie':                            ['culture',   11],
  'Espace public':                     ['other',     10],
  'Centre de documentation':           ['culture',   10],
  'Complexe sportif couvert':          ['sport',     10],
  'Stade':                             ['sport',      9],
  'Piscine':                           ['sport',      9],
  'Salle de spectacle ou conférence':  ['culture',    9],
  "Autre établissement d'enseignement":['school',     8],
  'Musée':                             ['culture',    8],
  'Autre équipement sportif':          ['sport',      7],
  'Aire de détente':                   ['park',       6],
  'Centre équestre':                   ['sport',      6],
  'Culte chrétien':                    ['culture',    5],
  'Monument':                          ['other',      4],
  'Point de vue':                      ['other',      4],
};

// Codes NAF qui font passer du public devant un véhicule.
const NAF_COMMERCES = {
  '47.11A': ['shopping', 12], '47.11B': ['shopping', 13], '47.11C': ['shopping', 15],
  '47.11D': ['shopping', 15], '47.11F': ['shopping', 16], '47.19B': ['shopping', 14],
  '10.71C': ['shopping', 13], '10.71D': ['shopping', 12], '47.24Z': ['shopping', 12],
  '47.73Z': ['medical',  13], '47.22Z': ['shopping', 11], '47.21Z': ['shopping', 11],
  '47.26Z': ['shopping', 11], '47.62Z': ['shopping', 10], '47.78A': ['shopping', 12],
  '47.52B': ['shopping', 11], '47.71Z': ['shopping', 10], '96.02A': ['shopping', 10],
  '56.10A': ['shopping',  9], '56.10C': ['shopping',  9], '56.30Z': ['shopping',  9],
};

async function _ignCouche(couche, lat, lng, radiusKm, maxFeatures = 1500) {
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.cos(lat * Math.PI / 180));
  const bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map(n => n.toFixed(5)).join(',');
  const params = new URLSearchParams({
    SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature',
    TYPENAMES: couche, COUNT: String(maxFeatures),
    OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:4326',
    BBOX: `${bbox},CRS:84`,
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`https://data.geopf.fr/wfs/ows?${params}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`WFS ${res.status}`);
    return (await res.json()).features || [];
  } catch (e) {
    console.warn(`[Repli IGN] ${couche} indisponible`, e.message);
    return [];
  } finally { clearTimeout(timer); }
}

/**
 * Un même groupe scolaire apparaît sous plusieurs libellés — « École Primaire
 * Victor Hugo » à l'IGN, « Ecole maternelle Victor Hugo » et « Ecole
 * élémentaire Victor Hugo » à l'annuaire — souvent au même endroit. Pour un
 * chauffeur c'est un seul arrêt. On regroupe sur le nom débarrassé de ses
 * qualificatifs et des accents, à condition que les points soient à moins de
 * 500 m, et on garde la fiche la plus riche.
 */
function dedoublonnerEcoles(pois) {
  const clef = (n) => (n || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(ecole|groupe scolaire)\b/g, '')
    .replace(/\b(primaire|elementaire|maternelle|publique|privee|prive)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  const gardes = [];
  const ecoles = [];
  for (const p of pois) (p.type === 'school' ? ecoles : gardes).push(p);

  const groupes = [];
  for (const e of ecoles) {
    const k = clef(e.name);
    const proche = groupes.find(g =>
      g.cle === k && calculateDistance(g.ref.lat, g.ref.lng, e.lat, e.lng) <= 0.5
    );
    if (proche) proche.membres.push(e);
    else groupes.push({ cle: k, ref: e, membres: [e] });
  }

  for (const g of groupes) {
    // L'annuaire de l'Éducation nationale d'abord : état d'ouverture vérifié
    // et adresse postale réelle.
    const best = g.membres.sort((a, b) =>
      (b._source === 'ÉDUCATION') - (a._source === 'ÉDUCATION') ||
      (b.publicScore || 0) - (a.publicScore || 0)
    )[0];
    gardes.push(best);
  }
  return gardes;
}

/** Centre d'une géométrie GeoJSON quelconque, en [lat, lng]. */
function _centreGeoJSON(g) {
  if (!g) return null;
  if (g.type === 'Point') return [g.coordinates[1], g.coordinates[0]];
  const plat = (a) => Array.isArray(a[0]) ? a.flatMap(plat) : [a];
  const pts = plat(g.coordinates);
  if (!pts.length) return null;
  let sx = 0, sy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; }
  return [sy / pts.length, sx / pts.length];
}

/**
 * Écoles via l'annuaire officiel de l'Éducation nationale.
 * Source plus sûre qu'OSM et que la BDTOPO pour ce type précis : elle porte
 * l'état d'ouverture de l'établissement, distingue maternelle et élémentaire,
 * et donne l'adresse. Les sorties de classe étant un créneau clé du plan,
 * la requête est lancée même quand Overpass répond.
 */
async function fetchEcolesFR(lat, lng, radiusKm) {
  const où = encodeURIComponent(
    `distance(position, geom'POINT(${lng} ${lat})', ${Math.round(radiusKm)}km)`
  );
  // L'API plafonne à 100 lignes par appel : deux pages, car une grande ville
  // dépasse largement la centaine d'établissements dans un rayon de 10 km.
  const page = async (offset) => {
    const url = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets'
      + `/fr-en-annuaire-education/records?where=${où}&limit=100&offset=${offset}`
      + '&select=nom_etablissement,type_etablissement,nom_commune,adresse_1,latitude,longitude,etat,ecole_maternelle,ecole_elementaire';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`Annuaire ${res.status}`);
      return (await res.json()).results || [];
    } catch (e) {
      console.warn(`[Écoles] annuaire indisponible (offset ${offset}) : ${e.message}`);
      return [];
    } finally { clearTimeout(timer); }
  };

  const premiere = await page(0);
  // Deuxième page seulement si la première est pleine : inutile en rase campagne.
  const lignes = premiere.length < 100
    ? premiere
    : [...premiere, ...await page(100)];

  const pois = [];
  for (const r of lignes) {
    if (r.etat && r.etat !== 'OUVERT') continue;
    if (!r.latitude || !r.longitude) continue;
    // Collèges et lycées : les parents n'y font plus la sortie des classes.
    if (r.type_etablissement && !/^(Ecole|École)$/i.test(r.type_etablissement)) continue;
    const d = calculateDistance(lat, lng, r.latitude, r.longitude);
    if (d > radiusKm) continue;

    // En maternelle l'enfant est remis en main propre : tous les parents
    // descendent de voiture et attendent sur le trottoir. En élémentaire
    // une partie repart seule. La maternelle vaut donc un point de plus.
    const score = r.ecole_maternelle == 1 ? 13 : 12;
    pois.push({
      name: r.nom_etablissement,
      address: [r.adresse_1, r.nom_commune].filter(Boolean).join(', ') || r.nom_etablissement,
      lat: r.latitude, lng: r.longitude,
      type: 'school',
      distance: d.toFixed(1),
      reliability: POI_RELIABILITY.school,
      publicScore: score,
      hasProperName: true,
      hours: 'Non spécifié',
      marketDays: [],
      _source: 'ÉDUCATION',
    });
  }
  console.log(`[Écoles] ${pois.length} école(s) ouverte(s) depuis l'annuaire officiel.`);
  return pois;
}

async function _sireneCommerces(lat, lng, radiusKm, pages = 4) {
  const codes = Object.keys(NAF_COMMERCES).join(',');
  const lots = await Promise.all(Array.from({ length: pages }, async (_, i) => {
    // Départs échelonnés : quatre requêtes simultanées se faisaient parfois
    // limiter par l'API, et la page revenait vide sans que rien ne le signale.
    await new Promise(r => setTimeout(r, i * 150));
    const url = `https://recherche-entreprises.api.gouv.fr/near_point`
      + `?lat=${lat}&long=${lng}&radius=${Math.min(radiusKm, 50)}`
      + `&etat_administratif=A&activite_principale=${encodeURIComponent(codes)}`
      + `&per_page=25&page=${i + 1}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`SIRENE ${res.status}`);
      return (await res.json()).results || [];
    } catch (e) {
      console.warn(`[Repli SIRENE] page ${i + 1} sans réponse : ${e.message}`);
      return [];
    }
    finally { clearTimeout(timer); }
  }));
  return lots.flat();
}

/**
 * Lieux réels d'un secteur, sans passer par OpenStreetMap.
 * @returns {Promise<Array>} POI au même format que parsePOI
 */
async function fetchPOIsSecoursFR(lat, lng, radiusKm) {
  const t0 = Date.now();
  const [zones, transports, entreprises, ecoles] = await Promise.all([
    _ignCouche('BDTOPO_V3:zone_d_activite_ou_d_interet', lat, lng, radiusKm),
    _ignCouche('BDTOPO_V3:equipement_de_transport', lat, lng, radiusKm, 400),
    _sireneCommerces(lat, lng, radiusKm),
    fetchEcolesFR(lat, lng, radiusKm),
  ]);

  // Les écoles de l'annuaire priment sur celles de la BDTOPO : même objet,
  // mais avec l'état d'ouverture et le niveau scolaire.
  const pois = [...ecoles];
  const ecolesVues = new Set(ecoles.map(e => e.name.toLowerCase()));

  for (const f of [...zones, ...transports]) {
    const p = f.properties || {};
    if (p.etat_de_l_objet && p.etat_de_l_objet !== 'En service') continue;
    const regle = IGN_NATURE_TYPE[p.nature];
    if (!regle) continue;
    const [type, score] = regle;
    const nom = p.toponyme || p.nom_commercial;
    if (!nom) continue;
    if (type === 'school' && ecolesVues.has(nom.toLowerCase())) continue;
    const c = _centreGeoJSON(f.geometry);
    if (!c) continue;
    const d = calculateDistance(lat, lng, c[0], c[1]);
    if (d > radiusKm) continue;

    // `importance` BDTOPO : 1 = rayonnement national, 7 = local. On en fait un
    // petit bonus inversé pour que les équipements majeurs remontent.
    const bonus = Math.max(0, 5 - (parseInt(p.importance, 10) || 5));
    pois.push({
      name: nom,
      address: p.adresse_postale || (p.commune ? `${nom}, ${p.commune}` : nom),
      lat: c[0], lng: c[1], type,
      distance: d.toFixed(1),
      reliability: POI_RELIABILITY[type] || 1,
      publicScore: score + bonus,
      hasProperName: true,
      hours: 'Non spécifié',
      marketDays: [],
      _source: 'IGN',
    });
  }

  const vus = new Set();
  for (const e of entreprises) {
    for (const et of (e.matching_etablissements || [])) {
      if (et.etat_administratif !== 'A') continue;
      const naf = NAF_COMMERCES[et.activite_principale];
      if (!naf) continue;
      if (!et.latitude || !et.longitude) continue;
      const elat = parseFloat(et.latitude), elng = parseFloat(et.longitude);
      const d = calculateDistance(lat, lng, elat, elng);
      if (d > radiusKm) continue;
      const cle = `${et.siret || e.siren}`;
      if (vus.has(cle)) continue;
      vus.add(cle);

      // L'enseigne parle au chauffeur, la raison sociale non : « LIDL »
      // plutôt que « LIDL SNC », et surtout pas « SCI DES TROIS CHENES ».
      const nom = et.nom_commercial || e.sigle || e.nom_complet || '';
      pois.push({
        name: nom.replace(/\s*\([^)]*\)\s*$/, '').trim(),
        address: et.adresse || e.siege?.adresse || nom,
        lat: elat, lng: elng, type: naf[0],
        distance: d.toFixed(1),
        reliability: POI_RELIABILITY[naf[0]] || 1,
        publicScore: naf[1],
        hasProperName: true,
        hours: 'Non spécifié',
        marketDays: [],
        _source: 'SIRENE',
      });
    }
  }

  let uniques = pois.filter((v, i, a) =>
    a.findIndex(x => x.name === v.name && x.address === v.address) === i
  );
  uniques = dedoublonnerEcoles(uniques);
  console.log(`[Repli FR] ${uniques.length} lieux en ${Date.now() - t0} ms `
    + `(IGN ${uniques.filter(p => p._source === 'IGN').length}, `
    + `SIRENE ${uniques.filter(p => p._source === 'SIRENE').length}).`);
  return uniques;
}

// Fallback Nominatim : cherche des types spécifiques quand Overpass échoue
async function fetchPOIsNominatim(lat, lng, radiusKm) {
  const r = Math.min(radiusKm, 10); // Nominatim : limiter à 10km pour la pertinence
  const dLat = r / 111;
  const dLng = r / (111 * Math.cos(lat * Math.PI / 180));
  const viewbox = `${lng - dLng},${lat + dLat},${lng + dLng},${lat - dLat}`;
  const types = ['pharmacy', 'bakery', 'supermarket', 'bus_stop', 'post_office', 'townhall', 'cafe', 'restaurant', 'bank', 'place_of_worship'];
  const results = [];
  const seen = new Set();

  for (const type of types) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&amenity=${type}&viewbox=${viewbox}&bounded=1&limit=5&addressdetails=1`;
      const res = await nominatimFetch(url);
      if (res.status === 429) break;          // bloqué : inutile d'insister
      if (!res.ok) continue;
      const items = await res.json();
      for (const item of items) {
        const itemLat = parseFloat(item.lat);
        const itemLng = parseFloat(item.lon);
        const rawName = item.name || item.display_name?.split(',')[0] || '';
        const city = item.address?.city || item.address?.town || item.address?.village || '';
        const street = item.address?.road || '';
        const num = item.address?.house_number || '';
        const addr = [num, street].filter(Boolean).join(' ') + (city ? `, ${city}` : '');
        const label = OSM_TYPE_LABELS[type] || type;
        const name = rawName || (city ? `${label} (${city})` : label);
        const key = name + addr;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          name,
          lat: itemLat,
          lng: itemLng,
          type: type === 'bus_stop' ? 'transport' : 'shopping',
          address: addr || item.display_name?.split(',').slice(0, 2).join(',') || '',
          reliability: type === 'bus_stop' ? 9 : 6,
          distance: calculateDistance(lat, lng, itemLat, itemLng).toFixed(1),
          hours: 'Non spécifié',
        });
      }
    } catch { /* continue */ }
  }
  return results;
}

// minPois = nombre de lieux réellement nécessaires pour couvrir la campagne.
// En dessous, on continue d'interroger Overpass (requête complète incluse) :
// un pool trop maigre force l'échelle de repli à inventer des arrêts.
async function fetchRealPOIs(lat, lng, radiusKm, minPois = 30) {
  const r4km   = Math.min(4000,            radiusKm * 1000);
  const rFull  = radiusKm * 1000;
  const rWide  = Math.min(radiusKm * 2000, 40000); // plafonner à 40km

  function dedupe(pois) {
    return pois.filter((v, i, a) =>
      a.findIndex(v2 => v2.name === v.name && v2.address === v.address) === i
    );
  }

  async function tryOverpass(queryFn, radiusMeters) {
    if (overpassInjoignable()) return null;
    const query = queryFn(lat, lng, radiusMeters);
    const body = 'data=' + encodeURIComponent(query);

    // Interroger les 3 endpoints EN PARALLÈLE : le plus rapide gagne.
    // Timeout dur client de 12s via AbortController pour éviter tout blocage.
    const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error('bad status');
        const text = await res.text();
        const data = JSON.parse(text);
        if (!data.elements) throw new Error('no elements');
        return dedupe(data.elements.map(e => parsePOI(e, lat, lng)).filter(Boolean));
      } finally {
        clearTimeout(timer);
      }
    });

    // Promise.any : première réponse valide. Rejette si tous échouent.
    try {
      const r = await Promise.any(attempts);
      signalerOverpassOK();
      return r;
    } catch {
      signalerOverpassEchec();
      return null; // null = échec total (pas juste 0 résultats)
    }
  }

  // Ne garder que les POIs réellement DANS le rayon (distance à vol d'oiseau)
  const withinRadius = (pois) => (pois || []).filter(p => parseFloat(p.distance) <= radiusKm);

  let pool = [];

  const done = (p) => { console.log(`[POI] pool final: ${p.length} lieux (besoin: ${minPois})`); return p; };

  // Étapes 1 et 2 EN PARALLÈLE. Auparavant trois requêtes s'enchaînaient, et
  // chaque échec coûtait son délai d'attente complet avant que la suivante ne
  // démarre : jusqu'à 36 s avant d'obtenir le moindre lieu. La requête complète
  // au rayon entier est un sur-ensemble de la requête rapide ; la rapide à 4 km
  // reste lancée en même temps comme filet, car elle répond presque toujours
  // quand la complète expire.
  const [r1, r3] = await Promise.all([
    tryOverpass(buildEssentialQuery, r4km),
    tryOverpass(buildFullQuery, rFull),
  ]);
  if (r1) pool = dedupe([...pool, ...r1]);
  if (r3) pool = dedupe([...pool, ...r3]);
  if (withinRadius(pool).length >= minPois) return done(withinRadius(pool));

  // Étape 2bis : la complète a échoué et le rayon dépasse 4 km → on tente la
  // rapide sur tout le rayon, seul cas où une requête de plus se justifie.
  if (!r3 && rFull > r4km) {
    const r2 = await tryOverpass(buildEssentialQuery, rFull);
    if (r2) pool = dedupe([...pool, ...r2]);
  }

  // Assez de lieux DANS le rayon → on s'y tient strictement (rayon respecté).
  // Élargir n'apporterait que des lieux HORS rayon : inutile ici, on s'arrête.
  const inRadius = withinRadius(pool);
  if (inRadius.length >= 3) {
    if (inRadius.length < minPois) console.warn(`[POI] pool maigre : ${inRadius.length} lieux pour un besoin de ${minPois}`);
    return done(inRadius);
  }

  // --- ÉLARGISSEMENT : uniquement si trop peu de lieux dans le rayon ---
  // Étape 4 : requête complète élargie (jusqu'à radius×2, plafonné 40km)
  if (rWide > rFull) {
    const r4 = await tryOverpass(buildFullQuery, rWide);
    if (r4) pool = dedupe([...pool, ...r4]);
  }

  // Étape 5 : repli français IGN + SIRENE. Essayé AVANT Nominatim, qui ne
  // renvoie guère que des noms de rue sans type ni fiabilité.
  if (withinRadius(pool).length < minPois) {
    const secours = await fetchPOIsSecoursFR(lat, lng, radiusKm);
    if (secours.length > 0) pool = dedupe([...pool, ...secours]);
  }

  // Étape 6 : Nominatim en tout dernier recours.
  if (pool.length < 3) {
    const nominatim = await fetchPOIsNominatim(lat, lng, radiusKm);
    if (nominatim.length > 0) pool = dedupe([...pool, ...nominatim]);
  }

  // Préférer les lieux dans le rayon ; n'élargir que si le rayon est réellement vide
  const inRadius2 = withinRadius(pool);
  return done(inRadius2.length >= 3 ? inRadius2 : pool);
}

/**
 * Cherche des lieux autour de PLUSIEURS centres en une seule requête.
 * Overpass accepte autant de clauses `around:` qu'on veut dans une union :
 * interroger six secteurs coûte alors un aller-retour au lieu de six, chacun
 * avec sa propre cascade de replis et ses délais d'attente.
 *
 * @param {Array<{lat:number,lng:number,rayonKm:number}>} centres
 * @returns {Promise<Array>} lieux dédoublonnés, distance mesurée depuis origine
 */
async function fetchPOIsAutourDe(centres, origine) {
  if (!centres?.length || overpassInjoignable()) return [];

  const clauses = centres.map(c => {
    const r = Math.round((c.rayonKm || 1) * 1000);
    return `node["shop"](around:${r},${c.lat},${c.lng});`
         + `way["shop"](around:${r},${c.lat},${c.lng});`
         + `node["amenity"~"pharmacy|bakery|cafe|restaurant|fast_food|bank|post_office|townhall|place_of_worship|marketplace|school|library|cinema"](around:${r},${c.lat},${c.lng});`
         + `way["amenity"~"pharmacy|bakery|supermarket|townhall|marketplace|school"](around:${r},${c.lat},${c.lng});`
         + `node["highway"="bus_stop"](around:${r},${c.lat},${c.lng});`
         + `node["railway"~"station|tram_stop|halt"](around:${r},${c.lat},${c.lng});`
         + `node["leisure"~"sports_centre|stadium|swimming_pool|park"](around:${r},${c.lat},${c.lng});`;
  }).join('');

  const body = 'data=' + encodeURIComponent(`[out:json][timeout:50];(${clauses});out center 1200;`);

  const course = Promise.any(OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 35000); // Overpass chargé répond parfois au bout de 30 s
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body, signal: ctrl.signal,
      });
      if (!res.ok) throw new Error('bad status');
      const data = JSON.parse(await res.text());
      if (!data.elements) throw new Error('no elements');
      return data.elements;
    } finally { clearTimeout(timer); }
  }));

  let elements;
  try { elements = await course; signalerOverpassOK(); }
  catch {
    signalerOverpassEchec();
    console.warn('[POI] requête multi-secteurs sans réponse.');
    return [];
  }

  const pois = elements
    .map(e => parsePOI(e, origine.lat, origine.lng))
    .filter(Boolean);
  return pois.filter((v, i, a) =>
    a.findIndex(v2 => v2.name === v.name && v2.address === v.address) === i
  );
}

/**
 * Récupère les centres de peuplement (villes, bourgs, villages, quartiers).
 * Sert à mesurer si un POI est dans un lieu de vie ou isolé en rase campagne.
 * Requête très légère : quelques dizaines de nœuds au maximum.
 */
async function fetchPlaceNodes(lat, lng, radiusKm) {
  if (overpassInjoignable()) return [];
  const rM = Math.min(radiusKm * 1000, 40000);
  const query = `[out:json][timeout:20];(` +
    `node["place"~"^(city|town|village|suburb|neighbourhood|hamlet)$"](around:${rM},${lat},${lng});` +
    `);out 200;`;
  const body = 'data=' + encodeURIComponent(query);

  const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error('bad status');
      const data = JSON.parse(await res.text());
      if (!data.elements) throw new Error('no elements');
      return data.elements
        .filter(e => e.lat && e.lon)
        .map(e => ({ lat: e.lat, lng: e.lon, place: e.tags?.place, name: e.tags?.name || '' }));
    } finally {
      clearTimeout(timer);
    }
  });

  try {
    const places = await Promise.any(attempts);
    signalerOverpassOK();
    console.log(`[POI] ${places.length} centres de peuplement détectés.`);
    return places;
  } catch {
    signalerOverpassEchec();
    return []; // non bloquant : le bonus de score sera simplement absent
  }
}

/**
 * Fiche de repérage de secours, d'après la BDTOPO de l'IGN : gares et gares routières,
 * places, parcs et squares (« Espace public »), marchés. Renvoie null si l'IGN ne
 * répond pas non plus ou ne trouve rien.
 */
async function landmarksSecoursIGN(lat, lng, radiusKm) {
  const [zones, transports] = await Promise.all([
    _ignCouche('BDTOPO_V3:zone_d_activite_ou_d_interet', lat, lng, radiusKm, 3000),
    _ignCouche('BDTOPO_V3:equipement_de_transport', lat, lng, radiusKm, 1500),
  ]);
  const groups = { stations: [], busStops: [], places: [], markets: [], source: 'IGN' };
  const vus = new Set();
  // Objets nommés d'abord : en cas de doublon, c'est « Gare Routière d'Arras » qui reste.
  const tous = [...transports, ...zones].sort((a, b) => !!b.properties?.toponyme - !!a.properties?.toponyme);
  for (const f of tous) {
    const p = f.properties || {};
    if (p.etat_de_l_objet && p.etat_de_l_objet !== 'En service') continue;
    const nat = p.nature || '';
    const estGare = /^Gare (voyageurs|routière)|^Arrêt voyageurs/.test(nat);
    if (!estGare && nat !== 'Espace public' && nat !== 'Marché') continue;
    const c = _centreGeoJSON(f.geometry);
    if (!c) continue;
    const d = calculateDistance(lat, lng, c[0], c[1]);
    if (d > radiusKm) continue;
    // Communes en capitales à l'IGN : « SAINT-LAURENT-BLANGY » → « Saint-Laurent-Blangy ».
    const city = (p.commune || '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
    const name = p.toponyme || (nat === 'Marché' ? `Marché${city ? ' de ' + city : ''}` : nat === 'Gare routière' && city ? `Gare routière de ${city}` : '');
    if (!name) continue;
    const cle = `${name.toLowerCase()}|${Math.round(c[0] * 500)}|${Math.round(c[1] * 500)}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    const item = { name, city, lat: c[0], lng: c[1], distance: d.toFixed(1) };
    if (estGare) {
      // Une même gare figure parfois deux fois (avec et sans nom) : une seule à moins de 300 m.
      if (groups.stations.some(g => calculateDistance(g.lat, g.lng, item.lat, item.lng) < 0.3)) continue;
      item.kind = nat === 'Gare routière' ? 'Gare routière' : nat === 'Arrêt voyageurs' ? 'Halte' : 'Gare';
      groups.stations.push(item);
    } else if (nat === 'Marché') {
      item.days = []; item.hours = '';
      groups.markets.push(item);
    } else {
      item.kind = /^(place|parvis|esplanade)\b/i.test(name) ? 'Place'
        : /^(parc|jardin|square|base de loisirs)\b/i.test(name) ? 'Parc / square' : 'Espace public';
      groups.places.push(item);
    }
  }
  // Places d'abord (les plus utiles pour se garer et distribuer), puis parcs ; au plus près.
  const rang = (it) => (it.kind === 'Place' ? 0 : it.kind === 'Espace public' ? 1 : 2);
  groups.places.sort((a, b) => rang(a) - rang(b) || parseFloat(a.distance) - parseFloat(b.distance));
  groups.stations.sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
  groups.markets.sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
  const total = groups.stations.length + groups.places.length + groups.markets.length;
  console.log(`[Zone] OpenStreetMap muet : fiche de repérage reconstruite depuis l'IGN (${total} lieux).`);
  return total ? groups : null;
}

/**
 * Lieux structurants de la zone, pour la fiche de repérage du chauffeur :
 * gares, arrêts de bus, places et rues piétonnes, marchés.
 * Requête et parseur dédiés : `place=square` et `highway=pedestrian` ne sont
 * dans aucune autre requête, et parsePOI rejette les voies sans nom.
 */
async function fetchZoneLandmarks(lat, lng, radiusKm) {
  const rM = Math.min(radiusKm * 1000, 40000);
  const query = `[out:json][timeout:30];(` +
    `node["railway"~"^(station|halt|tram_stop)$"](around:${rM},${lat},${lng});` +
    `node["highway"="bus_stop"](around:${rM},${lat},${lng});` +
    `node["amenity"="marketplace"](around:${rM},${lat},${lng});` +
    `way["amenity"="marketplace"](around:${rM},${lat},${lng});` +
    `node["place"="square"](around:${rM},${lat},${lng});` +
    `way["place"="square"](around:${rM},${lat},${lng});` +
    `way["highway"="pedestrian"]["name"](around:${rM},${lat},${lng});` +
    `);out center 400;`;
  const body = 'data=' + encodeURIComponent(query);

  const course = () => Promise.any(OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error('bad status');
      const data = JSON.parse(await res.text());
      if (!data.elements) throw new Error('no elements');
      return data.elements;
    } finally {
      clearTimeout(timer);
    }
  }));

  // Overpass renvoie régulièrement des 504 passagers (serveurs bénévoles
  // saturés). Contrairement à fetchRealPOIs, cette requête n'a aucun repli :
  // sans nouvelle tentative, la fiche de repérage disparaissait du PDF sans
  // que personne ne comprenne pourquoi.
  // Le coupe-circuit court-circuite les tentatives quand le service est déjà
  // connu pour injoignable : trois essais espacés coûtaient jusqu'à 40 s pour
  // un résultat connu d'avance.
  let elements = null;
  if (!overpassInjoignable()) {
    for (let essai = 1; essai <= 3 && !elements; essai++) {
      try {
        elements = await course();
        signalerOverpassOK();
      } catch {
        signalerOverpassEchec();
        console.warn(`[Zone] Overpass muet (tentative ${essai}/3).`);
        if (essai < 3 && !overpassInjoignable()) {
          await new Promise(r => setTimeout(r, essai * 1500));
        } else break;
      }
    }
  }
  if (!elements) {
    // OpenStreetMap muet : la fiche est reconstruite depuis l'IGN (service public, sans quota)
    // pour que la page figure toujours au PDF. Seuls les arrêts de bus n'y sont pas.
    const secours = await landmarksSecoursIGN(lat, lng, radiusKm);
    if (secours) return secours;
    return { stations: [], busStops: [], places: [], markets: [], indisponible: true };
  }

  const groups = { stations: [], busStops: [], places: [], markets: [] };
  const seen = new Set();

  for (const e of elements) {
    const tags = e.tags || {};
    const name = tags.name;
    if (!name) continue; // sans nom, inexploitable sur le terrain

    const clat = e.lat ?? e.center?.lat;
    const clng = e.lon ?? e.center?.lon;
    if (!clat || !clng) continue;

    const dist = calculateDistance(lat, lng, clat, clng);
    if (dist > radiusKm) continue;

    const key = `${name}|${Math.round(clat * 1000)}|${Math.round(clng * 1000)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const city = tags['addr:city'] || '';
    const item = { name, city, lat: clat, lng: clng, distance: dist.toFixed(1) };

    if (tags.railway) {
      item.kind = tags.railway === 'tram_stop' ? 'Tram' : 'Gare';
      groups.stations.push(item);
    } else if (tags.highway === 'bus_stop') {
      groups.busStops.push(item);
    } else if (tags.amenity === 'marketplace') {
      const days = parseMarketDays(tags.opening_hours);
      item.days = days;   // vide si OSM ne le dit pas : complété ensuite par l'IA, jamais deviné
      item.hours = tags.opening_hours || '';
      groups.markets.push(item);
    } else {
      item.kind = tags.place === 'square' ? 'Place' : 'Rue piétonne';
      groups.places.push(item);
    }
  }

  // Les plus proches de l'origine d'abord : ce sont les plus utiles
  for (const k of Object.keys(groups)) {
    groups[k].sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
  }

  console.log(`[Zone] ${groups.stations.length} gares, ${groups.busStops.length} arrêts, ${groups.places.length} places/rues, ${groups.markets.length} marchés.`);
  return groups;
}

// ========================================
// CENTRES ÉQUESTRES (distribution de coupons)
// ========================================

/**
 * Récupère les centres équestres de la zone : tags OSM (leisure=horse_riding,
 * sport=equestrian/horse, club=equestrian, animal_boarding) + recherche par nom
 * (équestre, poney-club, haras, manège, écurie). Strictement dans le rayon.
 */
async function fetchEquestrianCenters(lat, lng, radiusKm) {
  const runQuery = async (radiusMeters) => {
    const rM = Math.min(radiusMeters, 40000);
    // Regex nom : centre équestre, poney-club, haras, manège, écurie...
    const nameRx = '[ée]questre|poney|poney.?club|haras|man[eè]ge|[ée]curie';
    const query = `[out:json][timeout:25];(` +
      `nwr["leisure"="horse_riding"](around:${rM},${lat},${lng});` +
      `nwr["sport"~"equestrian|horse"](around:${rM},${lat},${lng});` +
      `nwr["club"="equestrian"](around:${rM},${lat},${lng});` +
      `nwr["amenity"="animal_boarding"]["animal_boarding"~"horse",i](around:${rM},${lat},${lng});` +
      `nwr["name"~"${nameRx}",i](around:${rM},${lat},${lng});` +
      `);out center 80;`;
    const body = 'data=' + encodeURIComponent(query);
    const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body, signal: ctrl.signal,
        });
        if (!res.ok) throw new Error('bad status');
        const data = JSON.parse(await res.text());
        if (!data.elements) throw new Error('no elements');
        return data.elements;
      } finally { clearTimeout(timer); }
    });
    try { return await Promise.any(attempts); } catch { return []; }
  };

  const toCenter = (e) => {
    const tags = e.tags || {};
    const clat = e.lat || e.center?.lat;
    const clng = e.lon || e.center?.lon;
    if (!clat || !clng) return null;
    // Exclut les faux positifs du filtre par nom (rues, cours d'eau, voies ferrées)
    const isEquestrianTag = tags.leisure === 'horse_riding'
      || /equestrian|horse/.test(tags.sport || '')
      || tags.club === 'equestrian'
      || tags.amenity === 'animal_boarding';
    if (!isEquestrianTag && (tags.highway || tags.waterway || tags.railway)) return null;
    const city = tags['addr:city'] || tags['addr:town'] || '';
    const name = tags.name || tags.brand || `Centre équestre${city ? ` (${city})` : ''}`;
    let address;
    if (tags['addr:street']) {
      address = `${tags['addr:housenumber'] || ''} ${tags['addr:street']}`.trim();
      if (city) address += `, ${city}`;
    } else {
      address = city ? `${name}, ${city}` : name;
    }
    return {
      name, lat: clat, lng: clng, type: 'equestrian', address,
      source: 'OSM', reliability: 7, marketDays: [],
      hours: tags.opening_hours || 'Non spécifié',
      distance: calculateDistance(lat, lng, clat, clng).toFixed(1),
    };
  };

  const dedupeSort = (arr) => {
    const seen = new Set();
    return arr.filter(Boolean).filter(c => {
      const k = `${c.name}|${c.address}`;
      if (seen.has(k)) return false; seen.add(k); return true;
    }).sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
  };

  // 1) Recherche dans le rayon de campagne
  let centers = dedupeSort((await runQuery(radiusKm * 1000)).map(toCenter))
    .filter(c => parseFloat(c.distance) <= radiusKm);

  // 2) Repli : si AUCUN centre dans le rayon, on élargit progressivement pour
  //    ne jamais renvoyer une liste vide quand des centres existent à proximité
  //    (zones rurales comme Redon). Les centres hors rayon sont marqués.
  if (centers.length === 0) {
    for (const mult of [1.5, 2, 3]) {
      const wide = dedupeSort((await runQuery(radiusKm * 1000 * mult)).map(toCenter));
      if (wide.length > 0) {
        centers = wide.map(c => ({
          ...c,
          outsideRadius: parseFloat(c.distance) > radiusKm,
        }));
        break;
      }
    }
  }

  return centers.slice(0, 10);
}

/**
 * Espaces publics d'une commune pour le street marketing, d'après la Base Adresse
 * Nationale (fiable, sans quota) : places, esplanades, parvis, quais, allées, cours.
 * Sert quand OpenStreetMap est saturé ou pauvre : sans cela, une ville comme Blaye
 * n'avait que « Cœur de ville » comme secteur piéton.
 * Rang : 0 = place/parvis/esplanade, 1 = quai/allées/promenade, 2 = cours.
 */
async function fetchEspacesPublicsBAN(lat, lng, citycode, rayonKm = 1.5) {
  const familles = [
    { q: 'place', re: /^place\b/i, rang: 0 },
    { q: 'esplanade', re: /^esplanade\b/i, rang: 0 },
    { q: 'parvis', re: /^parvis\b/i, rang: 0 },
    { q: 'quai', re: /^quai\b/i, rang: 1 },
    { q: 'allées', re: /^all[ée]es?\b/i, rang: 1 },
    { q: 'promenade', re: /^promenade\b/i, rang: 1 },
    { q: 'cours', re: /^cours\b/i, rang: 2 },
  ];
  const zone = citycode ? `&citycode=${citycode}` : `&lat=${lat}&lon=${lng}`;
  const listes = await Promise.all(familles.map(async (f) => {
    try {
      const r = await fetch(`https://data.geopf.fr/geocodage/search/?q=${encodeURIComponent(f.q)}&type=street${zone}&limit=20`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return [];
      const d = await r.json();
      return (d.features || []).map(ft => {
        const nom = ft.properties?.name || '';
        if (!f.re.test(nom)) return null;
        const [flng, flat] = ft.geometry.coordinates;
        const km = calculateDistance(lat, lng, flat, flng);
        if (km > rayonKm) return null;
        return { name: nom, lat: flat, lng: flng, km, rang: f.rang, ville: ft.properties?.city || '' };
      }).filter(Boolean);
    } catch { return []; }
  }));
  const vus = new Set();
  return listes.flat()
    .filter(e => { const k = e.name.toLowerCase(); if (vus.has(k)) return false; vus.add(k); return true; })
    .sort((a, b) => a.rang - b.rang || a.km - b.km);
}

// Rues commerçantes / piétonnes pour le street marketing : récupère la
// géométrie afin de décrire des secteurs « de telle rue à telle rue ».
async function fetchCommercialStreets(lat, lng, radiusKm) {
  const rM = Math.min(radiusKm * 1000, 5000);
  const query = `[out:json][timeout:25];(` +
    `way["highway"="pedestrian"]["name"](around:${rM},${lat},${lng});` +
    `way["highway"="living_street"]["name"](around:${rM},${lat},${lng});` +
    `way["highway"="residential"]["name"]["shop"](around:${rM},${lat},${lng});` +
    `);out geom;`;
  const body = 'data=' + encodeURIComponent(query);
  const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body, signal: ctrl.signal,
      });
      if (!res.ok) throw new Error('bad status');
      const data = JSON.parse(await res.text());
      if (!data.elements) throw new Error('no elements');
      return data.elements;
    } finally { clearTimeout(timer); }
  });
  let elements = [];
  try { elements = await Promise.any(attempts); } catch { return []; }

  const streets = elements.map((e) => {
    const g = e.geometry;
    if (!Array.isArray(g) || g.length < 2) return null;
    const tags = e.tags || {};
    const name = tags.name;
    if (!name) return null;
    const start = g[0];
    const end = g[g.length - 1];
    const mid = g[Math.floor(g.length / 2)];
    return {
      name,
      lat: mid.lat, lng: mid.lon,
      startLat: start.lat, startLng: start.lon,
      endLat: end.lat, endLng: end.lon,
      distance: calculateDistance(lat, lng, mid.lat, mid.lon).toFixed(1),
    };
  }).filter(Boolean);

  const seen = new Set();
  return streets.filter((s) => {
    if (seen.has(s.name)) return false; seen.add(s.name); return true;
  }).sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
}

// Labels français pour les types OSM sans nom propre
const OSM_TYPE_LABELS = {
  // shop=*
  bakery: 'Boulangerie', pharmacy: 'Pharmacie', butcher: 'Boucherie',
  supermarket: 'Supermarché', convenience: 'Épicerie', florist: 'Fleuriste',
  hairdresser: 'Coiffeur', optician: 'Opticien', clothes: 'Boutique vêtements',
  shoes: 'Chaussures', hardware: 'Quincaillerie', car_repair: 'Garage',
  beauty: 'Institut de beauté', jewelry: 'Bijouterie', books: 'Librairie',
  electronics: 'Électronique', furniture: 'Meubles', gift: 'Cadeaux',
  mobile_phone: 'Téléphonie', newsagent: 'Presse / Tabac', pastry: 'Pâtisserie',
  deli: 'Traiteur', tobacco: 'Tabac / Presse', sports: 'Articles de sport',
  toys: 'Jouets', pet: 'Animalerie', garden_centre: 'Jardinerie',
  laundry: 'Laverie', dry_cleaning: 'Pressing', photo: 'Photographe',
  copyshop: 'Imprimerie', travel_agency: 'Agence de voyage',
  greengrocer: 'Primeur', wine: 'Cave à vins', cheese: 'Fromagerie',
  // amenity=*
  cafe: 'Café', restaurant: 'Restaurant', fast_food: 'Restauration rapide',
  bank: 'Banque', post_office: 'La Poste', townhall: 'Mairie',
  place_of_worship: 'Église / Lieu de culte', cinema: 'Cinéma', library: 'Médiathèque',
  hospital: 'Hôpital', clinic: 'Clinique', dentist: 'Dentiste',
  doctors: 'Cabinet médical', veterinary: 'Vétérinaire',
};

// Types OSM inutiles pour un chauffeur de street marketing
const BLACKLISTED_SHOP_TYPES = new Set([
  'parking', 'car_parts', 'car_wash', 'fuel', 'storage_rental',
  'agrarian', 'agricultural_supplies', 'wholesale', 'doityourself',
  'vacant', 'mall', // mall = le centre commercial entier, pas un point précis
  'kiosk', 'vending_machine',
]);

// Score de fiabilité (plus haut = meilleur point de repère pour le chauffeur)
const POI_RELIABILITY = {
  competitor: 10,  // concurrent ciblé → priorité absolue
  transport: 9,    // arrêt bus, gare, tram → toujours trouvable
  market: 8,       // marché forain → forte affluence
  medical: 7,      // pharmacie, cabinet → adresse certaine, facile à trouver
  shopping: 6,     // commerces courants
  culture: 5,      // mairie, église → repères civiques
  sport: 4,
  park: 3,
  // L'école n'intéresse qu'aux sorties de classe, mais à ce moment-là c'est
  // le meilleur arrêt de la journée : flux dense, capté, et exactement la
  // cible famille. Le créneau est de toute façon imposé ailleurs.
  school: 5,
  other: 1,
};

// Extraire les jours d'ouverture depuis le format OSM opening_hours
// Ex: "Mo,We,Sa 07:00-13:00" → ['lundi', 'mercredi', 'samedi']
function parseMarketDays(openingHours) {
  if (!openingHours || openingHours === 'Non spécifié') return [];
  const dayMap = {
    mo: 'lundi', tu: 'mardi', we: 'mercredi',
    th: 'jeudi', fr: 'vendredi', sa: 'samedi', su: 'dimanche',
  };
  const oh = openingHours.toLowerCase();
  const days = [];
  for (const [abbr, fr] of Object.entries(dayMap)) {
    // Chercher l'abréviation comme mot entier (éviter "the" qui contient "th")
    if (new RegExp(`(?<![a-z])${abbr}(?![a-z])`).test(oh)) days.push(fr);
  }
  return days;
}

// Valeurs de types SANS accueil du public (on filtre par VALEUR, pas par clé :
// office=government ou craft=bakery reçoivent du public et doivent être gardés).
const NON_PUBLIC_OFFICE = new Set([
  'company', 'it', 'lawyer', 'insurance', 'estate_agent',
  'accountant', 'logistics', 'research', 'telecommunication',
]);
const NON_PUBLIC_CRAFT = new Set([
  'carpenter', 'electrician', 'plumber', 'roofer',
  'metal_construction', 'scaffolder', 'painter', 'stonemason',
]);
const NON_PUBLIC_BUILDING = new Set(['warehouse', 'industrial']);

// Préfixes OSM de cycle de vie : l'objet n'est plus en activité.
// Meilleur signal disponible contre les "entreprises qui n'existent plus".
const LIFECYCLE_PREFIXES = ['disused:', 'was:', 'abandoned:', 'removed:', 'demolished:'];

function parsePOI(e, originLat, originLng) {
  const tags = e.tags || {};

  // Exclure types inutiles immédiatement
  if (BLACKLISTED_SHOP_TYPES.has(tags.shop)) return null;
  if (tags.amenity === 'parking' || tags.amenity === 'fuel') return null;
  if (tags.landuse || tags.industrial) return null;

  // Lieu fermé / désaffecté → ne jamais l'envoyer à un chauffeur
  if (tags.disused || tags.abandoned) return null;
  if (Object.keys(tags).some(k => LIFECYCLE_PREFIXES.some(p => k.startsWith(p)))) return null;

  // Types sans accueil du public (bureaux, artisans du bâtiment, entrepôts)
  if (NON_PUBLIC_OFFICE.has(tags.office)) return null;
  if (NON_PUBLIC_CRAFT.has(tags.craft)) return null;
  if (NON_PUBLIC_BUILDING.has(tags.building)) return null;

  // Générer un nom depuis le type si pas de nom propre
  let name = tags.name || tags.brand;
  const hasProperName = !!name;
  if (!name) {
    const shopType = tags.shop;
    const amenityType = tags.amenity;
    const city = tags['addr:city'] || tags['addr:town'] || '';
    const suffix = city ? ` (${city})` : '';
    if (shopType && OSM_TYPE_LABELS[shopType]) {
      name = OSM_TYPE_LABELS[shopType] + suffix;
    } else if (amenityType && OSM_TYPE_LABELS[amenityType]) {
      name = OSM_TYPE_LABELS[amenityType] + suffix;
    } else if (shopType) {
      name = shopType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) + suffix;
    } else {
      return null;
    }
  }

  // Établissements hors cible : au collège et au-delà, les parents ne font
  // plus la sortie des classes, il n'y a donc personne à toucher sur le
  // trottoir. Les écoles primaires et maternelles restent, elles : c'est
  // précisément là que se concentrent les familles aux heures de sortie.
  if (/coll[eè]ge|lyc[eé]e|universit[eé]|campus|facult[eé]|institut|auto[- ]?[eé]cole/i.test(name)) {
    return null;
  }

  if ((tags.railway === 'station' || tags.railway === 'tram_stop') && !/gare|tram/i.test(name)) {
    name = tags.railway === 'tram_stop' ? `Tram ${name}` : `Gare de ${name}`;
  }

  let address = '';
  if (tags["addr:street"]) {
    address = `${tags["addr:housenumber"] || ''} ${tags["addr:street"]}`.trim();
    if (tags["addr:city"]) address += `, ${tags["addr:city"]}`;
  } else if (tags.highway === 'pedestrian' || tags.place === 'square') {
    address = `Place/Rue : ${name}`;
  } else if (tags.public_transport || tags.railway || tags.highway === 'bus_stop') {
    address = `Arrêt/Station : ${name}`;
  } else if (tags.amenity === 'school') {
    address = `Sortie Scolaire : ${name}`;
  } else if (tags.leisure?.match(/sports_centre|stadium|swimming_pool|fitness_centre/)) {
    address = `Complexe Sportif : ${name}`;
  } else if (tags.amenity?.match(/theatre|arts_centre|community_centre|events_venue|conference_centre/) || tags.tourism?.match(/museum|gallery|attraction/)) {
    address = `Lieu Culturel : ${name}`;
  } else if (tags.leisure === 'park') {
    address = `Parc : ${name}`;
  } else if (tags.amenity?.match(/hospital|clinic/)) {
    address = `Centre Médical : ${name}`;
  } else {
    address = name; // adresse = nom du commerce, sera enrichie par reverse geocoding si besoin
  }

  const clat = e.lat || e.center?.lat;
  const clng = e.lon || e.center?.lon;
  if (!clat || !clng) return null;

  let type = 'other';
  if (tags.amenity === 'marketplace') type = 'market';
  else if (tags.public_transport || tags.railway || tags.highway === 'bus_stop') type = 'transport';
  else if (tags.leisure?.match(/sports_centre|stadium|swimming_pool|fitness_centre/)) type = 'sport';
  else if (tags.amenity?.match(/theatre|arts_centre|community_centre|events_venue|conference_centre/) || tags.tourism?.match(/museum|gallery|attraction/)) type = 'culture';
  else if (tags.leisure === 'park') type = 'park';
  else if (tags.amenity?.match(/hospital|clinic|dentist|doctors|veterinary/)) type = 'medical';
  else if (tags.highway === 'pedestrian' || tags.shop || tags.place === 'square' ||
           tags.amenity?.match(/cafe|restaurant|fast_food|cinema|bakery|bank|post_office|pharmacy|library/)) type = 'shopping';
  else if (tags.amenity === 'school') type = 'school';

  const openingHours = tags.opening_hours || 'Non spécifié';
  // Pour les marchés forains : extraire les jours réels d'ouverture depuis OSM
  // Si pas de tag opening_hours → jours par défaut mercredi+samedi (standard France)
  const marketDays = type === 'market'
    ? (parseMarketDays(openingHours).length > 0 ? parseMarketDays(openingHours) : ['mercredi', 'samedi'])
    : [];

  // Opticiens & boulangeries = emplacements premium cœur de ville → repères forts
  const isPremiumCenter = tags.shop === 'optician' || tags.shop === 'bakery'
    || tags.shop === 'pastry' || tags.amenity === 'bakery';
  const reliability = isPremiumCenter ? 8 : (POI_RELIABILITY[type] || 1);

  // publicScore : à quel point ce lieu est un point de vie fiable et vérifiable.
  // Un objet richement tagué a été relevé sur le terrain → il existe vraiment.
  let publicScore = reliability;
  if (hasProperName) publicScore += 2;
  if (tags['addr:housenumber']) publicScore += 2;
  if (tags.opening_hours) publicScore += 1;
  if (tags.website || tags.phone || tags['contact:phone']) publicScore += 1;
  const checkDate = tags.check_date || tags['survey:date'];
  if (checkDate && /^20(2[0-9]|[3-9][0-9])/.test(checkDate)) publicScore += 1;

  // Flux piéton réel. Un hypermarché et une épicerie de village partageaient
  // jusqu'ici le même score « shopping » alors qu'ils ne font pas passer le
  // même monde devant le véhicule. Le parking d'une grande surface est en
  // outre l'endroit le plus simple où stationner une camionnette.
  // FOOTFALL MAXIMAL : lieux de haut passage (stratégie marketing optimale)
  const FLUX_MAJEUR = new Set(['supermarket', 'mall', 'department_store', 'wholesale']);
  if (FLUX_MAJEUR.has(tags.shop)) publicScore += 9; // +++ Fort footfall
  // Lieux secondaires mais fréquentés
  else if (tags.shop === 'convenience' || tags.shop === 'greengrocer' || tags.shop === 'bakery') publicScore += 2;

  // Hubs de passage essentiels : gares, stations = flux continu et prévisible
  if (tags.public_transport === 'station' || tags.railway === 'station') publicScore += 6;

  // Places publiques et rues piétonnes : flux humain garanti, visibilité maximale
  if (tags.place === 'square' || tags.highway === 'pedestrian') publicScore += 5;

  // Un lieu accessible en fauteuil est un lieu de plain-pied, visible depuis
  // la rue et desservi par un trottoir : bon indice de visibilité.
  if (tags.wheelchair === 'yes') publicScore += 1;

  return {
    name,
    lat: clat,
    lng: clng,
    type,
    address,
    reliability,
    publicScore,
    hasProperName,
    _premiumCenter: isPremiumCenter,
    isSuper: FLUX_MAJEUR.has(tags.shop) || tags.amenity === 'supermarket',
    isHub: tags.public_transport === 'station' || tags.railway === 'station',
    isGare: tags.railway === 'station' || tags.railway === 'halt',
    // Espace public pour l'équipe piétonne : place, rue piétonne, parvis de mairie — jamais un commerce
    isEspacePublic: !tags.shop && (tags.place === 'square' || tags.highway === 'pedestrian'
      || tags.amenity === 'townhall' || tags.amenity === 'marketplace'),
    // Pôle de transport pour le street marketing : gare, halte, tram, métro, gare routière
    isPoleTransport: ['station', 'halt', 'tram_stop', 'subway_entrance'].includes(tags.railway)
      || tags.amenity === 'bus_station' || tags.public_transport === 'station',
    distance: calculateDistance(originLat, originLng, clat, clng).toFixed(1),
    hours: openingHours,
    marketDays, // jours où le marché est ouvert (vide pour les non-marchés)
  };
}

// ========================================
// MÉTÉO (Open-Meteo - 100% gratuit, sans clé)
// ========================================

/**
 * WMO Weather interpretation codes → libellé + icône
 */
const WMO_CODES = {
  0: { label: 'Ensoleillé', icon: 'sun', color: 'text-amber-500', bg: 'bg-amber-50', border: 'border-amber-200', severity: 'good' },
  1: { label: 'Dégagé', icon: 'sun', color: 'text-amber-500', bg: 'bg-amber-50', border: 'border-amber-200', severity: 'good' },
  2: { label: 'Partiellement nuageux', icon: 'cloud-sun', color: 'text-blue-400', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'good' },
  3: { label: 'Couvert', icon: 'cloud', color: 'text-gray-500', bg: 'bg-gray-50', border: 'border-gray-200', severity: 'ok' },
  45: { label: 'Brouillard', icon: 'cloud-fog', color: 'text-gray-400', bg: 'bg-gray-50', border: 'border-gray-200', severity: 'warn' },
  48: { label: 'Brouillard givrant', icon: 'cloud-fog', color: 'text-blue-300', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'warn' },
  51: { label: 'Bruine légère', icon: 'cloud-drizzle', color: 'text-blue-400', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'ok' },
  53: { label: 'Bruine', icon: 'cloud-drizzle', color: 'text-blue-500', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'warn' },
  55: { label: 'Bruine dense', icon: 'cloud-drizzle', color: 'text-blue-600', bg: 'bg-blue-100', border: 'border-blue-300', severity: 'warn' },
  61: { label: 'Pluie légère', icon: 'cloud-rain', color: 'text-blue-500', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'warn' },
  63: { label: 'Pluie modérée', icon: 'cloud-rain', color: 'text-blue-600', bg: 'bg-blue-100', border: 'border-blue-300', severity: 'bad' },
  65: { label: 'Forte pluie', icon: 'cloud-rain', color: 'text-red-500', bg: 'bg-red-50', border: 'border-red-200', severity: 'bad' },
  71: { label: 'Neige légère', icon: 'snowflake', color: 'text-blue-300', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'warn' },
  73: { label: 'Neige', icon: 'snowflake', color: 'text-blue-500', bg: 'bg-blue-100', border: 'border-blue-300', severity: 'bad' },
  75: { label: 'Forte neige', icon: 'snowflake', color: 'text-red-500', bg: 'bg-red-50', border: 'border-red-200', severity: 'bad' },
  80: { label: 'Averses légères', icon: 'cloud-rain-wind', color: 'text-blue-500', bg: 'bg-blue-50', border: 'border-blue-200', severity: 'warn' },
  81: { label: 'Averses modérées', icon: 'cloud-rain-wind', color: 'text-blue-600', bg: 'bg-blue-100', border: 'border-blue-300', severity: 'bad' },
  82: { label: 'Averses violentes', icon: 'cloud-rain-wind', color: 'text-red-500', bg: 'bg-red-50', border: 'border-red-200', severity: 'bad' },
  95: { label: 'Orage', icon: 'cloud-lightning', color: 'text-red-600', bg: 'bg-red-100', border: 'border-red-300', severity: 'bad' },
  96: { label: 'Orage avec grêle', icon: 'cloud-lightning', color: 'text-red-700', bg: 'bg-red-100', border: 'border-red-300', severity: 'bad' },
  99: { label: 'Orage violent', icon: 'cloud-lightning', color: 'text-red-700', bg: 'bg-red-100', border: 'border-red-300', severity: 'bad' },
};

function getWeatherInfo(code) {
  return WMO_CODES[code] || WMO_CODES[Math.floor(code / 10) * 10] || { label: 'Inconnu', icon: 'help-circle', color: 'text-gray-400', bg: 'bg-gray-50', border: 'border-gray-200', severity: 'ok' };
}

/**
 * Récupère les vacances scolaires françaises couvrant la période donnée.
 * Source : data.education.gouv.fr (API ouverte, gratuite, sans clé).
 * @returns {Array<{start: string, end: string, description: string}>}
 */
async function fetchSchoolHolidays(startDate, endDate, zone = 'B') {
  try {
    const start = startDate.toISOString().split('T')[0];
    const end = endDate.toISOString().split('T')[0];
    const url = `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?where=end_date>='${start}' AND start_date<='${end}' AND zones like '${zone}'&limit=20`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map(r => ({
      start: (r.start_date || '').split('T')[0],
      end: (r.end_date || '').split('T')[0],
      description: r.description || '',
    }));
  } catch { return []; }
}

/**
 * Récupère les prévisions météo pour une position et des dates données.
 * @returns {Object} Map de "YYYY-MM-DD" → { code, tempMax, tempMin, precipitation, wind, label, icon, ... }
 */
async function fetchWeatherForecast(lat, lng, startDate, days) {
  try {
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + days - 1);
    const startStr = startDate.toISOString().split('T')[0];
    const endStr = endDate.toISOString().split('T')[0];

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max&timezone=Europe/Paris&start_date=${startStr}&end_date=${endStr}`;

    const res = await fetch(url);
    if (!res.ok) return {};
    const data = await res.json();

    if (!data?.daily?.time) return {};

    const forecast = {};
    data.daily.time.forEach((date, i) => {
      const code = data.daily.weather_code[i];
      const info = getWeatherInfo(code);
      forecast[date] = {
        code,
        tempMax: Math.round(data.daily.temperature_2m_max[i]),
        tempMin: Math.round(data.daily.temperature_2m_min[i]),
        precipitation: data.daily.precipitation_sum[i],
        wind: Math.round(data.daily.wind_speed_10m_max[i]),
        ...info,
      };
    });
    return forecast;
  } catch { return {}; }
}

// ========================================
// MAGASINS DE LA MÊME ENSEIGNE (zones de chalandise)
// ========================================

/**
 * Magasins d'une enseigne autour d'un point, pour que chaque magasin garde sa zone :
 * un plan ALDI Dagneux ne doit pas aller tracter devant la porte d'ALDI Montluel.
 * Trois sources OpenStreetMap interrogées EN PARALLÈLE et fusionnées (deux points à moins de
 * 150 m = un magasin) : Overpass (souvent saturé), Nominatim et Photon. Depuis le site en ligne,
 * Overpass et Nominatim refusent parfois toute requête (« Failed to fetch ») : Photon, lui,
 * répondait — sans lui le bouton « Rechercher sur la carte » rendait 0 partout.
 * @returns {Promise<{nom:string, adresse:string, lat:number, lng:number}[]>}
 */
async function fetchMagasinsEnseigne(enseigne, lat, lng, rayonKm) {
  const marque = String(enseigne || '').trim();
  if (marque.length < 2) return [];
  // Mémoire de 7 jours dans le navigateur : rouvrir la carte ou relancer une génération ne
  // refait pas les mêmes requêtes (Overpass et Nominatim limitent le nombre d'appels).
  const cleMemoire = `alo.magasins2.${marque.toLowerCase()}|${lat.toFixed(2)}|${lng.toFixed(2)}|${Math.round(rayonKm)}`;
  try {
    const m = JSON.parse(localStorage.getItem(cleMemoire) || 'null');
    if (m && Date.now() - m.t < 7 * 86400000 && Array.isArray(m.magasins)) return m.magasins;
  } catch { /* mémoire indisponible */ }
  const motif = marque.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');
  const rM = Math.round(Math.min(rayonKm, 40) * 1000);

  const viaOverpass = (async () => {
    if (overpassInjoignable()) return [];
    const q = `[out:json][timeout:25];(`
      + `nwr["brand"~"${motif}",i](around:${rM},${lat},${lng});`
      + `nwr["shop"]["name"~"${motif}",i](around:${rM},${lat},${lng});`
      + `);out center 200;`;
    const els = await Promise.any(OVERPASS_ENDPOINTS.map(async (url) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: ctrl.signal });
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()).elements || [];
      } finally { clearTimeout(t); }
    }));
    return els.map(e => ({
      nom: e.tags?.name || marque,
      adresse: [e.tags?.['addr:housenumber'], e.tags?.['addr:street'], e.tags?.['addr:city']].filter(Boolean).join(' '),
      lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon,
    })).filter(m => m.lat && m.lng);
  })().catch(() => []);

  const viaNominatim = (async () => {
    const dLat = Math.min(rayonKm, 40) / 111, dLng = Math.min(rayonKm, 40) / (111 * Math.cos(lat * Math.PI / 180));
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(marque)}`
      + `&viewbox=${lng - dLng},${lat + dLat},${lng + dLng},${lat - dLat}&bounded=1&limit=50&addressdetails=1`;
    const r = await nominatimFetch(url, { headers: { 'Accept-Language': 'fr' } });
    if (!r.ok) return [];
    const nb = new RegExp(motif, 'i');
    return (await r.json())
      .filter(x => nb.test(x.name || x.display_name || ''))
      .map(x => ({
        nom: x.name || marque,
        adresse: [x.address?.house_number, x.address?.road, x.address?.city || x.address?.town || x.address?.village].filter(Boolean).join(' '),
        lat: parseFloat(x.lat), lng: parseFloat(x.lon),
      }));
  })().catch(() => []);

  const viaPhoton = (async () => {
    const dLat = Math.min(rayonKm, 40) / 111, dLng = Math.min(rayonKm, 40) / (111 * Math.cos(lat * Math.PI / 180));
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(marque)}&limit=50`
      + `&bbox=${lng - dLng},${lat - dLat},${lng + dLng},${lat + dLat}&lat=${lat}&lon=${lng}`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) return [];
      const nb = new RegExp(motif, 'i');
      return ((await r.json()).features || [])
        .filter(f => nb.test(f.properties?.name || '') && ['shop', 'amenity'].includes(f.properties?.osm_key))
        .map(f => ({
          nom: f.properties.name,
          adresse: [f.properties.housenumber, f.properties.street, f.properties.city].filter(Boolean).join(' '),
          lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0],
        }));
    } finally { clearTimeout(t); }
  })().catch(() => []);

  // Répertoire officiel des établissements (SIRENE) : ne dépend pas d'OpenStreetMap, dont les
  // serveurs bloquent parfois une connexion entière après trop de requêtes.
  const viaSirene = magasinsSirene(marque, lat, lng, Math.min(rayonKm, 40)).catch(() => null);

  const [o, n, p, s] = await Promise.all([viaOverpass, viaNominatim, viaPhoton, viaSirene]);
  const tous = [...o, ...(s || []), ...n, ...p];
  const uniques = [];
  for (const m of tous) {
    if (!uniques.some(u => calculateDistance(u.lat, u.lng, m.lat, m.lng) < 0.15)) uniques.push(m);
  }
  console.log(`[Magasins] ${marque} : ${uniques.length} (OSM ${o.length}, SIRENE ${s ? s.length : 'indisponible'}, Nominatim ${n.length}, Photon ${p.length})`);
  // On ne mémorise que si une source complète a répondu (Overpass ou SIRENE) : sinon un résultat
  // partiel restait figé 7 jours.
  if (uniques.length && (o.length || s)) {
    try { localStorage.setItem(cleMemoire, JSON.stringify({ t: Date.now(), magasins: uniques })); } catch { /* plein ou bloqué */ }
  }
  return uniques;
}

/** Codes INSEE des communes dont le centre est dans le rayon (geo.api.gouv.fr), mémorisés par session. */
const _cacheCommunesRayon = new Map();
async function communesDansRayon(lat, lng, rayonKm) {
  const cle = `${lat.toFixed(2)}|${lng.toFixed(2)}|${Math.round(rayonKm)}`;
  if (_cacheCommunesRayon.has(cle)) return _cacheCommunesRayon.get(cle);
  const tache = (async () => {
    // Départements touchés : le centre et 8 points sur le cercle.
    const pts = [[lat, lng]];
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      pts.push([lat + (rayonKm / 111) * Math.cos(a), lng + (rayonKm / (111 * Math.cos(lat * Math.PI / 180))) * Math.sin(a)]);
    }
    const deps = new Set();
    await Promise.all(pts.map(async ([la, ln]) => {
      try {
        const r = await fetch(`https://geo.api.gouv.fr/communes?lat=${la}&lon=${ln}&fields=codeDepartement`);
        if (r.ok) (await r.json()).forEach(c => c.codeDepartement && deps.add(c.codeDepartement));
      } catch { /* hors France ou réseau */ }
    }));
    const codes = [];
    await Promise.all([...deps].map(async (d) => {
      const r = await fetch(`https://geo.api.gouv.fr/departements/${d}/communes?fields=code,centre`);
      if (!r.ok) return;
      for (const c of await r.json()) {
        const [cl, ca] = c.centre?.coordinates || [];
        if (ca && calculateDistance(lat, lng, ca, cl) <= rayonKm + 2) codes.push(c.code);
      }
    }));
    return codes;
  })();
  _cacheCommunesRayon.set(cle, tache);
  tache.catch(() => _cacheCommunesRayon.delete(cle));
  return tache;
}

/** File d'attente SIRENE : 6 requêtes/s au plus (limite publique : 7/s). Réessaie une fois sur 429. */
let _sireneProchain = 0;
async function sireneFetch(url, ms = 12000) {
  for (let essai = 0; essai < 2; essai++) {
    const attente = Math.max(0, _sireneProchain - Date.now());
    _sireneProchain = Math.max(Date.now(), _sireneProchain) + 170;
    if (attente) await new Promise(r => setTimeout(r, attente));
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (r.status === 429) { await new Promise(res => setTimeout(res, 1200)); continue; }
      return r;
    } finally { clearTimeout(t); }
  }
  throw new Error('SIRENE 429');
}

/**
 * Magasins d'une enseigne d'après le répertoire SIRENE (recherche-entreprises.api.gouv.fr),
 * établissements actifs et géolocalisés des communes du rayon. On ne garde que ceux dont
 * l'enseigne, le nom ou le sigle contient la marque en mot entier (« La Halle » ne doit pas
 * ramener « Mathilde Halle »). Renvoie null si le service ne répond pas.
 */
async function magasinsSirene(marque, lat, lng, rayonKm) {
  const codes = await communesDansRayon(lat, lng, rayonKm);
  if (!codes.length) return [];
  // Sans accents des deux côtés : « Gémo » est enregistré « GEMO ».
  const sansAccent = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const terme = sansAccent(marque);
  const echap = terme.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s\\-]*');
  const reBrut = new RegExp(`(^|[^a-z0-9])${echap}([^a-z0-9]|$)`, 'i');
  const re = { test: (x) => reBrut.test(sansAccent(x)) };
  // Lots de 10 communes : l'API plafonne les établissements renvoyés par entreprise, et des
  // lots de 40 faisaient perdre des magasins (Kiabi Augny manquait).
  const lots = [];
  for (let i = 0; i < codes.length; i += 10) lots.push(codes.slice(i, i + 10));
  const res = [];
  let repondu = false;
  for (const lot of lots) {   // l'API accepte ~7 requêtes/s : lots en série
    for (let page = 1; page <= 3; page++) {
      const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(terme)}`
        + `&code_commune=${lot.join(',')}&etat_administratif=A&per_page=25&page=${page}`;
      let d;
      try {
        const r = await sireneFetch(url);
        if (!r.ok) break;
        d = await r.json();
        repondu = true;
      } catch { break; }
      for (const ent of (d.results || [])) {
        const nomEnt = `${ent.nom_complet || ''} ${ent.sigle || ''}`;
        for (const e of (ent.matching_etablissements || [])) {
          if (e.etat_administratif !== 'A' || !e.latitude || !e.longitude) continue;
          const enseignes = (e.liste_enseignes || []).join(' ');
          // Marque dans l'enseigne : magasin. Marque seulement dans le nom de l'entreprise : on exige
          // un commerce de détail (NAF 47), sinon « Action » ramenait les CCAS des mairies.
          const commerce = /^47/.test(e.activite_principale || ent.activite_principale || '');
          if (!re.test(enseignes) && !(re.test(nomEnt) && commerce)) continue;
          const la = parseFloat(e.latitude), ln = parseFloat(e.longitude);
          if (calculateDistance(lat, lng, la, ln) > rayonKm) continue;
          const adr = (e.adresse || '').toLowerCase().replace(/(^|\s)\S/g, m => m.toUpperCase());
          res.push({ nom: marque.replace(/(^|\s)\S/g, m => m.toUpperCase()), adresse: adr, lat: la, lng: ln });
        }
      }
      if ((d.total_pages || 1) <= page) break;
    }
  }
  return repondu ? res : null;
}
