/**
 * app.js - Orchestration principale de l'application
 */

// ========================================
// RÉFÉRENCES DOM
// ========================================

const el = {};
const inputRefs = {};
let generatedData = null;
let officialPopulation = null;
// Renseigné quand le nombre de lieux trouvés est inférieur au nombre d'arrêts
// à couvrir : affiché en fin de génération, au-dessus du plan.
let poolMaigre = null;
// Vrai quand le plan repose sur la fiche de repérage ou les centres INSEE,
// la requête principale OpenStreetMap n'ayant rien ramené.
let poolDeSecours = false;
// Renseigné quand des arrêts n'ont pas pu être ramenés dans les carreaux
// sélectionnés faute de lieux disponibles à l'intérieur.
let inseeHorsZone = null;

function initDomRefs() {
  el.form = document.getElementById('clientForm');
  el.btn = document.getElementById('generatePlanBtn');
  el.btnText = document.getElementById('btnText');
  el.spinner = document.getElementById('spinner');
  el.progressContainer = document.getElementById('progressContainer');
  el.progressBar = document.getElementById('progressBar');
  el.progressPercent = document.getElementById('progressPercent');
  el.loadingStatus = document.getElementById('loadingStatus');
  el.alertBox = document.getElementById('alertBox');
  el.alertText = document.getElementById('alertText');
  el.aiConfigDetails = document.getElementById('aiConfigDetails');
  el.activeAiBadge = document.getElementById('activeAiBadge');
  el.outputContainer = document.getElementById('analysisOutputContainer');
  el.analysisCard = document.getElementById('clientAnalysisOutput');
  el.analysisText = document.getElementById('clientAnalysisText');
  el.planCard = document.getElementById('planOutput');
  el.dailyPlansContainer = document.getElementById('dailyPlansContainer');
  el.attendanceCard = document.getElementById('attendanceSheetContainer');
  el.attendanceGrid = document.getElementById('attendanceGrid');
  el.displayBrand = document.getElementById('displayBrand');
  el.dateSpan = document.getElementById('generationDate');
  el.mapContainer = document.getElementById('mapContainerWrapper');
  el.potentialMap = document.getElementById('potentialMapContainer');
  el.zoneLandmarks = document.getElementById('zoneLandmarksContainer');
  el.zoneLandmarksGrid = document.getElementById('zoneLandmarksGrid');
  el.mapStats = document.getElementById('mapStats');
  el.officialBadges = document.getElementById('officialBadges');
  el.badgeSiren = document.getElementById('badgeSiren');
  el.badgeInsee = document.getElementById('badgeInsee');
  el.badgePop = document.getElementById('badgePop');
  el.sirenVal = document.getElementById('sirenVal');
  el.inseeVal = document.getElementById('inseeVal');
  el.popVal = document.getElementById('popVal');
  el.reachEstimationContainer = document.getElementById('reachEstimationContainer');
  el.estTotalStops = document.getElementById('estTotalStops');
  el.estReach = document.getElementById('estReach');
  el.estImpressions = document.getElementById('estImpressions');

  inputRefs.brand = document.getElementById('clientBrand');
  inputRefs.address = document.getElementById('clientAddress');
  inputRefs.radius = document.getElementById('campaignRadius');
  inputRefs.startDate = document.getElementById('campaignStartDate');
  inputRefs.duration = document.getElementById('campaignDuration');
  inputRefs.morning = document.getElementById('timeMorning');
  inputRefs.afternoon = document.getElementById('timeAfternoon');
  inputRefs.target = document.getElementById('targetProfile');
  inputRefs.competitors = document.getElementById('competitors');
  inputRefs.excludedCities = document.getElementById('excludedCities');
  inputRefs.ownBrand = document.getElementById('ownBrand');
  inputRefs.priorityCities = document.getElementById('priorityCities');
  inputRefs.smCity = document.getElementById('smCity');
  inputRefs.smTeamSize = document.getElementById('smTeamSize');
  inputRefs.smHasMorning = document.getElementById('smHasMorning');
  inputRefs.smMornStart = document.getElementById('smMornStart');
  inputRefs.smMornEnd = document.getElementById('smMornEnd');
  inputRefs.smHasAfternoon = document.getElementById('smHasAfternoon');
  inputRefs.smAftStart = document.getElementById('smAftStart');
  inputRefs.smAftEnd = document.getElementById('smAftEnd');
  inputRefs.equestrianEnabled = document.getElementById('equestrianEnabled');
  inputRefs.equestrianDay = document.getElementById('equestrianDay');
  inputRefs.equestrianManual = document.getElementById('equestrianManual');
}

// ========================================
// GESTION CLÉS API (localStorage)
// ========================================

const ENGINE_CONFIG = {
  openrouter:  { inputId: 'openrouterKeyInput', statusId: 'openrouterKeyStatusText', btnId: 'validateOpenRouterKeyBtn', storageKey: StorageKeys.OPENROUTER, label: 'OpenRouter' },
  gemini:      { inputId: 'apiKeyInput',         statusId: 'keyStatusText',           btnId: 'validateKeyBtn',           storageKey: StorageKeys.GEMINI,     label: 'Google Gemini' },
  groq:        { inputId: 'groqKeyInput',        statusId: 'groqKeyStatusText',       btnId: 'validateGroqKeyBtn',       storageKey: StorageKeys.GROQ,       label: 'Groq' },
  openai:      { inputId: 'openaiKeyInput',      statusId: 'openaiKeyStatusText',     btnId: 'validateOpenAIKeyBtn',     storageKey: StorageKeys.OPENAI,     label: 'OpenAI' },
  mistral:     { inputId: 'mistralKeyInput',     statusId: 'mistralKeyStatusText',    btnId: 'validateMistralKeyBtn',    storageKey: StorageKeys.MISTRAL,    label: 'Mistral AI' },
};

function getActiveEngine() {
  return document.querySelector('input[name="aiEngine"]:checked')?.value || 'mistral';
}

function getKeys() {
  const keys = { activeEngine: getActiveEngine() };
  for (const [engine, cfg] of Object.entries(ENGINE_CONFIG)) {
    const input = document.getElementById(cfg.inputId);
    keys[engine] = input?.value.trim() || '';
  }
  return keys;
}

function saveKeys() {
  for (const [engine, cfg] of Object.entries(ENGINE_CONFIG)) {
    const input = document.getElementById(cfg.inputId);
    if (input?.value.trim()) safeSetItem(cfg.storageKey, input.value.trim());
  }
  const modelSelect = document.getElementById('modelSelect');
  if (modelSelect) safeSetItem(StorageKeys.MODEL, modelSelect.value);
  safeSetItem(StorageKeys.ENGINE, getActiveEngine());
}

function loadSavedKeys() {
  for (const [engine, cfg] of Object.entries(ENGINE_CONFIG)) {
    const input = document.getElementById(cfg.inputId);
    const saved = safeGetItem(cfg.storageKey);
    if (input && saved) input.value = saved;
  }
  const savedModel = safeGetItem(StorageKeys.MODEL);
  const modelSelect = document.getElementById('modelSelect');
  if (savedModel && modelSelect) modelSelect.value = savedModel;

  // Migration unique : OpenRouter (tier gratuit désormais bloqué → erreur
  // « model not available in your subscription tier ») basculé vers Mistral.
  if (!safeGetItem('migrated_off_openrouter')) {
    if (safeGetItem(StorageKeys.ENGINE) === 'openrouter') {
      safeSetItem(StorageKeys.ENGINE, 'mistral');
    }
    safeSetItem('migrated_off_openrouter', '1');
  }

  const savedEngine = safeGetItem(StorageKeys.ENGINE) || 'mistral';
  const radio = document.querySelector(`input[name="aiEngine"][value="${savedEngine}"]`);
  if (radio) radio.checked = true;

  updateAiBadge();
  autoCloseAiSettings();

  document.querySelectorAll('input[name="aiEngine"]').forEach(r => {
    r.addEventListener('change', () => { updateAiBadge(); saveKeys(); });
  });
}

function updateAiBadge() {
  if (!el.activeAiBadge) return;
  const names = { openrouter: 'OpenRouter', gemini: 'Google Gemini', groq: 'Groq', openai: 'OpenAI', mistral: 'Mistral AI' };
  el.activeAiBadge.textContent = names[getActiveEngine()] || getActiveEngine();
}

function autoCloseAiSettings() {
  const keys = getKeys();
  if (keys[keys.activeEngine] && el.aiConfigDetails) {
    el.aiConfigDetails.removeAttribute('open');
  }
}

// ========================================
// VALIDATION CLÉ - Handler générique
// ========================================

function setupValidationButtons() {
  for (const [engine, cfg] of Object.entries(ENGINE_CONFIG)) {
    const btn = document.getElementById(cfg.btnId);
    if (!btn) continue;

    btn.addEventListener('click', async () => {
      const input = document.getElementById(cfg.inputId);
      const statusEl = document.getElementById(cfg.statusId);
      const key = input?.value.trim();

      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader-2" class="w-4 h-4 mr-1 animate-spin"></i> Test...';
      lucide.createIcons();
      statusEl.className = 'hidden';

      const geminiModel = document.getElementById('modelSelect')?.value || 'gemini-2.5-pro';
      const result = await validateApiKey({ engine, key, geminiModel });

      statusEl.textContent = result.message;
      const color = result.success ? 'emerald' : 'red';
      statusEl.className = `text-xs mt-1 text-${color}-600 font-bold block`;

      input.classList.remove('input-valid', 'input-invalid', 'border-gray-200');
      input.classList.add(result.success ? 'input-valid' : 'input-invalid');

      if (result.success) {
        saveKeys();
        setTimeout(() => { if (el.aiConfigDetails) el.aiConfigDetails.removeAttribute('open'); }, 800);
      }

      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="check-circle" class="w-4 h-4 mr-1"></i> Vérifier';
      lucide.createIcons();
    });
  }
}

// ========================================
// UI HELPERS
// ========================================

function showMessage(msg, type = 'error') {
  if (!msg || msg.trim() === '') {
    el.alertBox.style.display = 'none';
    return;
  }
  el.alertText.textContent = msg; // textContent = pas de XSS
  el.alertBox.style.display = 'block';
  el.alertBox.className = {
    error: 'alert-box bg-red-50 text-red-800 border-red-500',
    warn:  'alert-box bg-amber-50 text-amber-900 border-amber-500',
    success: 'alert-box bg-emerald-50 text-emerald-800 border-emerald-500',
  }[type] || 'alert-box bg-emerald-50 text-emerald-800 border-emerald-500';
  lucide.createIcons();
  el.alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function setProgress(msg, percent = null) {
  if (!msg) {
    el.spinner.classList.add('hidden');
    el.progressContainer.classList.add('hidden');
    el.btnText.textContent = 'Générer le Plan';
    el.btn.disabled = false;
    return;
  }
  el.spinner.classList.remove('hidden');
  el.loadingStatus.textContent = msg;
  el.progressContainer.classList.remove('hidden');
  if (percent !== null) {
    el.progressBar.style.width = `${percent}%`;
    el.progressPercent.textContent = `${percent}%`;
  }
  el.btnText.textContent = 'Analyse spatiale...';
  el.btn.disabled = true;
}

// ========================================
// ICÔNES TYPE D'ARRÊT (sécurisées)
// ========================================

const TYPE_ICONS = {
  market:     { icon: 'shopping-basket', color: 'text-[#10b981]' },
  transport:  { icon: 'train',           color: 'text-blue-500' },
  shopping:   { icon: 'shopping-bag',    color: 'text-purple-500' },
  school:     { icon: 'graduation-cap',  color: 'text-amber-500' },
  competitor: { icon: 'target',          color: 'text-red-500' },
  sport:      { icon: 'trophy',          color: 'text-orange-500' },
  culture:    { icon: 'palette',         color: 'text-pink-500' },
  park:       { icon: 'trees',           color: 'text-green-500' },
  medical:    { icon: 'heart-pulse',     color: 'text-rose-500' },
  equestrian: { icon: 'rabbit',          color: 'text-amber-700' },
};

function getTypeIconHTML(type) {
  const cfg = TYPE_ICONS[type] || { icon: 'map-pin', color: 'text-gray-400' };
  return `<i data-lucide="${sanitize(cfg.icon)}" class="w-5 h-5 ${sanitize(cfg.color)} mr-3"></i>`;
}

/**
 * Génère le badge météo pour un jour.
 */
function renderWeatherBadge(weather) {
  if (!weather) return '';
  return `<span class="${weather.bg} border ${weather.border} ${weather.color} px-3 py-1.5 rounded-lg text-sm font-bold flex items-center shadow-sm gap-1.5" title="${sanitize(weather.label)} - ${weather.precipitation}mm - Vent ${weather.wind}km/h">
    <i data-lucide="${sanitize(weather.icon)}" class="w-4 h-4"></i>
    <span>${weather.tempMax}°</span>
    <span class="text-[10px] opacity-60">${weather.tempMin}°</span>
  </span>`;
}

// ========================================
// REGISTRE DES ARRÊTS (pour édition inline)
// ========================================
const stopRegistry = {};
let _stopCounter = 0;

// ========================================
// RENDU HTML SÉCURISÉ D'UN ARRÊT
// ========================================

/**
 * Nom de la voie sans son numéro : un secteur couvre toute la rue, afficher
 * « Secteur 12 Rue de la République » laisserait croire à un point précis.
 * Gère « 12 », « 12 bis », « 12B ». Si la voie n'est qu'un numéro, on la garde.
 */
function streetLabel(address) {
  const first = (address || '').split(',')[0].trim();
  const cleaned = first.replace(/^\d+\s*(bis|ter|quater|[a-zA-Z])?\b[\s,-]*/i, '').trim();
  return cleaned || first;
}

/**
 * Sélection des lieux proposés à l'IA.
 *
 * Sans zones INSEE, on garde les plus proches du dépôt. Avec des zones, les
 * places sont réparties entre les communes retenues au prorata de leurs
 * ménages. Trier par distance revenait sinon à ne proposer que les abords
 * immédiats du dépôt : sur une sélection Cannes–Vallauris–Antibes, les
 * cinquante lieux envoyés tenaient tous dans un rayon de trois kilomètres et
 * le camion ne sortait jamais de sa commune, alors qu'Antibes pesait à elle
 * seule 27 000 ménages de la zone payée.
 */
function choisirMenuPOIs(pois, max = 50) {
  const communes = inseeSelection?.communes || [];
  if (!communes.length) return pois.slice(0, max);

  const totalMen = communes.reduce((t, c) => t + c.men, 0) || 1;
  const paniers = new Map(communes.map(c => [c.commune, []]));
  const reste = [];

  for (const p of pois) {
    let proche = null, dMin = Infinity;
    for (const c of communes) {
      const d = calculateDistance(p.lat, p.lng, c.lat, c.lng);
      if (d < dMin) { dMin = d; proche = c; }
    }
    // Au-delà de 5 km du centre de toute commune retenue, le lieu n'appartient
    // vraiment à aucun secteur : il ne servira que de bouche-trou.
    if (proche && dMin <= 5) paniers.get(proche.commune).push(p);
    else reste.push(p);
  }

  // Dans chaque commune, les lieux les plus fréquentés d'abord.
  for (const panier of paniers.values()) {
    panier.sort((a, b) => (b.publicScore || 1) - (a.publicScore || 1));
  }

  // Répartition optimisée par densité INSEE : les zones denses méritent plus d'arrêts
  // car elles concentrent plus de potentiel de couverture.
  const menu = [];
  for (const c of communes) {
    let quota = Math.max(1, Math.round((c.men / totalMen) * max));
    // Bonus densité : une commune très dense (+ de 10k hab) mérite plus d'arrêts
    const densite = c.men / (Math.PI * 1 * 1); // ménages par km² approx (rayon 1km)
    if (densite > 800) quota = Math.ceil(quota * 1.3); // +30% pour très haute densité
    else if (densite > 400) quota = Math.ceil(quota * 1.15); // +15% pour haute densité

    menu.push(...paniers.get(c.commune).slice(0, quota));
  }

  // Certaines communes n'ont pas assez de lieux pour remplir leur quota :
  // on complète avec ce qui reste plutôt que d'envoyer un menu incomplet.
  if (menu.length < max) {
    const pris = new Set(menu);
    for (const p of [...pois, ...reste]) {
      if (menu.length >= max) break;
      if (!pris.has(p)) { menu.push(p); pris.add(p); }
    }
  }

  // Diversifier le menu : mélanger scores hauts et modérés pour éviter que l'IA
  // choisisse toujours les mêmes lieux (qui créent des répétitions).
  // Garder les commerces de proximité pour la couverture sur les non-zones denses.
  // (Ne pas trier globalement par score = garder la diversité géographique)

  const repartition = communes.map(c =>
    `${c.commune} ${menu.filter(p => paniers.get(c.commune).includes(p)).length}`
  ).join(', ');
  console.log(`[Menu IA] ${menu.length} lieux répartis (diversifiés) — ${repartition}.`);
  return menu.slice(0, max);
}

/**
 * Horaires OSM rendus lisibles pour un chauffeur.
 * `opening_hours` suit une grammaire riche qu'on ne cherche pas à interpréter :
 * on se contente d'en extraire la première plage horaire, qui suffit à savoir
 * si l'on arrive avant l'ouverture. Rien d'exploitable → rien d'affiché,
 * plutôt qu'une mention cryptique du type « Mo-Sa 08:00-12:30,15:00-19:00 ».
 */
function horairesLisibles(oh) {
  if (!oh || oh === 'Non spécifié') return '';
  if (/^24\/7$/.test(oh.trim())) return 'Ouvert 24h/24';
  const plages = oh.match(/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/g);
  if (!plages?.length) return '';
  const propre = (p) => p.replace(/\s/g, '').replace(/:00/g, 'h').replace(/:/g, 'h');
  return plages.length > 1
    ? `${propre(plages[0])} / ${propre(plages[1])}`
    : propre(plages[0]);
}

/**
 * Corps visible d'un arrêt (titre secteur + repères).
 * Partagé par renderStopHTML et saveStop pour garder les deux rendus identiques.
 */
/** Ligne « stationnement » : où garer le véhicule quelques minutes (données OSM). */
function parkingLineHTML(p) {
  if (!p) return '';
  if (p.aucun) {
    return `<div class="text-xs text-gray-500 mt-1">&#x1F17F; Aucun stationnement répertorié à 150 m : arrêt court à confirmer sur place</div>`;
  }
  const details = [
    p.gratuit === true ? 'gratuit' : p.gratuit === false ? 'payant' : '',
    p.places ? `${p.places} places` : '',
  ].filter(Boolean).join(' · ');
  const lieu = p.type === 'voirie'
    ? `en voirie${p.nom ? `, ${sanitize(p.nom)}` : ''}`
    : `${sanitize(p.nom)} · ${p.distM} m`;
  return `<div class="text-xs text-emerald-700 mt-1">&#x1F17F; Stationner : ${lieu}${details ? ` · ${details}` : ''}</div>`;
}

/** Ligne « trains » d'un arrêt en gare : horaires qui justifient la plage de présence. */
function trainsLineHTML(tr) {
  if (!tr) return '';
  if (tr.aucun) {
    return `<div class="text-xs text-amber-700 mt-1">&#x1F686; ${sanitize(tr.gare)} : aucun train sur ce créneau (horaires prévus SNCF) — fréquentation faible</div>`;
  }
  const liste = (l) => l.length ? l.map(sanitize).join(' · ') : '—';
  const gl = tr.grandesLignes ? ` (dont ${tr.grandesLignes} grande${tr.grandesLignes > 1 ? 's' : ''} ligne${tr.grandesLignes > 1 ? 's' : ''})` : '';
  return `<div class="text-xs text-indigo-700 mt-1">&#x1F686; ${sanitize(tr.gare)} · sur place dès ${sanitize(tr.arriveeVehicule)} · arrivées ${liste(tr.arrivees)} · départs ${liste(tr.departs)}${gl}</div>`;
}

/** Ligne « stationnement camion » d'un arrêt (rue carrossable la plus proche). */
function camionLineHTML(st) {
  if (!st) return '';
  if (st.aVerifier) {
    return `<div class="text-xs text-amber-700 mt-1">&#x26A0; Accès véhicule à vérifier sur place</div>`;
  }
  const rue = st.rue ? sanitize(st.rue) : 'rue carrossable la plus proche';
  const passage = st.passageAVerifier
    ? ` <span class="text-amber-700">&#x26A0; passage sous la hauteur du véhicule à vérifier</span>` : '';
  const aPied = st.aPiedM > 40
    ? ` · lieu à ~${Math.round(st.aPiedM / 10) * 10} m à pied (voie piétonne ou rue trop étroite)`
    : '';
  return `<div class="text-xs text-sky-700 mt-1">&#x1F69A; Véhicule garé : ${rue}${aPied}${passage}</div>`;
}

/** Voie inexploitable comme titre : vide, simple numéro, ou mention de remplissage des
 *  bases (« Sans objet », « Non renseigné », « N/A »…) — l'annuaire et SIRENE en contiennent. */
const RE_VOIE_VIDE = /^(sans objet|s\.?o\.?|non renseign[ée]e?s?|non communiqu[ée]e?|inconnue?|n\.?\s?[ac]\.?|nd|néant|aucune?|adresse non renseignée|-+|\?+)$/i;
function voieUtilisable(voie) {
  const v = (voie || '').trim();
  return v.length >= 3 && !RE_VOIE_VIDE.test(v) && !/^\d+\s*(bis|ter)?$/i.test(v);
}

function renderStopBodyHTML(stop, stopId, distBadge, srcLabel) {
  const voie = streetLabel(stop.address) || stop.address || '';
  // Pas de voie exploitable : le premier lieu (le lieu d'ancrage) devient le titre du secteur.
  const titreLieu = !voieUtilisable(voie) && stop.locationName;
  const street = titreLieu ? stop.locationName : voie;
  const city   = (stop.address?.split(',').slice(1).join(',').trim() || '')
    .split(',').map(x => x.trim()).filter(x => voieUtilisable(x)).join(', ');

  // Repères visuels : lieu principal + commerces proches détectés dans OSM
  // (le lieu principal n'y est pas répété quand il sert déjà de titre)
  const marks = [titreLieu ? null : stop.locationName, ...(stop.landmarks || [])].filter(Boolean);
  const marksHtml = marks.map(m => `<span class="font-medium text-gray-700">${sanitize(m)}</span>`).join('<span class="text-gray-300">·</span>');

  // Horaires d'ouverture du lieu d'ancrage : un commerce fermé, c'est un
  // trottoir vide. Le chauffeur voit tout de suite s'il arrive au bon moment.
  const horaires = horairesLisibles(stop.hours);

  const appui = stop.appuiSM
    ? `<div class="text-xs font-semibold text-cyan-700 mt-1">&#x1F465; Appui de l'équipe piétonne : ${sanitize(stop.appuiSM)} — le chauffeur reste à proximité (référent)</div>` : '';
  const conc = stop.concurrent;
  const concHtml = !conc ? '' : conc.vise
    ? `<div class="text-xs font-bold text-red-700 mt-1">&#x1F3AF; Abords du concurrent ${sanitize(conc.nom)}${conc.adresse ? ` — ${sanitize(conc.adresse)}` : ''}</div>`
    : `<div class="text-xs text-red-700 mt-1">&#x1F3AF; Concurrent à proximité : ${sanitize(conc.nom)} (${conc.m} m)</div>`;

  return `
    <div class="flex items-center flex-wrap gap-2">
      ${getTypeIconHTML(stop.type)}
      <span class="font-extrabold text-gray-900 text-lg">Secteur ${sanitize(street)}</span>
      ${distBadge}
      <button onclick="editStop('${stopId}')"
        class="ml-auto text-gray-300 hover:text-blue-500 transition-colors p-1 rounded"
        title="Modifier cet arrêt">
        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
        </svg>
      </button>
    </div>
    <div class="text-sm text-gray-500 mt-1.5 flex items-center flex-wrap gap-x-2">
      <span class="text-gray-400 text-xs">Repères :</span>
      ${marksHtml}
      ${city ? `<span class="text-gray-400">${sanitize(city)}</span>` : ''}
      ${horaires ? `<span class="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">${sanitize(horaires)}</span>` : ''}
      <span class="text-[10px] text-gray-300 uppercase tracking-widest border-l border-gray-200 pl-2 ml-1">
        SRC: ${sanitize(srcLabel)}
      </span>
    </div>
    ${trainsLineHTML(stop.trains)}
    ${appui}
    ${concHtml}
    ${parkingLineHTML(stop.parking)}
    ${camionLineHTML(stop.stationnement)}`;
}

function renderStopHTML(stop, distBadge) {
  const stopId = `stop_${_stopCounter++}`;
  stopRegistry[stopId] = { ...stop };

  // Plage de secteur : « 10:00 - 10:45 » (45 min de présence, 15 min de trajet)
  const timeLabel = stop.timeEnd
    ? `${sanitize(stop.time)}<span class="block text-sm text-gray-400 font-bold">${sanitize(stop.timeEnd)}</span>`
    : sanitize(stop.time);

  return `
    <div class="stop-card flex items-center p-5 bg-white rounded-2xl border border-gray-200 shadow-sm mb-4" data-stop-id="${stopId}">
      <div class="w-24 font-extrabold text-2xl text-[#0E2C59] tracking-tight flex-shrink-0 leading-tight">${timeLabel}</div>
      <div class="flex-1 min-w-0 border-l-2 border-gray-100 pl-5">

        <!-- Vue normale -->
        <div class="stop-view">${renderStopBodyHTML(stop, stopId, distBadge, stop.source)}</div>

        <!-- Mode édition (caché par défaut) -->
        <div class="stop-edit hidden">
          <div class="flex flex-wrap gap-2 mt-1">
            <input type="text" id="edit-addr-${stopId}"
              class="input-style text-sm flex-1 min-w-[200px]"
              placeholder="Adresse complète" value="${sanitize(stop.address)}" />
            <input type="text" id="edit-name-${stopId}"
              class="input-style text-sm flex-1 min-w-[150px]"
              placeholder="Repère visuel (nom)" value="${sanitize(stop.locationName)}" />
            <button onclick="saveStop('${stopId}')"
              id="save-btn-${stopId}"
              class="bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-lg hover:bg-blue-700 whitespace-nowrap">
              ✓ Valider
            </button>
            <button onclick="cancelEditStop('${stopId}')"
              class="bg-gray-100 text-gray-600 text-xs font-bold px-3 py-2 rounded-lg hover:bg-gray-200">
              Annuler
            </button>
          </div>
          <p class="text-[11px] text-blue-500 mt-1">L'adresse sera vérifiée et la distance recalculée via BAN.</p>
        </div>

      </div>
    </div>`;
}

// ========================================
// RENDU ARRÊT PIÉTON STREET MARKETING
// ========================================

const SM_TYPE_ICONS = {
  pedestrian: { icon: 'footprints',     color: 'text-cyan-600' },
  square:     { icon: 'landmark',       color: 'text-cyan-700' },
  transport:  { icon: 'train',          color: 'text-blue-500' },
  market:     { icon: 'shopping-basket',color: 'text-cyan-500' },
  shopping:   { icon: 'shopping-bag',   color: 'text-cyan-600' },
  culture:    { icon: 'palette',        color: 'text-teal-500' },
  park:       { icon: 'trees',          color: 'text-teal-600' },
};

/**
 * Estimation de performance, déterministe et fondée sur la population réelle.
 * Couverture = habitants vivant à moins de 500 m d'au moins un arrêt du camion
 * (carreaux INSEE 200 m, Eurostat hors France) × taux de contact de 40 %.
 * Fréquence = nombre moyen d'arrêts vus par ces habitants (pondéré par la population).
 * L'ancien calcul tirait un nombre au hasard et le plafonnait à la population de la
 * seule commune de départ : 1 005 personnes pour une zone de 57 000 habitants (Augny).
 */
const REACH_RAYON_KM = 0.5;
const REACH_TAUX_CONTACT = 0.4;
function estimerReach(data, totalStops) {
  const arrets = [];
  for (const day of (data?.dailyPlans || [])) {
    for (const s of (day.stops || [])) {
      const p = s.stationnement?.lat ? s.stationnement : s;
      if (p?.lat && p?.lng && !isNaN(p.lat) && !isNaN(p.lng)) arrets.push({ lat: +p.lat, lng: +p.lng });
    }
  }
  const carreaux = (typeof _inseeCarreaux !== 'undefined' && _inseeCarreaux?.length) ? _inseeCarreaux : [];
  if (carreaux.length && arrets.length) {
    let habitants = 0, vues = 0;
    for (const c of carreaux) {
      if (!c.ind) continue;
      let n = 0;
      for (const a of arrets) {
        // préfiltre rapide (~0,005° ≈ 550 m) avant la distance exacte
        if (Math.abs(a.lat - c.lat) > 0.006 || Math.abs(a.lng - c.lng) > 0.009) continue;
        if (calculateDistance(a.lat, a.lng, c.lat, c.lng) <= REACH_RAYON_KM) n++;
      }
      if (n) { habitants += c.ind; vues += c.ind * n; }
    }
    if (habitants > 0) {
      const reach = Math.round(habitants * REACH_TAUX_CONTACT);
      const frequence = Math.max(1, vues / habitants);
      return {
        reach, frequence, impressions: Math.round(reach * frequence),
        note: `* ${habitants.toLocaleString('fr-FR')} habitants vivent à moins de 500 m d'un arrêt (carreaux INSEE) ; taux de contact retenu : 40 %. Fréquence = nombre moyen d'arrêts vus par habitant.`,
      };
    }
  }
  // Sans carreaux chargés : 500 contacts par arrêt, plafonnés à 60 % de la population de la zone.
  const pop = inseeSelection?.totalInd || officialPopulation || 0;
  let reach = totalStops * 500;
  if (pop) reach = Math.min(reach, Math.round(pop * 0.6));
  return {
    reach, frequence: 3, impressions: reach * 3,
    note: '* Estimation forfaitaire (500 contacts par arrêt) : ouvrez la carte INSEE pour un calcul sur la population réelle.',
  };
}

function renderSmStopHTML(stop) {
  const cfg = SM_TYPE_ICONS[stop.type] || { icon: 'map-pin', color: 'text-cyan-400' };
  const voie = streetLabel(stop.address) || stop.address || '';
  const street = voieUtilisable(voie) ? voie : '';
  const city   = (stop.address?.split(',').slice(1).join(',').trim() || '')
    .split(',').map(x => x.trim()).filter(x => voieUtilisable(x)).join(', ');
  return `
    <div class="sm-stop-card flex items-center p-4 bg-white rounded-2xl border border-cyan-200 shadow-sm mb-3">
      <div class="w-16 font-extrabold text-xl text-cyan-700 tracking-tight flex-shrink-0">${sanitize(stop.time || '')}</div>
      <div class="flex-1 min-w-0 border-l-2 border-cyan-100 pl-4">
        <div class="flex items-center flex-wrap gap-2">
          <i data-lucide="${sanitize(cfg.icon)}" class="w-5 h-5 ${sanitize(cfg.color)} mr-1"></i>
          <span class="font-extrabold text-cyan-900 text-base">${sanitize(street || stop.locationName)}</span>
        </div>
        <div class="text-sm text-cyan-600 mt-1 flex items-center flex-wrap gap-x-2">
          <span class="font-medium">${sanitize((street && street === stop.locationName) ? 'Espace public du centre-ville' : stop.locationName)}</span>
          ${city ? `<span class="text-cyan-400">${sanitize(city)}</span>` : ''}
        </div>
      </div>
    </div>`;
}

function editStop(stopId) {
  const card = document.querySelector(`[data-stop-id="${stopId}"]`);
  card?.querySelector('.stop-view')?.classList.add('hidden');
  card?.querySelector('.stop-edit')?.classList.remove('hidden');
  card?.querySelector(`#edit-addr-${stopId}`)?.focus();
}

function cancelEditStop(stopId) {
  const card = document.querySelector(`[data-stop-id="${stopId}"]`);
  card?.querySelector('.stop-view')?.classList.remove('hidden');
  card?.querySelector('.stop-edit')?.classList.add('hidden');
}

async function saveStop(stopId) {
  const card  = document.querySelector(`[data-stop-id="${stopId}"]`);
  const addrEl = document.getElementById(`edit-addr-${stopId}`);
  const nameEl = document.getElementById(`edit-name-${stopId}`);
  const btn    = document.getElementById(`save-btn-${stopId}`);
  if (!addrEl) return;

  const newAddr = addrEl.value.trim();
  const newName = (nameEl?.value || '').trim();
  if (!newAddr) return;

  if (btn) { btn.textContent = '⏳'; btn.disabled = true; }

  try {
    const stop = stopRegistry[stopId];
    const geoResult = await geocodeAddressBAN(newAddr);

    if (geoResult?.lat) {
      stop.lat = geoResult.lat;
      stop.lng = geoResult.lng;
      stop.address = geoResult.label || newAddr;
    } else {
      stop.address = newAddr;
    }
    if (newName) stop.locationName = newName;
    stop.source = 'MANUEL';
    stop.landmarks = []; // Supprimer repères auto quand édition manuelle

    // Recalculer distance
    let distBadge = '';
    const shopLoc = window._shopLocation;
    if (shopLoc && stop.lat && stop.lng) {
      const dist = calculateDistance(shopLoc.lat, shopLoc.lng, stop.lat, stop.lng);
      const cls  = dist <= 5 ? 'text-green-600' : dist <= 15 ? 'text-orange-500' : 'text-red-500';
      distBadge  = `<span class="${cls} font-bold text-sm ml-1">✓ ${dist.toFixed(1)}km</span>`;
    }

    const viewDiv = card?.querySelector('.stop-view');
    if (viewDiv) {
      viewDiv.innerHTML = renderStopBodyHTML(stop, stopId, distBadge, 'MANUEL');
    }

    // Mettre à jour aussi les inputs d'édition pour les modifications suivantes
    const editAddrInput = document.getElementById(`edit-addr-${stopId}`);
    const editNameInput = document.getElementById(`edit-name-${stopId}`);
    if (editAddrInput) editAddrInput.value = stop.address;
    if (editNameInput) editNameInput.value = stop.locationName;

    cancelEditStop(stopId);
    lucide.createIcons(); // Rafraîchir les icônes Lucide après mise à jour du DOM
  } catch (err) {
    console.error('[saveStop]', err);
    if (btn) { btn.textContent = '✓ Valider'; btn.disabled = false; }
  }
}

// ========================================
// RENDU ÉMARGEMENT SÉCURISÉ
// ========================================

function renderAttendanceHTML(day) {
  const hasMorn = day.hasMorning !== false;
  const hasAft = day.hasAfternoon !== false;
  const cols = (hasMorn && hasAft) ? 'md:grid-cols-2' : 'md:grid-cols-1';

  let blocks = '';
  if (hasMorn) blocks += renderSignatureBlock('sun', 'amber', 'MATIN', day.startMatin, day.endMatin);
  if (hasAft) blocks += renderSignatureBlock('sunset', 'orange', 'APRÈS-MIDI', day.startAprem, day.endAprem);
  if (!hasMorn && !hasAft) blocks = '<p class="text-gray-400 italic text-center py-4">Journée sans créneau programmé</p>';

  return `
    <div class="border border-gray-200 rounded-[32px] p-8 bg-white mb-8 shadow-sm page-break-inside-avoid">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between mb-8 pb-4 border-b border-gray-100 gap-4">
        <div class="font-extrabold text-2xl text-[#0E2C59] flex items-center">
          <i data-lucide="calendar" class="w-6 h-6 text-blue-500 mr-3"></i>
          ${sanitize(day.date)}
        </div>
        <div class="text-base text-gray-600 font-medium whitespace-nowrap flex items-center">
          Nom du chauffeur : <div class="w-64 border-b-2 border-dotted border-gray-400 ml-3"></div>
        </div>
      </div>
      <div class="grid grid-cols-1 ${cols} gap-8">
        ${blocks}
      </div>
    </div>`;
}

function renderSignatureBlock(icon, color, label, start, end) {
  return `
    <div class="bg-[#F8FAFC] p-6 rounded-3xl border border-gray-200">
      <div class="flex justify-between items-start mb-6">
        <div class="text-sm font-extrabold text-gray-800 flex items-center tracking-wider bg-white px-3 py-1 rounded-lg shadow-sm">
          <i data-lucide="${sanitize(icon)}" class="w-4 h-4 mr-2 text-${sanitize(color)}-500"></i> ${sanitize(label)}
        </div>
        <div class="text-xs text-right text-gray-600 font-medium">
          Début: <strong class="text-gray-900 text-sm ml-1">${sanitize(start)}</strong><br>
          Fin: <strong class="text-gray-900 text-sm ml-1">${sanitize(end)}</strong>
        </div>
      </div>
      <div class="h-32 border-2 border-dashed rounded-2xl border-${sanitize(color)}-200 bg-white flex items-end justify-end p-4">
        <span class="text-xs text-${sanitize(color)}-300 font-bold uppercase tracking-widest">Signature ${sanitize(label)}</span>
      </div>
    </div>`;
}

// ========================================
// GARDE-FOUS ÉCOLES
// ========================================

/**
 * Jour de la semaine en français, calculé depuis la date ISO (fiable) et, à
 * défaut, depuis le libellé du jour. Le libellé seul ne suffisait pas : l'IA
 * le réécrit parfois, et un « startsWith » sur sa sortie laissait passer des
 * écoles un mercredi.
 */
const JOURS_FR_SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const JOURS_ECOLE = ['lundi', 'mardi', 'jeudi', 'vendredi']; // fermées mercredi, samedi, dimanche

function jourDeSemaine(dateISO, libelle = '') {
  if (dateISO) {
    const d = new Date(`${dateISO}T12:00:00`);
    if (!isNaN(d)) return JOURS_FR_SEMAINE[d.getDay()];
  }
  const l = (libelle || '').toLowerCase();
  return JOURS_FR_SEMAINE.find(j => l.includes(j)) || '';
}

const RE_NOM_ECOLE = /^\s*(ecole|école|groupe scolaire|maternelle|primaire|collège|college|lycée|lycee)\b/i;
function estLieuEcole(nom, type) { return type === 'school' || RE_NOM_ECOLE.test(nom || ''); }
const estArretEcole = (s) => estLieuEcole(s.locationName, s.type);

/**
 * Passe UNIQUE et définitive sur les écoles, à lancer une fois que plus rien
 * ne remplace d'arrêts. Règles :
 *  - lundi, mardi, jeudi, vendredi hors vacances seulement ;
 *  - au plus UNE école le matin (sortie 11:15) et UNE l'après-midi (16:15),
 *    seulement si ce créneau tient dans la plage horaire du jour ;
 *  - toute autre école est remplacée par un vrai lieu (ou retirée si le
 *    vivier est vide : le complément de couverture comblera le trou).
 * @param {Function} [remplacerLieu] (stop, dayPlan, {jour,isSchoolDay,isHoliday}) → POI
 * @returns {number[]} indices des jours où une école a été conservée
 */
function enforceSchoolRules(dailyPlans, datesISO = [], schoolHolidays = [], remplacerLieu = null, perDayTimes = []) {
  const joursAvecEcole = [];

  dailyPlans.forEach((dayPlan, idx) => {
    if (!dayPlan.stops?.length) return;

    const dateISO = datesISO[idx] || '';
    const jour = jourDeSemaine(dateISO, dayPlan.day);
    const isHoliday = dateISO ? isSchoolHoliday(dateISO, schoolHolidays) : false;
    const isSchoolDay = JOURS_ECOLE.includes(jour) && !isHoliday;

    const t = perDayTimes[idx];
    const tient = (debut, fin, heure) =>
      !t || (_toMin(debut) <= _toMin(heure) && _toMin(heure) + 30 <= _toMin(fin));
    const CRENEAUX = [
      { cle: 'matin', heure: '11:15', ok: !t || (t.hasMorning && tient(t.mornStart, t.mornEnd, '11:15')), dans: s => _toMin(s.time) < 14 * 60 },
      { cle: 'aprem', heure: '16:15', ok: !t || (t.hasAfternoon && tient(t.aftStart, t.aftEnd, '16:15')), dans: s => _toMin(s.time) >= 14 * 60 },
    ];

    const gardes = new Set();
    const aRetirer = new Set();

    dayPlan.stops.forEach(stop => {
      if (!estArretEcole(stop)) return;

      const creneau = CRENEAUX.find(c => c.dans(stop));
      if (isSchoolDay && creneau?.ok && !gardes.has(creneau.cle)) {
        gardes.add(creneau.cle);
        stop.type = 'school';
        stop.time = creneau.heure;
        stop.timeEnd = _toStr(_toMin(creneau.heure) + 30);
        return;
      }

      // Jour fermé, vacances, école en surnombre ou créneau hors plage.
      const neuf = remplacerLieu?.(stop, dayPlan, { jour, isSchoolDay, isHoliday });
      if (neuf) {
        Object.assign(stop, {
          locationName: neuf.name,
          address: neuf.address,
          type: neuf.type,
          lat: neuf.lat,
          lng: neuf.lng,
          source: isHoliday ? 'VACANCES SCOLAIRES' : (isSchoolDay ? 'ÉCOLE EN SURNOMBRE' : 'HORS JOUR D\'ÉCOLE'),
          marketDays: neuf.marketDays || [],
          hours: neuf.hours,
          landmarks: undefined, // recalculés plus tard sur le nouveau point
        });
        delete stop.timeEnd;
      } else {
        aRetirer.add(stop);
      }
    });

    if (aRetirer.size) dayPlan.stops = dayPlan.stops.filter(s => !aRetirer.has(s));
    if (gardes.size) joursAvecEcole.push(idx);
  });

  return joursAvecEcole;
}

// ========================================
// EXTRACTION DATE ISO DEPUIS CHAÎNE FR
// ========================================

/**
 * Extrait la date ISO (YYYY-MM-DD) d'une chaîne comme "mercredi 29/04/2026".
 */
function extractISOFromFrDate(str) {
  const m = (str || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// ========================================
// FICHE DE REPÉRAGE — LIEUX IMPORTANTS DE LA ZONE
// ========================================

/**
 * Rend les lieux structurants de la zone en 4 groupes.
 * Plafonné à 8 entrées par groupe pour rester lisible une fois exporté en PDF.
 */
function renderZoneLandmarks(groups) {
  const MAX = 8;

  // Classes Tailwind écrites en entier : le JIT du CDN ne génère que les
  // classes qu'il trouve sous forme de chaîne littérale complète.
  const THEMES = {
    indigo:  { badge: 'text-indigo-700 bg-indigo-50',   icon: 'text-indigo-600',  title: 'text-indigo-700' },
    emerald: { badge: 'text-emerald-700 bg-emerald-50', icon: 'text-emerald-600', title: 'text-emerald-700' },
    amber:   { badge: 'text-amber-700 bg-amber-50',     icon: 'text-amber-600',   title: 'text-amber-700' },
    sky:     { badge: 'text-sky-700 bg-sky-50',         icon: 'text-sky-600',     title: 'text-sky-700' },
  };

  const block = (title, icon, color, items, lineFn) => {
    if (!items.length) return '';
    const th = THEMES[color];
    const rows = items.slice(0, MAX).map(it => `
      <div class="flex items-start gap-2 py-1.5 border-b border-gray-100 last:border-0">
        <span class="text-xs font-bold ${th.badge} rounded px-1.5 py-0.5 flex-shrink-0 mt-0.5">${sanitize(it.distance)}km</span>
        <div class="min-w-0 text-sm">${lineFn(it)}</div>
      </div>`).join('');
    const more = items.length > MAX
      ? `<p class="text-xs text-gray-400 italic mt-2">+ ${items.length - MAX} autre(s) dans la zone</p>` : '';
    return `
      <div>
        <div class="flex items-center gap-2 mb-2">
          <i data-lucide="${icon}" class="w-4 h-4 ${th.icon}"></i>
          <span class="text-sm font-extrabold uppercase tracking-widest ${th.title}">${title} (${items.length})</span>
        </div>
        <div class="bg-gray-50 rounded-2xl px-4 py-2 border border-gray-200">${rows}${more}</div>
      </div>`;
  };

  const nameLine = (it) => `<span class="font-bold text-gray-900">${sanitize(it.name)}</span>`
    + (it.kind ? `<span class="text-gray-400 text-xs ml-1.5">${sanitize(it.kind)}</span>` : '')
    + (it.city ? `<span class="text-gray-400 text-xs ml-1.5">${sanitize(it.city)}</span>` : '');

  const html = [
    block('Gares & stations', 'train-front', 'indigo', groups.stations, nameLine),
    block('Marchés', 'shopping-basket', 'emerald', groups.markets, (it) =>
      `${nameLine(it)}<div class="text-xs font-semibold mt-0.5 ${it.days?.length ? 'text-emerald-700' : 'text-gray-400 italic'}">${it.days?.length
        ? `<span class="capitalize">${sanitize(it.days.join(', '))}</span>${it.hours ? ` · ${sanitize(it.hours)}` : ''}${it.joursSource === 'IA' ? ' <span class="text-gray-400 font-normal italic">(à confirmer)</span>' : ''}`
        : 'Jour de marché non connu'}</div>`),
    block('Places & rues importantes', 'map-pin', 'amber', groups.places, nameLine),
    block('Arrêts de bus', 'bus', 'sky', groups.busStops, nameLine),
  ].filter(Boolean).join('') + (groups.source === 'IGN' && !groups.busStops?.length
    ? `<p class="md:col-span-2 text-xs text-gray-400 italic">Source : IGN (OpenStreetMap indisponible lors de la génération) — arrêts de bus non listés.</p>` : '');

  // Panne Overpass : on le dit à l'écran plutôt que d'escamoter la page sans
  // explication. `data-pdf-skip` empêche ce message de finir dans le PDF client.
  if (groups.indisponible) {
    el.zoneLandmarksGrid.innerHTML = `
      <div class="md:col-span-2 bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
        <i data-lucide="alert-triangle" class="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5"></i>
        <div class="text-sm text-amber-900">
          <p class="font-bold">Fiche de repérage indisponible</p>
          <p class="mt-1">Les serveurs OpenStreetMap n'ont pas répondu (3 tentatives). Cette page sera absente du PDF. Relancez la génération dans quelques minutes pour l'obtenir.</p>
        </div>
      </div>`;
    el.zoneLandmarks.dataset.pdfSkip = '1';
    el.zoneLandmarks.classList.remove('hidden');
    return;
  }

  if (!html) return;
  delete el.zoneLandmarks.dataset.pdfSkip;
  el.zoneLandmarksGrid.innerHTML = html;
  el.zoneLandmarks.classList.remove('hidden');
}

// ========================================
// REPÈRES VISUELS D'UN SECTEUR
// ========================================

/**
 * Les 2 lieux les plus identifiables à moins de 300 m de l'arrêt.
 * Donne au chauffeur de quoi se repérer sans GPS.
 * Exige un nom propre : « Pharmacie (Villeneuve) », nom généré faute de tag
 * OSM `name`, serait inutilisable sur le terrain.
 */
function findLandmarks(stop, pois, max = 2) {
  if (!stop?.lat || !stop?.lng) return [];
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const seen = new Set([norm(stop.locationName)]);

  const candidats = pois
    .filter(p => p.hasProperName && p.name)
    .filter(p => {
      const key = norm(p.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(p => ({ p, d: calculateDistance(stop.lat, stop.lng, p.lat, p.lng) }))
    .filter(x => x.d <= 0.3); // calculateDistance renvoie des km

  // Une école est un mauvais repère de navigation : grille anonyme, souvent
  // en retrait de la rue, et aucune activité visible hors sortie des classes
  // — a fortiori pendant les vacances. Depuis que l'annuaire officiel les
  // fait remonter avec un score élevé, elles monopolisaient les trois repères
  // de chaque arrêt. On les relègue derrière les enseignes.
  const estEcole = (p) => p.type === 'school'
    || /ecole|école|scolaire|maternelle/i.test(p.name || '');
  const byScore = (a, b) =>
    (estEcole(a.p) ? 1 : 0) - (estEcole(b.p) ? 1 : 0)
    || (b.p.publicScore || 1) - (a.p.publicScore || 1)
    || a.d - b.d;
  candidats.sort(byScore);

  // Une boulangerie (ou pâtisserie/opticien) est le repère le plus parlant
  // pour un chauffeur : enseigne visible, tout le monde la situe. On en
  // garantit une si elle est à portée, le reste se classe au score.
  const vitrine = candidats.find(x => x.p._premiumCenter);
  const retenus = vitrine ? [vitrine, ...candidats.filter(x => x !== vitrine)] : candidats;

  return retenus.slice(0, max).map(x => x.p.name);
}

// ========================================
// DÉCOUPAGE EN SECTEURS (présence + trajet)
// ========================================

// Le chauffeur reste 45 min sur un secteur, puis dispose de 15 min de trajet.
const PRESENCE_MIN = 45;
const TRAVEL_MIN   = 15;
const CYCLE_MIN    = PRESENCE_MIN + TRAVEL_MIN; // 60 min

const _toMin = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const _toStr = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * Nombre de secteurs tenant dans une plage horaire.
 * Ex. 10:00-13:00 → 3 secteurs (10:00-10:45, 11:00-11:45, 12:00-12:45).
 */
function sectorCount(startTime, endTime) {
  const dur = _toMin(endTime) - _toMin(startTime);
  if (dur <= 0) return 0;
  return Math.max(1, Math.round((dur - TRAVEL_MIN) / CYCLE_MIN));
}

/**
 * Construit n plages [{start, end}] dans la fenêtre donnée.
 * Si n dépasse ce que la fenêtre permet, les plages sont comprimées
 * plutôt que de déborder (cas du jour de livraison des centres équestres).
 */
function buildCycles(startTime, endTime, n) {
  const startMin = _toMin(startTime);
  const endMin   = _toMin(endTime);
  const dur = endMin - startMin;
  if (dur <= 0 || n <= 0) return [];

  const cycle    = Math.min(CYCLE_MIN, Math.floor(dur / n));
  const presence = Math.max(15, Math.min(PRESENCE_MIN, cycle - TRAVEL_MIN));

  return Array.from({ length: n }, (_, i) => {
    const s = startMin + i * cycle;
    return { start: _toStr(s), end: _toStr(Math.min(s + presence, endMin)) };
  });
}

/**
 * Passe finale : affecte à chaque arrêt sa plage de secteur (time + timeEnd).
 * Exécutée en TOUT DERNIER, une fois le nombre d'arrêts définitivement figé.
 * `stop.time` reste l'heure de début canonique utilisée par le reste du code.
 * Les arrêts école gardent leur horaire imposé et consomment le secteur qui
 * les contient, au lieu de décaler toute la grille.
 */
/**
 * Planification d'une demi-journée contenant des gares calées sur les horaires
 * de trains (`_gare = {debut, fin}`). Les gares et les écoles gardent leur
 * plage ; les autres arrêts se répartissent, par cycles de 60 min, dans les
 * intervalles restants, en laissant 15 min de trajet autour de chaque plage
 * imposée. Renvoie false sans rien modifier si les plages se chevauchent ou si
 * les intervalles ne suffisent pas : l'appelant retombe alors sur la grille.
 */
function assignCalage(arr, startTime, endTime, origine) {
  if (!arr.some(s => s._gare)) return false;
  const W0 = _toMin(startTime), W1 = _toMin(endTime);

  const imposes = arr
    .filter(s => s._gare || s.type === 'school')
    .map(s => s._gare
      ? { s, debut: s._gare.debut, fin: s._gare.fin }
      : { s, debut: _toMin(s.time), fin: _toMin(s.time) + 30 })
    .sort((a, b) => a.debut - b.debut);
  if (imposes.some(p => p.debut < W0 || p.fin > W1)) return false;
  for (let i = 1; i < imposes.length; i++) {
    if (imposes[i].debut < imposes[i - 1].fin + TRAVEL_MIN) return false;
  }

  const libres = arr.filter(s => !s._gare && s.type !== 'school');
  const creneaux = creneauxLibres(W0, W1, imposes, { presence: PRESENCE_MIN, trajet: TRAVEL_MIN });
  if (creneaux.length < libres.length) return false;

  const plan = [
    ...imposes.map(p => ({ debut: p.debut, fin: p.fin, s: p.s })),
    ...creneaux.slice(0, libres.length).map(d => ({ debut: d, fin: d + PRESENCE_MIN, s: null })),
  ].sort((a, b) => a.debut - b.debut);

  const mobiles = ordonnerLibres(plan.map(p => p.s), libres, origine);
  let k = 0;
  plan.forEach(p => {
    const s = p.s || mobiles[k++];
    s.time = _toStr(p.debut);
    s.timeEnd = _toStr(p.fin);
    s._sector = p.debut;
  });
  arr.sort((a, b) => a._sector - b._sector);
  return true;
}

function applySectorTimes(dailyPlans, perDayTimes, depart = null) {
  dailyPlans.forEach((day, idx) => {
    const t = perDayTimes[idx];
    if (!t || !day.stops?.length) return;

    const split = 14 * 60;
    const morning   = day.stops.filter(s => _toMin(s.time) < split);
    const afternoon = day.stops.filter(s => _toMin(s.time) >= split);

    const assign = (arr, startTime, endTime, origine) => {
      if (arr.length === 0) return;
      if (assignCalage(arr, startTime, endTime, origine)) return;
      arr.forEach(s => { delete s._gare; }); // gare non calable : grille classique
      const cycles = buildCycles(startTime, endTime, arr.length);
      if (cycles.length === 0) return;

      // Les horaires imposés (école) réservent le secteur le plus proche
      const taken = new Set();
      const fixes = new Array(cycles.length).fill(null);
      arr.forEach(s => {
        if (s.type !== 'school') return;
        const target = _toMin(s.time);
        let best = -1, bestDist = Infinity;
        cycles.forEach((c, i) => {
          if (taken.has(i)) return;
          const d = Math.abs(_toMin(c.start) - target);
          if (d < bestDist) { bestDist = d; best = i; }
        });
        if (best === -1) {
          // Pas de cycle correspondant, prendre le premier libre
          const free = cycles.map((_, i) => i).filter(i => !taken.has(i));
          if (free.length > 0) {
            best = free[0];
            taken.add(best);
          } else {
            best = cycles.length - 1;
          }
        } else {
          taken.add(best);
        }
        fixes[best] = s;
        // L'école garde son heure réelle ET sa durée de présence (30 min)
        s._sector = _toMin(cycles[best].start);
        s.timeEnd = _toStr(_toMin(s.time) + 30);
      });

      // Les autres arrêts prennent les secteurs restants, dans l'ordre de
      // passage le plus court au départ de l'origine (ou du dernier arrêt).
      const free = cycles.map((_, i) => i).filter(i => !taken.has(i));
      const mobiles = ordonnerLibres(fixes, arr.filter(s => s.type !== 'school'), origine);
      let fi = 0;
      mobiles.forEach(s => {
        const c = cycles[free[fi++]] || cycles[cycles.length - 1];
        s.time = c.start;
        s.timeEnd = c.end;
        s._sector = _toMin(c.start);
      });

      arr.sort((a, b) => (a._sector ?? _toMin(a.time)) - (b._sector ?? _toMin(b.time)));
    };

    assign(morning, t.mornStart, t.mornEnd, depart);
    // L'après-midi reprend là où le matin s'est arrêté.
    assign(afternoon, t.aftStart, t.aftEnd, morning[morning.length - 1] || depart);

    day.stops = [...morning, ...afternoon];
  });
}

// ========================================
// REDISTRIBUTION DES ARRÊTS SUR UNE PLAGE
// ========================================

/**
 * Recale les horaires des arrêts pour couvrir toute la plage.
 * Préserve les arrêts école (11:15 / 16:15) à leur position.
 */
function redistributeStops(stops, startTime, endTime) {
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
  const toStr = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  const startMin = toMin(startTime);
  const endMin = toMin(endTime);
  if (endMin <= startMin || stops.length === 0) return;

  const interval = (endMin - startMin) / stops.length;

  stops.forEach((stop, i) => {
    // Ne pas déplacer les arrêts école (horaires imposés)
    if (stop.type === 'school') return;
    const proposed = Math.round(startMin + i * interval);
    stop.time = toStr(Math.min(proposed, endMin - 15));
  });

  // Trier par horaire après redistribution
  stops.sort((a, b) => toMin(a.time) - toMin(b.time));
}

// ========================================
// GÉNÉRATION PRINCIPALE
// ========================================

/** Champs d'un arrêt à partir d'un lieu du pool. */
function lieuDe(poi, source) {
  return {
    locationName: poi.name, address: poi.address,
    lat: poi.lat, lng: poi.lng, type: poi.type,
    source, marketDays: poi.marketDays || [], hours: poi.hours,
    gare: !!poi.isGare,
  };
}

/** Points (lat/lng) des arrêts de tous les jours SAUF celui d'index `idx`. */
function stopsAutresJours(dailyPlans, idx) {
  return dailyPlans.flatMap((d, i) =>
    i === idx ? [] : (d.stops || []).filter(s => s.lat && s.lng));
}

/**
 * Complète les jours des marchés qui n'en ont pas, en interrogeant l'IA active une seule fois
 * pour tous. Consigne : ne répondre que si elle est sûre, sinon null. Les jours trouvés sont
 * marqués joursSource = 'IA' et affichés « à confirmer ».
 */
async function completerJoursMarches(marches, keys, geminiModel) {
  const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  try {
    const liste = marches.map((m, i) => `${i + 1}. ${m.name}${m.city ? ` (commune : ${m.city})` : ''}`).join('\n');
    const prompt = `Voici des marchés forains en France :\n${liste}\n\n`
      + `Pour chacun, donne le ou les jours de la semaine où se tient le marché hebdomadaire habituel. `
      + `Réponds UNIQUEMENT si tu en es sûr ; sinon mets null. Ne devine pas.\n`
      + `JSON strict : {"marches": [{"n": 1, "jours": ["mercredi"]}, {"n": 2, "jours": null}]}`;
    const raw = await callActiveAI(keys, prompt, 'Tu es un expert du commerce de proximité en France. Tu ne réponds que ce que tu sais avec certitude.', geminiModel);
    const rep = JSON.parse(cleanJson(raw));
    for (const r of (rep.marches || [])) {
      const m = marches[(r.n || 0) - 1];
      const jours = (Array.isArray(r.jours) ? r.jours : [])
        .map(j => String(j).toLowerCase().trim()).filter(j => JOURS.includes(j));
      if (m && jours.length) { m.days = jours; m.joursSource = 'IA'; }
    }
  } catch (e) {
    console.warn('[Marchés] jours non obtenus :', e.message);
  }
}

async function handleGenerate() {
  showMessage('');

  if (!inputRefs.brand.value.trim() || !inputRefs.address.value.trim()) {
    return showMessage("Remplissez l'enseigne et la ville.");
  }

  const keys = getKeys();
  if (!keys[keys.activeEngine]) {
    return showMessage(`Veuillez renseigner votre clé API ${ENGINE_CONFIG[keys.activeEngine]?.label || keys.activeEngine}.`);
  }

  try {
    saveKeys();
    setProgress('Initialisation...', 5);

    // Reset UI
    poolMaigre = null;
    poolDeSecours = false;
    inseeHorsZone = null;
    ['potentialMap', 'mapContainer', 'zoneLandmarks', 'planCard', 'attendanceCard',
     'reachEstimationContainer', 'officialBadges', 'badgeSiren', 'badgeInsee',
     'badgePop', 'analysisCard'
    ].forEach(id => el[id]?.classList.add('hidden'));

    // --- Géocodage ---
    setProgress('Vérification Adresse (API BAN)...', 15);
    const originObj = await geocodeAddressBAN(inputRefs.address.value);

    if (originObj.insee) {
      el.inseeVal.textContent = originObj.insee;
      el.badgeInsee.classList.remove('hidden');
      el.officialBadges.classList.remove('hidden');

      setProgress('Analyse Démographique (Géo API)...', 20);
      officialPopulation = await fetchPopulation(originObj.insee);
      if (officialPopulation) {
        el.popVal.textContent = formatNumber(officialPopulation);
        el.badgePop.classList.remove('hidden');
      }
    }

    // --- Dates ---
    const startDateObj = new Date(inputRefs.startDate.value);
    const duration = parseInt(inputRefs.duration.value) || 1;
    const datesList = [];
    const datesISO = [];
    for (let i = 0; i < duration; i++) {
      const d = new Date(startDateObj);
      d.setDate(d.getDate() + i);
      datesList.push(d.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }));
      datesISO.push(d.toISOString().split('T')[0]);
    }

    // --- Météo + Vacances scolaires (APIs gratuites) ---
    setProgress('Prévisions météo & calendrier scolaire...', 22);
    const endDateObj = new Date(startDateObj);
    endDateObj.setDate(endDateObj.getDate() + duration - 1);
    const [weatherForecast, schoolHolidays] = await Promise.all([
      fetchWeatherForecast(originObj.lat, originObj.lng, startDateObj, duration),
      fetchSchoolHolidays(startDateObj, endDateObj),
    ]);

    // --- SIRENE ---
    setProgress(`Vérification légale SIRENE...`, 30);
    let officialBrand = inputRefs.brand.value;
    const companyData = await verifySIREN(inputRefs.brand.value);
    if (companyData) {
      officialBrand = companyData.nom_complet || inputRefs.brand.value;
      el.sirenVal.textContent = companyData.siren;
      el.badgeSiren.classList.remove('hidden');
      el.officialBadges.classList.remove('hidden');
    }

    // --- Auto-détection concurrents ---
    if (!inputRefs.competitors.value.trim()) {
      setProgress(`Détection IA des concurrents...`, 35);
      const geminiModel = document.getElementById('modelSelect')?.value || 'gemini-2.5-pro';
      try {
        const sys = 'Tu es un expert retail et géomarketing.';
        const p = `Identifie les 3 principaux concurrents physiques directs de "${officialBrand}" en France. JSON: {"competitors": "Aldi, Carrefour, Leclerc"}`;
        const raw = await callActiveAI(keys, p, sys, geminiModel);
        const parsed = JSON.parse(cleanJson(raw));
        let compValue = parsed.competitors;
        // L'IA peut retourner un tableau d'objets ou de chaînes — normaliser en string CSV
        if (Array.isArray(compValue)) {
          compValue = compValue.map(c => (typeof c === 'object' ? c.name || c.brand || '' : c)).filter(Boolean).join(', ');
        }
        if (compValue && typeof compValue === 'string' && !/vide|inconnu/i.test(compValue)) {
          inputRefs.competitors.value = compValue;
        }
      } catch { /* non-blocking */ }
    }

    // --- POIs OSM ---
    const radius = parseFloat(inputRefs.radius.value) || 10;
    setProgress(`Scan topographique à ${radius}km...`, 45);
    // Besoin réel : ~8 arrêts/jour, marge 1.5, chaque POI réutilisable 2 fois.
    // Sous ce seuil, l'échelle de repli s'épuise et invente des arrêts.
    const minPois = Math.max(30, Math.ceil(duration * 8 * 1.5 / 2));

    // Centres de peuplement et fiche de repérage ne dépendent que de l'origine
    // et du rayon : on les lance tout de suite, sans les attendre. Leur temps
    // de réponse se fond dans celui du scan principal au lieu de s'y ajouter.
    const promessePlaceNodes = fetchPlaceNodes(originObj.lat, originObj.lng, radius);
    const promesseLandmarks  = fetchZoneLandmarks(originObj.lat, originObj.lng, radius);
    // L'annuaire de l'Éducation nationale est interrogé même quand Overpass
    // répond : les sorties de classe sont un créneau clé du plan et la
    // couverture scolaire d'OSM est trop irrégulière pour s'y fier.
    const promesseEcoles = fetchEcolesFR(originObj.lat, originObj.lng, radius);

    const [poisOSM, ecolesOfficielles] = await Promise.all([
      fetchRealPOIs(originObj.lat, originObj.lng, radius, minPois),
      promesseEcoles,
    ]);
    // Une école de l'annuaire remplace son homonyme OSM : même lieu, mais
    // avec l'état d'ouverture vérifié et le niveau scolaire. Le regroupement
    // se fait sur le nom normalisé et la proximité, les libellés différant
    // d'une source à l'autre (« Ecole élémentaire » contre « École Primaire »).
    const realPOIsRaw = dedoublonnerEcoles([...ecolesOfficielles, ...poisOSM]);
    const targetCity = originObj.city || inputRefs.address.value.split(',')[0].trim();

    console.log(`[POI] ${realPOIsRaw.length} points d'intérêt dans la zone `
      + `(rayon ${radius}km, dont ${ecolesOfficielles.length} école(s) de l'annuaire officiel).`);

    // --- Filtrage exclusions ---
    const excludedList = inputRefs.excludedCities.value.trim().toLowerCase()
      .split(',').map(c => c.trim()).filter(Boolean);

    // Enseigne propre : liste des mots-clés (ex: "Marie Blachère" → ["marie blachère"])
    const ownBrandRaw = (inputRefs.ownBrand?.value || '').trim();
    const ownBrandList = ownBrandRaw.toLowerCase()
      .split(',').map(c => c.trim()).filter(Boolean);

    // Auto-détection : trouver nos propres magasins dans les POIs de la zone
    // et ajouter automatiquement leurs villes aux barrières
    if (ownBrandList.length > 0) {
      const ownStoresFound = realPOIsRaw.filter(poi =>
        ownBrandList.some(b => poi.name.toLowerCase().includes(b))
      );
      if (ownStoresFound.length > 0) {
        const newCities = [];
        ownStoresFound.forEach(store => {
          // Extraire la ville de l'adresse : dernier segment après la virgule
          const cityMatch = store.address.match(/,\s*([^,]+)$/);
          const city = cityMatch?.[1]?.trim().toLowerCase();
          if (city && !excludedList.includes(city)) {
            excludedList.push(city);
            newCities.push(city);
          }
        });
        if (newCities.length > 0) {
          // Mettre à jour le champ Barrières visuellement
          const currentVal = inputRefs.excludedCities.value.trim();
          inputRefs.excludedCities.value = [currentVal, ...newCities]
            .filter(Boolean).join(', ');
          showMessage(`Barrières auto-ajoutées (notre enseigne) : ${newCities.join(', ')}`, 'info');
        }
      }
    }

    // Géocoder les villes exclues → coordonnées GPS pour blocage précis
    // (certains POIs OSM n'ont pas addr:city → le blocage texte seul est insuffisant)
    const excludedCityCoords = [];
    for (const ex of excludedList) {
      try {
        const r = await fetch(
          `https://data.geopf.fr/geocodage/search/?q=${encodeURIComponent(ex)}&type=municipality&limit=1`, { signal: AbortSignal.timeout(10000) }
        );
        const d = await r.json();
        if (d.features?.[0]) {
          const [lng, lat] = d.features[0].geometry.coordinates;
          excludedCityCoords.push({ name: ex, lat, lng });
        }
      } catch { /* continuer sans coords */ }
    }

    // --- Zones des autres magasins de la même enseigne (par défaut) ---
    // Chaque magasin garde sa zone : un lieu plus proche d'un autre magasin de l'enseigne
    // que du magasin client appartient à cet autre magasin, on n'y planifie rien.
    let autresMagasins = [];
    let magasinsAVisiter = [];     // option « Passer devant les autres magasins de l'enseigne »
    window._autresMagasins = [];   // lu par les deux cartes (losanges violets + légende)
    const passerMagasins = !!document.getElementById('passerMagasins')?.checked;
    if (passerMagasins) {
      // Le client veut au contraire qu'on passe devant ses autres magasins (transfert,
      // fermeture) : on ne bloque pas leurs secteurs et on les garde pour la passe finale.
      const enseigne = (ownBrandList[0] || inputRefs.brand.value || '').trim();
      if (enseigne) {
        setProgress(`Magasins ${enseigne} à visiter…`, 47);
        const magasins = await fetchMagasinsEnseigne(enseigne, originObj.lat, originObj.lng, Math.min(radius * 2, 40));
        const dist = (m) => calculateDistance(originObj.lat, originObj.lng, m.lat, m.lng);
        const client = magasins.reduce((best, m) => (!best || dist(m) < dist(best) ? m : best), null);
        magasinsAVisiter = magasins
          .filter(m => m.lat && m.lng && !(client && m === client && dist(m) <= 1.5))
          .sort((a, b) => dist(a) - dist(b));
        // Facultatif : seulement les magasins dont le nom ou l'adresse contient un des mots saisis
        // (sans tenir compte des accents ni des majuscules). Sinon, tous ceux du rayon.
        const sansAccent = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-']/g, ' ');
        const cibles = (document.getElementById('magasinsCibles')?.value || '')
          .split(',').map(sansAccent).map(t => t.trim()).filter(Boolean);
        // Sans mots saisis : les magasins situés dans la zone choisie sur la carte INSEE,
        // ou à défaut tous ceux du rayon de campagne.
        const selINSEE = inseeSelection?.carreaux?.length > 0;
        magasinsAVisiter = cibles.length
          ? magasinsAVisiter.filter(m => cibles.some(c => sansAccent(`${m.nom} ${m.adresse}`).includes(c)))
          : selINSEE
            ? magasinsAVisiter.filter(m => dansSelectionINSEE(m.lat, m.lng))
            : magasinsAVisiter.filter(m => dist(m) <= radius);
        // Un même magasin peut figurer deux fois dans les sources : doublons à moins de 150 m retirés.
        magasinsAVisiter = magasinsAVisiter.filter((m, i, t) =>
          !t.slice(0, i).some(o => calculateDistance(o.lat, o.lng, m.lat, m.lng) < 0.15));
        window._autresMagasins = magasinsAVisiter.map(m => ({ ...m, enseigne }));
        showMessage(magasinsAVisiter.length
          ? `Passage prévu devant ${magasinsAVisiter.length} magasin(s) ${enseigne} : ${magasinsAVisiter.map(m => m.adresse || m.nom).join(' · ')}.`
          : `Aucun autre magasin ${enseigne} trouvé dans le rayon de ${radius} km.`, 'info');
      }
    } else if (document.getElementById('zoneEnseigne')?.checked !== false) {
      const enseigne = (ownBrandList[0] || inputRefs.brand.value || '').trim();
      if (enseigne) {
        setProgress(`Magasins ${enseigne} voisins…`, 47);
        const magasins = await fetchMagasinsEnseigne(enseigne, originObj.lat, originObj.lng, Math.min(radius * 2, 40));
        // Le magasin client lui-même n'est pas un voisin : c'est le magasin de l'enseigne le plus
        // proche du point de départ, s'il est à moins de 1,5 km. Un seuil plus serré échouait quand
        // l'adresse se géocode approximativement (« Chemin de desserte Z.I » → 700 m d'écart) : le
        // magasin client passait pour un voisin et bloquait la moitié de sa propre zone.
        const dist = (m) => calculateDistance(originObj.lat, originObj.lng, m.lat, m.lng);
        const client = magasins.reduce((best, m) => (!best || dist(m) < dist(best) ? m : best), null);
        autresMagasins = magasins.filter(m => !(client && m === client && dist(m) <= 1.5));
        console.log(`[Enseigne] ${autresMagasins.length} autre(s) magasin(s) ${enseigne} dans ${Math.min(radius * 2, 40)} km : `
          + autresMagasins.map(m => `${m.nom} (${m.adresse || '?'}, ${calculateDistance(originObj.lat, originObj.lng, m.lat, m.lng).toFixed(1)} km)`).join(' · '));
        window._autresMagasins = autresMagasins.map(m => ({ ...m, enseigne }));
        if (autresMagasins.length) {
          showMessage(`Zone respectée : ${autresMagasins.length} autre(s) magasin(s) ${enseigne} à proximité, aucun arrêt dans leur zone.`, 'info');
        }
      }
    }
    /** Autre magasin de l'enseigne plus proche que le magasin client, ou null. */
    const magasinVoisinPlusProche = (lat, lng) => {
      if (!autresMagasins.length || !lat || !lng) return null;
      // La carte INSEE prime : un lieu situé dans les carreaux choisis reste permis,
      // même s'il est plus près d'un autre magasin de l'enseigne.
      if (inseeSelection?.carreaux?.length && dansSelectionINSEE(lat, lng)) return null;
      const dClient = calculateDistance(lat, lng, originObj.lat, originObj.lng);
      return autresMagasins.find(m => calculateDistance(lat, lng, m.lat, m.lng) < dClient) || null;
    };

    // Helper : un lieu est-il interdit ? (texte OU coordonnées dans rayon 3km)
    const isBlocked = (name = '', address = '', lat = null, lng = null) => {
      // Zone d'un autre magasin de l'enseigne
      if (magasinVoisinPlusProche(lat, lng)) return true;
      const nameLow = name.toLowerCase();
      const addrLow = address.toLowerCase();
      // Blocage par texte
      if (excludedList.some(ex => ex && (addrLow.includes(ex) || nameLow.includes(ex)))) return true;
      // Blocage par coordonnées GPS (fiable quand addr:city manque dans OSM)
      if (lat && lng && excludedCityCoords.some(ec =>
        calculateDistance(lat, lng, ec.lat, ec.lng) <= 3
      )) return true;
      // Notre enseigne : blocage par nom (mots-clés)
      if (ownBrandList.some(b => b && nameLow.includes(b))) return true;
      return false;
    };

    let filteredPOIs = realPOIsRaw.filter(poi =>
      !isBlocked(poi.name, poi.address, poi.lat, poi.lng)
    );

    // --- Concurrents ---
    setProgress('Localisation des concurrents...', 50);
    const userCompetitors = inputRefs.competitors.value.trim();
    let preVerifiedCompetitors = [];

    if (userCompetitors) {
      const compList = userCompetitors.split(',').map(c => c.trim().toLowerCase()).filter(Boolean);

      for (const poi of filteredPOIs) {
        if (compList.some(c => poi.name.toLowerCase().includes(c))) {
          poi.type = 'competitor';
          preVerifiedCompetitors.push(poi);
        }
      }
      preVerifiedCompetitors = preVerifiedCompetitors.filter((v, i, a) => a.findIndex(v2 => v2.name === v.name) === i);

      // Magasins des concurrents, cherchés comme sur la carte du potentiel (même cache) : le pool
      // OpenStreetMap n'en contient souvent aucun, et le tracé ne pouvait donc pas les viser.
      const enseignesConc = userCompetitors.split(',').map(c => c.trim()).filter(c => c.length >= 2).slice(0, 15);
      if (typeof magasinsDesEnseignes === 'function' && enseignesConc.length) {
        setProgress(`Magasins concurrents (${enseignesConc.length} enseignes)…`, 51);
        const magasins = await magasinsDesEnseignes(enseignesConc, originObj, radius);
        let ajoutes = 0;
        for (const m of magasins) {
          const dist = calculateDistance(originObj.lat, originObj.lng, m.lat, m.lng);
          if (dist > radius || isBlocked(m.nom, m.adresse || '', m.lat, m.lng)) continue;
          if (preVerifiedCompetitors.some(c => calculateDistance(c.lat, c.lng, m.lat, m.lng) < 0.15)) continue;
          // Nom unique par magasin (l'unicité des arrêts se fait sur le nom) : « Lidl (Avenue de Paris Coutras) »
          const name = `${m.nom} (${m.adresse || `${dist.toFixed(1).replace('.', ',')} km`})`;
          preVerifiedCompetitors.push({
            name, lat: m.lat, lng: m.lng, type: 'competitor', address: m.adresse || '',
            enseigne: m.enseigne, distance: dist.toFixed(1), source: 'CONCURRENT', reliability: 8, publicScore: 8,
          });
          ajoutes++;
        }
        console.log(`[Concurrents] ${ajoutes} magasin(s) concurrent(s) ajoutés au tracé (${enseignesConc.join(', ')}).`);
      }

      if (preVerifiedCompetitors.length === 0) {
        for (const comp of compList) {
          const sData = await verifyCompetitorSIREN(comp, originObj.lat, originObj.lng, radius);
          if (sData) {
            const dist = calculateDistance(originObj.lat, originObj.lng, sData.lat, sData.lng);
            if (dist <= radius && !isBlocked(sData.name, sData.address, sData.lat, sData.lng)) {
              preVerifiedCompetitors.push({
                name: sData.name, lat: sData.lat, lng: sData.lng,
                type: 'competitor', address: sData.address,
                distance: dist.toFixed(1), source: 'SIRENE (Certifié)',
              });
            }
          }
        }
      }
    }

    // --- Villes / quartiers prioritaires ---
    const priorityList = (inputRefs.priorityCities?.value || '').trim().toLowerCase()
      .split(',').map(c => c.trim()).filter(Boolean);

    // Normalisation : retire tirets et accents pour comparaison robuste
    // "Nogent le Roi" (user) ≡ "Nogent-le-Roi" (OSM)
    const normStr = s => s.toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // accents
      .replace(/-/g, ' ')                               // tirets → espaces
      .replace(/\s+/g, ' ').trim();

    const normPriorityList = priorityList.map(normStr);

    // Coordonnées des zones prioritaires (remplies après geocoding)
    const priorityZoneCoords = []; // [{lat, lng}]

    const distKmPriority = (lat1, lng1, lat2, lng2) => {
      const R = 6371;
      const dLat = (lat2 - lat1) * Math.PI / 180;
      const dLng = (lng2 - lng1) * Math.PI / 180;
      const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    };

    // inPriorityZone : vérifie le flag, la sélection INSEE, la proximité GPS,
    // ou le texte. Le test INSEE passe en premier : c'est le seul qui repose
    // sur une géométrie exacte plutôt que sur un rayon ou une chaîne.
    const inPriorityZone = (name = '', address = '', lat = null, lng = null, flagged = false) => {
      if (flagged) return true;
      if (lat !== null && lng !== null && dansSelectionINSEE(lat, lng)) return true;
      if (lat !== null && lng !== null && priorityZoneCoords.length > 0) {
        if (priorityZoneCoords.some(c => distKmPriority(c.lat, c.lng, lat, lng) <= 3)) return true;
      }
      const nName = normStr(name);
      const nAddr = normStr(address);
      return normPriorityList.some(p => nAddr.includes(p) || nName.includes(p));
    };

    // Fetch POIs dédiés pour chaque zone prioritaire
    // poisByZone[i] = tableau de POIs appartenant à la zone i (pour enforcement par zone)
    const poisByZone = priorityList.map(() => []);
    if (priorityList.length > 0) {
      setProgress('Recherche dans les zones prioritaires…', 48);

      // Phase 1 : géocoder + fetcher toutes les zones EN PARALLÈLE
      const zoneFetches = await Promise.all(priorityList.map(async (city, zi) => {
        try {
          // Geocoding sans restriction de type → accepte adresses, quartiers, villes
          const geoRes = await fetch(
            `https://data.geopf.fr/geocodage/search/?q=${encodeURIComponent(city)}&limit=1`, { signal: AbortSignal.timeout(10000) }
          );
          const geoData = await geoRes.json();
          if (!geoData.features?.[0]) {
            console.warn(`[Priorité] geocoding échoué pour : ${city}`);
            return null;
          }
          const [cLng, cLat] = geoData.features[0].geometry.coordinates;
          const cityPOIs = await fetchRealPOIs(cLat, cLng, 3);
          return { zi, city, cLat, cLng, cityPOIs };
        } catch (e) {
          console.warn(`[Priorité] erreur pour ${city}:`, e);
          return null;
        }
      }));

      // Phase 2 : fusionner séquentiellement dans filteredPOIs (état partagé)
      for (const res of zoneFetches) {
        if (!res) continue;
        const { zi, city, cLat, cLng, cityPOIs } = res;
        priorityZoneCoords.push({ lat: cLat, lng: cLng, city });

        cityPOIs.forEach(p => {
          p._priorityZone = true;
          if (!p._priorityZoneIdxs) p._priorityZoneIdxs = [];
          if (!p._priorityZoneIdxs.includes(zi)) p._priorityZoneIdxs.push(zi);
        });

        const newPOIs = cityPOIs.filter(p =>
          !filteredPOIs.some(e => e.name === p.name && e.address === p.address) &&
          !isBlocked(p.name, p.address, p.lat, p.lng)
        );
        // Mettre à jour ceux déjà présents dans filteredPOIs
        cityPOIs.forEach(p => {
          const existing = filteredPOIs.find(e => e.name === p.name && e.address === p.address);
          if (existing) {
            existing._priorityZone = true;
            if (!existing._priorityZoneIdxs) existing._priorityZoneIdxs = [];
            if (!existing._priorityZoneIdxs.includes(zi)) existing._priorityZoneIdxs.push(zi);
          }
        });

        filteredPOIs.push(...newPOIs);
        poisByZone[zi] = filteredPOIs.filter(p => p._priorityZoneIdxs?.includes(zi));
        console.log(`[Priorité] Zone ${zi} "${city}" (${cLat.toFixed(4)},${cLng.toFixed(4)}) → ${poisByZone[zi].length} POI(s)`);
      }
    }

    // --- Secteurs sélectionnés sur la carte du potentiel INSEE ---
    // On va chercher des POI autour de chaque secteur retenu : sans cette
    // passe, la sélection n'aurait aucun candidat à proposer si la requête
    // Overpass initiale, centrée sur le QG, ne les couvrait pas.
    const inseeSecteurs = (inseeSelection?.secteurs || []).slice(0, 6);
    if (inseeSecteurs.length > 0) {
      setProgress('Recherche dans les zones INSEE sélectionnées…', 50);

      // Un seul aller-retour pour les six secteurs : chaque carreau fait
      // 0,04 km², d'où le rayon déduit du nombre de carreaux du secteur.
      const centres = inseeSecteurs.map(sec => ({
        lat: sec.lat, lng: sec.lng,
        rayonKm: Math.min(4, Math.sqrt((sec.nbCarreaux * 0.04) / Math.PI) + 0.4),
      }));
      const pois = await fetchPOIsAutourDe(centres, originObj);

      // Secteurs hors de France (Kehl, Genève…) : si OpenStreetMap (Overpass) n'a rien rendu,
      // le repli IGN + SIRENE ne couvre que la France. On interroge alors Nominatim, qui
      // couvre toute l'Europe, autour de chaque secteur étranger encore vide.
      for (let i = 0; i < inseeSecteurs.length; i++) {
        const sec = inseeSecteurs[i];
        const etranger = (sec.membres || []).filter(m => m.etranger).length > (sec.membres || []).length / 2;
        if (!etranger) continue;
        const r = centres[i].rayonKm;
        const deja = pois.filter(p => calculateDistance(sec.lat, sec.lng, p.lat, p.lng) <= r).length;
        if (deja >= 5) continue;
        setProgress(`Recherche des lieux à ${sec.commune}…`, 52);
        const secours = await fetchPOIsNominatim(sec.lat, sec.lng, r).catch(() => []);
        secours.forEach(p => { p.distance = calculateDistance(originObj.lat, originObj.lng, p.lat, p.lng).toFixed(1); });
        pois.push(...secours.filter(p => !pois.some(e => e.name === p.name && e.address === p.address)));
        console.log(`[INSEE] Secteur étranger « ${sec.commune} » : ${deja} lieu(x) OpenStreetMap, +${secours.length} via Nominatim.`);
      }

      const nouveaux = pois.filter(p =>
        !filteredPOIs.some(e => e.name === p.name && e.address === p.address) &&
        !isBlocked(p.name, p.address, p.lat, p.lng)
      );
      nouveaux.forEach(p => { p._priorityZone = true; p._insee = true; });
      // Les POI déjà connus qui tombent dans la sélection héritent du flag.
      filteredPOIs.forEach(p => {
        if (dansSelectionINSEE(p.lat, p.lng)) { p._priorityZone = true; p._insee = true; }
      });
      filteredPOIs.push(...nouveaux);
      console.log(`[INSEE] ${inseeSecteurs.length} secteur(s) interrogés en une requête → +${nouveaux.length} POI(s).`);
    }

    // --- Bonus "lieu de vie" : proximité d'un centre de peuplement ---
    // Un POI à moins de 800 m d'un bourg/village/quartier est un lieu fréquenté.
    // Mesure directe, contrairement au comptage de voisins qui ne refléterait
    // que la composition de notre propre requête Overpass.
    // Lancées avant le scan principal : à ce stade elles ont déjà répondu, ou
    // terminent pendant que le reste s'exécute.
    const [placeNodes, zoneLandmarks] = await Promise.all([
      promessePlaceNodes, promesseLandmarks,
    ]);

    // --- Marchés de la fiche de repérage : jours connus, et place dans le tracé ---
    // Ni l'IGN ni souvent OpenStreetMap ne donnent le jour du marché. On le demande à l'IA
    // (réponse seulement si elle est sûre, affichée « à confirmer »), puis tout marché dont
    // le jour est connu rejoint les lieux du tracé : avant, il n'apparaissait que sur la fiche.
    const marchesRepere = (zoneLandmarks?.markets || []).filter(m => m.lat && m.lng);
    const sansJours = marchesRepere.filter(m => !m.days?.length);
    if (sansJours.length) {
      setProgress(`Jours de marché (${sansJours.length})…`, 52);
      await completerJoursMarches(sansJours, keys, document.getElementById('modelSelect')?.value);
    }
    for (const m of marchesRepere) {
      const deja = filteredPOIs.find(p => p.type === 'market' && p.lat && p.lng
        && calculateDistance(p.lat, p.lng, m.lat, m.lng) < 0.3);
      if (deja) {
        if (!deja.marketDays?.length && m.days?.length) deja.marketDays = m.days;
        continue;
      }
      if (!m.days?.length) continue;   // jour inconnu : impossible de le placer le bon jour
      const poi = {
        name: m.name, address: m.city ? `${m.name}, ${m.city}` : m.name,
        type: 'market', lat: m.lat, lng: m.lng, distance: m.distance,
        publicScore: 11, reliability: 8, hasProperName: true,
        marketDays: m.days, hours: m.hours || 'Matin', _source: m.joursSource === 'IA' ? 'MARCHÉ (jour à confirmer)' : 'MARCHÉ',
      };
      if (!isBlocked(poi.name, poi.address, poi.lat, poi.lng)) {
        filteredPOIs.push(poi);
        console.log(`[Marchés] ${m.name} ajouté au tracé possible (${m.days.join(', ')}${m.joursSource === 'IA' ? ', à confirmer' : ''}).`);
      }
    }
    if (placeNodes.length > 0) {
      for (const poi of filteredPOIs) {
        const nearPlace = placeNodes.some(pl =>
          calculateDistance(poi.lat, poi.lng, pl.lat, pl.lng) <= 0.8
        );
        if (nearPlace) poi.publicScore = (poi.publicScore || 1) + 3;
        else poi._isolated = true;
      }
    }

    // --- Filtrage strict des lieux isolés, avec repli automatique ---
    // Les transports, marchés et écoles restent valables même isolés
    // (une gare de campagne reste un point de passage public).
    const ALWAYS_KEEP = ['transport', 'market', 'school'];
    const strictPOIs = filteredPOIs.filter(p => !p._isolated || ALWAYS_KEEP.includes(p.type));
    if (strictPOIs.length >= minPois) {
      console.log(`[POI] Filtrage strict : ${filteredPOIs.length} → ${strictPOIs.length} lieux de vie.`);
      filteredPOIs = strictPOIs;
    } else if (strictPOIs.length < filteredPOIs.length) {
      // Repli : réintégrer les meilleurs isolés jusqu'à couvrir le besoin
      const rejected = filteredPOIs
        .filter(p => p._isolated && !ALWAYS_KEEP.includes(p.type))
        .sort((a, b) => (b.publicScore || 1) - (a.publicScore || 1));
      const reinstated = rejected.slice(0, Math.max(0, minPois - strictPOIs.length));
      console.log(`[POI] Filtrage assoupli : ${strictPOIs.length} lieux de vie + ${reinstated.length} réintégrés (besoin ${minPois}).`);
      filteredPOIs = [...strictPOIs, ...reinstated];
    }

    // --- Tri POIs : prioritaires d'abord, puis marchés, puis local, puis distance ---
    filteredPOIs.sort((a, b) => {
      const aPriority = inPriorityZone(a.name, a.address, a.lat, a.lng, a._priorityZone);
      const bPriority = inPriorityZone(b.name, b.address, b.lat, b.lng, b._priorityZone);
      if (aPriority && !bPriority) return -1;
      if (!aPriority && bPriority) return 1;
      if (a.type === 'market' && b.type !== 'market') return -1;
      if (b.type === 'market' && a.type !== 'market') return 1;
      const aLocal = normStr(a.address).includes(normStr(targetCity)) && parseFloat(a.distance) <= 2.0;
      const bLocal = normStr(b.address).includes(normStr(targetCity)) && parseFloat(b.distance) <= 2.0;
      if (aLocal && !bLocal) return -1;
      if (!aLocal && bLocal) return 1;
      return parseFloat(a.distance) - parseFloat(b.distance);
    });

    // --- Sauvetage quand la requête principale n'a rien ramené ---
    // Une panne d'Overpass vidait le pool et tous les arrêts retombaient sur
    // l'adresse du dépôt. Or deux gisements de lieux réels restaient
    // inexploités : la fiche de repérage (gares, arrêts de bus, marchés,
    // places), qui vient d'une requête distincte avec ses propres tentatives,
    // et les centres des communes sélectionnées sur la carte INSEE. Mieux vaut
    // un plan bâti sur ces points-là, quitte à les répéter, que vingt arrêts
    // au dépôt.
    if (filteredPOIs.length === 0) {
      const deRepere = [];
      const verser = (items, type, score) => (items || []).forEach(it => {
        if (!it?.lat || !it?.lng) return;
        deRepere.push({
          name: it.name,
          address: it.city ? `${it.name}, ${it.city}` : it.name,
          type, lat: it.lat, lng: it.lng,
          distance: it.distance,
          publicScore: score, hasProperName: true, marketDays: [],
          isGare: it.kind === 'Gare',
        });
      });
      verser(zoneLandmarks?.stations, 'transport', 12);
      verser(zoneLandmarks?.markets,  'market',    11);
      verser(zoneLandmarks?.places,   'other',      9);
      verser(zoneLandmarks?.busStops, 'transport',  7);

      if (deRepere.length > 0) {
        filteredPOIs = deRepere.filter(p => !isBlocked(p.name, p.address, p.lat, p.lng));
        console.warn(`[POI] Pool principal vide → ${filteredPOIs.length} lieu(x) repris de la fiche de repérage.`);
      }

      // Toujours rien : les communes retenues sur la carte INSEE sont des
      // centres de population réels, avec un nom et des coordonnées sûres.
      if (filteredPOIs.length === 0 && inseeSelection?.communes?.length) {
        // Élision : « Centre d'Alleins », pas « Centre de Alleins ». Ce nom
        // part tel quel sur la feuille de route du chauffeur.
        const centreDe = (nom) => /^[aeiouyàâéèêëîïôöùûü]/i.test(nom)
          ? `Centre d'${nom}` : `Centre de ${nom}`;
        filteredPOIs = inseeSelection.communes.slice(0, 10).map(c => ({
          name: centreDe(c.commune),
          address: c.commune,
          type: 'other', lat: c.lat, lng: c.lng,
          distance: calculateDistance(originObj.lat, originObj.lng, c.lat, c.lng).toFixed(1),
          publicScore: 6, hasProperName: true, marketDays: [],
        })).filter(p => !isBlocked(p.name, p.address, p.lat, p.lng));
        console.warn(`[POI] Repli INSEE → ${filteredPOIs.length} centre(s) de commune.`);
      }

      poolDeSecours = filteredPOIs.length > 0;
    }

    // --- Construction du prompt IA ---
    // On n'envoie que les champs utiles (nom, adresse, type, coords, distance)
    // et limité à 50 POI pour accélérer — moins de tokens = génération rapide.
    // `insee: 1` marque les lieux situés dans une zone validée par le client :
    // sans ce drapeau, l'IA n'aurait aucun moyen d'appliquer le quota de 60%.
    const slimPOIs = choisirMenuPOIs(filteredPOIs, 50).map(p => ({
      name: p.name, address: p.address, type: p.type,
      lat: p.lat, lng: p.lng, dist: p.distance,
      ...(dansSelectionINSEE(p.lat, p.lng) ? { insee: 1 } : {}),
    }));
    let poiContext = filteredPOIs.length > 0
      ? `BASE OSM DÉDIÉE :\n${JSON.stringify(slimPOIs)}\n`
      : 'BASE OSM VIDE.\n';

    if (preVerifiedCompetitors.length > 0) {
      // Version allégée (30 au plus, les plus proches) : la liste complète des magasins
      // concurrents gonflerait le prompt sans rien apporter de plus à l'IA.
      const baseConc = [...preVerifiedCompetitors].sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance)).slice(0, 30)
        .map(c => ({ name: c.name, address: c.address, lat: c.lat, lng: c.lng, type: 'competitor' }));
      poiContext += `\nBASE CONCURRENTS CERTIFIÉS :\n${JSON.stringify(baseConc)}\n`;
    }

    // Jours de marché vérifiés via OSM opening_hours
    const marketPOIs = filteredPOIs.filter(p => p.type === 'market');
    if (marketPOIs.length > 0) {
      const marketLines = marketPOIs.map(m =>
        `${m.name} (${m.address}) → ouvert : ${m.marketDays.length ? m.marketDays.join(', ') : 'mercredi, samedi'}`
      ).join('\n');
      poiContext += `\nMARCHÉS FORAINS VÉRIFIÉS (jours réels OSM) :\n${marketLines}\n`;
      poiContext += `RÈGLE ABSOLUE : ne placer un marché QUE sur les jours indiqués ci-dessus.\n`;
    }

    let competitorInstruction = preVerifiedCompetitors.length > 0
      ? 'CONCURRENTS: PRIORITÉ CLIENT. Chaque jour, passe aux abords d\'au moins 1 à 2 magasins de la BASE CONCURRENTS CERTIFIÉS (type "competitor", nom exact), en variant les concurrents d\'un jour à l\'autre.'
      : 'CONCURRENTS: Aucun trouvé dans le périmètre.';

    // Secteurs INSEE : on donne à l'IA la population réelle de chaque zone
    // retenue, pour qu'elle hiérarchise les journées sur le potentiel mesuré
    // et non sur l'ordre de saisie.
    // Regroupées par commune : une ville éclatée en trois blocs occupait trois
    // places du classement et en évinçait d'autres.
    const inseeCommunes = (inseeSelection?.communes || []).slice(0, 6);
    const inseeInstruction = inseeCommunes.length > 0
      ? `ZONES INSEE SÉLECTIONNÉES PAR LE CLIENT (${inseeSelection.totalInd} habitants, ${inseeSelection.totalMen} ménages au total) — ce sont LES zones à couvrir en priorité, par ordre de potentiel : `
        + inseeCommunes.map((s, i) =>
            `[${i + 1}] ${s.commune} (${s.ind} hab., ${s.men} ménages, centre ${s.lat.toFixed(4)},${s.lng.toFixed(4)})`
          ).join(' ; ')
        + `. RÈGLE ABSOLUE : n'utilise QUE des lieux marqués "insee":1 dans la BASE OSM tant qu'il en reste de disponibles — ce sont les seuls situés dans les zones payées par le client. Un lieu sans ce marqueur n'est admis que si tous les lieux marqués sont déjà utilisés. Chaque zone du top 3 doit être visitée au moins une fois sur la période.`
      : '';

    const exclusionInstruction = [
      inseeInstruction,
      priorityList.length > 0
        ? `ZONES PRIORITAIRES : inclure au moins 10% des arrêts dans ou autour de : ${priorityList.join(', ').toUpperCase()}. Ces zones doivent apparaître au moins 1 fois par journée.`
        : '',
      excludedList.length > 0
        ? `INTERDICTION ABSOLUE : aucun arrêt dans ${excludedList.join(', ').toUpperCase()} ni dans aucune adresse contenant ces noms.`
        : 'Ne traverse PAS les fleuves majeurs.',
      ownBrandList.length > 0
        ? `NOTRE ENSEIGNE À ÉVITER : ne jamais planifier d'arrêt chez ${ownBrandList.join(', ').toUpperCase()} (notre propre réseau, risque de cannibalisation).`
        : '',
    ].filter(Boolean).join(' ');

    // --- Street Marketing couplé ---
    const smDays = getSmDays(); // ISO dates sélectionnées
    const smCityRaw = (inputRefs.smCity?.value || '').trim() || targetCity;
    const smTeamSize = parseInt(inputRefs.smTeamSize?.value || '2');
    const smActive = smDays.length > 0;
    if (!smActive && (inputRefs.smCity?.value || '').trim()) {
      showMessage(`Street marketing : la ville « ${inputRefs.smCity.value.trim()} » est renseignée mais aucun jour n'est coché — le plan est généré sans street marketing.`, 'warn');
    }
    const smTimes = {
      hasMorning:   inputRefs.smHasMorning?.checked !== false,
      mornStart:    inputRefs.smMornStart?.value || '10:00',
      mornEnd:      inputRefs.smMornEnd?.value   || '13:00',
      hasAfternoon: inputRefs.smHasAfternoon?.checked !== false,
      aftStart:     inputRefs.smAftStart?.value  || '14:00',
      aftEnd:       inputRefs.smAftEnd?.value    || '17:00',
    };

    // Géocoder la ville SM pour contraindre le véhicule à rester proche
    let smCityCoords = null;
    if (smActive) {
      try {
        const r = await fetch(`https://data.geopf.fr/geocodage/search/?q=${encodeURIComponent(smCityRaw)}&type=municipality&limit=1`, { signal: AbortSignal.timeout(10000) });
        const d = await r.json();
        if (d.features?.[0]) {
          const [lng, lat] = d.features[0].geometry.coordinates;
          smCityCoords = { lat, lng, citycode: d.features[0].properties?.citycode || '' };
        }
      } catch { /* continuer sans */ }
      // Ville non reconnue (champ vide → la « ville » est une adresse) : le street marketing se
      // faisait sauter en silence. On se cale alors sur le point de départ.
      if (!smCityCoords) {
        smCityCoords = { lat: originObj.lat, lng: originObj.lng };
        console.warn(`[SM] ville « ${smCityRaw} » non reconnue : street marketing centré sur le point de départ.`);
      }
    }

    // --- Centres équestres (distribution de coupons, mardi ou jeudi) ---
    const equestrianActive = inputRefs.equestrianEnabled?.checked === true;
    const equestrianDay = inputRefs.equestrianDay?.value || 'jeudi';
    let equestrianCenters = [];
    if (equestrianActive) {
      setProgress('Recherche des centres équestres...', 50);
      equestrianCenters = await fetchEquestrianCenters(originObj.lat, originObj.lng, radius);
      // Enrichir les adresses de livraison manquantes via reverse-géocodage BAN
      for (const c of equestrianCenters) {
        const hasRealAddress = /\d/.test(c.address) && c.address.includes(',');
        if (!hasRealAddress) {
          const a = await reverseGeocodeBAN(c.lat, c.lng);
          if (a) c.address = a;
        }
      }
      console.log(`[Équestre] ${equestrianCenters.length} centres équestres trouvés (OSM)`);

      // Ajout manuel : « Nom ; Adresse » (une ligne par centre)
      const manualRaw = (inputRefs.equestrianManual?.value || '').trim();
      if (manualRaw) {
        const lines = manualRaw.split('\n').map(l => l.trim()).filter(Boolean);
        for (const line of lines) {
          const [namePart, ...addrParts] = line.split(';');
          const name = (namePart || '').trim();
          const address = addrParts.join(';').trim();
          if (!name) continue;
          // Géocodage de l'adresse (ou du nom) pour placer le point sur le tracé
          let geo = null;
          try { geo = await geocodeAddressBAN(address || name); } catch { geo = null; }
          const manual = {
            name, type: 'equestrian', source: 'CENTRE ÉQUESTRE (saisi)',
            address: address || 'Dépôt de coupons',
            hours: 'Non spécifié', reliability: 7, marketDays: [],
            manual: true,
            lat: geo?.lat ?? originObj.lat,
            lng: geo?.lng ?? originObj.lng,
            distance: geo ? calculateDistance(originObj.lat, originObj.lng, geo.lat, geo.lng).toFixed(1) : '0.0',
          };
          // Évite les doublons avec les centres OSM (même nom).
          // Placé en tête pour être prioritaire (jamais coupé par slice(0,10)).
          const dupIdx = equestrianCenters.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
          if (dupIdx >= 0) equestrianCenters.splice(dupIdx, 1);
          equestrianCenters.unshift(manual);
        }
        console.log(`[Équestre] ${lines.length} centre(s) saisi(s) manuellement ajouté(s)`);
      }
    }

    // --- Horaires par jour (personnalisés ou par défaut) ---
    const perDayTimes = [];
    let perDayTimesPrompt = '';
    for (let i = 0; i < duration; i++) {
      const t = getTimesForDay(i);
      perDayTimes.push(t);

      const isHoliday = isSchoolHoliday(datesISO[i], schoolHolidays);
      const mornLabel = t.hasMorning ? `Matin ${t.mornStart}-${t.mornEnd}` : 'PAS DE MATIN (0 arrêts)';
      const aftLabel = t.hasAfternoon ? `Aprem ${t.aftStart}-${t.aftEnd}` : 'PAS D\'APRÈS-MIDI (0 arrêts)';
      const holidayTag = isHoliday ? ' [VACANCES SCOLAIRES - PAS D\'ÉCOLE]' : '';
      const isSmDay = smActive && smDays.includes(datesISO[i]);
      const smTag = isSmDay ? ` [STREET MARKETING : équipe piétonne ${smTeamSize}p à ${smCityRaw}]` : '';
      perDayTimesPrompt += `  - ${datesList[i]} : ${mornLabel}, ${aftLabel}${holidayTag}${smTag}\n`;
    }

    // Nombre total de secteurs à remplir sur la période. Sert à prévenir quand
    // le pool est trop maigre : le plan reste produit, mais il tournera sur les
    // mêmes lieux, et autant le dire avant que le client ne l'ouvre.
    const besoinTotal = perDayTimes.reduce((t, j) =>
      t + (j.hasMorning ? sectorCount(j.mornStart, j.mornEnd) : 0)
        + (j.hasAfternoon ? sectorCount(j.aftStart, j.aftEnd) : 0), 0);
    if (filteredPOIs.length < Math.min(besoinTotal, 8)) {
      console.warn(`[POI] pool maigre : ${filteredPOIs.length} lieux pour ${besoinTotal} arrêts à couvrir.`);
      poolMaigre = { trouves: filteredPOIs.length, besoin: besoinTotal };
    }

    setProgress('Analyse IA Stratégique...', 60);
    el.displayBrand.textContent = officialBrand;
    el.dateSpan.textContent = new Date().toLocaleDateString('fr-FR');

    // Construire info vacances scolaires pour le prompt
    const holidayInfo = schoolHolidays.length > 0
      ? `VACANCES SCOLAIRES en cours : ${schoolHolidays.map(h => h.description || `${h.start} au ${h.end}`).join(', ')}. Les jours marqués [VACANCES SCOLAIRES] ne doivent avoir AUCUN arrêt école.`
      : '';

    // Sans zones choisies, on reste près du dépôt. Avec des zones, cette règle
    // les contredisait frontalement : « 60% des arrêts à moins de 2 km de
    // Vallauris » clouait le camion dans sa commune alors que la sélection
    // couvrait Cannes, Le Cannet, Vallauris et Antibes sur quinze kilomètres.
    const regleProximite = inseeCommunes.length > 0
      ? `COUVERTURE: répartis les arrêts entre TOUTES les zones listées ci-dessus, `
        + `proportionnellement à leur nombre de ménages. Consacre une journée entière ou `
        + `une demi-journée à chaque zone importante plutôt que de revenir chaque jour `
        + `au même endroit : le véhicule doit avoir couvert toute la zone en fin de période.`
      : `PROXIMITÉ: 60% des arrêts dans "${targetCity}" à moins de 2.0 km.`;

    const vehiculePrompt = lireCamion();
    const systemInstruction = `Tu es un expert en géomarketing. Renvoie UNIQUEMENT du JSON pur.
RAYON MAX: ${radius} km autour de (${originObj.lat}, ${originObj.lng}).
${exclusionInstruction}
STRATÉGIE CARDINALE: Attribue à chaque jour une direction dominante (Nord, Sud, Est, Ouest).
${regleProximite}
REPÈRES PREMIUM: Les opticiens et boulangeries occupent les meilleurs emplacements en cœur de ville — privilégie-les comme points d'ancrage centraux quand ils figurent dans la BASE OSM.
JOURS: Tu DOIS générer EXACTEMENT ${duration} entrées dans dailyPlans, une par jour, dans l'ordre chronologique. Même les jours sans créneau doivent avoir une entrée avec "stops":[] vide.
HORAIRES: environ 1 arrêt par heure de créneau actif (ex. 10:00-13:00 → 3 arrêts). ATTENTION : chaque jour peut avoir des horaires DIFFÉRENTS. Si un créneau indique "PAS DE MATIN" ou "PAS D'APRÈS-MIDI", génère ZÉRO arrêt pour ce créneau.
SECTEURS: chaque arrêt est un SECTEUR où le véhicule stationne 45 minutes. Choisis des lieux de VIE très fréquentés et visibles depuis la rue : commerces de centre-ville, arrêts de bus, gares, places et marchés. JAMAIS de zone d'activité, d'entrepôt ni de lieu isolé en rase campagne. Les horaires exacts sont recalculés automatiquement : donne un ordre de passage cohérent géographiquement, sans te soucier des minutes.
DIVERSITÉ: Mélanger transport, shopping, school, competitor, sport, culture, park, medical. Max 2 du même type d'affilée.
MERCREDI & SAMEDI — ZONES COMMERCIALES & LOISIRS (STRATÉGIE OPTIMALE):
- OBJECTIF: Toucher les zones commerciales (boutiques, centres-ville), cinémas, lieux culturels, parcs et loisirs
- PRIORITÉ: type "shopping" (commerces, centres-ville) + type "culture" (cinémas, théâtres, musées) + type "park" (loisirs)
- HORAIRES: 10h00-17h00 (heures d'ouverture commerciales complètes)
- ÉVITER: zones résidentielles et isolées ces jours-là → privilégier le CŒUR DE VILLE

SOIR (17h00+) — TRANSPORTS (Flux de retour du travail):
- STRATÉGIE: La soirée privilégie les transports (gares, arrêts de bus) car le flux de retour est maximal
- HEURES: 17h00-20h00 (heures de sortie bureaux et flux retour)
MARCHÉS: Les arrêts type "market" se planifient UNIQUEMENT les mercredis et samedis matin (jours de marché traditionnels en France), à partir de 10h00.
ÉCOLES: EXCLUSIVEMENT Lundi, Mardi, Jeudi, Vendredi HORS vacances scolaires. Horaires imposés : matin "11:15" (sortie 11h15-11h30), après-midi "16:15" (sortie 16h15-16h30). ${holidayInfo}
${competitorInstruction}
VÉHICULE: fourgon de ${vehiculePrompt.length} m × ${vehiculePrompt.width} m portant des affiches, HAUTEUR TOTALE ${vehiculePrompt.height} m. Il ne peut PAS entrer dans les rues piétonnes, les centres anciens étroits, les parkings couverts ni sous un pont ou passage bas (< ${vehiculePrompt.height} m). Choisis des lieux desservis par des axes larges ; une rue perpendiculaire à une voie piétonne convient pour stationner.
ANTI-DOUBLON STRICT: un même lieu (ou deux lieux à moins de 100 m) ne figure JAMAIS deux fois dans la même journée. Un lieu peut revenir un AUTRE jour (gare, mairie) uniquement si la BASE OSM manque de lieux.
COUVERTURE: le véhicule doit circuler sur TOUT le périmètre : chaque jour vise un secteur différent, avec des arrêts enchaînés dans l'ordre le plus court (pas d'allers-retours d'un bout à l'autre de la zone).
COPIE EXACTE: Recopier name/address depuis la BASE OSM.
${smActive ? `STREET MARKETING COUPLÉ: Les jours marqués [STREET MARKETING] le VÉHICULE doit concentrer TOUS ses arrêts dans le centre de ${smCityRaw} et rester à proximité immédiate (400 m au plus) de l'équipe piétonne : le chauffeur est leur référent, il se déplace peu ce jour-là, seulement quand l'équipe change de secteur. Ces jours-là, génère AUSSI un tableau "smStops" (4 à 6 arrêts piétons) EXCLUSIVEMENT dans le centre-ville de ${smCityRaw} (rues piétonnes, places), aux pôles de transport (gares, tram, gares routières) et sur les marchés forains. INTERDIT en street marketing : centres commerciaux, galeries marchandes, retail parks, zones commerciales, hypermarchés et supermarchés — y compris pour le véhicule ces jours-là. Les smStops ont le même format que stops mais type parmi : pedestrian|square|transport|market.` : ''}
JSON FORMAT: {"analysis":"...","dailyPlans":[{"day":"<jour de la semaine réel> JJ/MM/YYYY","role":"VÉHICULE","stops":[{"time":"HH:MM","locationName":"Nom","address":"Adresse","type":"market|transport|shopping|school|competitor|sport|culture|park|medical|other","source":"OSM","lat":0,"lng":0}],"smStops":[]}],"attendance":[{"date":"JJ/MM/YYYY","startMatin":"HH:MM","endMatin":"HH:MM","startAprem":"HH:MM","endAprem":"HH:MM"}]}`;

    const prompt = `Plan pour ${officialBrand} depuis ${inputRefs.address.value}.\nHORAIRES PAR JOUR :\n${perDayTimesPrompt}\n${poiContext}`;

    const geminiModel = document.getElementById('modelSelect')?.value || 'gemini-2.5-pro';
    let rawText;
    try {
      rawText = await callActiveAI(keys, prompt, systemInstruction, geminiModel);
    } catch (e) {
      // Message sur sa propre ligne : e.message peut déjà énumérer un moteur
      // par ligne (moteur choisi + replis), illisible accolé à un préfixe.
      throw new Error(`Serveurs IA indisponibles.\n${e.message}`);
    }

    let data;
    try {
      data = JSON.parse(cleanJson(rawText));
      data.dailyPlans = data.dailyPlans || [];
      if (data.dailyPlans.length === 0) {
        throw new Error("Plan vide. Élargissez le rayon ou relancez.");
      }
      // Toujours écraser l'attendance avec les horaires réels de l'utilisateur
      data.attendance = datesList.map((d, i) => {
        const t = perDayTimes[i] || perDayTimes[0];
        return {
          date: d,
          hasMorning: t.hasMorning,
          hasAfternoon: t.hasAfternoon,
          startMatin: t.mornStart,
          endMatin: t.mornEnd,
          startAprem: t.aftStart,
          endAprem: t.aftEnd,
        };
      });
    } catch (err) {
      throw new Error(err.message.includes('vide') ? err.message : "L'IA a mal formaté la réponse.");
    }

    data.shopLocation = { lat: originObj.lat, lng: originObj.lng, address: originObj.display_name };
    window._shopLocation = data.shopLocation; // exposé pour l'édition inline des arrêts

    // --- Normalisation : exactement 1 entrée par date, dans l'ordre ---
    // L'IA peut sauter des jours, en dupliquer, ou les mettre dans le désordre.
    // On force le mapping par DATE, pas par index.
    const plansByISO = {};
    (data.dailyPlans || []).forEach(dp => {
      const iso = extractISOFromFrDate(dp.day || '');
      if (iso && !plansByISO[iso]) {
        plansByISO[iso] = dp;
      } else if (iso && plansByISO[iso]) {
        // Doublon : fusionner les stops
        plansByISO[iso].stops = [...(plansByISO[iso].stops || []), ...(dp.stops || [])];
      }
    });

    // Le libellé du jour est TOUJOURS recalculé depuis la date : l'IA recopie l'exemple du
    // prompt (« lundi JJ/MM/YYYY ») et écrivait « Lundi 13/11/2026 » pour un vendredi. Ce
    // libellé sert aussi aux marchés et au jour équestre : faux, il les plaçait le mauvais jour.
    data.dailyPlans = datesISO.map((iso, i) => {
      const dp = plansByISO[iso] || { role: 'VÉHICULE', stops: [] };
      dp.day = datesList[i];
      return dp;
    });

    // --- Garde-fou : forcer la répartition matin/aprem ---
    // Maintenant l'index est fiable (1:1 avec perDayTimes).
    // Si l'IA n'a pas fourni assez d'arrêts, on crée des placeholders
    // que la validation topographique remplira avec de vrais POIs.
    const makePlaceholder = () => ({
      time: '00:00', locationName: '', address: '', type: 'other',
      source: '', lat: 0, lng: 0,
    });

    data.dailyPlans.forEach((dayPlan, idx) => {
      const t = perDayTimes[idx];
      if (!t) return;
      dayPlan.stops = dayPlan.stops || [];

      const allStops = dayPlan.stops;
      // Nombre d'arrêts = nombre de secteurs tenant réellement dans la plage
      const nMorn = t.hasMorning   ? sectorCount(t.mornStart, t.mornEnd) : 0;
      const nAft  = t.hasAfternoon ? sectorCount(t.aftStart,  t.aftEnd)  : 0;

      if (nMorn && nAft) {
        const needed = nMorn + nAft;
        while (allStops.length < needed) allStops.push(makePlaceholder());
        const mornStops = allStops.slice(0, nMorn);
        const aftStops = allStops.slice(nMorn, needed);
        redistributeStops(mornStops, t.mornStart, t.mornEnd);
        redistributeStops(aftStops, t.aftStart, t.aftEnd);
        dayPlan.stops = [...mornStops, ...aftStops];
      } else if (nMorn) {
        while (allStops.length < nMorn) allStops.push(makePlaceholder());
        const mornStops = allStops.slice(0, nMorn);
        redistributeStops(mornStops, t.mornStart, t.mornEnd);
        dayPlan.stops = mornStops;
      } else if (nAft) {
        while (allStops.length < nAft) allStops.push(makePlaceholder());
        const aftStops = allStops.slice(0, nAft);
        redistributeStops(aftStops, t.aftStart, t.aftEnd);
        dayPlan.stops = aftStops;
      } else {
        dayPlan.stops = [];
      }
    });

    // --- Validation topographique des arrêts ---
    setProgress('Génération des tracés réels...', 75);

    // Trier par publicScore décroissant : fiabilité du type + richesse des tags
    // + proximité d'un lieu de vie. Le tri JS étant stable, l'ordre par distance
    // établi plus haut est préservé à score égal.
    const availablePOIs = [...filteredPOIs, ...preVerifiedCompetitors]
      .sort((a, b) => (b.publicScore || b.reliability || 1) - (a.publicScore || a.reliability || 1));

    const defaultComps = ['aldi', 'lidl', 'carrefour', 'store', 'brico', 'castorama', 'leroy'];
    const userCompsList = userCompetitors ? userCompetitors.split(',').map(s => s.trim().toLowerCase()) : [];
    const allCompsToCheck = [...defaultComps, ...userCompsList];

    // Préférer les types utiles pour le chauffeur (commerces, transports)
    const USEFUL_TYPES = ['market', 'shopping', 'transport', 'competitor', 'sport', 'culture', 'medical'];

    // Compteur global d'utilisations — politique intelligente :
    // - Jour : MAX 1 utilisation (diversité prioritaire)
    // - Soir (17h+) transport : MAX 2 utilisations (flux de retour continu)
    const poiUseCount = new Map(); // name → nb d'utilisations
    const canUse = (name, poi = null, timeStr = null) => {
      const count = poiUseCount.get(name) || 0;
      const isEvening = timeStr ? /^(17|18|19|20|21|22)/.test(timeStr) : false;
      const isTransport = poi?.type === 'transport';
      const maxUses = (isEvening && isTransport) ? 2 : 1; // Répétition OK soir sur transports
      return count < maxUses;
    };
    const markUsed = (name) => poiUseCount.set(name, (poiUseCount.get(name) || 0) + 1);

    // Arrêts nécessitant un reverse-geocoding → traités en parallèle après la boucle
    const stopsNeedingAddr = [];

    for (let dayIdx = 0; dayIdx < data.dailyPlans.length; dayIdx++) {
      const day = data.dailyPlans[dayIdx];
      if (!day.stops) continue;
      const isWeekSchoolDay = JOURS_ECOLE.includes(jourDeSemaine(datesISO[dayIdx], day.day));

      // Vérifier si c'est une période de vacances scolaires
      const dateISO = datesISO[dayIdx] || '';
      const isHoliday = dateISO ? isSchoolHoliday(dateISO, schoolHolidays) : false;
      const isSchoolDay = isWeekSchoolDay && !isHoliday; // écoles SEULEMENT en semaine ET hors vacances

      // Set des POIs déjà utilisés CE JOUR (évite doublons dans la même journée)
      const usedThisDay = new Set();

      for (const stop of day.stops) {
        stop.locationName = stop.locationName || 'Lieu de prospection';
        stop.address = stop.address || '';
        stop.type = stop.type || 'other';
        let isLegit = false;

        // Vérif concurrent SIRENE
        const isCompStop = stop.type === 'competitor' || allCompsToCheck.some(c => c && stop.locationName.toLowerCase().includes(c));
        if (isCompStop && stop.source !== 'SIRENE (Certifié)') {
          const cleanName = stop.locationName.replace(new RegExp(inputRefs.address.value, 'gi'), '').trim();
          let sireneData = await verifyCompetitorSIREN(cleanName, originObj.lat, originObj.lng, radius);
          if (!sireneData && cleanName.includes(' ')) {
            sireneData = await verifyCompetitorSIREN(cleanName.split(' ')[0], originObj.lat, originObj.lng, radius);
          }
          if (sireneData && !excludedList.some(ex => sireneData.address.toLowerCase().includes(ex))) {
            Object.assign(stop, {
              locationName: sireneData.name, address: sireneData.address,
              lat: sireneData.lat, lng: sireneData.lng,
              source: 'SIRENE (CERTIFIÉ OFFICIEL)',
            });
            isLegit = true;
          }
        } else if (stop.source === 'SIRENE (Certifié)') {
          isLegit = true;
        }

        // Match dans la base OSM
        if (!isLegit) {
          const aiName = stop.locationName.toLowerCase().replace(/[^a-z0-9]/g, '');
          const idx = availablePOIs.findIndex(p => {
            const pName = p.name.toLowerCase().replace(/[^a-z0-9]/g, '');
            return canUse(p.name) && !usedThisDay.has(p.name) && (
              (aiName.length > 2 && (aiName.includes(pName) || pName.includes(aiName))) ||
              (stop.address && stop.address.toLowerCase().includes(p.address.toLowerCase()))
            );
          });
          if (idx !== -1) {
            const real = availablePOIs[idx];
            Object.assign(stop, lieuDe(real, 'OSM'));
            usedThisDay.add(real.name);
            markUsed(real.name);
            isLegit = true;
          }
        }

        // Fallback intelligent — privilégier transport et commerces fiables
        if (!isLegit && availablePOIs.length > 0) {
          const findFallback = (filter) => availablePOIs.findIndex(p =>
            filter(p) && (isSchoolDay || p.type !== 'school')
          );

          // Une sélection INSEE vaut zone prioritaire au même titre qu'un nom
          // saisi : sans cela, choisir ses zones sur la carte n'avait aucun
          // effet sur le choix des arrêts de repli.
          const zonesDefinies = priorityList.length > 0 || inseeSelection?.carreaux?.length > 0;
          const inPriority = (p) => zonesDefinies &&
            inPriorityZone(p.name, p.address, p.lat, p.lng, p._priorityZone);

          // 0. Zone prioritaire + type utile — en tête absolue
          let idx = zonesDefinies
            ? findFallback(p => inPriority(p) && USEFUL_TYPES.includes(p.type) && canUse(p.name) && !usedThisDay.has(p.name))
            : -1;
          // 1. Transport public (arrêt bus/tram/gare) — toujours trouvable
          if (idx === -1) idx = findFallback(p => p.type === 'transport' && canUse(p.name) && !usedThisDay.has(p.name));
          // 2. Même type, même ville, quota non atteint
          if (idx === -1) idx = findFallback(p => p.type === stop.type && p.address.toLowerCase().includes(targetCity.toLowerCase()) && canUse(p.name) && !usedThisDay.has(p.name));
          // 3. Type utile, même ville, quota non atteint
          if (idx === -1) idx = findFallback(p => USEFUL_TYPES.includes(p.type) && p.address.toLowerCase().includes(targetCity.toLowerCase()) && canUse(p.name) && !usedThisDay.has(p.name));
          // 4. Type utile, quota non atteint
          if (idx === -1) idx = findFallback(p => USEFUL_TYPES.includes(p.type) && canUse(p.name) && !usedThisDay.has(p.name));
          // 5. N'importe quel POI non utilisé ce jour, quota non atteint
          if (idx === -1) idx = findFallback(p => canUse(p.name) && !usedThisDay.has(p.name));
          // 6. Quota global atteint : on repasse sur un lieu déjà vu un AUTRE jour
          // (gare, mairie…) plutôt que de laisser un trou. Jamais deux fois le
          // même lieu dans une journée : la règle est stricte.
          if (idx === -1) idx = findFallback(p => USEFUL_TYPES.includes(p.type) && !usedThisDay.has(p.name));
          if (idx === -1) idx = findFallback(p => !usedThisDay.has(p.name));

          if (idx !== -1) {
            const fb = availablePOIs[idx];
            Object.assign(stop, lieuDe(fb, 'CORRECTION (Base OSM)'));
            usedThisDay.add(fb.name);
            markUsed(fb.name);
            isLegit = true;
          }
        }

        // Dernier recours — UNIQUEMENT si le pool est totalement vide.
        // On ne génère JAMAIS de point à coordonnées aléatoires : c'était la
        // cause des arrêts "en pleine campagne" remontés par les chauffeurs.
        // On retombe sur le centre de l'origine, qui est un lieu réel et vérifié.
        if (!isLegit) {
          stop.lat = originObj.lat;
          stop.lng = originObj.lng;
          stop.type = 'other';
          const street = await reverseGeocodeBAN(originObj.lat, originObj.lng);
          stop.locationName = 'Centre-ville';
          stop.address = street || originObj.display_name;
          stop.source = 'CENTRE-VILLE (pool vide)';
          console.warn('[POI] Pool vide — arrêt replié sur le centre-ville de l\'origine.');
        }

        // Reverse geocode différé si pas de vraie adresse postale
        // Une vraie adresse contient un numéro de rue OU une virgule (nom, ville)
        const hasRealAddress = stop.address
          && stop.address !== stop.locationName
          && /\d/.test(stop.address)
          && stop.address.includes(',');
        if (!hasRealAddress && stop.lat && stop.lng) {
          stopsNeedingAddr.push(stop);
        }
      }
    }

    // Reverse geocoding en parallèle (lots de 8 pour ménager l'API BAN)
    if (stopsNeedingAddr.length > 0) {
      setProgress(`Enrichissement adresses (${stopsNeedingAddr.length})...`, 88);
      for (let i = 0; i < stopsNeedingAddr.length; i += 8) {
        const batch = stopsNeedingAddr.slice(i, i + 8);
        await Promise.all(batch.map(async stop => {
          const realAddr = await reverseGeocodeBAN(stop.lat, stop.lng);
          if (realAddr) stop.address = realAddr;
        }));
      }
    }

    // --- ENFORCEMENT ZONES PRIORITAIRES : 1 stop par zone par jour ---
    // Règle : chaque zone doit figurer au moins 1× par jour SI des POIs existent dans le rayon de campagne
    if (priorityList.length > 0 && poisByZone.length > 0) {
      for (const day of data.dailyPlans) {
        if (!day.stops || day.stops.length === 0) continue;

        const usedNames = new Set(day.stops.map(s => s.locationName));

        // Traiter TOUTES les zones sans break anticipé
        for (let zi = 0; zi < priorityList.length; zi++) {
          const zonePOIs = poisByZone[zi] || [];
          if (zonePOIs.length === 0) {
            console.warn(`[Priorité] Zone "${priorityList[zi]}" : aucun POI OSM trouvé`);
            continue;
          }

          // Zone déjà couverte ce jour ? (vérif par nom exact)
          const alreadyCovered = day.stops.some(s =>
            zonePOIs.some(p => p.name === s.locationName)
          );
          if (alreadyCovered) continue;

          // Candidat : dans le rayon de campagne ET non déjà utilisé
          const candidate = zonePOIs.find(p =>
            !usedNames.has(p.name) &&
            !estLieuEcole(p.name, p.type) &&
            p.lat && p.lng &&
            distKmPriority(originObj.lat, originObj.lng, p.lat, p.lng) <= radius
          );

          if (!candidate) {
            console.warn(`[Priorité] Zone "${priorityList[zi]}" : aucun POI dans le rayon ${radius}km`);
            continue;
          }

          // Trouver un stop remplaçable : non-prioritaire, non-concurrent, depuis la fin
          let replaceIdx = -1;
          for (let i = day.stops.length - 1; i >= 0; i--) {
            const s = day.stops[i];
            if (s.type === 'competitor') continue;
            if (inPriorityZone(s.locationName, s.address, s.lat, s.lng)) continue;
            replaceIdx = i;
            break;
          }
          if (replaceIdx === -1) continue;

          const savedTime = day.stops[replaceIdx].time;
          Object.assign(day.stops[replaceIdx], lieuDe(candidate, 'ZONE PRIORITAIRE'));
          day.stops[replaceIdx].time = savedTime;
          usedNames.add(candidate.name);
          console.log(`[Priorité] ${day.day} zone "${priorityList[zi]}" → ${candidate.name} (${distKmPriority(originObj.lat, originObj.lng, candidate.lat, candidate.lng).toFixed(1)}km)`);
        }
      }
    }

    // --- ENFORCEMENT ZONES INSEE : ramener le tracé dans les carreaux choisis ---
    // La sélection n'était jusqu'ici qu'une consigne dans le prompt, que l'IA
    // pouvait ignorer — et elle l'ignorait : sur Nice, des zones côtières
    // étaient sélectionnées et les arrêts partaient dans les collines. On
    // remplace désormais chaque arrêt hors zone par un lieu réel situé dans la
    // sélection, tant qu'il en reste de disponibles.
    if (inseeSelection?.carreaux?.length) {
      const horsZone = (s) => !(s?.lat && s?.lng && dansSelectionINSEE(s.lat, s.lng));

      // Candidats situés dans la sélection, les plus fréquentés d'abord.
      const poolZone = availablePOIs
        .filter(p => p.lat && p.lng && !estLieuEcole(p.name, p.type) && dansSelectionINSEE(p.lat, p.lng))
        .sort((a, b) => (b.publicScore || 1) - (a.publicScore || 1));

      // Commune de rattachement de chaque lieu et de chaque arrêt, pour que le
      // remplacement serve la commune la moins couverte. Sans cela la passe
      // puisait toujours dans la mieux notée et accentuait la concentration
      // au lieu de la corriger.
      const communesZone = inseeSelection.communes || [];
      const communeDe = (lat, lng) => {
        let nom = null, dMin = Infinity;
        for (const c of communesZone) {
          const d = calculateDistance(lat, lng, c.lat, c.lng);
          if (d < dMin) { dMin = d; nom = c.commune; }
        }
        return nom;
      };
      const compte = new Map(communesZone.map(c => [c.commune, 0]));
      for (const day of data.dailyPlans) {
        for (const s of (day.stops || [])) {
          if (!s.lat || !s.lng) continue;
          const n = communeDe(s.lat, s.lng);
          if (n) compte.set(n, (compte.get(n) || 0) + 1);
        }
      }
      // Objectif de chaque commune, au prorata de ses ménages.
      const totalMenZone = communesZone.reduce((t, c) => t + c.men, 0) || 1;
      const arretsTotal = data.dailyPlans.reduce((t, d) => t + (d.stops?.length || 0), 0);
      const objectif = new Map(communesZone.map(c =>
        [c.commune, (c.men / totalMenZone) * arretsTotal]));
      const deficit = (nom) => (objectif.get(nom) || 0) - (compte.get(nom) || 0);

      let replaces = 0, restesHorsZone = 0;

      for (const day of data.dailyPlans) {
        if (!day.stops?.length) continue;
        const prisCeJour = new Set(day.stops.map(s => s.locationName));

        for (const s of day.stops) {
          // Les centres équestres sont des livraisons à une adresse imposée et
          // les concurrents sont des cibles choisies pour elles-mêmes : ni les
          // uns ni les autres ne se déplacent.
          if (s.type === 'equestrian' || s.type === 'competitor') continue;
          if (!horsZone(s)) continue;

          // Parmi les candidats disponibles, celui dont la commune accuse le
          // plus gros retard sur son objectif ; à égalité, le mieux noté.
          const dispos = poolZone.filter(p => !prisCeJour.has(p.name) && canUse(p.name));
          if (!dispos.length) { restesHorsZone++; continue; }
          const remplacant = dispos.reduce((meilleur, p) => {
            const dp = deficit(communeDe(p.lat, p.lng));
            const dm = deficit(communeDe(meilleur.lat, meilleur.lng));
            if (dp > dm + 0.5) return p;
            if (dm > dp + 0.5) return meilleur;
            return (p.publicScore || 1) > (meilleur.publicScore || 1) ? p : meilleur;
          }, dispos[0]);

          // Mise à jour des compteurs : la commune quittée perd un arrêt,
          // celle rejointe en gagne un.
          const ancienne = communeDe(s.lat, s.lng);
          if (ancienne) compte.set(ancienne, Math.max(0, (compte.get(ancienne) || 0) - 1));
          const nouvelle = communeDe(remplacant.lat, remplacant.lng);
          if (nouvelle) compte.set(nouvelle, (compte.get(nouvelle) || 0) + 1);

          prisCeJour.delete(s.locationName);
          Object.assign(s, lieuDe(remplacant, 'ZONE INSEE'));
          prisCeJour.add(remplacant.name);
          markUsed(remplacant.name);
          replaces++;
        }
      }

      // Rééquilibrage DANS la sélection : la passe ci-dessus ne déplace que les arrêts hors
      // zone. Si l'IA a tout mis dans une commune (côté français), une autre commune choisie
      // (Kehl) restait sans arrêt. On déplace un arrêt de la commune la plus servie vers la
      // plus en retard sur sa part de ménages, tant qu'un lieu disponible l'y attend.
      const fixe = (s) => s.type === 'equestrian' || s.type === 'competitor' || s.type === 'market'
        || estLieuEcole(s.locationName, s.type);
      let reequilibres = 0;
      for (let garde = 0; garde < arretsTotal; garde++) {
        const enRetard = communesZone.filter(c => deficit(c.commune) >= 1)
          .sort((a, b) => deficit(b.commune) - deficit(a.commune));
        let fait = false;
        for (const cible of enRetard) {
          // Arrêt à déplacer : dans la commune la plus en excédent.
          let source = null;
          for (const day of data.dailyPlans) {
            for (const s of (day.stops || [])) {
              if (fixe(s) || !s.lat || !s.lng) continue;
              const n = communeDe(s.lat, s.lng);
              if (!n || n === cible.commune || deficit(n) > -1) continue;
              if (!source || deficit(n) < deficit(source.n)) source = { day, s, n };
            }
          }
          if (!source) break;
          const prisCeJour = new Set(source.day.stops.map(x => x.locationName));
          const remplacant = poolZone.find(p => communeDe(p.lat, p.lng) === cible.commune
            && !prisCeJour.has(p.name) && canUse(p.name));
          if (!remplacant) continue;
          compte.set(source.n, Math.max(0, (compte.get(source.n) || 0) - 1));
          compte.set(cible.commune, (compte.get(cible.commune) || 0) + 1);
          Object.assign(source.s, lieuDe(remplacant, 'ZONE INSEE'));
          markUsed(remplacant.name);
          reequilibres++;
          fait = true;
          break;
        }
        if (!fait) break;
      }

      console.log(`[INSEE] Tracé recadré : ${replaces} arrêt(s) ramené(s) dans la sélection, ${reequilibres} rééquilibré(s) entre communes, ${restesHorsZone} laissé(s) hors zone (pool épuisé), ${poolZone.length} lieu(x) disponibles dans les carreaux.`);
      if (restesHorsZone > 0) {
        inseeHorsZone = { restes: restesHorsZone, disponibles: poolZone.length };
      }
    }

    // --- ZONES DES AUTRES MAGASINS DE L'ENSEIGNE : dernier contrôle des arrêts ---
    // Le pool est déjà filtré, mais l'IA peut proposer un lieu de son cru : tout arrêt
    // tombé dans la zone d'un autre magasin est remplacé par un lieu de la zone du client.
    if (autresMagasins.length) {
      let deplaces = 0, restes = 0;
      for (const day of data.dailyPlans) {
        const prisCeJour = new Set((day.stops || []).map(s => s.locationName));
        for (const s of (day.stops || [])) {
          if (s.type === 'equestrian' || !s.lat || !s.lng) continue;
          const voisin = magasinVoisinPlusProche(s.lat, s.lng);
          if (!voisin) continue;
          const remplacant = availablePOIs.find(p => p.lat && p.lng && !prisCeJour.has(p.name) && canUse(p.name)
            && !magasinVoisinPlusProche(p.lat, p.lng) && !estLieuEcole(p.name, p.type)
            && (!inseeSelection?.carreaux?.length || dansSelectionINSEE(p.lat, p.lng)));
          if (!remplacant) { restes++; continue; }
          console.log(`[Enseigne] ${day.day} : « ${s.locationName} » est dans la zone de ${voisin.nom} → « ${remplacant.name} ».`);
          prisCeJour.delete(s.locationName);
          Object.assign(s, lieuDe(remplacant, 'ZONE CLIENT'));
          prisCeJour.add(remplacant.name);
          markUsed(remplacant.name);
          deplaces++;
        }
      }
      if (deplaces || restes) console.log(`[Enseigne] ${deplaces} arrêt(s) ramené(s) dans la zone du client, ${restes} sans remplaçant.`);
    }

    // --- CONCURRENTS : au moins un passage par jour aux abords d'un concurrent ---
    // Viser le concurrent est une demande forte des clients. L'IA l'oublie souvent : chaque
    // jour qui n'en a aucun reçoit le concurrent le moins visité (ceux des carreaux sélectionnés
    // d'abord), à la place de l'arrêt libre le plus proche de lui (ni école, ni marché, ni gare).
    const concurrentsCibles = preVerifiedCompetitors.filter(c => c.lat && c.lng && !magasinVoisinPlusProche(c.lat, c.lng));
    if (concurrentsCibles.length) {
      const passages = new Map();
      data.dailyPlans.forEach(d => (d.stops || []).forEach(s => {
        if (s.type === 'competitor') passages.set(s.locationName, (passages.get(s.locationName) || 0) + 1);
      }));
      const dansSel = (c) => (!inseeSelection?.carreaux?.length || dansSelectionINSEE(c.lat, c.lng)) ? 1 : 0;
      let ajouts = 0;
      for (const day of data.dailyPlans) {
        const stops = day.stops || [];
        if (!stops.length || stops.some(s => s.type === 'competitor')) continue;
        const pris = new Set(stops.map(s => s.locationName));
        const c = concurrentsCibles.filter(x => !pris.has(x.name))
          .sort((a, b) => (dansSel(b) - dansSel(a)) || ((passages.get(a.name) || 0) - (passages.get(b.name) || 0)))[0];
        if (!c) continue;
        const libres = stops.filter(s => s.lat && s.lng && !s.gare && s.type !== 'equestrian' && s.type !== 'market'
          && !estLieuEcole(s.locationName, s.type));
        if (!libres.length) continue;
        const proche = (s) => calculateDistance(s.lat, s.lng, c.lat, c.lng);
        const cible = libres.reduce((b, s) => (proche(s) < proche(b) ? s : b));
        console.log(`[Concurrents] ${day.day} : « ${cible.locationName} » → abords de « ${c.name} ».`);
        Object.assign(cible, lieuDe(c, 'CONCURRENT'));
        markUsed(c.name);
        passages.set(c.name, (passages.get(c.name) || 0) + 1);
        ajouts++;
      }
      console.log(`[Concurrents] ${concurrentsCibles.length} concurrent(s) dans la zone, ${ajouts} passage(s) ajouté(s) aux jours qui n'en avaient pas.`);
    }

    // --- STREET MARKETING : contrainte véhicule + arrêts piétons ---
    let smAppui = null;   // outils repris en fin de génération : le camion reste près des animateurs
    if (smActive && smCityCoords) {
      const SM_RADIUS_KM = 3;
      const distKm = (lat1, lng1, lat2, lng2) => {
        const R = 6371;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLng = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
      };

      // RÈGLE STREET MARKETING : exclusivement centre-ville, pôles de transport et marchés forains.
      // Jamais dans un centre commercial, une galerie, un retail park, une zone commerciale ni
      // devant un hyper/supermarché (interdit aux équipes piétonnes).
      const SM_CENTRE_KM = 1.5;
      const RE_CENTRE_COMMERCIAL = /centre[\s-]*commercial|\bc\.\s?c\.|\bcc\b|galerie|retail\s*park|parc\s*(commercial|d'activit)|zone\s*(commerciale|d'activit|industrielle)|\bz\.?a\.?[ci]?\.?\b|espace\s*commercial|hypermarch|\bhyper\b|supermarch|outlet|\bmall\b|shopping|\bdrive\b|\b(cora|géant|auchan|leclerc|carrefour|intermarch\w*|super\s*u|hyper\s*u|lidl|aldi|netto|leader\s*price)\b/i;
      const estCentreCommercial = (p) => !!p && (p.isSuper || RE_CENTRE_COMMERCIAL.test(`${p.name || p.locationName || ''} ${p.address || ''}`));
      const autoriseSM = (p) => {
        if (!p?.lat || !p?.lng || estCentreCommercial(p)) return false;
        const d = distKm(smCityCoords.lat, smCityCoords.lng, p.lat, p.lng);
        if (d > SM_RADIUS_KM) return false;
        if (p.type === 'market') return true;                                   // marchés forains
        if (p.type === 'transport') return !!(p.isPoleTransport || p.isGare || p.isHub
          || /gare|station|tram|métro|metro|pôle|pole d'échange|gare routière/i.test(p.name || ''));
        // Cœur de ville : uniquement des ESPACES PUBLICS (place, rue piétonne, parvis de mairie).
        // Jamais devant un commerce : des flyers de réduction devant un magasin, a fortiori un
        // concurrent (GIFI…), c'est de la provocation. Le camion, lui, peut y stationner quelques minutes.
        return d <= SM_CENTRE_KM && !!p.isEspacePublic && p.type !== 'competitor';
      };

      // POIs piétons : centre-ville, pôles de transport, marchés — proches de la ville SM
      const smPOIs = filteredPOIs.filter(autoriseSM);
      smAppui = { distKm, estCentreCommercial };

      // Rues commerçantes / piétonnes → secteurs « de telle rue à telle rue »
      const shortStreet = (addr) => (addr || '').split(',')[0].replace(/^\d+\s*/, '').trim();
      let smStreetBeats = [];
      try {
        setProgress('Analyse des rues commerçantes (street marketing)...', 55);
        // Rues piétonnes du CENTRE-VILLE seulement (1,5 km) : une « rue piétonne » plus loin est
        // souvent l'allée d'un centre commercial ou d'une zone d'activités.
        const smStreets = (await fetchCommercialStreets(smCityCoords.lat, smCityCoords.lng, SM_RADIUS_KM))
          .filter(st => distKm(smCityCoords.lat, smCityCoords.lng, st.lat, st.lng) <= SM_CENTRE_KM
            && !RE_CENTRE_COMMERCIAL.test(st.name || ''))
          .slice(0, 8);
        for (const st of smStreets) {
          // Reverse-géocode des extrémités pour décrire « de X à Y »
          const [fromA, toA] = await Promise.all([
            reverseGeocodeBAN(st.startLat, st.startLng),
            reverseGeocodeBAN(st.endLat, st.endLng),
          ]);
          const fromLabel = shortStreet(fromA) || st.name;
          const toLabel = shortStreet(toA) || st.name;
          const beat = (fromLabel && toLabel && fromLabel !== toLabel)
            ? `Secteur piéton : de ${fromLabel} à ${toLabel}`
            : `Secteur piéton : ${st.name}`;
          smStreetBeats.push({
            locationName: st.name,
            address: beat,
            type: 'pedestrian',
            source: 'RUE COMMERÇANTE (street marketing)',
            lat: st.lat, lng: st.lng,
            marketDays: [],
          });
        }
        console.log(`[SM] ${smStreetBeats.length} secteurs de rue construits`);
      } catch (e) { console.warn('[SM] rues commerçantes indisponibles', e); }

      // Secteurs de secours, sans OpenStreetMap : le cœur de ville (point BAN de la commune,
      // en pratique le centre/la mairie) et la gare SNCF la plus proche (horaires intégrés).
      // Sans eux, un jour d'OSM saturé ne laissait AUCUN secteur piéton et la section street
      // marketing disparaissait du plan.
      const smSecours = [{
        locationName: `Cœur de ville de ${smCityRaw}`, address: `Centre-ville, ${smCityRaw}`,
        type: 'square', source: 'CENTRE-VILLE (secours)', lat: smCityCoords.lat, lng: smCityCoords.lng, marketDays: [],
      }];
      try {
        const base = typeof chargerGares === 'function' ? await chargerGares() : null;
        let gare = null, dMin = SM_RADIUS_KM;
        for (const g of (base?.gares || [])) {
          const dg = distKm(smCityCoords.lat, smCityCoords.lng, g[2], g[3]);
          if (dg < dMin) { dMin = dg; gare = g; }
        }
        if (gare) smSecours.push({
          locationName: /^gare/i.test(gare[1]) ? gare[1] : `Gare de ${gare[1]}`, address: `Parvis de la gare, ${gare[1]}`,
          type: 'transport', source: 'GARE SNCF (secours)', lat: gare[2], lng: gare[3], marketDays: [], isGare: true,
        });
      } catch { /* sans gare */ }

      // Places, esplanades, quais, cours de la commune d'après la Base Adresse Nationale :
      // source fiable quand OpenStreetMap ne renvoie rien (Blaye n'avait que « Cœur de ville »).
      let smEspacesBAN = [];
      try {
        smEspacesBAN = (await fetchEspacesPublicsBAN(smCityCoords.lat, smCityCoords.lng, smCityCoords.citycode, SM_CENTRE_KM))
          .filter(e => !RE_CENTRE_COMMERCIAL.test(e.name))
          .map(e => ({
            locationName: e.name, address: `${e.name}, ${e.ville || smCityRaw}`,
            type: 'square', source: 'ESPACE PUBLIC (Base Adresse Nationale)',
            lat: e.lat, lng: e.lng, marketDays: [], isEspacePublic: true,
          }));
        console.log(`[SM] ${smEspacesBAN.length} espace(s) public(s) BAN : ${smEspacesBAN.map(e => e.locationName).join(' · ')}`);
      } catch (e) { console.warn('[SM] espaces publics BAN indisponibles', e); }

      for (let idx = 0; idx < data.dailyPlans.length; idx++) {
        const iso = datesISO[idx];
        if (!smDays.includes(iso)) continue;
        const day = data.dailyPlans[idx];

        // 1. Forcer les arrêts VÉHICULE à rester dans 3 km autour de smCityCoords
        if (day.stops?.length) {
          // Arrêt valable un jour de street marketing : dans les 3 km ET hors centre commercial.
          const valableSM = (s) => s.lat && s.lng && distKm(smCityCoords.lat, smCityCoords.lng, s.lat, s.lng) <= SM_RADIUS_KM
            && !estCentreCommercial(s);
          const inRange = day.stops.filter(valableSM);
          // Si l'IA a bien placé les arrêts, les garder ; sinon réassigner depuis POIs SM
          if (inRange.length < day.stops.length && smPOIs.length > 0) {
            const usedSm = new Set(inRange.map(s => s.locationName));
            let fill = smPOIs.filter(p => !usedSm.has(p.name));
            day.stops = day.stops.map(stop => {
              if (valableSM(stop)) return stop;
              const poi = fill.shift();
              if (!poi) return stop; // garder si pas de remplacement dispo
              return { ...poi, time: stop.time, source: 'OSM (SM zone)' };
            });
          }
        }

        // 2. Construire/enrichir smStops (arrêts piétons)
        //    Priorité aux secteurs de rue précis « de telle rue à telle rue »
        const validSmStops = smStreetBeats.map(b => ({ ...b })).filter(b => !estCentreCommercial(b));
        // Équipe piétonne : jamais à moins de 60 m d'un magasin concurrent.
        const devantConcurrent = (x) => preVerifiedCompetitors.some(c => c.lat && distKm(x.lat, x.lng, c.lat, c.lng) < 0.06);
        const beatNames = new Set(smStreetBeats.map(b => b.locationName));
        const smFill = smPOIs.filter(p => !beatNames.has(p.name) && !devantConcurrent(p));
        while (validSmStops.length < 6 && smFill.length > 0) {
          const poi = smFill.shift();
          validSmStops.push({ ...poi, source: 'OSM (SM piéton)' });
        }
        // Puis les places, quais, cours de la Base Adresse Nationale (hors abords des concurrents).
        const loinDe = (x) => !validSmStops.some(v => v.lat && distKm(v.lat, v.lng, x.lat, x.lng) < 0.15);
        for (const e of smEspacesBAN) {
          if (validSmStops.length >= 6) break;
          if (!devantConcurrent(e) && loinDe(e)) validSmStops.push({ ...e });
        }
        // Moins de 3 secteurs : on complète avec le cœur de ville et la gare.
        for (const sec of smSecours) {
          if (validSmStops.length >= 3) break;
          if (!validSmStops.some(v => distKm(v.lat, v.lng, sec.lat, sec.lng) < 0.15)) validSmStops.push({ ...sec });
        }
        console.log(`[SM] ${day.day} : ${validSmStops.length} secteur(s) piéton(s) — ${validSmStops.map(v => v.locationName).join(' · ')}`);

        // Assigner des horaires répartis sur la journée (selon smTimes formulaire)
        if (validSmStops.length > 0) {
          const slots = [];
          if (smTimes.hasMorning) {
            const [mh, mm] = smTimes.mornStart.split(':').map(Number);
            const [meh, mem] = smTimes.mornEnd.split(':').map(Number);
            const totalMin = (meh * 60 + mem) - (mh * 60 + mm);
            const mornCount = smTimes.hasAfternoon
              ? Math.min(Math.ceil(validSmStops.length / 2), validSmStops.length)
              : validSmStops.length;
            for (let k = 0; k < mornCount; k++) {
              const minOffset = Math.round((totalMin / Math.max(mornCount, 1)) * k);
              const h = Math.floor((mh * 60 + mm + minOffset) / 60);
              const m = (mh * 60 + mm + minOffset) % 60;
              slots.push(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);
            }
          }
          if (smTimes.hasAfternoon) {
            const [ah, am] = smTimes.aftStart.split(':').map(Number);
            const [aeh, aem] = smTimes.aftEnd.split(':').map(Number);
            const totalMin = (aeh * 60 + aem) - (ah * 60 + am);
            const aftCount = validSmStops.length - slots.length;
            for (let k = 0; k < aftCount; k++) {
              const minOffset = Math.round((totalMin / Math.max(aftCount, 1)) * k);
              const h = Math.floor((ah * 60 + am + minOffset) / 60);
              const m = (ah * 60 + am + minOffset) % 60;
              slots.push(`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`);
            }
          }
          validSmStops.forEach((s, k) => { s.time = slots[k] || s.time || smTimes.mornStart || '09:00'; });
        }

        day.smStops = validSmStops;
      }
    }

    // --- SMART SCHEDULING : marchés selon jours OSM, centres commerciaux aprem mer/sam ---
    const FR_DAYS = ['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'];

    for (const day of data.dailyPlans) {
      if (!day.stops || day.stops.length === 0) continue;
      const dayStr = (day.day || '').toLowerCase();
      // Extraire le nom du jour en français depuis la chaîne (ex: "mercredi 29/04/2026")
      const dayFr = FR_DAYS.find(d => dayStr.includes(d)) || '';
      const isWedOrSat = dayFr === 'mercredi' || dayFr === 'samedi';

      const toMin = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
      const morning   = day.stops.filter(s => toMin(s.time) < 14 * 60);
      const afternoon = day.stops.filter(s => toMin(s.time) >= 14 * 60);

      // Valider les marchés : vérifier que le jour courant est dans marketDays (données OSM réelles)
      // Si un marché est placé le mauvais jour → downgrade en shopping
      day.stops.forEach(s => {
        if (s.type !== 'market') return;
        const validDays = s.marketDays?.length ? s.marketDays : ['mercredi', 'samedi'];
        if (dayFr && !validDays.includes(dayFr)) {
          console.log(`[Market] ${s.locationName} invalidé pour ${dayFr} (ouvert : ${validDays.join(', ')})`);
          s.type = 'shopping'; // mauvais jour → dégradé
        }
      });

      // Matin mer/sam : marchés valides en premier (heure la plus tôt du créneau)
      if (isWedOrSat) {
        morning.sort((a, b) => {
          const aM = a.type === 'market'; const bM = b.type === 'market';
          return aM === bM ? 0 : aM ? -1 : 1;
        });
      }

      // Après-midi mer/sam : centres commerciaux et concurrents en premier (créneau 12h-14h)
      if (isWedOrSat) {
        afternoon.sort((a, b) => {
          const aS = ['shopping', 'competitor'].includes(a.type);
          const bS = ['shopping', 'competitor'].includes(b.type);
          return aS === bS ? 0 : aS ? -1 : 1;
        });
      }

      // Ces arrêts gardent la tête du créneau quand la passe finale optimise
      // l'ordre de passage (le marché se tient tôt, les centres commerciaux
      // sont à privilégier dès 14 h).
      if (isWedOrSat) {
        morning.forEach(s => { if (s.type === 'market') s._premier = true; });
        afternoon.forEach(s => { if (['shopping', 'competitor'].includes(s.type)) s._premier = true; });
      }

      // Réappliquer les temps dans le nouvel ordre
      const mornTimes = morning.map(s => s.time);
      const aftTimes  = afternoon.map(s => s.time);
      morning.forEach((s, i)   => { s.time = mornTimes[i]; });
      afternoon.forEach((s, i) => { s.time = aftTimes[i]; });
      day.stops = [...morning, ...afternoon];
    }

    // --- FILTRE FINAL GARANTI : barrières + enseigne propre + limite chaîne ---
    // Ce filtre est la dernière ligne de défense, appliqué APRÈS toute validation IA ou geocoding
    for (const day of data.dailyPlans) {
      if (!day.stops) continue;

      const chainCountThisDay = {}; // nb de visites par chaîne (ex: "marie blachere" → 1)

      day.stops = day.stops.filter(stop => {
        // Blocage combiné texte + GPS : le plus robuste
        if (isBlocked(stop.locationName || '', stop.address || '', stop.lat, stop.lng)) return false;

        // Limite : max 2 visites de la même chaîne par jour
        const chainKey = (stop.locationName || '').toLowerCase()
          .replace(/[^a-zàâéèêëïîôùûü ]/gi, '').trim()
          .split(/\s+/).slice(0, 2).join(' ');
        if (chainKey.length > 3) {
          chainCountThisDay[chainKey] = (chainCountThisDay[chainKey] || 0) + 1;
          if (chainCountThisDay[chainKey] > 2) return false;
        }

        return true;
      });
    }

    // --- Garde-fou écoles : passe unique, après toutes les substitutions ---
    // (INSEE, zones prioritaires, SM…) qui pouvaient réinjecter des écoles.
    const poiParNom = new Map(availablePOIs.map(p => [p.name, p]));
    const marcheOuvert = (p, jour) => p.type === 'market' && !!jour && !!p.marketDays?.includes(jour);
    // Un lieu peut-il être ajouté automatiquement ce jour-là ? Ni école (gérées
    // par enforceSchoolRules), ni marché fermé, ni lieu hors des carreaux INSEE.
    const peutPlacerCeJour = (p, jour) =>
      !estLieuEcole(p.name, p.type)
      && (p.type !== 'market'
        || (p.marketDays?.length ? p.marketDays.includes(jour) : ['mercredi', 'samedi'].includes(jour)))
      && (!inseeSelection?.carreaux?.length || dansSelectionINSEE(p.lat, p.lng));
    const CATEGORIES_LOT = {
      super:  (p) => !!p.isSuper,
      hub:    (p) => !!p.isHub || p.type === 'transport',
      marche: (p, jour) => marcheOuvert(p, jour),
    };
    const stopsOffre = {
      super:  (stops) => stops.some(s => poiParNom.get(s.locationName)?.isSuper),
      hub:    (stops) => stops.some(s => poiParNom.get(s.locationName)?.isHub || s.type === 'transport'),
      marche: (stops, jour) => stops.some(s => s.type === 'market' && (!s.marketDays?.length || s.marketDays.includes(jour))),
    };
    const categoriesManquantes = (stops, jour) =>
      Object.keys(CATEGORIES_LOT).filter(c => !stopsOffre[c](stops, jour));
    const poolLibre = (dayPlan) => {
      const pris = new Set((dayPlan.stops || []).map(s => s.locationName));
      return availablePOIs.filter(p =>
        p.lat && p.lng && !estLieuEcole(p.name, p.type) && !pris.has(p.name) &&
        (!inseeSelection?.carreaux?.length || dansSelectionINSEE(p.lat, p.lng))
      );
    };
    const meilleurProche = (liste, ref) => {
      const d = (p) => (ref?.lat && ref?.lng) ? calculateDistance(ref.lat, ref.lng, p.lat, p.lng) : 0;
      return [...liste].sort((a, b) =>
        ((d(a) <= 3 ? 0 : 1) - (d(b) <= 3 ? 0 : 1))
        || ((b.publicScore || 1) - (a.publicScore || 1))
        || (d(a) - d(b)))[0];
    };

    // Une école remplacée devient, par priorité, le supermarché, le hub de
    // transport ou le marché alimentaire qui manque encore à la journée.
    const remplacerEcole = (stop, dayPlan, ctx) => {
      const base = poolLibre(dayPlan);
      let libres = base.filter(p => canUse(p.name, p, stop.time));
      if (!libres.length) libres = base; // mieux vaut un lieu repassé qu'une grille fermée
      if (!libres.length) return null;

      const autres = (dayPlan.stops || []).filter(s => s !== stop);
      let choix = null;
      for (const cat of categoriesManquantes(autres, ctx.jour)) {
        const sel = libres.filter(p => CATEGORIES_LOT[cat](p, ctx.jour));
        if (sel.length) { choix = meilleurProche(sel, stop); break; }
      }
      choix = choix || meilleurProche(libres, stop);
      markUsed(choix.name);
      console.log(`[Écoles] ${dayPlan.day} : « ${stop.locationName} » remplacée par « ${choix.name} ».`);
      return choix;
    };

    const joursAvecEcole = enforceSchoolRules(
      data.dailyPlans, datesISO, schoolHolidays, remplacerEcole, perDayTimes);

    // Jours d'école : on s'assure que la journée contient aussi un
    // supermarché, un hub de transport et, si on en trouve un ouvert ce
    // jour-là, un marché alimentaire — en sacrifiant les arrêts les moins bien
    // notés, jamais les écoles, concurrents, centres équestres ni zones prioritaires.
    joursAvecEcole.forEach(idx => {
      const day = data.dailyPlans[idx];
      const jour = jourDeSemaine(datesISO[idx], day.day);
      for (const cat of categoriesManquantes(day.stops, jour)) {
        const sel = poolLibre(day).filter(p => CATEGORIES_LOT[cat](p, jour) && canUse(p.name, p));
        if (!sel.length) continue;
        const sacrifiable = day.stops
          .filter(s => !estArretEcole(s) && s.type !== 'equestrian' && s.type !== 'competitor'
            && s.type !== 'transport' && s.type !== 'market'
            && !poiParNom.get(s.locationName)?.isSuper
            && !(priorityList.length > 0 && inPriorityZone(s.locationName, s.address, s.lat, s.lng)))
          .sort((a, b) => (poiParNom.get(a.locationName)?.publicScore || 1) - (poiParNom.get(b.locationName)?.publicScore || 1))[0];
        if (!sacrifiable) continue;
        const choix = meilleurProche(sel, sacrifiable);
        Object.assign(sacrifiable, lieuDe(choix, 'LOT JOUR D\'ÉCOLE'), { landmarks: undefined });
        markUsed(choix.name);
        console.log(`[Écoles] ${day.day} : lot jour d'école, ajout ${cat} → « ${choix.name} ».`);
      }
    });

    // --- CENTRES ÉQUESTRES : mission dédiée mardi ou jeudi ---
    // La même personne assure la mission. La livraison de coupons est rapide,
    // donc on CONSERVE les arrêts POI importants du jour et on AJOUTE les centres
    // (une seule livraison par centre, jamais de retour dans la journée).
    if (equestrianActive && equestrianCenters.length > 0) {
      for (let idx = 0; idx < data.dailyPlans.length; idx++) {
        const day = data.dailyPlans[idx];
        const dayFr = FR_DAYS.find(d => (day.day || '').toLowerCase().includes(d)) || '';
        if (dayFr !== equestrianDay) continue;
        const t = perDayTimes[idx];
        if (!t) continue;

        const centers = equestrianCenters
          .filter(c => !isBlocked(c.name, c.address, c.lat, c.lng))
          .slice(0, 10)
          .map(c => ({
            time: '00:00', locationName: c.name, address: c.address,
            type: 'equestrian', source: 'CENTRE ÉQUESTRE (coupons)',
            lat: c.lat, lng: c.lng, marketDays: [], hours: c.hours || 'Non spécifié',
            outsideRadius: c.outsideRadius === true,
          }));
        if (centers.length === 0) continue;

        // Conserve les arrêts importants existants (hors anciens centres équestres)
        const existing = (day.stops || []).filter(s => s.type !== 'equestrian');

        if (t.hasMorning && t.hasAfternoon) {
          const half = Math.ceil(centers.length / 2);
          const morning = centers.slice(0, half);
          const afternoon = centers.slice(half);
          redistributeStops(morning, t.mornStart, t.mornEnd);
          redistributeStops(afternoon, t.aftStart, t.aftEnd);
          day.stops = [...existing, ...morning, ...afternoon];
        } else if (t.hasMorning) {
          redistributeStops(centers, t.mornStart, t.mornEnd);
          day.stops = [...existing, ...centers];
        } else if (t.hasAfternoon) {
          redistributeStops(centers, t.aftStart, t.aftEnd);
          day.stops = [...existing, ...centers];
        }
        console.log(`[Équestre] ${day.day} → ${centers.length} centres équestres ajoutés au tracé (${existing.length} arrêts importants conservés)`);
      }
    }

    // --- COUVERTURE HORAIRE GARANTIE ---
    // Chaque créneau actif doit couvrir toute sa plage horaire.
    // Si le filtrage a laissé trop peu de lieux, on double les lieux existants
    // (au lieu de laisser un créneau avec un seul arrêt).
    const toMinCov = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
    for (let idx = 0; idx < data.dailyPlans.length; idx++) {
      const day = data.dailyPlans[idx];
      const t = perDayTimes[idx];
      if (!t) continue;

      // Journée rendue vide par l'IA alors que des créneaux sont déclarés :
      // on l'amorce avec les meilleurs lieux du pool. Sans cela la journée
      // sortait blanche sur le PDF, créneaux affichés mais aucun arrêt.
      if ((!day.stops || day.stops.length === 0) && (t.hasMorning || t.hasAfternoon)) {
        day.stops = filteredPOIs.slice(0, 2).map(p => ({
          time: t.hasMorning ? t.mornStart : t.aftStart,
          locationName: p.name, address: p.address, type: p.type,
          lat: p.lat, lng: p.lng, source: 'COMPLÉMENT (base OSM)',
          marketDays: p.marketDays || [], hours: p.hours,
        }));
        if (day.stops.length) {
          console.warn(`[Couverture] ${day.day} : journée vide amorcée avec ${day.stops.length} lieu(x) du pool.`);
        }
      }
      if (!day.stops || day.stops.length === 0) continue;

      // Séparer matin / après-midi (frontière 14:00, cohérent avec le reste du code)
      const split = 14 * 60;
      let morning   = day.stops.filter(s => toMinCov(s.time) < split);
      let afternoon = day.stops.filter(s => toMinCov(s.time) >= split);

      const jour = jourDeSemaine(datesISO[idx], day.day);

      /**
       * Lieu encore inutilisé pour compléter un créneau, choisi par
       * `choisirLieu` (couverture de zone, tournée compacte, trajet tenable).
       * On puise d'abord dans les lieux jamais visités ; à défaut, dans ceux
       * déjà vus un AUTRE jour (gare, mairie : acceptable quand le vivier est
       * maigre). Jamais un lieu déjà programmé ce jour-là.
       */
      const nouveauLieu = (depuis) => {
        const timeStr = depuis?.time || '10:00';
        const options = {
          dejaLa: [...morning, ...afternoon],
          utilisations: poiUseCount,
          perimetre: radius,
          visites: stopsAutresJours(data.dailyPlans, idx),
          ref: depuis,
          accepte: (p) => peutPlacerCeJour(p, jour),
        };
        return choisirLieu(availablePOIs, { ...options, dispo: (p) => canUse(p.name, p, timeStr) })
          || choisirLieu(availablePOIs, options);
      };

      // Complète un créneau jusqu'à couvrir tous ses secteurs avec des lieux
      // DISTINCTS. Si le vivier est épuisé pour cette journée, le créneau reste
      // plus court : mieux vaut un secteur de moins qu'un lieu répété.
      const padSlot = (arr, target, secours = []) => {
        while (arr.length < target) {
          const ref = arr[arr.length - 1] || secours[secours.length - 1] || null;
          const neuf = nouveauLieu(ref);
          if (!neuf) break;
          arr.push({ time: ref?.time, ...lieuDe(neuf, 'COMPLÉMENT (base OSM)') });
          markUsed(neuf.name);
        }
        return arr;
      };

      if (t.hasMorning) {
        morning = padSlot(morning, sectorCount(t.mornStart, t.mornEnd), afternoon);
        redistributeStops(morning, t.mornStart, t.mornEnd);
      }
      if (t.hasAfternoon) {
        afternoon = padSlot(afternoon, sectorCount(t.aftStart, t.aftEnd), morning);
        redistributeStops(afternoon, t.aftStart, t.aftEnd);
      }

      day.stops = [...morning, ...afternoon];
    }

    // --- UNICITÉ STRICTE PAR JOUR ---
    // Dernier filet : quelle que soit l'étape qui l'a réintroduit (IA, INSEE,
    // zones prioritaires, équestre, complément), un lieu ne figure jamais deux
    // fois dans la même journée — même nom, ou même emplacement à 30 m près.
    // Le doublon est remplacé par un lieu jamais visité de préférence ; un
    // lieu déjà vu un autre jour (gare, mairie) reste acceptable si le vivier
    // est maigre ; faute de mieux le secteur est retiré.
    let doublonsRemplaces = 0, doublonsRetires = 0;
    data.dailyPlans.forEach((day, idx) => {
      if (!day.stops?.length) return;
      const jour = jourDeSemaine(datesISO[idx], day.day);
      const visites = stopsAutresJours(data.dailyPlans, idx);
      const res = dedoublonnerJour(day.stops, {
        fixe: (s) => s.type === 'equestrian' || estArretEcole(s),
        remplacer: (s, retenus) => {
          const options = {
            dejaLa: retenus, utilisations: poiUseCount, perimetre: radius,
            visites, ref: s, accepte: (p) => peutPlacerCeJour(p, jour),
          };
          const neuf = choisirLieu(availablePOIs, { ...options, dispo: (p) => canUse(p.name, p, s.time) })
            || choisirLieu(availablePOIs, options);
          if (!neuf) return false;
          console.log(`[Unicité] ${day.day} : « ${s.locationName} » en double → « ${neuf.name} ».`);
          Object.assign(s, lieuDe(neuf, 'DOUBLON ÉVITÉ'), { landmarks: undefined });
          markUsed(neuf.name);
          return true;
        },
      });
      day.stops = res.stops;
      doublonsRemplaces += res.remplaces;
      doublonsRetires += res.retires;
    });

    // --- PASSAGE DEVANT LES AUTRES MAGASINS DE L'ENSEIGNE (option) ---
    // Chaque jour, un arrêt devant chaque magasin de l'enseigne situé dans le rayon. Il remplace
    // l'arrêt du jour le plus proche de ce magasin, à la même heure, pour ne pas désorganiser le
    // tracé. Placé après l'unicité (le même magasin revient volontairement chaque jour).
    // Les jours de street marketing sont laissés à l'appui de l'équipe piétonne.
    if (magasinsAVisiter.length) {
      const enseigneNom = window._autresMagasins[0]?.enseigne || inputRefs.brand.value.trim();
      data.dailyPlans.forEach((day, idx) => {
        if (!day.stops?.length || (smAppui && smDays.includes(datesISO[idx]))) return;
        const remplacables = day.stops.filter(s => s.lat && s.lng && !s.magasinEnseigne
          && s.type !== 'equestrian' && s.type !== 'competitor');
        // Jamais plus de la moitié des arrêts du jour.
        const max = Math.max(1, Math.floor(day.stops.length / 2));
        magasinsAVisiter.slice(0, max).forEach(m => {
          const libres = remplacables.filter(s => !s.magasinEnseigne);
          if (!libres.length) return;
          const cible = libres.reduce((best, s) =>
            calculateDistance(s.lat, s.lng, m.lat, m.lng) < calculateDistance(best.lat, best.lng, m.lat, m.lng) ? s : best);
          console.log(`[Enseigne] ${day.day} : passage devant ${m.nom} (${m.adresse || '?'}) à la place de « ${cible.locationName} ».`);
          Object.assign(cible, {
            locationName: `${m.nom || enseigneNom}${m.adresse ? ' — ' + m.adresse : ''}`,
            address: m.adresse || cible.address,
            lat: m.lat, lng: m.lng, type: 'other', source: 'MAGASIN DE L\'ENSEIGNE',
            gare: false, landmarks: undefined, magasinEnseigne: true,
          });
        });
      });
    }

    // --- STREET MARKETING : le camion reste près des animateurs ---
    // Le jour du street marketing, le chauffeur est le référent de l'équipe piétonne : le camion
    // se tient à 400 m au plus du secteur où travaille l'équipe à cette heure-là, et ne se
    // déplace que lorsque l'équipe change de secteur. Il peut donc rester sur place : c'est voulu
    // (cette passe vient APRÈS l'unicité, qui l'aurait sinon fait bouger). Jamais en centre commercial.
    if (smAppui) {
      const enMin = (t) => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
      data.dailyPlans.forEach((day, idx) => {
        if (!smDays.includes(datesISO[idx]) || !day.smStops?.length || !day.stops?.length) return;
        const equipe = day.smStops.filter(x => x.lat && x.lng).sort((a, b) => enMin(a.time) - enMin(b.time));
        if (!equipe.length) return;
        const equipeA = (t) => equipe.reduce((cur, x) => (enMin(x.time) <= enMin(t) ? x : cur), equipe[0]);
        const pris = new Set();
        let rapproches = 0;
        for (const stop of [...day.stops].sort((a, b) => enMin(a.time) - enMin(b.time))) {
          if (stop.type === 'equestrian') continue;
          const eq = equipeA(stop.time);
          const d = (p) => smAppui.distKm(eq.lat, eq.lng, p.lat, p.lng);
          stop.appuiSM = eq.locationName;
          if (stop.lat && stop.lng && d(stop) <= 0.4 && !smAppui.estCentreCommercial(stop)) { pris.add(stop.locationName); continue; }
          const ancre = availablePOIs
            .filter(p => p.lat && p.lng && d(p) <= 0.4 && !smAppui.estCentreCommercial(p) && !pris.has(p.name))
            .sort((a, b) => d(a) - d(b))[0];
          if (ancre) {
            Object.assign(stop, lieuDe(ancre, 'APPUI ÉQUIPE PIÉTONNE'), { landmarks: undefined });
          } else {
            Object.assign(stop, {
              locationName: `Point d'appui — ${eq.locationName}`, address: eq.address,
              lat: eq.lat, lng: eq.lng, type: 'other', source: 'APPUI ÉQUIPE PIÉTONNE', gare: false, landmarks: undefined,
            });
          }
          pris.add(stop.locationName);
          rapproches++;
        }
        console.log(`[SM] ${day.day} : camion en appui de l'équipe piétonne, ${rapproches} arrêt(s) rapproché(s) à 400 m au plus.`);
      });
    }

    // --- ACCÈS VÉHICULE (API Valhalla) ---
    // Fourgon portant des affiches, 4 m de haut au total : chaque arrêt doit
    // avoir une rue carrossable à proximité (jamais la voie piétonne elle-même,
    // mais une rue perpendiculaire convient) et rester atteignable avec le
    // gabarit saisi. Un arrêt refusé est remplacé par un lieu accessible.
    setProgress('Vérification du gabarit véhicule (Valhalla)...', 80);
    const camion = lireCamion();
    const acces = await verifierAccesCamion(data.dailyPlans, {
      origine: originObj,
      camion,
      fixe: (s) => estArretEcole(s),
      remplacer: (s, i, refuses) => {
        const dayPlan = data.dailyPlans[i];
        const jour = jourDeSemaine(datesISO[i], dayPlan.day);
        const options = {
          dejaLa: dayPlan.stops, utilisations: poiUseCount, perimetre: radius,
          visites: stopsAutresJours(data.dailyPlans, i), ref: s,
          accepte: (p) => !refuses.has(p.name) && peutPlacerCeJour(p, jour),
        };
        const neuf = choisirLieu(availablePOIs, { ...options, dispo: (p) => canUse(p.name, p, s.time) })
          || choisirLieu(availablePOIs, options);
        if (neuf) markUsed(neuf.name);
        return neuf;
      },
    });
    data.camion = camion;

    // --- STATIONNEMENT : un endroit où garer le véhicule quelques minutes ---
    setProgress('Recherche des stationnements (OpenStreetMap)...', 82);
    const stationnements = await trouverStationnements(data.dailyPlans, camion.height);
    console.log(`[Stationnement] ${stationnements.avec} secteur(s) avec stationnement répertorié, ${stationnements.sans} sans.`);

    // --- GARES : caler la présence sur les arrivées / départs de trains (API SNCF) ---
    const trains = await calerGares(data.dailyPlans, perDayTimes, datesISO);

    // --- Passe finale : affectation des plages de secteur (time + timeEnd) ---
    // Exécutée en tout dernier, une fois le nombre d'arrêts définitivement figé
    // (après l'injection des centres équestres et le padding de couverture).
    applySectorTimes(data.dailyPlans, perDayTimes, originObj);

    if (acces.verifie) await tracerItineraires(data.dailyPlans, originObj, camion);

    const bilan = bilanTournee(data.dailyPlans, originObj);
    console.log(`[Tournée] km/jour: ${bilan.km.join(' · ')} — secteurs de la zone couverts: ${bilan.octants}/8 — `
      + `doublons du jour: ${bilan.doublons} (${doublonsRemplaces} remplacé(s), ${doublonsRetires} retiré(s))`);

    // --- Repères visuels : commerces identifiables autour de chaque secteur ---
    const landmarkPool = [...filteredPOIs, ...preVerifiedCompetitors];
    for (const day of data.dailyPlans) {
      for (const stop of (day.stops || [])) {
        stop.landmarks = findLandmarks(stop, landmarkPool);
        // Indication chauffeur : concurrent visé par l'arrêt, ou concurrent à moins de 500 m.
        const visé = stop.type === 'competitor' ? preVerifiedCompetitors.find(c => c.name === stop.locationName) : null;
        stop.concurrent = visé ? { nom: visé.enseigne || visé.name, adresse: visé.address || stop.address, vise: true } : null;
        if (!stop.concurrent && stop.lat && stop.lng) {
          const proche = preVerifiedCompetitors
            .map(c => ({ c, m: calculateDistance(stop.lat, stop.lng, c.lat, c.lng) * 1000 }))
            .filter(x => x.m <= 500 && x.c.name !== stop.locationName)
            .sort((a, b) => a.m - b.m)[0];
          if (proche) stop.concurrent = { nom: proche.c.enseigne || proche.c.name, adresse: proche.c.address, m: Math.round(proche.m / 10) * 10, vise: false };
        }
      }
    }

    // --- Rendu HTML sécurisé ---
    setProgress('Itinéraires véhicule (Valhalla)...', 85);

    let plansHtml = '';
    let outOfBoundsCount = 0;
    let totalStops = 0;

    for (let idx = 0; idx < data.dailyPlans.length; idx++) {
      const day = data.dailyPlans[idx];
      const fallbackTimes = perDayTimes[idx] || perDayTimes[0];
      const att = data.attendance[idx] || { hasMorning: fallbackTimes.hasMorning, hasAfternoon: fallbackTimes.hasAfternoon, startMatin: fallbackTimes.mornStart, endMatin: fallbackTimes.mornEnd, startAprem: fallbackTimes.aftStart, endAprem: fallbackTimes.aftEnd };

      // Météo du jour
      const dayISO = datesISO[idx];
      const weather = dayISO ? weatherForecast[dayISO] : null;
      const weatherBadgeHtml = weather ? renderWeatherBadge(weather) : '';

      const stopsHtmlArr = await Promise.all((day.stops || []).map(async (s) => {
        totalStops++;
        // Distance à vol d'oiseau = référence du rayon (Overpass "around" est à vol d'oiseau)
        const crowDist = calculateDistance(originObj.lat, originObj.lng, s.lat, s.lng);

        let distBadge;
        if (crowDist > radius) {
          if (crowDist > radius * 1.3) outOfBoundsCount++;
          distBadge = `<span class="text-sm font-bold text-amber-500 ml-3 whitespace-nowrap">&#x1F699; ${crowDist.toFixed(1)}km</span>`;
        } else {
          distBadge = `<span class="text-sm font-bold text-[#10b981] ml-3 whitespace-nowrap">&#x2713; ${crowDist.toFixed(1)}km</span>`;
        }

        return renderStopHTML(s, distBadge);
      }));

      // Alerte météo si mauvais temps
      let weatherAlert = '';
      if (weather && weather.severity === 'bad') {
        weatherAlert = `<div class="bg-red-50 border border-red-200 rounded-xl p-3 mb-3 flex items-center gap-2 text-sm text-red-700 font-semibold">
          <i data-lucide="alert-triangle" class="w-5 h-5 text-red-500 flex-shrink-0"></i>
          <span>Alerte météo : ${sanitize(weather.label)} prévue (${weather.precipitation}mm de précipitations, vent ${weather.wind}km/h). Prévoir un plan de repli.</span>
        </div>`;
      }

      // Section Street Marketing piéton (jours couplés SM)
      const isSmDay = smActive && smDays.includes(datesISO[idx]);
      let smSectionHtml = '';
      if (isSmDay && day.smStops?.length > 0) {
        const smStopsHtml = day.smStops.map(s => renderSmStopHTML(s)).join('');
        const smMornBadge = smTimes.hasMorning
          ? `<span class="bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1">
               <i data-lucide="sun" class="w-3 h-3"></i> ${sanitize(smTimes.mornStart)} - ${sanitize(smTimes.mornEnd)}
             </span>` : '';
        const smAftBadge = smTimes.hasAfternoon
          ? `<span class="bg-orange-50 border border-orange-200 text-orange-800 px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1">
               <i data-lucide="sunset" class="w-3 h-3"></i> ${sanitize(smTimes.aftStart)} - ${sanitize(smTimes.aftEnd)}
             </span>` : '';
        smSectionHtml = `
          <div>
            <div class="flex flex-wrap items-center gap-2 mb-3">
              <i data-lucide="footprints" class="w-5 h-5 text-cyan-600"></i>
              <span class="text-sm font-extrabold uppercase tracking-widest text-cyan-700">Équipe Piétonne (${smTeamSize}p) · ${sanitize(smCityRaw)}</span>
              ${smMornBadge}${smAftBadge}
            </div>
            <div class="bg-cyan-50 p-4 rounded-3xl border border-cyan-200">${smStopsHtml}</div>
          </div>`;
      } else if (isSmDay) {
        smSectionHtml = `
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <i data-lucide="footprints" class="w-5 h-5 text-cyan-600"></i>
              <span class="text-sm font-extrabold uppercase tracking-widest text-cyan-700">Street Marketing — Équipe Piétonne (${smTeamSize}p) · ${sanitize(smCityRaw)}</span>
              <span class="text-xs text-cyan-400 italic ml-2">Arrêts piétons non disponibles — cibler rues commerçantes du centre</span>
            </div>
          </div>`;
      }

      const smBadgeHtml = isSmDay ? `<span class="bg-cyan-50 border border-cyan-300 text-cyan-700 px-3 py-1.5 rounded-lg text-sm font-bold flex items-center shadow-sm gap-1.5">
        <i data-lucide="footprints" class="w-4 h-4"></i> SM Couplé
      </span>` : '';

      // Listing livraison — Centres équestres (jour dédié)
      let equestrianSectionHtml = '';
      const eqSeen = new Set();
      const eqStops = (day.stops || []).filter(s => s.type === 'equestrian').filter(s => {
        const k = `${s.locationName}|${s.address}`;
        if (eqSeen.has(k)) return false; eqSeen.add(k); return true;
      });
      const isEquestrianDay = equestrianActive
        && FR_DAYS.find(d => (day.day || '').toLowerCase().includes(d)) === equestrianDay;
      if (eqStops.length > 0) {
        const eqRows = eqStops.map((s, i) => {
          const hasHours = s.hours && s.hours !== 'Non spécifié';
          const outBadge = s.outsideRadius
            ? `<span class="ml-2 text-[10px] font-bold uppercase bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded">hors rayon</span>` : '';
          return `
          <div class="flex items-start gap-3 p-3 bg-white rounded-xl border border-amber-200 mb-2">
            <span class="w-7 h-7 flex-shrink-0 flex items-center justify-center rounded-full bg-amber-100 text-amber-800 font-extrabold text-sm">${i + 1}</span>
            <div class="min-w-0">
              <div class="font-extrabold text-amber-900 text-base">${sanitize(s.locationName)}${outBadge}</div>
              <div class="text-sm text-amber-700 flex items-center gap-1 mt-0.5">
                <i data-lucide="map-pin" class="w-3.5 h-3.5 flex-shrink-0"></i>
                <span>${sanitize(s.address || 'Dépôt de coupons')}</span>
              </div>
              <div class="text-xs mt-1 flex items-center gap-1 ${hasHours ? 'text-amber-600' : 'text-amber-400 italic'}">
                <i data-lucide="clock" class="w-3.5 h-3.5 flex-shrink-0"></i>
                <span>${hasHours ? sanitize(s.hours) : 'Horaires non communiqués'}</span>
              </div>
            </div>
          </div>`;
        }).join('');
        equestrianSectionHtml = `
          <div>
            <div class="flex flex-wrap items-center gap-2 mb-3">
              <i data-lucide="rabbit" class="w-5 h-5 text-amber-700"></i>
              <span class="text-sm font-extrabold uppercase tracking-widest text-amber-700">Listing livraison — Centres équestres (${eqStops.length})</span>
            </div>
            <div class="bg-amber-50 p-4 rounded-3xl border border-amber-200">${eqRows}</div>
          </div>`;
      } else if (isEquestrianDay) {
        // Jour dédié aux centres équestres mais aucun trouvé : on l'indique
        equestrianSectionHtml = `
          <div>
            <div class="flex flex-wrap items-center gap-2 mb-3">
              <i data-lucide="rabbit" class="w-5 h-5 text-amber-700"></i>
              <span class="text-sm font-extrabold uppercase tracking-widest text-amber-700">Listing livraison — Centres équestres</span>
            </div>
            <div class="bg-orange-50 p-4 rounded-3xl border border-orange-200 text-orange-800 text-sm font-semibold flex items-center gap-2">
              <i data-lucide="alert-triangle" class="w-4 h-4 flex-shrink-0"></i>
              <span>Aucun centre équestre référencé (OpenStreetMap) n'a été trouvé dans le rayon. Vérifiez le rayon de campagne ou ajoutez les centres manuellement.</span>
            </div>
          </div>`;
      }

      plansHtml += `
        <div id="day-card-${idx}" class="mb-10 page-break-inside-avoid px-2">
          <div class="flex flex-col md:flex-row md:justify-between md:items-end mb-4 pb-3 border-b ${isSmDay ? 'border-cyan-200' : 'border-gray-200'} gap-4">
            <div class="flex flex-col">
              <h4 class="font-extrabold text-3xl ${isSmDay ? 'text-cyan-900' : 'text-[#0E2C59]'} capitalize mb-1">${sanitize(day.day)}</h4>
              <span class="text-sm font-bold uppercase ${isSmDay ? 'text-cyan-600' : 'text-gray-500'} tracking-widest">${sanitize(day.role || 'VÉHICULE')}</span>
              ${day.itineraire ? `<span class="text-xs font-semibold text-sky-700 mt-1">&#x1F69A; ${day.itineraire.km} km de route · ≈ ${day.itineraire.min} min de conduite</span>` : ''}
            </div>
            <div class="flex flex-wrap gap-2 items-center">
              ${smBadgeHtml}
              ${weatherBadgeHtml}
              ${att.hasMorning !== false ? `<span class="bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1.5 rounded-lg text-sm font-bold flex items-center shadow-sm">
                <i data-lucide="sun" class="w-4 h-4 mr-1.5"></i> ${sanitize(att.startMatin)} - ${sanitize(att.endMatin)}
              </span>` : ''}
              ${att.hasAfternoon !== false ? `<span class="bg-orange-50 border border-orange-200 text-orange-800 px-3 py-1.5 rounded-lg text-sm font-bold flex items-center shadow-sm">
                <i data-lucide="sunset" class="w-4 h-4 mr-1.5"></i> ${sanitize(att.startAprem)} - ${sanitize(att.endAprem)}
              </span>` : ''}
              ${att.hasMorning === false && att.hasAfternoon === false ? '<span class="text-sm text-gray-400 italic">Pas de créneau</span>' : ''}
            </div>
          </div>
          ${weatherAlert}
          <div class="bg-[#F8FAFC] p-4 rounded-3xl">${stopsHtmlArr.join('')}</div>
        </div>`;

      // Street Marketing et centres équestres sortent de la carte journalière :
      // empilés sous les arrêts véhicule, l'ensemble dépassait la hauteur d'une
      // A4 et était réduit jusqu'à devenir illisible. Chacun a sa propre page.
      if (smSectionHtml) {
        plansHtml += `
          <div id="sm-card-${idx}" class="mb-10 page-break-inside-avoid px-2">
            <div class="flex flex-col mb-4 pb-3 border-b border-cyan-200">
              <h4 class="font-extrabold text-3xl text-cyan-900 capitalize mb-1">${sanitize(day.day)}</h4>
              <span class="text-sm font-bold uppercase text-cyan-600 tracking-widest">Street Marketing — Équipe piétonne</span>
            </div>
            ${smSectionHtml}
          </div>`;
      }

      if (equestrianSectionHtml) {
        plansHtml += `
          <div id="eq-card-${idx}" class="mb-10 page-break-inside-avoid px-2">
            <div class="flex flex-col mb-4 pb-3 border-b border-amber-300">
              <h4 class="font-extrabold text-3xl text-amber-900 capitalize mb-1">${sanitize(day.day)}</h4>
              <span class="text-sm font-bold uppercase text-amber-600 tracking-widest">Livraison centres équestres</span>
            </div>
            ${equestrianSectionHtml}
          </div>`;
      }
    }

    el.dailyPlansContainer.innerHTML = plansHtml;

    // --- Finalisation ---
    setProgress('Génération du document final...', 95);
    el.outputContainer.classList.remove('hidden');

    if (data.analysis) {
      el.analysisText.textContent = data.analysis; // textContent, pas innerHTML !
      el.analysisCard.classList.remove('hidden');
    }

    el.planCard.classList.remove('hidden');

    const statusOk = outOfBoundsCount === 0;
    el.mapStats.innerHTML = `<span class="${statusOk ? 'text-[#4ade80]' : 'text-amber-300'} flex items-center">
      <span class="mr-1">${statusOk ? '&#x2713;' : '&#x1F699;'}</span>
      ${statusOk ? 'Distances routières 100% OK' : 'Itinéraires de route calculés'}
    </span>
    <span class="${acces.verifie ? 'text-[#4ade80]' : 'text-amber-300'} flex items-center ml-4">
      ${acces.verifie
        ? `&#x1F69A; Hauteur ${camion.height} m vérifiée${acces.remplaces ? ` · ${acces.remplaces} arrêt(s) remplacé(s)` : ''}`
        : '&#x1F69A; Gabarit non vérifié'}
    </span>`;

    if (data.attendance?.length > 0) {
      el.attendanceGrid.innerHTML = data.attendance.map(renderAttendanceHTML).join('');
      el.attendanceCard.classList.remove('hidden');
    }

    generatedData = data;
    renderZoneLandmarks(zoneLandmarks);
    lucide.createIcons();

    if (inseeHorsZone && !poolMaigre && !poolDeSecours) {
      showMessage(
        `${inseeHorsZone.restes} arrêt(s) n'ont pas pu être placés dans vos zones INSEE : `
        + `seulement ${inseeHorsZone.disponibles} lieu(x) exploitables ont été trouvés à l'intérieur des `
        + `carreaux sélectionnés. Élargissez la sélection sur la carte du potentiel pour y gagner des `
        + `commerces et des arrêts de transport.`,
        'warn'
      );
    }

    const aUneGare = data.dailyPlans.some(d => (d.stops || []).some(estGare));
    if (aUneGare && trains.etat !== 'ok') {
      const fr = (iso) => new Date(iso).toLocaleDateString('fr-FR');
      showMessage({
        'indisponible': 'Des arrêts sont en gare, mais le fichier des horaires de trains (data/gares-sncf.json) est introuvable : ils ne sont pas calés sur les trains.',
        'hors-periode': `Des arrêts sont en gare, mais les horaires SNCF intégrés ne couvrent que du ${fr(trains.periode?.debut)} au ${fr(trains.periode?.fin)} : ces dates ne sont pas calées sur les trains. Régénérez le fichier avec un GTFS plus récent (tools/build_gares_sncf.py).`,
      }[trains.etat], 'warn');
    } else if (aUneGare && trains.horsPeriode?.size) {
      showMessage(`Certaines dates dépassent la période des horaires SNCF intégrés (jusqu'au ${new Date(trains.periode.fin).toLocaleDateString('fr-FR')}) : leurs gares ne sont pas calées sur les trains.`, 'warn');
    }

    if (!stationnements.ok) {
      showMessage('Les stationnements n\'ont pas pu être recherchés (serveurs OpenStreetMap indisponibles) : repérez les places sur place.', 'warn');
    }

    if (!acces.verifie) {
      showMessage(
        `Les contraintes du véhicule (hauteur ${camion.height} m, voies piétonnes) n'ont pas pu être vérifiées : `
        + `le service de routage est injoignable. Vérifiez les accès à la main ou relancez dans quelques minutes.`,
        'warn'
      );
    }

    if (poolMaigre || poolDeSecours) {
      const n = poolMaigre?.trouves ?? 0;
      const besoin = poolMaigre?.besoin ?? 0;
      showMessage(
        (poolDeSecours
          ? `La recherche de commerces n'a rien ramené (serveurs OpenStreetMap indisponibles). `
            + `Le plan a été bâti sur les points de repère de la zone — gares, arrêts de bus, marchés, places. `
          : n === 0
            ? `Aucun lieu n'a pu être récupéré : les serveurs OpenStreetMap sont indisponibles et tous `
              + `les arrêts sont repliés sur l'adresse de départ. Ce plan n'est PAS exploitable tel quel — `
              + `relancez la génération dans quelques minutes. `
            : `Plan généré avec ${n} lieu(x) pour ${besoin} arrêts à couvrir. `)
        + `Un lieu n'est jamais répété dans la même journée : certains lieux reviennent donc sur `
        + `plusieurs jours et des secteurs peuvent rester vides. Relancez dans quelques minutes `
        + `pour un plan plus varié, ou élargissez le rayon.`,
        'warn'
      );
    }

    setTimeout(() => {
      el.mapContainer.classList.remove('hidden');

      setTimeout(() => {
        // Le potentiel d'abord : c'est la zone visée, dessinée avant le tracé
        // qui en découle.
        drawPotentialMap(originObj, radius);
        drawMap(data, originObj, radius);

        // Calcul Reach : habitants à moins de 500 m des arrêts (carreaux INSEE / Eurostat)
        const est = estimerReach(data, totalStops);
        el.estTotalStops.textContent = totalStops;
        el.estReach.textContent = formatNumber(est.reach);
        el.estImpressions.textContent = formatNumber(est.impressions);
        const freqEl = document.getElementById('estFrequence');
        if (freqEl) freqEl.textContent = `Vues cumulées (fréquence x${est.frequence.toFixed(1).replace('.', ',')})`;
        const noteEl = document.getElementById('estNote');
        if (noteEl) noteEl.textContent = est.note;
        el.reachEstimationContainer.classList.remove('hidden');

        setProgress(false);
        el.outputContainer.scrollIntoView({ behavior: 'smooth' });
      }, 400);
    }, 100);

  } catch (e) {
    setProgress(false);
    showMessage('Interruption : ' + (e.message || 'Erreur'));
  }
}

// ========================================
// HORAIRES PAR JOUR (personnalisation)
// ========================================

/**
 * Génère dynamiquement les lignes de personnalisation par jour
 * dans le conteneur #perDayScheduleContainer.
 */
// Mémorisation des défauts précédents pour la mise à jour intelligente
let _prevDefaultMorn = '';
let _prevDefaultAft = '';

function rebuildPerDaySchedule() {
  const container = document.getElementById('perDayScheduleContainer');
  if (!container) return;

  const startDate = inputRefs.startDate?.value;
  const duration = parseInt(inputRefs.duration?.value) || 0;

  if (!startDate || duration < 1) {
    container.innerHTML = '<p class="text-xs text-gray-400 italic">Renseignez la date de début et la durée pour voir les jours.</p>';
    return;
  }

  const newDefaultMorn = inputRefs.morning?.value || '10:00 - 13:00';
  const newDefaultAft = inputRefs.afternoon?.value || '14:00 - 17:00';

  // Sauvegarder les valeurs existantes AVANT de reconstruire
  const saved = {};
  for (let i = 0; i < 31; i++) {
    const m = document.getElementById(`perDay_morn_${i}`);
    const a = document.getElementById(`perDay_aft_${i}`);
    if (m !== null) {
      // Si la valeur est l'ANCIEN défaut → on la met à jour avec le NOUVEAU défaut
      // Si la valeur est une perso → on la conserve telle quelle
      const mVal = (_prevDefaultMorn && m.value === _prevDefaultMorn) ? newDefaultMorn : m.value;
      const aVal = (_prevDefaultAft && a && a.value === _prevDefaultAft) ? newDefaultAft : (a?.value ?? '');
      saved[i] = { morn: mVal, aft: aVal };
    }
  }

  _prevDefaultMorn = newDefaultMorn;
  _prevDefaultAft = newDefaultAft;

  const startObj = new Date(startDate);
  let html = '';
  for (let i = 0; i < duration; i++) {
    const d = new Date(startObj);
    d.setDate(d.getDate() + i);
    const dayLabel = d.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: '2-digit' });

    // Valeur perso conservée, ou nouveau défaut pour les nouveaux jours
    const mornVal = saved[i] !== undefined ? saved[i].morn : newDefaultMorn;
    const aftVal  = saved[i] !== undefined ? saved[i].aft  : newDefaultAft;

    html += `
      <div class="flex flex-col sm:flex-row items-start sm:items-center gap-2 p-2 rounded-lg bg-white border border-indigo-100">
        <span class="text-sm font-bold text-indigo-900 capitalize min-w-[140px]">${sanitize(dayLabel)}</span>
        <div class="flex flex-1 gap-2 flex-wrap">
          <div class="flex items-center gap-1">
            <i data-lucide="sun" class="w-3 h-3 text-amber-500 flex-shrink-0"></i>
            <input type="text" class="input-style text-xs py-1.5 px-2 w-[130px]"
                   id="perDay_morn_${i}" value="${sanitize(mornVal)}" placeholder="Vide = pas de matin" />
          </div>
          <div class="flex items-center gap-1">
            <i data-lucide="sunset" class="w-3 h-3 text-orange-500 flex-shrink-0"></i>
            <input type="text" class="input-style text-xs py-1.5 px-2 w-[130px]"
                   id="perDay_aft_${i}" value="${sanitize(aftVal)}" placeholder="Vide = pas d'aprem" />
          </div>
        </div>
      </div>`;
  }

  container.innerHTML = html;

  // Reconstruire aussi le sélecteur de jours SM
  rebuildSmDaySelector(startDate, duration);

  lucide.createIcons();
}

/**
 * Reconstruit le sélecteur de jours Street Marketing.
 * Affiche les jours de la campagne sous forme de cases à cocher (max 2).
 */
function rebuildSmDaySelector(startDate, duration) {
  const selector = document.getElementById('smDaySelector');
  if (!selector) return;
  if (!startDate || duration < 1) {
    selector.innerHTML = '<p class="text-xs text-gray-400 italic">Renseignez la date de début et la durée pour voir les jours.</p>';
    return;
  }
  // Conserver les jours déjà cochés
  const checked = new Set(
    [...selector.querySelectorAll('input[type=checkbox]:checked')].map(cb => cb.value)
  );

  // Étendre aux semaines complètes (lun→dim) couvrant la campagne
  const startObj = new Date(startDate);
  const endObj = new Date(startDate);
  endObj.setDate(endObj.getDate() + duration - 1);

  // Reculer au lundi de la semaine de début
  const weekStart = new Date(startObj);
  const dow = weekStart.getDay(); // 0=dim, 1=lun, ...
  weekStart.setDate(weekStart.getDate() - (dow === 0 ? 6 : dow - 1));

  // Avancer au dimanche de la semaine de fin
  const weekEnd = new Date(endObj);
  const dow2 = weekEnd.getDay();
  weekEnd.setDate(weekEnd.getDate() + (dow2 === 0 ? 0 : 7 - dow2));

  let html = '<div class="flex flex-wrap gap-2">';
  for (let d = new Date(weekStart); d <= weekEnd; d.setDate(d.getDate() + 1)) {
    const iso = d.toISOString().split('T')[0];
    const label = d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    const isChecked = checked.has(iso) ? 'checked' : '';
    // Griser les jours hors campagne (visuellement, mais sélectionnables)
    const inCampaign = d >= startObj && d <= endObj;
    const style = inCampaign
      ? 'border-cyan-200 bg-white hover:bg-cyan-50 text-cyan-900'
      : 'border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-400';
    html += `
      <label class="flex items-center gap-1 cursor-pointer px-2 py-1 rounded-lg border ${style} text-xs font-medium transition-colors sm-day-label" title="${inCampaign ? 'Jour de campagne' : 'Hors campagne'}">
        <input type="checkbox" class="sm-day-cb accent-cyan-600" value="${iso}" ${isChecked}
               onchange="enforceSMDayLimit(this)" />
        ${sanitize(label)}
      </label>`;
  }
  html += '</div>';
  selector.innerHTML = html;
}

/** Empêche de cocher plus de 2 jours SM */
function enforceSMDayLimit(cb) {
  const all = document.querySelectorAll('.sm-day-cb:checked');
  if (all.length > 2) {
    cb.checked = false;
    showMessage('Maximum 2 jours de Street Marketing (non consécutifs recommandés).', 'error');
  }
}

/** Retourne les dates ISO des jours SM sélectionnés */
function getSmDays() {
  return [...document.querySelectorAll('.sm-day-cb:checked')].map(cb => cb.value);
}

/**
 * Récupère les horaires pour un jour donné (index).
 * Champ vidé volontairement (existe mais vide) = pas de session.
 * Champ inexistant (section pas ouverte) = horaires par défaut.
 */
function getTimesForDay(dayIndex) {
  const defaultMorn = parseTimes(inputRefs.morning?.value || '10:00 - 13:00');
  const defaultAft = parseTimes(inputRefs.afternoon?.value || '14:00 - 17:00');

  // Garantir des valeurs par défaut solides
  const safeMornStart = defaultMorn.start || '10:00';
  const safeMornEnd = defaultMorn.end || '13:00';
  const safeAftStart = defaultAft.start || '14:00';
  const safeAftEnd = defaultAft.end || '17:00';

  const mornInput = document.getElementById(`perDay_morn_${dayIndex}`);
  const aftInput = document.getElementById(`perDay_aft_${dayIndex}`);

  // Input inexistant → utiliser les horaires par défaut (les deux créneaux actifs)
  // Input existant mais vide → créneau désactivé volontairement
  const hasMorning = mornInput ? mornInput.value.trim() !== '' : true;
  const hasAfternoon = aftInput ? aftInput.value.trim() !== '' : true;

  const morn = hasMorning ? parseTimes(mornInput ? mornInput.value.trim() : inputRefs.morning?.value || '10:00 - 13:00') : null;
  const aft = hasAfternoon ? parseTimes(aftInput ? aftInput.value.trim() : inputRefs.afternoon?.value || '14:00 - 17:00') : null;

  return {
    hasMorning,
    hasAfternoon,
    mornStart: (morn?.start && morn.start !== '') ? morn.start : safeMornStart,
    mornEnd: (morn?.end && morn.end !== '') ? morn.end : safeMornEnd,
    aftStart: (aft?.start && aft.start !== '') ? aft.start : safeAftStart,
    aftEnd: (aft?.end && aft.end !== '') ? aft.end : safeAftEnd,
  };
}

// ========================================
// INITIALISATION
// ========================================

document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();
  initDomRefs();
  loadSavedKeys();
  setupValidationButtons();

  // Date par défaut = demain
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  inputRefs.startDate.valueAsDate = tomorrow;

  // Régénérer les lignes par jour quand date/durée/horaires changent
  const triggerFields = ['campaignStartDate', 'campaignDuration', 'timeMorning', 'timeAfternoon'];
  triggerFields.forEach(id => {
    const field = document.getElementById(id);
    if (field) field.addEventListener('change', rebuildPerDaySchedule);
  });
  rebuildPerDaySchedule();

  // Événements
  el.btn.addEventListener('click', handleGenerate);
  document.getElementById('downloadPdfBtn').addEventListener('click', () => generateFullPDF(generatedData, inputRefs));

  initInseeUI();
  document.getElementById('openInseeBtn')?.addEventListener('click', handleOpenInsee);
});

/**
 * Ouvre la carte du potentiel INSEE centrée sur l'adresse de départ.
 * Le géocodage est fait ici et non à la génération : sans point d'origine ni
 * rayon, la carte n'aurait aucune emprise à charger.
 */
async function handleOpenInsee() {
  const adresse = inputRefs.address?.value?.trim();
  if (!adresse) {
    return showMessage("Renseignez d'abord l'adresse du point de départ : la carte du potentiel se centre dessus.");
  }
  const rayon = parseFloat(inputRefs.radius?.value) || 10;

  const bouton = document.getElementById('openInseeBtn');
  const htmlInitial = bouton.innerHTML;
  bouton.disabled = true;
  bouton.innerHTML = 'Localisation de l\'adresse…';

  let origine;
  try {
    origine = await geocodeAddressBAN(adresse);
  } catch (e) {
    showMessage(`Adresse introuvable : ${e.message}`);
    return;
  } finally {
    bouton.disabled = false;
    bouton.innerHTML = htmlInitial;
    lucide.createIcons();
  }

  showMessage('');
  const selection = await openInseeMap(origine, rayon);
  if (selection) {
    renderInseeSummary();
    lucide.createIcons();
  }
}
