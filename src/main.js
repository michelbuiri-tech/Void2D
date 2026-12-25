// Aplicación de Void2D: conecta motor, juego de ejemplo, mods, audio, HUD,
// paneles, editor, ajustes, multijugador y accesibilidad.
import { Engine } from './engine.js';
import { SampleGame } from './game/sample.js';
import { BlankGame } from './game/blank.js';
import { ModManager } from './mods/mods.js';
import { AudioSystem } from './audio/audio.js';
import { UISystem, FocusNavigator } from './ui/ui.js';
import { HomeHub } from './ui/home-hub.js';
import { drawMinimapPlayers } from './ui/minimap.js';
import { drawWorldTrails, drawMinimapTrails } from './ui/trail.js';
import { icon, hydrateIcons } from './ui/icons.js';
import { Editor } from './editor/editor.js';
import { Studio } from './studio/studio.js';
import { ProjectStore } from './studio/project-store.js';
import { ProjectLibrary } from './studio/project-library.js';
import { openIdbStorage } from './core/idb-store.js';
import { setAppStorage, getAppStorage } from './core/app-storage.js';
import { GameTestSession } from './studio/test-session.js';
import { normalizeProjectMode, PROJECT_MODE_BLANK } from './studio/project-mode.js';
import { ProjectChooser } from './ui/project-chooser.js';
import { LearnGuide } from './ui/learn-guide.js';
import {
  buildLearnGameContent, learnGameMeta, learnGameGuide, learnGameCopyName,
  isLearnGameId, normalizeLearnGameId, learnProjectFingerprint,
  learnRuleSatisfied, learnResourceReplaced,
  loadLearnGuideState, saveLearnGuideState,
} from './game/learn-games.js';
import { ErrorLocator } from './core/diagnostics.js';
import { Optimizer, detectMobileProfile, MOBILE_PROFILES } from './core/optimizer.js';
import {
  FPS_MEASURE_SECONDS, measureFpsSamples, formatFpsReport, normalizeFpsReport, deviceInfoFromNavigator,
} from './core/fps-measure.js';
import {
  createPlannerBridge, executePlannerOrder, normalizePlannerOrder, PLANNER_LIMITS,
} from './studio/planner-bridge.js';
import { flowProjectState, buildConsoleCatalog } from './studio/ai-flow.js';
import { mountAiConnectCard } from './studio/ai-connect.js';
import {
  SessionStatsStore, emptySessionStats, sessionStatsFromGame, hasStatsValues,
} from './core/session-stats.js';
import { WEATHER_NAMES } from './game/data.js';
import { ACTION_LABELS } from './core/input.js';
import { NetClient } from './net/client.js';
import { netSimText } from './net/protocol.js';
import {
  LOAD_TEST_DEFAULT_ROOMS, LOAD_TEST_DEFAULT_SECONDS, LOAD_TEST_MAX_ROOMS,
  LOAD_TEST_MIN_SECONDS, LOAD_TEST_MAX_SECONDS,
  loadTestPanelLines, loadTestResultLine, normalizeLoadTestRequest,
} from './net/load-test.js';
import { runLoadTest as runLoadTestHttp } from './net/load-test-client.js';
import {
  appInstallSectionHtml, createPwaInstaller, isEmbeddedAndroidApp, mountAppInstallControls,
} from './ui/app-install.js';
import { syncForcedLandscape, initForcedLandscape, localPointer, localBottom, isForcedLandscape } from './ui/orientation.js';
import { createDialoguePanel } from './ui/dialogue-panel.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const app = $('app');
const audio = new AudioSystem();
const ui = new UISystem();
const focus = new FocusNavigator();
const diagnostics = new ErrorLocator();
const optimizer = new Optimizer();
diagnostics.install();
ui.onFontError = (message) => {
  diagnostics.capture(new Error(message), {
    source: 'fuente sdf',
    hint: 'Genera la fuente SDF con ese glifo en Editor → UI → Fuentes SDF.',
  });
};

let engine = null;
let game = null;
let mods = null;
let editor = null;
let studio = null;
let homeHub = null;
let hubPrevPaused = false;
let hubPrevBlock = false;
let projectLibrary = null;
let projectChooser = null;
let learnGuide = null;
let statsStore = null;
let statsStoreProjectId = '';
let statsSyncLast = 0;
let chooserPrevPaused = false;
let chooserPrevBlock = false;
let net = null;
let netSelectedRoom = 0;
let netLoadTest = { running: false, request: null, result: null, error: '', startedAt: 0 };
const pwaInstaller = createPwaInstaller(window, navigator);
let appInstallPanel = null;
let aiConnectPanel = null;
let gameReady = false;
let blankTesting = false;
let blankTestSession = null;
let blankDialoguePanel = null;
let suppressStudioReturn = false;
let blankHudTimer = 0;
let chatOpen = false;
const chatBubbleEls = new Map();
const playerLabelEls = new Map();
let activeModal = null;
let toastTimer = 0;
let liveAppliedTimer = 0;
let subtitleTimer = 0;
let hudState = null;
let lastHudDraw = 0;
let minimapLast = 0;
const MINIMAP_SPAN = 44; // tiles visibles en el minimapa
const MINIMAP_TILE_RGBA = ['#0b3042', '#155e70', '#c9b579', '#4f9d64', '#3d7e55', '#87939a', '#d6e5e4', '#8f7c59', '#805e3c', '#6e7d79', '#646a6d']
  .map((hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]);
const MINIMAP_EMPTY_RGBA = [6, 26, 24];
const MINIMAP_UNKNOWN_RGBA = [102, 102, 102];
let minimapBase = null; // lienzo fuera de pantalla con el mapa base
let minimapCenter = { tx: 0, ty: 0 };
let minimapDirty = true;
let minimapOverlayLast = 0;
let minimapCellCanvas = null;
let minimapCellCtx = null;
let minimapCellImage = null;
let statsFrameTimer = 0;
let chatStatusCache = '';
let lastBannerVisible = null;
// Caché del HUD: evita reconstruir DOM, canvas y texto SDF cuando el estado
// visible no ha cambiado (antes se regeneraba 10 veces por segundo).
const hudCache = {
  text: new Map(),
  bars: { hp: -1, energy: -1, hunger: -1 },
  hotbar: '',
  quests: '',
  colony: '',
};
let musicMoodLast = 0;
let uiPadPrev = new Set();
let settings = {
  music: true, sfx: true, master: 0.78, musicVol: 0.55, sfxVol: 0.82, uiVol: 0.55,
  uiScale: 1, colorblind: 'none', subtitles: true, quality: 'high', bindings: null,
  trails: true,
};

const SETTINGS_KEY = 'probon.settings.v1';
const CUSTOM_MOD_KEY = 'probon.mod.custom';
const FPS_REPORT_KEY = 'probon.fps.device.report.v1';
let plannerBridge = null;
let mobileProfileApplied = '';
let lastFpsReport = null;

function frameWait() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function setLoading(step, pct) {
  const s = $('loadingStep'), f = $('loadingFill');
  if (s) s.textContent = step;
  if (f) f.style.width = `${Math.max(4, Math.min(100, pct))}%`;
}

function hideLoading() {
  const el = $('loading');
  if (!el) return;
  el.classList.add('done');
  setTimeout(() => { if (el.parentNode) el.style.display = 'none'; }, 500);
}

// Mide la barra superior real (con notch/rotación) y adapta el HUD y el lienzo.
function measureTopbar() {
  const bar = $('topbar');
  if (!bar) return;
  // Altura de caja: no cambia si #app está girado 90° en un teléfono vertical.
  const h = Math.round(bar.clientHeight || bar.getBoundingClientRect().height || 0);
  if (h > 0) document.documentElement.style.setProperty('--topbar-h', `${h}px`);
}

let viewportRaf = 0;
function handleViewportChange() {
  if (viewportRaf) cancelAnimationFrame(viewportRaf);
  viewportRaf = requestAnimationFrame(() => {
    viewportRaf = 0;
    // Teléfono vertical: el motor se gira a horizontal antes de medir y pintar.
    syncForcedLandscape();
    measureTopbar();
    if (engine) {
      try { engine.resize(); } catch (err) { /* ignorar */ }
    }
    try { ui.refreshSdfText(); } catch (err) { /* ignorar */ }
    try { editor?.resizeUiPreviews?.(); } catch (err) { /* ignorar */ }
    if (studio && studio.isOpen && studio.isOpen()) {
      try { studio.onLive?.(); } catch (err) { /* ignorar */ }
    }
  });
}

function toast(message) {
  const el = $('toast');
  if (!el) return;
  el.textContent = String(message);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// Aviso visible de lo que se aplicó en vivo (mapa, datos, UI, shader, galería,
// texto o estilo): se coloca en el borde de la consola del Studio o del panel
// del editor (no sobre el mundo), se funde si el cambio se repite y se va solo.
let lastAppliedText = '';
let lastAppliedAt = 0;
function appliedNotice(label) {
  const el = $('liveApplied'), txt = $('liveAppliedText');
  if (!el || !txt) return;
  const text = String(label || 'Cambio aplicado').trim();
  if (!text) return;
  const now = Date.now();
  const same = text === lastAppliedText && now - lastAppliedAt < 900;
  lastAppliedText = text;
  lastAppliedAt = now;
  txt.textContent = text;
  let top = 12;
  const studioEl = $('studio');
  const editorEl = $('editorDrawer');
  if (studioEl && !studioEl.classList.contains('hidden')) {
    const consoleEl = studioEl.querySelector('.studio-bottom');
    const cr = consoleEl ? consoleEl.getBoundingClientRect() : null;
    if (consoleEl && cr && cr.height > 0 && cr.width > 0) {
      // Sobre la cabecera de la consola del Studio: fuera del viewport del mundo.
      const hLocal = isForcedLandscape(consoleEl) ? cr.width : cr.height;
      top = Math.max(8, Math.round(localBottom(consoleEl) - hLocal + 4));
    } else {
      const vp = studioEl.querySelector('.studio-viewport');
      const vr = vp ? vp.getBoundingClientRect() : null;
      if (vr && vr.height > 0 && vr.width > 0) top = Math.max(12, Math.round(localBottom(vp) - 34));
    }
  } else if (editorEl && !editorEl.classList.contains('hidden')) {
    // Dentro del panel del editor, en su borde inferior, sin tapar el mundo.
    top = Math.max(8, Math.round(localBottom(editorEl) - 34));
  } else {
    const topbar = $('topbar');
    if (topbar) {
      const r = topbar.getBoundingClientRect();
      if (r.height > 0 && r.width > 0) top = Math.round(localBottom(topbar) + 6);
    }
  }
  el.style.top = `${top}px`;
  el.classList.remove('hidden');
  if (!same) {
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  } else {
    el.classList.add('show');
  }
  el.dataset.at = String(now);
  clearTimeout(liveAppliedTimer);
  liveAppliedTimer = setTimeout(() => { el.classList.remove('show'); }, 1500);
}

function subtitle(text, seconds = 2.5) {
  if (!settings.subtitles) return;
  const el = $('subtitles');
  if (!el) return;
  el.textContent = String(text);
  el.classList.add('show');
  clearTimeout(subtitleTimer);
  subtitleTimer = setTimeout(() => el.classList.remove('show'), Math.max(600, seconds * 1000));
}

// ---------- Chat multijugador ----------
function chatTime(ts) {
  const d = new Date(Number.isFinite(ts) ? ts : Date.now());
  return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function renderChatHistory() {
  const log = $('chatLog');
  if (!log) return;
  const entries = net?.chatLog || [];
  log.innerHTML = '';
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty muted';
    empty.textContent = 'Sin mensajes todavía.';
    log.appendChild(empty);
    return;
  }
  for (const m of entries) {
    const line = document.createElement('div');
    const time = document.createElement('span');
    time.className = 'chat-time';
    time.textContent = `[${chatTime(m.time)}]`;
    const text = document.createElement('span');
    text.className = 'chat-text';
    text.textContent = m.text;
    if (m.system) {
      // Avisos de la sala: sólo hora y texto, con su estilo y sin nombre de jugador.
      line.className = 'chat-line system';
      line.append(time, text);
    } else {
      line.className = `chat-line${m.own ? ' own' : ''}`;
      const name = document.createElement('b');
      name.className = 'chat-name';
      name.textContent = `${m.name}: `;
      line.append(time, name, text);
    }
    log.appendChild(line);
  }
  log.scrollTop = log.scrollHeight;
}

function updateChatStatus() {
  const s = $('chatStatus');
  if (!s) return;
  const connected = !!(net && net.connected);
  const n = connected ? (net.lastPeers || []).length : 0;
  const text = connected
    ? (n
      ? `Conectado · ${n} ${n === 1 ? 'jugador cerca' : 'jugadores cerca'}. El chat llega a quienes estén dentro del interés espacial.`
      : 'Conectado · el chat llega a los jugadores dentro del interés espacial.')
    : 'Sin conexión: conéctate en Amigos para chatear.';
  const cls = connected ? 'chat-status' : 'chat-status muted';
  if (chatStatusCache === `${cls}|${text}`) return;
  chatStatusCache = `${cls}|${text}`;
  s.textContent = text;
  s.className = cls;
}

function setChatOpen(open) {
  chatOpen = !!open;
  const panel = $('chatPanel');
  if (panel) panel.classList.toggle('hidden', !chatOpen);
  const btn = $('btnChat');
  if (btn) {
    btn.setAttribute('aria-expanded', chatOpen ? 'true' : 'false');
    btn.setAttribute('aria-label', chatOpen ? 'Cerrar chat' : 'Abrir chat');
    const chev = btn.querySelector('.chev');
    if (chev) chev.textContent = chatOpen ? '▾' : '▸';
  }
  if (chatOpen) {
    renderChatHistory();
    updateChatStatus();
    if (engine) {
      // Al escribir en el chat no debe quedar movimiento ni clics pendientes.
      engine.input.down.clear();
      engine.input.clearClicks();
    }
    try { $('chatInput')?.focus(); } catch (err) { /* ignorar */ }
  }
}

function toggleChat() {
  if (!engine) return;
  if (editor?.isOpen() || studio?.isOpen()) return;
  if (homeHub?.isOpen()) closeHomeHub(false);
  if (projectChooser?.isOpen()) closeProjectChooser(false);
  if (activeModal) closeModal();
  setChatOpen(!chatOpen);
  audio.ui('click');
}

function sendChatMessage() {
  const input = $('chatInput');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  if (!net || !net.connected) {
    toast('Conéctate al servidor (Amigos) para chatear.');
    updateChatStatus();
    return;
  }
  if (!net.sendChat(text)) {
    toast('No se pudo enviar el mensaje.');
    return;
  }
  input.value = '';
  try { input.focus(); } catch (err) { /* ignorar */ }
  audio.ui('click');
}

// Burbujas con el último mensaje de cada jugador remoto, sobre su sprite y
// desvaneciéndose al final de su vida.
function updateChatBubbles() {
  const layer = $('chatBubbles');
  if (!layer) return;
  const hasNet = !!(net && engine && gameReady && net.connected);
  if (!hasNet && chatBubbleEls.size === 0) return;
  const active = new Set();
  if (hasNet && net.bubbles && net.bubbles.size > 0) {
    const bubbles = net.getBubbles(performance.now());
    if (bubbles.length) {
      const peers = new Map((net.lastPeers || []).map((p) => [p.id, p]));
      const zoom = engine.renderer?.camera?.zoom || 1;
      const lift = 32 * zoom + 24;
      for (const b of bubbles) {
        const peer = peers.get(b.id);
        if (!peer) continue;
        const s = engine.renderer.worldToScreen(peer.x, peer.y);
        let el = chatBubbleEls.get(b.id);
        if (!el) {
          el = document.createElement('div');
          el.className = 'chat-bubble';
          layer.appendChild(el);
          chatBubbleEls.set(b.id, el);
        }
        if (el.textContent !== b.text) el.textContent = b.text;
        el.style.left = `${s.x.toFixed(1)}px`;
        el.style.top = `${(s.y - lift).toFixed(1)}px`;
        el.style.opacity = b.alpha.toFixed(2);
        active.add(b.id);
      }
    }
  }
  for (const [id, el] of [...chatBubbleEls]) {
    if (active.has(id)) continue;
    el.remove();
    chatBubbleEls.delete(id);
  }
}

// Etiqueta con el nombre del jugador sobre cada sprite remoto, en su posición
// interpolada de este cuadro.
function updatePlayerLabels() {
  const layer = $('playerLabels');
  if (!layer) return;
  const hasNet = !!(net && engine && gameReady && net.connected);
  if (!hasNet && playerLabelEls.size === 0) return;
  const active = new Set();
  if (hasNet) {
    const speaking = new Set((net.getSpeaking ? net.getSpeaking() : []).map((s) => s.id));
    const peers = net.lastPeers || [];
    if (peers.length) {
      const zoom = engine.renderer?.camera?.zoom || 1;
      const lift = 32 * zoom + 4;
      for (const p of peers) {
        const name = p.name || `Jugador ${p.id}`;
        const s = engine.renderer.worldToScreen(p.x, p.y);
        let el = playerLabelEls.get(p.id);
        if (!el) {
          el = document.createElement('div');
          el.className = 'player-label';
          layer.appendChild(el);
          playerLabelEls.set(p.id, el);
        }
        if (el.textContent !== name) el.textContent = name;
        el.classList.toggle('speaking', speaking.has(p.id));
        el.style.left = `${s.x.toFixed(1)}px`;
        el.style.top = `${(s.y - lift).toFixed(1)}px`;
        active.add(p.id);
      }
    }
  }
  for (const [id, el] of [...playerLabelEls]) {
    if (active.has(id)) continue;
    el.remove();
    playerLabelEls.delete(id);
  }
}

// Rastro de puntos detrás de cada jugador remoto, en su posición interpolada:
// se dibuja en un lienzo encima del mundo a unos 25 Hz (no en cada cuadro) y
// solo cuando hay rastro que pintar; se apaga desde Ajustes. Los puntos viejos
// se desvanecen y el que tapa al sprite no se pinta.
let lastTrailDraw = 0;
let trailDrawn = false;
function updatePlayerTrails(force = false) {
  if (!settings.trails || !net || !net.connected) {
    if (!trailDrawn) return;
  }
  const c = $('playerTrails');
  if (!c) return;
  const now = performance.now();
  if (!force && now - lastTrailDraw < 40) return;
  lastTrailDraw = now;
  const w = Math.max(1, Math.round(c.clientWidth || window.innerWidth || 1));
  const h = Math.max(1, Math.round(c.clientHeight || window.innerHeight || 1));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  const resized = c.width !== bw || c.height !== bh;
  if (resized) { c.width = bw; c.height = bh; trailDrawn = false; }
  const active = !!settings.trails && !!net && !!engine && gameReady && !!engine.renderer;
  let trails = [];
  if (active) {
    try {
      trails = typeof net.getTrails === 'function' ? net.getTrails() : [];
    } catch (err) { trails = []; }
  }
  // Sin rastro y con el lienzo ya limpio no se repinta la pantalla completa.
  if (!trails.length && !trailDrawn && !resized) return;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!trails.length) { trailDrawn = false; return; }
  drawWorldTrails(ctx, w, h, trails, (wx, wy) => engine.renderer.worldToScreen(wx, wy));
  trailDrawn = true;
}

function loadSettings() {
  try {
    const storage = getAppStorage();
    const raw = storage ? storage.getItem(SETTINGS_KEY) : null;
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s && typeof s === 'object') {
      settings = {
        ...settings,
        ...s,
        master: Number.isFinite(s.master) ? Math.max(0, Math.min(1, s.master)) : settings.master,
        musicVol: Number.isFinite(s.musicVol) ? Math.max(0, Math.min(1, s.musicVol)) : settings.musicVol,
        sfxVol: Number.isFinite(s.sfxVol) ? Math.max(0, Math.min(1, s.sfxVol)) : settings.sfxVol,
        uiVol: Number.isFinite(s.uiVol) ? Math.max(0, Math.min(1, s.uiVol)) : settings.uiVol,
        uiScale: Number.isFinite(s.uiScale) ? Math.max(0.8, Math.min(1.5, s.uiScale)) : 1,
        trails: s.trails !== false,
      };
    }
  } catch (err) { /* ajustes corruptos: se usan los valores por defecto */ }
}

function saveSettings() {
  try {
    const storage = getAppStorage();
    if (storage) storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (err) { /* memoria */ }
}

function applySettings() {
  audio.setVolume('master', settings.master);
  audio.setVolume('music', settings.musicVol);
  audio.setVolume('sfx', settings.sfxVol);
  audio.setVolume('ui', settings.uiVol);
  audio.setMusicEnabled(settings.music);
  audio.setSfxEnabled(settings.sfx);
  document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale));
  app.classList.remove('cb-protanopia', 'cb-deuteranopia', 'cb-tritanopia');
  if (settings.colorblind && settings.colorblind !== 'none') app.classList.add(`cb-${settings.colorblind}`);
  if (engine) {
    engine.renderer.setQuality(settings.quality);
    if (settings.bindings) engine.input.setBindings(settings.bindings);
  }
}

function setPauseButton(paused) {
  const btn = $('btnPause');
  if (!btn) return;
  const want = paused ? 'seguir' : 'pausa';
  if (btn.dataset.pauseState === want) return;
  btn.dataset.pauseState = want;
  btn.innerHTML = paused
    ? `${icon('play')}<span class="btn-label">Seguir</span>`
    : `${icon('pause')}<span class="btn-label">Pausa</span>`;
  btn.setAttribute('aria-label', paused ? 'Seguir' : 'Pausa');
}

function syncPauseUi() {
  if (!engine) return;
  const banner = $('pauseBanner');
  const showManual = engine.paused && !activeModal && !(editor && editor.isOpen()) && !(homeHub && homeHub.isOpen()) && !(projectChooser && projectChooser.isOpen());
  if (banner && banner.classList.contains('hidden') !== !showManual) banner.classList.toggle('hidden', !showManual);
  setPauseButton(engine.paused);
}

// Inicio: pantalla amigable que muestra todo el motor con botones grandes.
function openHomeHub() {
  if (!homeHub || !engine) return;
  if (homeHub.isOpen()) return;
  if (blankTesting) exitBlankTest(false);
  if (chatOpen) setChatOpen(false);
  if (activeModal) closeModal();
  closeEditorSilently();
  if (studio?.isOpen()) studio.close();
  if (projectChooser?.isOpen()) closeProjectChooser(false);
  // Pantalla completa de Inicio/Proyectos: pausa el render del juego detrás
  // para no gastar GPU/CPU mientras solo se ven los menús.
  engine.skipRender = true;
  hubPrevPaused = engine.paused;
  hubPrevBlock = engine.input.blockGameInput;
  engine.setPaused(true);
  engine.input.blockGameInput = true;
  engine.input.clearClicks();
  if (game && game.ready) {
    try { game.save(true); } catch (err) { /* guardar no debe impedir abrir Inicio */ }
  }
  const stats = syncProjectStats(true);
  homeHub.setStats(stats, activeProjectName());
  homeHub.open();
  syncPauseUi();
}

function closeHomeHub(resumeGame = false) {
  if (!homeHub?.isOpen()) return;
  homeHub.close();
  if (engine) {
    engine.skipRender = false;
    engine.setPaused(resumeGame ? false : hubPrevPaused);
    engine.input.blockGameInput = hubPrevBlock;
    engine.input.clearClicks();
  }
  syncPauseUi();
}

// Estadísticas de sesión del proyecto activo: se guardan en su propia clave
// para conservar el récord aunque la partida se reinicie.
function emptyStatsSnapshot() {
  return { session: emptySessionStats(), record: emptySessionStats() };
}

function ensureStatsStore() {
  if (!projectLibrary) return null;
  const id = projectLibrary.activeId() || '';
  if (!id) return null;
  if (!statsStore || statsStoreProjectId !== id) {
    statsStore = new SessionStatsStore({ key: projectLibrary.statsKey(id), storage: projectLibrary.storage || undefined });
    statsStoreProjectId = id;
  }
  return statsStore;
}

function syncProjectStats(force = false) {
  const store = ensureStatsStore();
  if (!store) return emptyStatsSnapshot();
  if (game && game.ready) {
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (force || now - statsSyncLast >= 750) {
      statsSyncLast = now;
      store.update(sessionStatsFromGame(game));
    }
  }
  return store.snapshot();
}

function resetProjectStats() {
  const store = ensureStatsStore();
  if (!store) return emptyStatsSnapshot();
  if (game && typeof game.resetTelemetry === 'function') game.resetTelemetry();
  // Guarda la partida con la telemetría a cero para que la puesta a cero
  // sobreviva también al recargar la página.
  if (game && game.ready) {
    try { game.save(true); } catch (err) { /* las estadísticas se reinician igualmente */ }
  }
  const snapshot = store.reset();
  statsSyncLast = 0;
  return snapshot;
}

function activeProjectName() {
  const id = projectLibrary?.activeId ? projectLibrary.activeId() : '';
  if (!id) return '';
  return projectLibrary.get(id)?.name || 'Proyecto';
}

// Pantalla de proyectos: se muestra al entrar al motor (y desde Inicio →
// Proyectos) para crear un proyecto nuevo o abrir uno de los guardados.
function openProjectChooser() {
  if (!projectChooser || !engine) return;
  if (projectChooser.isOpen()) return;
  if (blankTesting) exitBlankTest(false);
  if (chatOpen) setChatOpen(false);
  if (activeModal) closeModal();
  closeEditorSilently();
  if (studio?.isOpen()) studio.close();
  if (homeHub?.isOpen()) closeHomeHub(false);
  engine.skipRender = true;
  chooserPrevPaused = engine.paused;
  chooserPrevBlock = engine.input.blockGameInput;
  engine.setPaused(true);
  engine.input.blockGameInput = true;
  engine.input.clearClicks();
  projectChooser.open();
  syncPauseUi();
}

function closeProjectChooser(resumeGame = false) {
  if (!projectChooser?.isOpen()) return;
  projectChooser.close();
  if (engine) {
    engine.skipRender = false;
    engine.setPaused(resumeGame ? false : chooserPrevPaused);
    engine.input.blockGameInput = chooserPrevBlock;
    engine.input.clearClicks();
  }
  syncPauseUi();
}

// Crear, abrir o borrar proyectos recarga la página para que el mundo, los
// datos, los mods, el historial y la física empiecen limpios con sus claves.
function createProjectFromChooser(name, mode) {
  if (!projectLibrary || !studio) return false;
  const projectMode = normalizeProjectMode(mode);
  const project = studio.newProjectContent(name, projectMode);
  const entry = projectLibrary.create(project, { name: project.name, active: true, mode: projectMode });
  if (!entry) {
    toast(projectLibrary.lastError || 'No se pudo crear el proyecto.');
    projectChooser?.refresh();
    audio.ui('close');
    return false;
  }
  audio.ui('click');
  projectLibrary.setLaunch('studio');
  location.reload();
  return true;
}

// ---------- Juegos completos para aprender y su guía interactiva ----------

function createLearnGameFromChooser(gameId, typedName = '') {
  if (!projectLibrary || !studio) return false;
  const meta = learnGameMeta(gameId);
  if (!meta) return false;
  const name = String(typedName || '').trim().slice(0, 40) || meta.defaultName;
  let project = null;
  try {
    const base = studio.newProjectContent(name, PROJECT_MODE_BLANK);
    project = buildLearnGameContent(meta.id, base);
  } catch (err) {
    toast(`No se pudo crear el juego: ${err.message || err}`);
    return false;
  }
  const entry = projectLibrary.create(project, { name, active: true, mode: PROJECT_MODE_BLANK });
  if (!entry) {
    toast(projectLibrary.lastError || 'No se pudo crear el juego.');
    projectChooser?.refresh();
    audio.ui('close');
    return false;
  }
  const saved = projectLibrary.load(entry.id) || project;
  saveLearnGuideState({
    gameId: meta.id,
    originalId: entry.id,
    originalName: name,
    originalFingerprint: learnProjectFingerprint(saved),
    copyId: '',
    copyName: '',
    exported: false,
    pendingOpen: true,
  });
  audio.ui('click');
  projectLibrary.setLaunch('studio');
  location.reload();
  return true;
}

// Duplica el juego original para practicar: las ediciones de la guía se hacen
// en la copia y el original queda intacto.
function createLearnGuideCopy() {
  if (!projectLibrary || !studio) return null;
  const state = loadLearnGuideState();
  const activeId = projectLibrary.activeId ? projectLibrary.activeId() : '';
  let gameId = state && isLearnGameId(state.gameId) ? normalizeLearnGameId(state.gameId) : '';
  let originalId = state?.originalId || '';
  let original = originalId ? projectLibrary.load(originalId) : null;
  if (!original && activeId) {
    const activeProject = projectLibrary.load(activeId);
    if (activeProject && isLearnGameId(activeProject.learnGame)) {
      original = activeProject;
      originalId = activeId;
      gameId = normalizeLearnGameId(activeProject.learnGame);
    }
  }
  if (!original || !gameId) {
    toast('Abre o crea primero uno de los dos juegos para aprender.');
    return null;
  }
  let clone = null;
  try { clone = JSON.parse(JSON.stringify(original)); } catch (err) { clone = null; }
  if (!clone || typeof clone !== 'object') {
    toast('No se pudo copiar el juego.');
    return null;
  }
  delete clone.savedAt;
  const copyName = learnGameCopyName(original.name || state?.originalName || learnGameMeta(gameId)?.defaultName || 'Juego');
  clone.name = copyName;
  clone.mode = PROJECT_MODE_BLANK;
  clone.learnGame = gameId;
  const entry = projectLibrary.create(clone, { name: copyName, active: true, mode: PROJECT_MODE_BLANK });
  if (!entry) {
    toast(projectLibrary.lastError || 'No se pudo crear la copia de práctica.');
    return null;
  }
  const fingerprint = learnProjectFingerprint(original);
  saveLearnGuideState({
    gameId,
    originalId,
    originalName: original.name || state?.originalName || '',
    originalFingerprint: fingerprint,
    copyId: entry.id,
    copyName,
    exported: false,
    pendingOpen: true,
  });
  audio.ui('click');
  projectLibrary.setLaunch('studio');
  location.reload();
  return entry;
}

function openLearnGuideCopy() {
  const state = loadLearnGuideState();
  if (!state || !state.copyId || !projectLibrary) return false;
  if (!projectLibrary.get(state.copyId)) {
    toast('Tu copia de práctica ya no está guardada.');
    return false;
  }
  saveLearnGuideState({ ...state, pendingOpen: true });
  if (!projectLibrary.setActive(state.copyId)) {
    toast(projectLibrary.lastError || 'No se pudo abrir la copia.');
    return false;
  }
  audio.ui('click');
  projectLibrary.setLaunch('studio');
  location.reload();
  return true;
}

function computeLearnGuideStatus() {
  const state = loadLearnGuideState();
  const activeId = projectLibrary?.activeId ? projectLibrary.activeId() : '';
  const activeEntry = activeId && projectLibrary?.get ? projectLibrary.get(activeId) : null;
  const activeProject = activeId && projectLibrary?.load ? projectLibrary.load(activeId) : null;
  const activeName = activeProject?.name || activeEntry?.name || '';
  const activeGameId = activeProject && isLearnGameId(activeProject.learnGame)
    ? normalizeLearnGameId(activeProject.learnGame)
    : '';
  const gameId = activeGameId || (state && isLearnGameId(state.gameId) ? normalizeLearnGameId(state.gameId) : '');
  let originalId = state?.originalId || '';
  let original = originalId && projectLibrary?.load ? projectLibrary.load(originalId) : null;
  if (!original && activeGameId && activeId !== (state?.copyId || '')) {
    original = activeProject;
    originalId = activeId;
  }
  const copyId = state?.copyId || '';
  const activeKind = activeGameId
    ? (copyId && activeId === copyId ? 'copy' : (originalId && activeId === originalId ? 'original' : 'learn'))
    : 'other';
  const originalExists = !!(originalId && projectLibrary?.get && projectLibrary.get(originalId));
  if (!original && originalExists && projectLibrary?.load) original = projectLibrary.load(originalId);
  let originalUnchanged = null;
  if (originalExists && state?.originalFingerprint && original) {
    originalUnchanged = learnProjectFingerprint(original) === state.originalFingerprint;
  }
  const meta = gameId ? learnGameMeta(gameId) : null;
  const guide = gameId ? learnGameGuide(gameId) : null;
  const graphState = studio?.graph?.getState
    ? studio.graph.getState()
    : (game && typeof game.getRuleGraph === 'function' ? game.getRuleGraph() : null);
  const resourceItems = studio?.resourceLibrary ? studio.resourceLibrary.items : [];
  const sceneState = game && typeof game.getScene === 'function' ? game.getScene() : null;
  const onCopy = activeKind === 'copy';
  const ruleDone = !!(onCopy && gameId && learnRuleSatisfied(gameId, graphState));
  const resourceDone = !!(onCopy && gameId && learnResourceReplaced(gameId, resourceItems, sceneState));
  const exported = !!(onCopy && state?.exported);
  const exportDone = exported && originalUnchanged === true;
  return {
    gameId,
    meta,
    guide,
    activeId,
    activeName,
    activeKind,
    isCopy: onCopy,
    isOriginal: activeKind === 'original',
    originalId,
    originalName: state?.originalName || original?.name || '',
    originalExists,
    originalUnchanged,
    copyId,
    copyName: state?.copyName || '',
    copyExists: !!(copyId && projectLibrary?.get && projectLibrary.get(copyId)),
    ruleDone,
    resourceDone,
    exported,
    exportDone,
    allDone: ruleDone && resourceDone && exportDone,
    canCreateCopy: !!(gameId && originalExists && original),
    needsGame: !gameId,
  };
}

function refreshLearnGuide() {
  if (!learnGuide?.isOpen()) return;
  learnGuide.refresh(computeLearnGuideStatus());
}

function openLearnGuide() {
  if (!learnGuide) return;
  learnGuide.open(computeLearnGuideStatus());
}

function prepareStudioForGuide() {
  if (!studio) return false;
  if (projectChooser?.isOpen()) closeProjectChooser(false);
  if (homeHub?.isOpen()) closeHomeHub(false);
  if (editor?.isOpen()) closeEditorSilently();
  if (activeModal) closeModal();
  if (!studio.isOpen()) studio.open();
  return true;
}

function openGuideRule(nodeId = '') {
  if (!prepareStudioForGuide()) return false;
  studio.showRight('inspector');
  if (nodeId && studio.graph && typeof studio.graph.select === 'function') {
    const exists = studio.graph.nodes && typeof studio.graph.nodes.has === 'function'
      ? studio.graph.nodes.has(nodeId)
      : true;
    if (exists) studio.graph.select(nodeId);
    else toast('No se encontró esa regla en el proyecto; pulsa Comprobar en la guía.');
  }
  const body = studio._q ? studio._q('#studioRightBody') : null;
  if (body && typeof studio._renderInspector === 'function') studio._renderInspector(body);
  return true;
}

function openGuideResources() {
  if (!prepareStudioForGuide()) return false;
  studio.showRight('resources');
  return true;
}

function openGuideExport() {
  if (!prepareStudioForGuide()) return false;
  studio.openWebGameExport();
  return true;
}

function openProjectFromChooser(id) {
  if (!projectLibrary || !id) return false;
  if (!projectLibrary.setActive(id)) {
    toast(projectLibrary.lastError || 'No se pudo abrir el proyecto.');
    projectChooser?.refresh();
    return false;
  }
  audio.ui('click');
  projectLibrary.setLaunch('studio');
  location.reload();
  return true;
}

function deleteProjectFromChooser(id) {
  if (!projectLibrary || !id) return false;
  const wasActive = projectLibrary.activeId() === id;
  if (!projectLibrary.remove(id)) {
    toast(projectLibrary.lastError || 'No se pudo borrar el proyecto.');
    projectChooser?.refresh();
    return false;
  }
  audio.ui('click');
  if (wasActive) {
    // Al borrar el activo se reinicia todo y se aplica el siguiente o se ve la lista.
    projectLibrary.setLaunch('chooser');
    location.reload();
  } else {
    toast('Proyecto borrado.');
    projectChooser?.refresh();
  }
  return true;
}

async function importProjectFromChooser(file) {
  if (!projectLibrary || !file) return false;
  try {
    const data = await new ProjectStore().readFile(file);
    const fallbackName = String(file.name || '').replace(/\.probon$/i, '');
    const name = String(data.name || fallbackName || 'Proyecto importado').trim().slice(0, 40) || 'Proyecto importado';
    const mode = normalizeProjectMode(data.mode);
    const entry = projectLibrary.create({ ...data, name, mode }, { name, active: true, mode });
    if (!entry) {
      toast(projectLibrary.lastError || 'No se pudo importar el proyecto.');
      projectChooser?.refresh();
      return false;
    }
    audio.ui('click');
    projectLibrary.setLaunch('studio');
    location.reload();
    return true;
  } catch (err) {
    toast(`No se pudo importar el proyecto: ${err.message}`);
    projectChooser?.refresh();
    return false;
  }
}

function exportProjectBackupFromChooser() {
  if (!projectLibrary) return false;
  const stamp = new Date().toISOString().slice(0, 10);
  if (!projectLibrary.downloadBackup(`void2d-backup-${stamp}.probonbackup`)) {
    toast(`No se pudo exportar la copia de seguridad: ${projectLibrary.lastError || 'error desconocido'}`);
    return false;
  }
  toast('Copia de seguridad de todos los proyectos descargada.');
  audio.ui('click');
  return true;
}

async function importProjectBackupFromChooser(file) {
  if (!projectLibrary || !file) return false;
  let backup;
  try {
    const text = typeof file.text === 'function'
      ? await file.text()
      : await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsText(file);
      });
    backup = JSON.parse(text);
  } catch (err) {
    toast(`Copia de seguridad incompleta o dañada. No se modificó ningún dato. ${err.message || ''}`.trim());
    projectChooser?.refresh();
    return false;
  }
  const validated = projectLibrary.validateBackup(backup);
  if (!validated) {
    toast(`Copia de seguridad incompleta o dañada. No se modificó ningún dato. ${projectLibrary.lastError || ''}`.trim());
    projectChooser?.refresh();
    return false;
  }
  const strategy = await projectChooser?.chooseBackupImportMode(validated.projects.length);
  if (!strategy) return false;
  if (!projectLibrary.importBackup(validated, strategy)) {
    toast(`No se pudo importar la copia: ${projectLibrary.lastError || 'error de almacenamiento'}`);
    projectChooser?.refresh();
    return false;
  }
  audio.ui('click');
  projectLibrary.setLaunch('chooser');
  location.reload();
  return true;
}

function isBlankProject() {
  return !!(game && game.mode === PROJECT_MODE_BLANK);
}

// Cierra el editor sin reabrir Studio encima (para abrir Inicio, Proyectos o
// un panel modal). El botón Listo del editor sí vuelve a Studio en 2D vacío.
function closeEditorSilently() {
  if (!editor || !editor.isOpen()) return;
  suppressStudioReturn = true;
  try { editor.close(); } finally { suppressStudioReturn = false; }
}

function handleEditorClosed() {
  if (engine) engine.input.clearClicks();
  syncPauseUi();
  if (suppressStudioReturn) return;
  if (isBlankProject() && studio && !studio.isOpen() && !homeHub?.isOpen() && !projectChooser?.isOpen() && !activeModal) {
    studio.rightTab = 'escena';
    studio.open();
  }
}

// Importar un .probon desde Studio con otro modo (colonia ↔ 2D vacío): se
// guarda como proyecto nuevo con su modo y se recarga el runtime adecuado.
function importProjectWithMode(data) {
  if (!projectLibrary || !data) return false;
  const name = String(data.name || 'Proyecto importado').trim().slice(0, 40) || 'Proyecto importado';
  const mode = normalizeProjectMode(data.mode);
  const entry = projectLibrary.create({ ...data, name, mode }, { name, active: true, mode });
  if (!entry) {
    toast(projectLibrary.lastError || 'No se pudo importar el proyecto.');
    return false;
  }
  audio.ui('click');
  projectLibrary.setLaunch('studio');
  location.reload();
  return true;
}

// Prueba de la escena 2D vacía: cierra Studio, activa el modo prueba del
// BlankGame (movimiento con teclado, mando o joystick táctil) y muestra la
// barra para volver a editar.
function playBlankScene() {
  if (!game || !isBlankProject()) return false;
  const canStart = typeof game.canTest === 'function'
    ? game.canTest('game')
    : (typeof game.canStartTest === 'function' ? game.canStartTest() : (typeof game.controlledSprite === 'function' && !!game.controlledSprite()));
  if (!canStart) {
    toast('Importa un sprite y colócalo en la escena inicial para probar.');
    return false;
  }
  if (studio?.isOpen()) studio.close();
  closeEditorSilently();
  if (homeHub?.isOpen()) closeHomeHub(false);
  if (projectChooser?.isOpen()) closeProjectChooser(false);
  if (activeModal) closeModal();
  if (chatOpen) setChatOpen(false);
  if (blankTestSession) {
    blankTestSession.stop();
    blankTestSession = null;
  }
  const session = new GameTestSession({ engine, game });
  if (!session.start('game')) {
    toast('No se pudo iniciar la prueba de la escena.');
    return false;
  }
  blankTestSession = session;
  blankTesting = true;
  engine.setPaused(false);
  engine.input.blockGameInput = false;
  engine.input.down.clear();
  engine.input.touchMove.active = false;
  if (engine.input.touchMove2) engine.input.touchMove2.active = false;
  engine.input.clearClicks();
  engine.input.virtualAction?.('jump', false, 2);
  app.classList.add('blank-testing');
  $('blankTestBar')?.classList.remove('hidden');
  syncPauseUi();
  audio.ui('open');
  return true;
}

// Vuelve de la prueba a la edición: detiene el movimiento de prueba, restaura
// la escena guardada y reabre Studio en la escena 2D (o solo sale si
// reopenStudio es false).
function exitBlankTest(reopenStudio = true) {
  if (!isBlankProject()) return false;
  if (blankTestSession) {
    blankTestSession.stop();
    blankTestSession = null;
  }
  if (game?.testing && typeof game.stopTest === 'function') game.stopTest();
  blankTesting = false;
  app.classList.remove('blank-testing');
  $('blankTestBar')?.classList.add('hidden');
  blankDialoguePanel?.hide();
  if (engine) {
    engine.input.down.clear();
    engine.input.touchMove.active = false;
    if (engine.input.touchMove2) engine.input.touchMove2.active = false;
    engine.input.clearClicks();
    engine.input.virtualAction?.('jump', false);
    engine.input.virtualAction?.('jump', false, 2);
    engine.setPaused(false);
    engine.input.blockGameInput = true;
  }
  $('touchJump2')?.classList.add('hidden');
  if (reopenStudio && studio) {
    studio.rightTab = 'escena';
    studio.open();
  } else {
    syncPauseUi();
  }
  audio.ui('close');
  return true;
}

function openModal(id, options = {}) {
  if (!engine) return;
  if (homeHub?.isOpen()) closeHomeHub(false);
  if (projectChooser?.isOpen()) closeProjectChooser(false);
  if (editor && editor.isOpen()) closeEditorSilently();
  if (activeModal) closeModal();
  const el = $(id);
  if (!el) return;
  activeModal = {
    id,
    pausedBefore: engine.paused,
    blockBefore: engine.input.blockGameInput,
  };
  if (options.pause !== false) engine.setPaused(true);
  if (options.block !== false) engine.input.blockGameInput = true;
  engine.input.clearClicks();
  el.classList.remove('hidden');
  audio.ui('open');
  syncPauseUi();
}

function closeModal(id = null) {
  if (!activeModal) return;
  if (id && activeModal.id !== id) return;
  const el = $(activeModal.id);
  if (el) el.classList.add('hidden');
  if (engine) {
    engine.setPaused(activeModal.pausedBefore);
    engine.input.blockGameInput = activeModal.blockBefore;
    engine.input.clearClicks();
  }
  activeModal = null;
  audio.ui('close');
  syncPauseUi();
}

function closeButton(id) {
  if (!engine) return;
  if (id === 'dialoguePanel') {
    if (game && game.dialogue) game.closeDialogue();
    else closeModal(id);
  } else closeModal(id);
}

// ---------- HUD ----------
function updateHud(state) {
  if (!state) return;
  hudState = state;
  const cache = hudCache.text;
  const setPlain = (id, v) => {
    const e = $(id);
    if (!e) return;
    const value = String(v ?? '');
    if (cache.get(id) === value) return;
    cache.set(id, value);
    e.textContent = value;
  };
  const setSdf = (id, v, sdf) => {
    const e = $(id);
    if (!e) return;
    const sig = `${v}|${sdf.size}|${sdf.bold ? 1 : 0}|${sdf.color || ''}`;
    if (cache.get(id) === sig) return;
    cache.set(id, sig);
    ui.setSdfText(e, String(v), sdf);
  };
  const ink = { size: 12, color: 'var(--ink)', bold: true };
  const small = { size: 11, color: 'var(--muted)' };
  setSdf('statFps', Math.round(state.fps), ink);
  setSdf('statEntities', state.entities, ink);
  setSdf('statChunks', state.chunks, ink);
  setSdf('statTime', state.timeText, small);
  setSdf('statWeather', state.weatherText, small);
  const hp = Math.max(0, Math.min(100, (state.health / Math.max(1, state.maxHealth)) * 100));
  const energy = Math.max(0, Math.min(100, Number(state.energy) || 0));
  const hunger = Math.max(0, Math.min(100, Number(state.hunger) || 0));
  const bars = hudCache.bars;
  const hf = $('healthFill'), ef = $('energyFill'), ff = $('hungerFill');
  if (hf && bars.hp !== hp) { bars.hp = hp; hf.style.transform = `scaleX(${hp / 100})`; }
  if (ef && bars.energy !== energy) { bars.energy = energy; ef.style.transform = `scaleX(${energy / 100})`; }
  if (ff && bars.hunger !== hunger) { bars.hunger = hunger; ff.style.transform = `scaleX(${hunger / 100})`; }
  setSdf('healthText', `${state.health}/${state.maxHealth}`, ink);
  setSdf('energyText', Math.round(state.energy), ink);
  setSdf('hungerText', Math.round(state.hunger), ink);
  renderHotbar(state);
  setPlain('toolHint', `${state.selectedName} · ${state.selectedHint}`);
  renderQuests(state.quests);
  renderColony(state.colonists);
  const caption = $('minimapCaption');
  if (caption) {
    const cap = `${state.timeText} · ${state.weatherText}`;
    if (cache.get('minimapCaption') !== cap) { cache.set('minimapCaption', cap); caption.textContent = cap; }
    const title = `Void2D · seed ${state.seed}`;
    if (caption.title !== title) caption.title = title;
  }
  syncPauseUi();
  updateChatStatus();
  syncSpectateUi(state);
  const now = performance.now();
  if (now - minimapLast > 220) { minimapLast = now; drawMinimap(state); }
}

// Modo espectador: panel del HUD para cambiar de objetivo y reaparecer.
function syncSpectateUi(state) {
  const panel = $('spectatePanel');
  if (!panel) return;
  const on = !!(state && state.spectating);
  if (panel.classList.contains('hidden') === on) panel.classList.toggle('hidden', !on);
  if (!on) return;
  const target = state.spectateTarget || '';
  const count = state.spectateCount || 0;
  const text = $('spectateText');
  if (text) {
    text.textContent = target
      ? `Observando a ${target}.`
      : 'Sin jugadores vivos cerca: espera o reaparece.';
  }
  const prev = $('spectatePrev');
  const next = $('spectateNext');
  if (prev) prev.disabled = count < 2;
  if (next) next.disabled = count < 2;
  // Zoom del espectador: valor visible y botones desactivados en sus límites.
  const zoom = Number.isFinite(state.spectateZoom) ? state.spectateZoom : 0;
  const zoomText = $('spectateZoom');
  if (zoomText) zoomText.textContent = zoom > 0 ? `Zoom ${zoom.toFixed(2)}×` : '';
  const zoomOut = $('spectateZoomOut'), zoomIn = $('spectateZoomIn');
  if (zoomOut) zoomOut.disabled = zoom > 0 && zoom <= (Number(state.spectateZoomMin) || 0);
  if (zoomIn) zoomIn.disabled = zoom > 0 && zoom >= (Number(state.spectateZoomMax) || 0);
}

function drawItemCanvas(canvasEl, itemId, size = 32) {
  if (!canvasEl || !engine) return;
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  ctx.imageSmoothingEnabled = false;
  const frame = engine.atlas.frame(engine.atlas.iconFrameName(itemId));
  const source = typeof engine.atlas.frameCanvas === 'function' ? engine.atlas.frameCanvas(frame) : engine.atlas.canvas;
  if (source) ctx.drawImage(source, frame.x, frame.y, frame.w, frame.h, 0, 0, size, size);
}

function renderHotbar(state) {
  const slots = state.hotbar || [];
  let sig = String(state.selectedSlot);
  for (let i = 0; i < 9; i++) {
    const d = slots[i];
    sig += d ? `|${d.itemId}:${d.count}` : '|-';
  }
  if (sig === hudCache.hotbar) return;
  hudCache.hotbar = sig;
  const bar = $('hotbar');
  if (!bar) return;
  bar.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const data = slots[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `slot${i === state.selectedSlot ? ' active' : ''}`;
    b.dataset.slot = String(i);
    b.dataset.focusable = '';
    b.title = data ? `${state.selectedName && i === state.selectedSlot ? state.selectedName : ''}` : 'Vacío';
    const key = document.createElement('span');
    key.className = 'slot-key';
    ui.setSdfText(key, String(i + 1), { size: 9, color: 'var(--muted)' });
    b.appendChild(key);
    if (data) {
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      b.appendChild(c);
      drawItemCanvas(c, data.itemId, 32);
      const count = document.createElement('span');
      count.className = 'slot-count';
      if (data.count > 1) ui.setSdfText(count, String(data.count), { size: 10, bold: true, color: '#ffffff' });
      b.appendChild(count);
      b.title = `${game?.data?.items?.[data.itemId]?.name || data.itemId} ×${data.count}`;
      b.setAttribute('aria-label', `Ranura ${i + 1}: ${game?.data?.items?.[data.itemId]?.name || data.itemId}, ${data.count}`);
    } else {
      b.setAttribute('aria-label', `Ranura ${i + 1} vacía`);
    }
    bar.appendChild(b);
  }
}

function renderQuests(quests) {
  const body = $('questBody');
  if (!body) return;
  let sig = '';
  try { sig = JSON.stringify(quests || []); } catch (err) { sig = `n:${(quests || []).length}`; }
  if (sig === hudCache.quests) return;
  hudCache.quests = sig;
  body.innerHTML = '';
  if (!quests || !quests.length) {
    body.innerHTML = '<div class="quest-title">Sin misiones activas</div><div>Habla con el Anciano (E) para aceptar un encargo.</div>';
    return;
  }
  for (const q of quests) {
    const wrap = document.createElement('div');
    wrap.style.marginBottom = '12px';
    const title = document.createElement('div');
    title.className = 'quest-title';
    const titleText = document.createElement('span');
    ui.setSdfText(titleText, q.title, { size: 13, bold: true, color: 'var(--ink)' });
    title.appendChild(titleText);
    const badge = document.createElement('span');
    badge.className = `badge${q.state === 'completed' ? '' : q.state === 'available' ? ' warn' : ''}`;
    badge.style.marginLeft = '7px';
    badge.textContent = q.state === 'completed' ? 'Completada' : q.state === 'available' ? 'Disponible' : 'Activa';
    title.appendChild(badge);
    wrap.appendChild(title);
    if (q.description) {
      const desc = document.createElement('div');
      desc.textContent = q.description;
      desc.style.marginBottom = '5px';
      wrap.appendChild(desc);
    }
    for (const o of q.objectives || []) {
      const pct = o.count ? o.have / o.count : 0;
      const bar = document.createElement('div');
      bar.className = 'quest-progress';
      const fill = document.createElement('i');
      fill.style.width = `${Math.min(100, pct * 100)}%`;
      bar.appendChild(fill);
      const label = document.createElement('div');
      label.style.fontSize = '10px';
      label.style.color = 'var(--muted)';
      label.textContent = `${o.label} · ${o.have}/${o.count}`;
      wrap.append(label, bar);
    }
    if (q.reward) {
      const r = document.createElement('div');
      r.className = 'quest-reward';
      // La etiqueta y los ítems van aparte para que el nombre de la
      // recompensa no se parta a mitad de línea en el diario estrecho.
      const lab = document.createElement('span');
      lab.className = 'quest-reward-label';
      lab.textContent = 'Recompensa';
      const val = document.createElement('span');
      val.className = 'quest-reward-items';
      val.textContent = q.reward;
      r.append(lab, val);
      wrap.appendChild(r);
    }
    body.appendChild(wrap);
  }
}

function renderColony(colonists) {
  const body = $('colonyBody');
  if (!body) return;
  const list = Array.isArray(colonists) ? colonists : [];
  let sig = '';
  for (let i = 0; i < list.length; i++) {
    const c = list[i] || {};
    sig += `${c.id}:${c.name}:${c.jobName}:${c.roleName}:${c.priorityName}:${c.hunger}:${c.energy}:${c.carryCount || 0}:${c.carryItem || ''}|`;
  }
  if (sig === hudCache.colony) return;
  hudCache.colony = sig;
  body.innerHTML = '';
  if (!colonists || !colonists.length) {
    body.textContent = 'No hay colonos.';
    return;
  }
  for (const c of colonists) {
    const row = document.createElement('div');
    row.className = 'colonist-row';
    row.style.flexDirection = 'column';
    row.style.alignItems = 'stretch';
    row.style.gap = '4px';
    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    const name = document.createElement('strong');
    name.textContent = c.name;
    const job = document.createElement('span');
    job.textContent = c.jobName;
    head.append(name, job);
    const info = document.createElement('div');
    info.style.color = 'var(--muted)';
    info.textContent = `${c.roleName} · prioridad ${c.priorityName} · hambre ${c.hunger} · energía ${c.energy}${c.carryCount ? ` · lleva ${c.carryCount} ${c.carryItem}` : ''}`;
    const actions = document.createElement('div');
    actions.className = 'tool-row';
    const role = document.createElement('button');
    role.type = 'button'; role.className = 'btn ghost small'; role.textContent = 'Cambiar rol'; role.dataset.colAction = 'role'; role.dataset.colId = String(c.id); role.dataset.focusable = '';
    const prio = document.createElement('button');
    prio.type = 'button'; prio.className = 'btn ghost small'; prio.textContent = 'Prioridad'; prio.dataset.colAction = 'priority'; prio.dataset.colId = String(c.id); prio.dataset.focusable = '';
    actions.append(role, prio);
    row.append(head, info, actions);
    body.appendChild(row);
  }
}

// Dibuja el mapa base del minimapa (terreno, edificios, colonos, limos, anciano
// y el marcador propio) en un lienzo fuera de pantalla. Los jugadores de la
// sala se ponen encima cada cuadro con su posición interpolada.
function drawMinimap(state) {
  const c = $('minimap');
  if (!c || !engine || !game) return;
  const W = Math.max(1, c.width | 0), H = Math.max(1, c.height | 0);
  if (!minimapBase) minimapBase = document.createElement('canvas');
  if (minimapBase.width !== W) minimapBase.width = W;
  if (minimapBase.height !== H) minimapBase.height = H;
  const ctx = minimapBase.getContext('2d');
  if (!ctx) return;
  const span = MINIMAP_SPAN; // tiles visibles en el minimapa
  const step = Math.max(1, Math.ceil(W / span));
  const cells = Math.ceil(W / step);
  const p = state.playerTile || { tx: 0, ty: 0 };
  minimapCenter = { tx: p.tx, ty: p.ty };
  // Rejilla de tiles en un lienzo de `cells × cells` píxeles y luego escalada
  // sin suavizado: antes se hacían miles de fillRect en cada actualización.
  if (!minimapCellCanvas || minimapCellCanvas.width !== cells || minimapCellCanvas.height !== cells) {
    minimapCellCanvas = document.createElement('canvas');
    minimapCellCanvas.width = cells;
    minimapCellCanvas.height = cells;
    minimapCellCtx = minimapCellCanvas.getContext('2d');
    minimapCellImage = minimapCellCtx ? minimapCellCtx.createImageData(cells, cells) : null;
  }
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#06120f';
  ctx.fillRect(0, 0, W, H);
  if (minimapCellCtx && minimapCellImage) {
    const data = minimapCellImage.data;
    const half = Math.floor(cells / 2);
    let o = 0;
    for (let y = 0; y < cells; y++) {
      const ty = p.ty + y - half;
      for (let x = 0; x < cells; x++) {
        const tx = p.tx + x - half;
        const tile = game.world.getTile(tx, ty);
        const col = tile >= 0 ? (MINIMAP_TILE_RGBA[tile] || MINIMAP_UNKNOWN_RGBA) : MINIMAP_EMPTY_RGBA;
        data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
        o += 4;
      }
    }
    minimapCellCtx.putImageData(minimapCellImage, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(minimapCellCanvas, 0, 0, cells * step, cells * step);
  } else {
    const colors = ['#0b3042', '#155e70', '#c9b579', '#4f9d64', '#3d7e55', '#87939a', '#d6e5e4', '#8f7c59', '#805e3c', '#6e7d79', '#646a6d'];
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const tx = p.tx + x - Math.floor(cells / 2);
        const ty = p.ty + y - Math.floor(cells / 2);
        const tile = game.world.getTile(tx, ty);
        ctx.fillStyle = tile < 0 ? '#061a18' : (colors[tile] || '#666');
        ctx.fillRect(x * step, y * step, step, step);
      }
    }
  }
  // edificios, colonos, limos y anciano
  for (const rec of game.buildings.values()) {
    const x = Math.floor(W / 2) + (rec.tx - p.tx) * step;
    const y = Math.floor(H / 2) + (rec.ty - p.ty) * step;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    ctx.fillStyle = rec.kind === 'campfire' || rec.kind === 'torch' ? '#ffb45a' : '#e0bd7e';
    ctx.fillRect(x - 1, y - 1, 3, 3);
  }
  if (game.ecs) {
    const ids = game.ecs.query(['transform']);
    const t = game.ecs.component('transform');
    for (const id of ids) {
      if (!game.ecs.alive[id]) continue;
      let color = null;
      if (game.ecs.has(id, 'enemy')) color = '#ff6f6f';
      else if (game.ecs.has(id, 'colonist')) color = '#7bd3a2';
      if (id === game.elderId) color = '#ffe08a';
      if (!color) continue;
      const ex = t.x[id] / 1024;
      const ey = t.y[id] / 1024;
      const x = Math.floor(W / 2) + (ex - p.tx) * step;
      const y = Math.floor(H / 2) + (ey - p.ty) * step;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x - 1, y - 1, 3, 3);
    }
  }
  ctx.fillStyle = '#8fe5ff';
  ctx.fillRect(Math.floor(W / 2) - 2, Math.floor(H / 2) - 2, 4, 4);
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  minimapDirty = true;
  updateMinimapPlayers(true);
}

// Copia el mapa base al minimapa y dibuja encima a los jugadores de la sala:
// su rastro (si está activado en Ajustes), y el punto de color con su nombre
// si están dentro del radio o la flecha en el borde si quedan fuera. Solo se
// repinta a ~20 Hz cuando hay sala; sin sala basta la copia de drawMinimap.
function updateMinimapPlayers(force = false) {
  const c = $('minimap');
  if (!c || !minimapBase) return;
  const inRoom = !!(net && net.room && game);
  const now = performance.now();
  if (!force) {
    if (!inRoom) {
      if (!minimapDirty) return;
    } else if (now - minimapOverlayLast < 50) {
      return;
    }
  }
  if (inRoom) minimapOverlayLast = now;
  minimapDirty = false;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  if (minimapBase.width === W && minimapBase.height === H) ctx.drawImage(minimapBase, 0, 0);
  else ctx.drawImage(minimapBase, 0, 0, W, H);
  if (!inRoom) return;
  const step = Math.max(1, Math.ceil(W / MINIMAP_SPAN));
  if (settings.trails) {
    let trails = [];
    try {
      trails = typeof net.getTrails === 'function' ? net.getTrails() : [];
    } catch (err) { trails = []; }
    if (trails.length) drawMinimapTrails(ctx, W, H, minimapCenter, step, trails);
  }
  let peers = [];
  try {
    peers = typeof net.interpolateRoomPlayers === 'function' ? net.interpolateRoomPlayers() : (net.lastPeers || []);
  } catch (err) { peers = []; }
  if (!peers.length) return;
  drawMinimapPlayers(ctx, W, H, minimapCenter, step, peers, { ownId: net.id });
}

// ---------- Crafteo ----------
function toggleCraft() {
  if (!engine) return;
  if (activeModal?.id === 'craftPanel') closeModal('craftPanel');
  else {
    openModal('craftPanel');
    renderCraft();
  }
}

function renderCraft() {
  const body = $('craftBody');
  if (!body || !game) return;
  const state = game.getCraftState();
  body.innerHTML = '';
  const note = document.createElement('p');
  note.className = 'muted';
  note.textContent = 'Selecciona una receta. Las estaciones (mesa de trabajo, hoguera) deben estar a menos de 3 tiles del jugador.';
  body.appendChild(note);
  for (const r of state.recipes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `recipe${r.can ? '' : ' disabled'}`;
    btn.disabled = !r.can;
    btn.dataset.recipe = r.id;
    btn.dataset.focusable = '';
    const c = document.createElement('canvas');
    c.width = 30; c.height = 30;
    btn.appendChild(c);
    drawItemCanvas(c, r.output, 30);
    const main = document.createElement('div');
    main.className = 'recipe-main';
    const name = document.createElement('div');
    name.className = 'recipe-name';
    ui.setSdfText(name, `${r.name} ×${r.count}`, { size: 13, bold: true, color: 'var(--ink)' });
    const cost = document.createElement('div');
    cost.className = 'recipe-cost';
    cost.textContent = r.inputs.map((i) => `${i.name} ${i.have}/${i.count}`).join(' · ');
    const station = document.createElement('div');
    station.className = 'recipe-station';
    station.textContent = r.station === 'hand' ? 'A mano' : `${r.stationName}${r.stationOk ? '' : ' · acércate'}`;
    main.append(name, cost, station);
    btn.appendChild(main);
    body.appendChild(btn);
  }
}

// ---------- Diálogo ----------
function openDialogue(dialogue) {
  if (!engine) return;
  openModal('dialoguePanel', { pause: true, block: true });
  const speaker = $('dialogueSpeaker'), text = $('dialogueText'), choices = $('dialogueChoices');
  if (speaker) speaker.textContent = dialogue.speaker || 'Anciano';
  if (text) text.textContent = dialogue.text || '';
  if (choices) {
    choices.innerHTML = '';
    (dialogue.choices || []).forEach((ch, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost'; b.textContent = ch.label || 'Continuar'; b.dataset.focusable = '';
      b.addEventListener('click', () => game.chooseDialogue(i));
      choices.appendChild(b);
    });
  }
}

function closeDialogueHook() {
  if (activeModal?.id === 'dialoguePanel') closeModal('dialoguePanel');
}

// ---------- Ajustes ----------
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (isEmbeddedAndroidApp(navigator)) return;
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (location.protocol !== 'https:' && !local) return;
  const register = () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('No se pudo registrar el service worker:', err?.message || err);
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

function openSettings() {
  if (!engine) return;
  if (activeModal?.id === 'settingsPanel') { closeModal('settingsPanel'); return; }
  openModal('settingsPanel');
  buildSettings();
}

function deviceInfoSafe() {
  try { return deviceInfoFromNavigator(navigator, window); }
  catch (err) { return { platform: '', userAgent: '', touch: false, mobile: false, cores: 0, memoryGB: 0, dpr: 1, screen: '' }; }
}

function loadLastFpsReport() {
  try {
    const storage = getAppStorage();
    const raw = storage ? storage.getItem(FPS_REPORT_KEY) : null;
    return raw ? normalizeFpsReport(JSON.parse(raw)) : null;
  } catch (err) { return null; }
}

function saveLastFpsReport(report) {
  try {
    const storage = getAppStorage();
    if (storage && report) storage.setItem(FPS_REPORT_KEY, JSON.stringify(report));
  } catch (err) { /* sin almacenamiento: el informe queda en memoria */ }
}

function renderFpsReport() {
  const box = $('setFpsReport');
  if (!box) return;
  if (!lastFpsReport) {
    box.textContent = 'Sin medición todavía: pulsa «Medir FPS» para obtener la medida real de este dispositivo con su perfil móvil.';
    return;
  }
  box.textContent = formatFpsReport(lastFpsReport);
}

// Mide los FPS reales del motor con el perfil móvil aplicado y guarda el
// informe del dispositivo (también accesible desde la consola y window.__void2d).
async function measureFpsNow(seconds = FPS_MEASURE_SECONDS) {
  if (!engine) return null;
  const span = Math.max(0.5, Math.min(30, Number(seconds) || FPS_MEASURE_SECONDS));
  const status = $('setFpsStatus');
  if (status) status.textContent = `Midiendo FPS durante ${span} s…`;
  const device = deviceInfoSafe();
  const profileName = detectMobileProfile(device);
  const report = await measureFpsSamples(engine, {
    seconds: span,
    device,
    profile: profileName,
    profileLabel: MOBILE_PROFILES[profileName]?.label || profileName,
  });
  lastFpsReport = report;
  saveLastFpsReport(report);
  renderFpsReport();
  if (status) status.textContent = report && report.fps !== null
    ? `Medido: ${report.fps} FPS medios (${report.samples} muestras en ${report.seconds} s).`
    : 'Sin muestras de FPS: el motor aún no está dibujando.';
  return report;
}

// Ejecuta una orden llegada del planificador externo (Buffy u otra IA): usa el
// puente de IA para comandos 2D o el copiloto local para órdenes en español.
async function handlePlannerOrder(order) {
  if (!studio) return { ok: false, reply: 'El Studio aún no está listo.', results: [] };
  if (order && Number(order.jobId) > 0 && typeof studio.runExternalJobOrder === 'function') {
    const outcome = await studio.runExternalJobOrder(order);
    return outcome || { ok: false, reply: 'No se pudo ejecutar la orden del trabajo externo.', results: [] };
  }
  const normalized = normalizePlannerOrder(order);
  if (!normalized.text && !normalized.commands.length && !normalized.line) return { ok: false, reply: 'Orden vacía.', results: [] };
  const outcome = executePlannerOrder(normalized, { aiBridge: studio.aiBridge, copilot: studio.ai });
  const reply = String(outcome?.reply || '');
  if (reply) toast(`Planificador: ${reply.slice(0, 140)}`);
  try {
    studio.log?.(`Planificador externo: ${normalized.text || JSON.stringify(normalized.commands)} → ${outcome.ok ? 'ok' : 'error'}`, outcome.ok ? 'ok' : 'err');
  } catch (err) { /* la consola no debe romper la orden */ }
  return outcome;
}

// Encola una orden en /api/planner (para enviarla desde la propia app).
async function submitPlannerOrder(order) {
  const body = normalizePlannerOrder(order);
  if (!body.text && !body.commands.length && !body.line) return { ok: false, error: 'Falta texto, línea o comandos.' };
  try {
    const res = await fetch('/api/planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    return data && typeof data === 'object' ? data : { ok: res.ok };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

function buildPlannerContextPayload() {
  return {
    project: studio ? flowProjectState(studio) : null,
    consoleCatalog: buildConsoleCatalog(),
    app: {
      ready: !!gameReady,
      projectName: studio?.projectName || '',
      mode: studio?.game?.mode || '',
    },
  };
}

function buildSettings() {
  const body = $('settingsBody');
  if (!body) return;
  if (aiConnectPanel?.dispose) aiConnectPanel.dispose();
  aiConnectPanel = null;
  body.innerHTML = `
    ${appInstallSectionHtml()}
    <section class="editor-section" id="settingsAiConnect">
      <div id="settingsAiConnectCard"></div>
    </section>
    <section class="editor-section">
      <h3>Audio</h3>
      <div class="field-row"><label>Música</label><input type="checkbox" id="setMusic" ${settings.music ? 'checked' : ''}></div>
      <div class="field-row"><label>Volumen música</label><input type="range" id="setMusicVol" min="0" max="1" step="0.02" value="${settings.musicVol}"></div>
      <div class="field-row"><label>Efectos</label><input type="checkbox" id="setSfx" ${settings.sfx ? 'checked' : ''}></div>
      <div class="field-row"><label>Volumen SFX</label><input type="range" id="setSfxVol" min="0" max="1" step="0.02" value="${settings.sfxVol}"></div>
      <div class="field-row"><label>Volumen maestro</label><input type="range" id="setMaster" min="0" max="1" step="0.02" value="${settings.master}"></div>
    </section>
    <section class="editor-section">
      <h3>Accesibilidad</h3>
      <div class="field-row"><label>Daltonismo</label><select id="setColorblind">
        <option value="none"${settings.colorblind === 'none' ? ' selected' : ''}>Sin filtro</option>
        <option value="protanopia"${settings.colorblind === 'protanopia' ? ' selected' : ''}>Protanopia</option>
        <option value="deuteranopia"${settings.colorblind === 'deuteranopia' ? ' selected' : ''}>Deuteranopia</option>
        <option value="tritanopia"${settings.colorblind === 'tritanopia' ? ' selected' : ''}>Tritanopia</option>
      </select></div>
      <div class="field-row"><label>Subtítulos</label><input type="checkbox" id="setSubtitles" ${settings.subtitles ? 'checked' : ''}></div>
      <div class="field-row"><label>Escalado UI</label><input type="range" id="setUiScale" min="0.8" max="1.5" step="0.05" value="${settings.uiScale}"></div>
    </section>
    <section class="editor-section">
      <h3>Multijugador</h3>
      <div class="field-row"><label>Rastro de jugadores remotos</label><input type="checkbox" id="setTrails" ${settings.trails ? 'checked' : ''}></div>
      <p class="muted">Dibuja detrás de cada jugador remoto un rastro de puntos con sus últimas posiciones, también en el minimapa.</p>
    </section>
    <section class="editor-section" id="settingsPerformance">
      <h3>Rendimiento</h3>
      <div class="field-row"><label>Calidad</label><select id="setQuality">
        <option value="high"${settings.quality === 'high' ? ' selected' : ''}>Alta · HDR + bloom + luces</option>
        <option value="medium"${settings.quality === 'medium' ? ' selected' : ''}>Media · HDR sin bloom</option>
        <option value="low"${settings.quality === 'low' ? ' selected' : ''}>Baja · sin post-procesado</option>
      </select></div>
      <div class="field-row"><label>Perfil móvil</label><span class="muted" id="setMobileProfile">…</span></div>
      <p class="muted">El perfil se elige por memoria y núcleos del dispositivo y ajusta calidad, luces, chunks y partículas. El editor y el perfilador muestran el coste real por sistema.</p>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="setMeasureFps" data-focusable>Medir FPS (${FPS_MEASURE_SECONDS} s)</button>
        <button type="button" class="btn ghost small" id="setApplyProfile" data-focusable>Aplicar perfil recomendado</button>
        <span class="muted" id="setFpsStatus">Sin medir.</span>
      </div>
      <div id="setFpsReport" class="log-list" style="max-height:140px;white-space:pre-wrap"></div>
    </section>
    <section class="editor-section">
      <h3>Controles</h3>
      <div id="settingsBindings"></div>
      <p class="muted">Haz clic en un control y pulsa una tecla. El ratón izquierdo siempre actúa sobre el mundo; el mando usa stick y botones A/X/Y/Start.</p>
    </section>
  `;
  const bindChange = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
  bindChange('setMusic', 'change', (e) => { settings.music = e.target.checked; audio.setMusicEnabled(settings.music); saveSettings(); });
  bindChange('setSfx', 'change', (e) => { settings.sfx = e.target.checked; audio.setSfxEnabled(settings.sfx); saveSettings(); });
  bindChange('setMusicVol', 'input', (e) => { settings.musicVol = Number(e.target.value); audio.setVolume('music', settings.musicVol); saveSettings(); });
  bindChange('setSfxVol', 'input', (e) => { settings.sfxVol = Number(e.target.value); audio.setVolume('sfx', settings.sfxVol); saveSettings(); });
  bindChange('setMaster', 'input', (e) => { settings.master = Number(e.target.value); audio.setVolume('master', settings.master); saveSettings(); });
  bindChange('setSubtitles', 'change', (e) => { settings.subtitles = e.target.checked; if (!settings.subtitles) $('subtitles')?.classList.remove('show'); saveSettings(); });
  bindChange('setUiScale', 'input', (e) => { settings.uiScale = Number(e.target.value); applySettings(); saveSettings(); });
  bindChange('setColorblind', 'change', (e) => { settings.colorblind = e.target.value; applySettings(); saveSettings(); });
  bindChange('setTrails', 'change', (e) => { settings.trails = e.target.checked; saveSettings(); updatePlayerTrails(true); });
  bindChange('setQuality', 'change', (e) => { settings.quality = e.target.value; engine.renderer.setQuality(settings.quality); saveSettings(); });
  const deviceForProfile = deviceInfoSafe();
  const recommendedProfile = detectMobileProfile(deviceForProfile);
  const prof = MOBILE_PROFILES[recommendedProfile] || MOBILE_PROFILES.high;
  const profileEl = $('setMobileProfile');
  if (profileEl) {
    const applied = mobileProfileApplied && MOBILE_PROFILES[mobileProfileApplied] ? ` · aplicado: ${MOBILE_PROFILES[mobileProfileApplied].label}` : '';
    profileEl.textContent = `${prof.label} · calidad ${prof.quality} · luces ${prof.lightBudget} · chunks radio ${prof.chunkRadius}${applied}`;
  }
  $('setApplyProfile')?.addEventListener('click', () => {
    if (!engine || !game) return;
    const res = optimizer.applyMobileProfile(engine, game, deviceInfoSafe());
    mobileProfileApplied = res?.profile || recommendedProfile;
    if ($('setFpsStatus')) $('setFpsStatus').textContent = 'Perfil aplicado; pulsa «Medir FPS» para comprobar el rendimiento real.';
    toast(res ? `Perfil aplicado: ${res.action}.` : 'No se pudo aplicar el perfil.');
    buildSettings();
  });
  const measureFpsBtn = $('setMeasureFps');
  measureFpsBtn?.addEventListener('click', async () => {
    if (measureFpsBtn.disabled) return;
    measureFpsBtn.disabled = true;
    try { await measureFpsNow(FPS_MEASURE_SECONDS); }
    catch (err) { if ($('setFpsStatus')) $('setFpsStatus').textContent = `No se pudo medir: ${err?.message || err}`; }
    measureFpsBtn.disabled = false;
  });
  if (!lastFpsReport) lastFpsReport = loadLastFpsReport();
  renderFpsReport();
  renderBindings();
  if (appInstallPanel) { appInstallPanel.dispose(); appInstallPanel = null; }
  appInstallPanel = mountAppInstallControls($('settingsApp'), {
    installer: pwaInstaller,
    onToast: (m) => toast(m),
  });
  const aiConnectHost = $('settingsAiConnectCard');
  if (aiConnectHost) {
    aiConnectPanel = mountAiConnectCard(aiConnectHost, {
      origin: typeof location !== 'undefined' ? location.origin : '',
      storage: projectLibrary?.storage || (typeof localStorage !== 'undefined' ? localStorage : null),
    });
  }
}

function renderBindings() {
  const wrap = $('settingsBindings');
  if (!wrap || !engine) return;
  wrap.innerHTML = '';
  const input = engine.input;
  for (const action of Object.keys(input.bindings)) {
    const row = document.createElement('div');
    row.className = 'field-row';
    const label = document.createElement('label');
    label.textContent = ACTION_LABELS[action] || action;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn ghost small'; btn.textContent = input.bindingLabel(action); btn.dataset.focusable = '';
    btn.addEventListener('click', () => {
      btn.textContent = 'Pulsa una tecla…';
      input.captureKey((code) => {
        if (code) {
          input.rebind(action, code);
          settings.bindings = input.exportBindings();
          saveSettings();
          updateHud(game.getHudState());
        }
        // El modal sigue abierto: se mantiene bloqueada la entrada de juego.
        input.blockGameInput = true;
        btn.textContent = input.bindingLabel(action);
        audio.ui('click');
      });
    });
    row.append(label, btn);
    wrap.appendChild(row);
  }
}

// ---------- Multijugador: chat de voz ----------
// Estado del micrófono, del botón de pulsar para hablar y de la lista para
// silenciar a cada jugador en el panel.
function syncVoiceUi() {
  if (!net) return;
  const s = $('netVoiceStatus');
  if (s) {
    s.textContent = net.voiceAvailable === null
      ? 'Micrófono: sin comprobar (mantén pulsado Hablar).'
      : net.voiceAvailable ? 'Micrófono disponible.' : 'Micrófono no disponible.';
  }
  const list = $('netVoiceList');
  if (list) {
    list.innerHTML = '';
    const peers = net.lastPeers || [];
    if (!peers.length) list.textContent = 'Sin jugadores remotos.';
    for (const p of peers) {
      const row = document.createElement('div');
      row.className = 'colonist-row';
      const name = document.createElement('span');
      name.textContent = p.name || `Jugador ${p.id}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ghost small';
      btn.dataset.voice = String(p.id);
      btn.dataset.focusable = '';
      btn.textContent = net.voiceMuted.has(p.id) ? 'Quitar silencio' : 'Silenciar';
      btn.setAttribute('aria-pressed', net.voiceMuted.has(p.id) ? 'true' : 'false');
      row.append(name, btn);
      list.appendChild(row);
    }
  }
  const vb = $('btnVoice');
  if (vb) {
    const busy = !!net.talking;
    vb.classList.toggle('talking', busy);
    vb.disabled = net.voiceAvailable === false && !busy;
    const ind = $('voiceIndicator');
    if (ind) ind.textContent = busy ? '●' : '';
    vb.setAttribute('aria-label', busy ? 'Grabando, suelta para enviar' : 'Mantén pulsado para hablar');
  }
}

// ---------- Multijugador: salas ----------
function renderRoomList() {
  const list = $('netRoomList');
  if (!list) return;
  list.innerHTML = '';
  if (!net || !net.connected) {
    list.textContent = 'Conéctate para ver las salas.';
    return;
  }
  const rooms = net.rooms || [];
  if (!rooms.length) {
    list.textContent = 'No hay salas abiertas: crea la primera.';
    return;
  }
  if (!rooms.some((r) => r.id === netSelectedRoom)) netSelectedRoom = rooms[0].id;
  for (const r of rooms) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `net-room-row${r.id === netSelectedRoom ? ' active' : ''}`;
    row.dataset.room = String(r.id);
    row.dataset.focusable = '';
    const name = document.createElement('span');
    name.className = 'net-room-name';
    name.textContent = r.name;
    const meta = document.createElement('span');
    meta.className = 'net-room-meta';
    meta.textContent = `${r.players}/${r.maxPlayers} jugadores${r.locked ? ' · con contraseña' : ''}`;
    row.append(name, meta);
    list.appendChild(row);
  }
}

// Consulta el lobby público del servidor y busca otros servidores Void2D en
// la LAN: el servidor que sirve la app envía sondas UDP y devuelve los
// encontrados con sus direcciones y URLs WebSocket para conectar en un clic.
async function scanLanLobby() {
  const status = $('netLanStatus');
  const box = $('netLobbyRooms');
  if (status) status.textContent = 'Buscando en la LAN…';
  if (box) box.textContent = 'Buscando servidores y salas…';
  let servers = [];
  let data = null;
  let scanError = '';
  try {
    const scanRes = await fetch('/api/lan/scan?timeout=900', { cache: 'no-store' });
    if (scanRes.ok) {
      const scan = await scanRes.json();
      if (Array.isArray(scan?.servers)) servers = scan.servers;
    }
  } catch (err) { scanError = err?.message || String(err); }
  try {
    const res = await fetch('/api/lobby', { cache: 'no-store' });
    if (res.ok) data = await res.json();
  } catch (err) { if (!data) scanError = err?.message || String(err); }
  const rooms = Array.isArray(data?.rooms) ? data.rooms : [];
  const urls = Array.isArray(data?.lan?.urls) ? data.lan.urls : [];
  if (status) {
    status.textContent = data
      ? `Servidor ${data.name || 'Void2D'} · ${rooms.length} sala(s) · ${servers.length} servidor(es) en LAN${urls.length ? ` · local: ${urls.join(' · ')}` : ''}`
      : `Sin servidor local${scanError ? `: ${scanError}` : ''} · ${servers.length} servidor(es) en LAN`;
  }
  if (!box) return;
  box.innerHTML = '';
  const addRow = (nameText, metaText, onClick, extraClass = '') => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `net-room-row${extraClass ? ` ${extraClass}` : ''}`;
    row.dataset.focusable = '';
    const name = document.createElement('span');
    name.className = 'net-room-name';
    name.textContent = nameText;
    const meta = document.createElement('span');
    meta.className = 'net-room-meta';
    meta.textContent = metaText;
    row.append(name, meta);
    row.addEventListener('click', () => { onClick?.(); audio.ui('click'); });
    box.appendChild(row);
    return row;
  };
  const connectTo = (wsUrl, label) => {
    if (!wsUrl) return;
    const urlInput = $('netUrl');
    if (urlInput) urlInput.value = wsUrl;
    if (!net) ensureNet();
    if (!net) return;
    const nameInput = $('netName');
    net.name = nameInput?.value.trim() || net.name || 'Explorador';
    net.connect(wsUrl);
    toast(`Conectando a ${label || wsUrl}…`);
  };
  if (servers.length) {
    const title = document.createElement('div');
    title.className = 'muted';
    title.textContent = `Servidores Void2D en la LAN (${servers.length}) · pulsa para conectar`;
    box.appendChild(title);
    for (const server of servers) {
      const wsList = Array.isArray(server.wsUrls) ? server.wsUrls : [];
      const first = wsList[0] || (Array.isArray(server.urls) ? server.urls[0] : '');
      const metaParts = [];
      if (Array.isArray(server.urls) && server.urls.length) metaParts.push(server.urls.join(' · '));
      if (server.protocol) metaParts.push(`protocolo ${server.protocol}`);
      addRow(server.name || 'Void2D', metaParts.join(' · ') || 'servidor LAN', () => connectTo(first, server.name), 'lan-server');
    }
  } else {
    const none = document.createElement('div');
    none.className = 'muted';
    none.textContent = 'No se encontraron otros servidores Void2D en la LAN (se enviaron sondas UDP a la difusión local).';
    box.appendChild(none);
  }
  const roomsTitle = document.createElement('div');
  roomsTitle.className = 'muted';
  roomsTitle.textContent = data ? `Salas abiertas en este servidor (${rooms.length})` : 'Salas del servidor local: sin respuesta';
  box.appendChild(roomsTitle);
  if (!rooms.length) {
    const empty = document.createElement('div');
    empty.textContent = data ? 'No hay salas abiertas en este servidor.' : 'No se pudo consultar /api/lobby.';
    box.appendChild(empty);
    return;
  }
  for (const room of rooms) {
    const names = Array.isArray(room.playerNames) && room.playerNames.length ? ` · ${room.playerNames.join(', ')}` : '';
    const meta = `${room.players}/${room.maxPlayers}${room.locked ? ' · con contraseña' : ''}${room.owner ? ` · creador ${room.owner}` : ''}${names}`;
    addRow(room.name, meta, () => {
      if (net && Array.isArray(net.rooms) && net.rooms.some((r) => r.id === room.id)) {
        netSelectedRoom = room.id;
        renderRoomList();
      }
      const nameInput = $('netRoomName');
      if (nameInput && !nameInput.value) nameInput.value = room.name;
    });
  }
}

// Texto de cuándo se guardó en disco el mundo de la sala (hora local).
function roomSavedText(ts) {
  if (!(Number(ts) > 0)) return 'Sin guardado todavía.';
  const d = new Date(Number(ts));
  try {
    const day = d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
    const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    return `Guardado: ${day} · ${time}`;
  } catch (err) {
    return `Guardado: ${d.toLocaleString()}`;
  }
}

// Lista de jugadores de la sala: el creador ve junto a cada jugador los
// botones de expulsar y bloquear; los bloqueados quedan marcados en la lista.
function renderRoomRoster() {
  const list = $('netRoster');
  if (!list) return;
  list.innerHTML = '';
  if (!net || !net.room || !net.roster) {
    list.textContent = 'Sin jugadores en la sala.';
    return;
  }
  const roster = net.roster;
  const players = Array.isArray(roster.players) ? roster.players : [];
  const blocked = Array.isArray(roster.blocked) ? roster.blocked : [];
  if (!players.length && !blocked.length) {
    list.textContent = 'Sin jugadores en la sala.';
    return;
  }
  const mine = !!roster.ownerId && roster.ownerId === net.id;
  for (const p of players) {
    const row = document.createElement('div');
    row.className = 'net-roster-row';
    row.dataset.player = String(p.id);
    const name = document.createElement('span');
    name.className = 'net-roster-name';
    const self = p.id === net.id;
    const owner = p.owner || p.id === roster.ownerId;
    name.textContent = `${p.name}${self ? ' (tú)' : ''}`;
    const tags = document.createElement('span');
    tags.className = 'net-roster-tags';
    if (owner) {
      const badge = document.createElement('span');
      badge.className = 'badge warn';
      badge.textContent = 'Creador';
      tags.appendChild(badge);
    }
    row.append(name, tags);
    if (mine && !self) {
      const actions = document.createElement('span');
      actions.className = 'net-roster-actions';
      const kick = document.createElement('button');
      kick.type = 'button';
      kick.className = 'btn ghost small';
      kick.dataset.kick = String(p.id);
      kick.dataset.focusable = '';
      kick.textContent = 'Expulsar';
      kick.setAttribute('aria-label', `Expulsar a ${p.name}`);
      const ban = document.createElement('button');
      ban.type = 'button';
      ban.className = 'btn danger small';
      ban.dataset.ban = String(p.id);
      ban.dataset.focusable = '';
      ban.textContent = 'Bloquear';
      ban.setAttribute('aria-label', `Bloquear a ${p.name}`);
      actions.append(kick, ban);
      row.appendChild(actions);
    }
    list.appendChild(row);
  }
  for (const b of blocked) {
    const row = document.createElement('div');
    row.className = 'net-roster-row blocked';
    row.dataset.blocked = String(b.name || '');
    const name = document.createElement('span');
    name.className = 'net-roster-name';
    name.textContent = String(b.name || 'Jugador');
    const badge = document.createElement('span');
    badge.className = 'badge err';
    badge.textContent = 'Bloqueado';
    row.append(name, badge);
    if (mine) {
      const actions = document.createElement('span');
      actions.className = 'net-roster-actions';
      const unblock = document.createElement('button');
      unblock.type = 'button';
      unblock.className = 'btn accent small';
      unblock.dataset.unblock = String(b.name || '');
      unblock.dataset.focusable = '';
      unblock.textContent = 'Desbloquear';
      unblock.setAttribute('aria-label', `Desbloquear a ${b.name || 'Jugador'}`);
      actions.appendChild(unblock);
      row.appendChild(actions);
    }
    list.appendChild(row);
  }
}

// La sala actual, la lista de salas o la reconexión según el estado del
// cliente; los botones se apagan cuando no se pueden usar.
function syncRoomUi() {
  if (!net) return;
  const reconnecting = !!net.reconnecting;
  const reconnectBox = $('netReconnect');
  if (reconnectBox) reconnectBox.classList.toggle('hidden', !reconnecting);
  const rtext = $('netReconnectText');
  if (rtext && reconnecting) {
    const roomName = (net.room && net.room.name) || (net.rejoin && net.rejoin.roomName) || '';
    const secs = Math.max(1, Math.round((net.reconnectDelay || 0) / 1000));
    rtext.textContent = `Conexión perdida${roomName ? ` con la sala «${roomName}»` : ''} · intento ${Math.max(1, net.reconnectAttempt || 1)} · próxima espera ${secs} s.`;
  }
  const lobby = $('netLobby');
  const inRoom = $('netInRoom');
  if (lobby) lobby.classList.toggle('hidden', reconnecting || !!net.room);
  if (inRoom) inRoom.classList.toggle('hidden', reconnecting || !net.room);
  const info = $('netRoomInfo');
  if (info && net.room) {
    const listed = (net.rooms || []).find((r) => r.id === net.room.id);
    const rosterCount = net.roster && Array.isArray(net.roster.players) ? net.roster.players.length : 0;
    const count = listed ? listed.players : (rosterCount || net.room.players || 0);
    const owner = net.isRoomOwner?.() ? ' · eres el creador' : '';
    info.textContent = `Sala «${net.room.name}» · ${count}/${net.room.maxPlayers} jugadores${net.room.locked ? ' · con contraseña' : ''}${owner}`;
  }
  const saved = $('netRoomSaved');
  if (saved) saved.textContent = roomSavedText(net.roomSavedAt);
  const setDisabled = (id, disabled) => { const b = $(id); if (b) b.disabled = disabled; };
  setDisabled('netConnect', net.connected || reconnecting);
  setDisabled('netClose', !net.connected && !reconnecting);
  setDisabled('netCancelReconnect', !reconnecting);
  setDisabled('netLeaveRoom', !net.room || reconnecting);
  setDisabled('netDeleteSave', !net.room || reconnecting || !(net.roomSavedAt > 0));
  const noLobby = !net.connected || !!net.room || reconnecting;
  setDisabled('netCreateRoom', noLobby);
  setDisabled('netRooms', noLobby);
  setDisabled('netJoinRoom', noLobby);
  renderRoomList();
  renderRoomRoster();
  updateChatStatus();
}

// ---------- Multijugador ----------
function toggleMultiplayer() {
  if (!engine) return;
  if (activeModal?.id === 'multiplayerPanel') { closeModal('multiplayerPanel'); return; }
  openModal('multiplayerPanel');
  buildMultiplayer();
}

// Resultados de la consola del editor que también se ven en el panel
// Multijugador (se guardan los últimos 30 para cuando se abra el panel).
const netConsoleLines = [];
function pushNetConsole(text, kind = '') {
  const line = String(text ?? '').slice(0, 240);
  if (!line) return;
  netConsoleLines.push({ text: line, kind: kind === 'err' ? 'err' : kind === 'echo' ? '' : 'ok' });
  if (netConsoleLines.length > 30) netConsoleLines.shift();
  renderNetConsole();
}

function renderNetConsole() {
  const el = $('netConsoleLog');
  if (!el) return;
  el.innerHTML = '';
  if (!netConsoleLines.length) { el.textContent = 'Sin comandos todavía.'; return; }
  for (const l of netConsoleLines) {
    const d = document.createElement('div');
    d.className = l.kind;
    d.textContent = l.text;
    el.appendChild(d);
  }
  el.scrollTop = el.scrollHeight;
}

// Crea el cliente multijugador la primera vez que hace falta (panel o consola)
// con los avisos del panel; la consola puede así configurar la red simulada
// antes de abrir Amigos.
function ensureNet() {
  if (net) return net;
  if (!game || !engine) return null;
  net = new NetClient({
    game, engine,
    onStatus: (text, kind = '') => {
      const s = $('netStatus');
      if (s) { s.textContent = text; s.className = kind === 'err' ? 'badge err' : kind === 'ok' ? 'badge' : 'badge warn'; }
      if (kind === 'err') toast(text);
    },
    onPeers: (peers) => {
      const list = $('netPeers');
      if (!list) return;
      list.innerHTML = '';
      if (!peers.length) { list.textContent = 'Sin jugadores remotos.'; return; }
      for (const p of peers) {
        const d = document.createElement('div');
        d.textContent = `Jugador ${p.id} · (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) · ${p.name || 'colono'}`;
        list.appendChild(d);
      }
      if (activeModal?.id === 'multiplayerPanel') syncVoiceUi();
    },
    onRooms: () => { syncRoomUi(); },
    onRoom: () => { syncRoomUi(); },
    onRoster: () => { syncRoomUi(); },
    onNotice: (text) => { if (text) toast(text); },
    onReconnect: () => { syncRoomUi(); },
    onSaved: () => { syncRoomUi(); },
    onLog: (m) => { toast(m); },
    onChat: () => { if (chatOpen) renderChatHistory(); },
    onVoice: () => { if (activeModal?.id === 'multiplayerPanel') syncVoiceUi(); },
    onWatch: (players) => { if (game) game.setSpectateTargets(players); },
    onNetSim: () => { syncNetSimUi(); },
    onPhysics: (defs) => {
      const s = $('netPhysics');
      if (!s) return;
      const colliders = Array.isArray(defs?.colliders) ? defs.colliders.length : 0;
      const joints = Array.isArray(defs?.joints) ? defs.joints.length : 0;
      s.textContent = `Mapa sincronizado: ${colliders} colliders y ${joints} joints.`;
      s.className = 'badge';
    },
  });
  return net;
}

// Red simulada de la consola: el panel Multijugador muestra la latencia y la
// pérdida mientras están activas (netlag y netloss).
function syncNetSimUi() {
  const el = $('netSim');
  if (!el) return;
  const text = net ? netSimText(net.simLagMs, net.simLoss) : '';
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}

// Prueba de carga del servidor: el panel Multijugador lanza el trabajo por
// HTTP y muestra el frame medio, p95, memoria y salas activas; el resultado
// también llega cuando se lanza desde la consola del editor.
function renderLoadTestPanel() {
  const status = $('netLoadStatus');
  const resultEl = $('netLoadResult');
  const button = $('netLoadRun');
  if (button) button.disabled = !!netLoadTest.running;
  if (status) {
    if (netLoadTest.running) {
      status.textContent = `Ejecutando ${netLoadTest.request?.rooms || LOAD_TEST_DEFAULT_ROOMS} salas…`;
      status.className = 'badge warn';
    } else if (netLoadTest.error) {
      status.textContent = 'Error';
      status.className = 'badge err';
    } else if (netLoadTest.result) {
      status.textContent = netLoadTest.result.withinBudget ? 'Dentro del presupuesto' : 'Supera el presupuesto';
      status.className = netLoadTest.result.withinBudget ? 'badge' : 'badge err';
    } else {
      status.textContent = 'Sin ejecutar';
      status.className = 'badge warn';
    }
  }
  if (!resultEl) return;
  resultEl.innerHTML = '';
  if (netLoadTest.error) { resultEl.textContent = netLoadTest.error; return; }
  if (netLoadTest.result) {
    for (const line of loadTestPanelLines(netLoadTest.result)) {
      const row = document.createElement('div');
      row.className = 'net-loadtest-line';
      row.textContent = line;
      resultEl.appendChild(row);
    }
    return;
  }
  resultEl.textContent = netLoadTest.running ? 'Prueba en marcha en el servidor…' : 'Sin resultados todavía.';
}

function buildMultiplayer() {
  const body = $('multiplayerBody');
  if (!body) return;
  if (!ensureNet()) return;
  const defaultUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  body.innerHTML = `
    <p class="muted">Servidor autoritativo de Void2D con varias partidas a la vez: cada sala tiene nombre, jugadores máximos y contraseña opcional, y mantiene su propio mundo, tiempo, clima y definiciones activas de colliders y joints. El servidor guarda en disco el mundo de cada sala (tiempo, clima, recursos retirados, edificaciones y definiciones activas) cada minuto y al cerrarse; al volver a crear una sala con el mismo nombre y contraseña se restaura su mundo en vez de empezar de cero. Elige una sala de la lista o crea una nueva; al salir se libera el puesto y la sala se cierra cuando queda vacía.</p>
    <div class="tool-row">
      <span id="netStatus" class="badge warn">${net.connected ? 'Conectado' : 'Sin conexión'}</span>
      <button type="button" class="btn ghost small" id="netClose" data-focusable>Desconectar</button>
    </div>
    <p class="muted hidden" id="netSim"></p>
    <div id="netReconnect" class="net-reconnect hidden">
      <div id="netReconnectText" class="net-reconnect-text">Conexión perdida · reintentando…</div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="netCancelReconnect" data-focusable>Cancelar reconexión</button>
      </div>
    </div>
    <div id="netLobby">
      <div class="field-row"><label>Servidor</label><input type="text" id="netUrl" value="${net.url || defaultUrl}"></div>
      <div class="field-row"><label>Nombre</label><input type="text" id="netName" value="${net.name || 'Explorador'}" maxlength="16"></div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="netConnect" data-focusable>Conectar</button>
      </div>
      <div class="net-section-title">LAN y lobby</div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="netLanScan" data-focusable>Buscar salas en LAN</button>
        <span id="netLanStatus" class="muted">Sin buscar.</span>
      </div>
      <div id="netLobbyRooms" class="log-list">Pulsa «Buscar salas en LAN» para ver la lista pública y las direcciones locales del servidor.</div>
      <div class="net-section-title">Crear sala</div>
      <div class="field-row"><label>Sala</label><input type="text" id="netRoomName" placeholder="Nombre de la sala" maxlength="24" autocomplete="off"></div>
      <div class="field-row"><label>Máximo</label><input type="number" id="netRoomMax" min="1" max="16" step="1" value="4"></div>
      <div class="field-row"><label>Contraseña</label><input type="password" id="netRoomPass" placeholder="Opcional" maxlength="32" autocomplete="off"></div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="netCreateRoom" data-focusable>Crear sala</button>
        <button type="button" class="btn ghost small" id="netRooms" data-focusable>Actualizar salas</button>
      </div>
      <div class="net-section-title">Salas del servidor</div>
      <div id="netRoomList" class="log-list net-room-list">Conéctate para ver las salas.</div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="netJoinRoom" data-focusable>Entrar en la sala</button>
      </div>
      <p class="muted">La contraseña de arriba sirve para crear la sala y para entrar en una sala con contraseña.</p>
    </div>
    <div id="netInRoom" class="hidden">
      <div class="net-section-title">Sala actual</div>
      <div id="netRoomInfo" class="net-room-info">—</div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="netLeaveRoom" data-focusable>Salir de la sala</button>
      </div>
      <div class="net-section-title">Guardado de la sala</div>
      <div id="netRoomSaved" class="net-room-info">Sin guardado todavía.</div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="netDeleteSave" data-focusable>Borrar guardado</button>
      </div>
      <div class="net-section-title">Jugadores de la sala</div>
      <div id="netRoster" class="log-list net-roster">Sin jugadores en la sala.</div>
      <div class="net-section-title">Jugadores remotos</div>
      <div class="log-list" id="netPeers" style="max-height:150px">Sin jugadores remotos.</div>
      <div class="net-section-title">Voz</div>
      <div id="netVoiceStatus" class="net-room-info">Micrófono: sin comprobar (mantén pulsado Hablar).</div>
      <div id="netVoiceList" class="log-list">Sin jugadores remotos.</div>
    </div>
    <div class="net-section-title">Prueba de carga</div>
    <p class="muted">Abre salas simuladas a 60 Hz con sus clientes, joints y snapshots en un hilo aparte del servidor, sin bloquear ni tocar las salas reales. Muestra el frame medio, el p95, la memoria y las salas activas.</p>
    <div class="field-row"><label>Salas</label><input type="number" id="netLoadRooms" min="1" max="${LOAD_TEST_MAX_ROOMS}" step="1" value="${netLoadTest.request?.rooms || LOAD_TEST_DEFAULT_ROOMS}"></div>
    <div class="field-row"><label>Segundos</label><input type="number" id="netLoadSeconds" min="${LOAD_TEST_MIN_SECONDS}" max="${LOAD_TEST_MAX_SECONDS}" step="1" value="${netLoadTest.request?.seconds || LOAD_TEST_DEFAULT_SECONDS}"></div>
    <div class="tool-row">
      <button type="button" class="btn accent small" id="netLoadRun" data-focusable>Lanzar prueba de carga</button>
      <span id="netLoadStatus" class="badge warn">Sin ejecutar</span>
    </div>
    <div id="netLoadResult" class="net-room-info net-loadtest-result">Sin resultados todavía.</div>
    <div class="net-section-title">Consola</div>
    <div id="netConsoleLog" class="log-list" style="max-height:90px">Sin comandos todavía.</div>
    <p class="muted" id="netPhysics">Física del mapa: sin definiciones recibidas.</p>
    <p class="muted">En Preview el servidor Node sirve esta misma app y el WebSocket en /ws. Si abres los archivos sin servidor, el juego sigue funcionando en local.</p>
  `;
  $('netConnect')?.addEventListener('click', () => {
    const url = $('netUrl')?.value.trim();
    const name = $('netName')?.value.trim() || 'Explorador';
    if (!url) { toast('Indica la URL del servidor.'); return; }
    net.name = name;
    net.connect(url);
  });
  $('netClose')?.addEventListener('click', () => net.disconnect());
  $('netCancelReconnect')?.addEventListener('click', () => { net.cancelReconnect(); audio.ui('click'); });
  $('netRooms')?.addEventListener('click', () => { net.requestRooms(); audio.ui('click'); });
  $('netLanScan')?.addEventListener('click', () => { scanLanLobby(); audio.ui('click'); });
  scanLanLobby();
  $('netCreateRoom')?.addEventListener('click', () => {
    net.name = $('netName')?.value.trim() || 'Explorador';
    if (!net.connected) { toast('Conéctate al servidor primero.'); return; }
    const roomName = $('netRoomName')?.value.trim() || '';
    if (!roomName) { toast('Ponle un nombre a la sala.'); $('netRoomName')?.focus(); return; }
    if (!net.createRoom({ roomName, maxPlayers: $('netRoomMax')?.value, password: $('netRoomPass')?.value || '' })) {
      toast('No se pudo crear la sala.');
      return;
    }
    audio.ui('click');
  });
  $('netJoinRoom')?.addEventListener('click', () => {
    net.name = $('netName')?.value.trim() || 'Explorador';
    if (!net.connected) { toast('Conéctate al servidor primero.'); return; }
    if (!netSelectedRoom || !(net.rooms || []).some((r) => r.id === netSelectedRoom)) { toast('Elige una sala de la lista.'); return; }
    if (!net.joinRoom(netSelectedRoom, $('netRoomPass')?.value || '')) { toast('No se pudo entrar en la sala.'); return; }
    audio.ui('click');
  });
  $('netLeaveRoom')?.addEventListener('click', () => { net.leaveRoom(); audio.ui('click'); });
  $('netRoster')?.addEventListener('click', (e) => {
    const unblock = e.target.closest('button[data-unblock]');
    if (unblock && net) {
      const name = unblock.dataset.unblock || '';
      if (!net.unblockPlayer(name)) {
        toast('Solo el creador de la sala puede desbloquear.');
        return;
      }
      audio.ui('click');
      return;
    }
    const btn = e.target.closest('button[data-kick], button[data-ban]');
    if (!btn || !net) return;
    const id = Number(btn.dataset.kick || btn.dataset.ban) || 0;
    if (!id) return;
    const ok = btn.dataset.ban ? net.banPlayer(id) : net.kickPlayer(id);
    if (!ok) { toast('Solo el creador de la sala puede expulsar o bloquear.'); return; }
    audio.ui('click');
  });
  $('netDeleteSave')?.addEventListener('click', () => {
    if (!net) return;
    if (!net.room) { toast('Entra en una sala para borrar su guardado.'); return; }
    if (!net.deleteRoomSave()) { toast('No se pudo borrar el guardado de la sala.'); return; }
    audio.ui('click');
  });
  $('netLoadRun')?.addEventListener('click', async () => {
    if (netLoadTest.running) return;
    const request = normalizeLoadTestRequest({
      rooms: $('netLoadRooms')?.value,
      seconds: $('netLoadSeconds')?.value,
    });
    const startedAt = Date.now();
    netLoadTest = { running: true, request, result: null, error: '', startedAt };
    renderLoadTestPanel();
    audio.ui('click');
    try {
      const result = await runLoadTestHttp(request);
      netLoadTest = { running: false, request, result, error: '', startedAt };
    } catch (err) {
      const msg = String(err?.message || err || 'error desconocido').replace(/\.$/, '');
      netLoadTest = { running: false, request, result: null, error: `La prueba de carga falló: ${msg}.`, startedAt };
    }
    if (activeModal?.id === 'multiplayerPanel') renderLoadTestPanel();
    const text = netLoadTest.error || loadTestResultLine(netLoadTest.result);
    if (text) pushNetConsole(text, netLoadTest.error ? 'err' : 'ok');
  });
  $('netRoomList')?.addEventListener('click', (e) => {
    const row = e.target.closest('button[data-room]');
    if (!row) return;
    netSelectedRoom = Number(row.dataset.room) || 0;
    renderRoomList();
    audio.ui('click');
  });
  if (net.physics) {
    const s = $('netPhysics');
    if (s) s.textContent = `Mapa sincronizado: ${net.physics.colliders.length} colliders y ${net.physics.joints.length} joints.`;
  }
  const vb = $('btnVoice');
  if (vb) {
    let voiceStart = 0;
    const start = async (e) => {
      if (!net) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      if (voiceStart) return;
      voiceStart = Date.now();
      try { vb.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ }
      await net.startTalking();
      syncVoiceUi();
    };
    const stop = () => {
      if (!voiceStart || !net) return;
      voiceStart = 0;
      net.stopTalking();
      syncVoiceUi();
    };
    vb.addEventListener('pointerdown', (e) => { start(e); });
    vb.addEventListener('pointerup', stop);
    vb.addEventListener('pointercancel', stop);
    vb.addEventListener('lostpointercapture', stop);
    vb.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  $('netVoiceList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-voice]');
    if (!btn || !net) return;
    net.toggleMute(Number(btn.dataset.voice));
    syncVoiceUi();
    audio.ui('click');
  });
  syncRoomUi();
  syncVoiceUi();
  syncNetSimUi();
  renderLoadTestPanel();
  renderNetConsole();
  if (net.connected) net.requestRooms();
}

function updateMusicMood(dt) {
  musicMoodLast -= dt;
  if (musicMoodLast > 0 || !game) return;
  musicMoodLast = 0.6;
  if (!audio.ready) return;
  const state = hudState || game.getHudState();
  const danger = state.weatherKind === 'storm' ? 0.85 : 0.22;
  audio.setMood({ dayness: state.dayness, danger });
}

function updateGamepadUi() {
  if (!engine) return;
  const studioOpen = studio && studio.isOpen();
  if (!activeModal && !(editor && editor.isOpen()) && !studioOpen) { uiPadPrev.clear(); return; }
  const gp = engine.input.gamepad();
  if (!gp) { uiPadPrev.clear(); return; }
  const map = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];
  const now = new Set();
  for (const [idx, dir] of map) {
    const b = gp.buttons[idx];
    const down = b && (b.pressed || b.value > 0.5);
    if (down) now.add(dir);
    if (down && !uiPadPrev.has(dir)) {
      const scopeEl = activeModal ? $(activeModal.id) : editor?.isOpen() ? editor.root : studioOpen ? studio.root : null;
      if (scopeEl) {
        const active = document.activeElement;
        const inScope = active && scopeEl.contains(active);
        const target = inScope ? active : scopeEl.querySelector('[data-focusable],button,input,select,textarea');
        if (target && !inScope) target.focus();
        else focus.move(target || document.activeElement, dir);
      }
    }
  }
  uiPadPrev = now;
}

// ---------- eventos globales / arranque ----------
function bindUi() {
  hydrateIcons(document);
  window.addEventListener('pagehide', () => { syncProjectStats(true); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') syncProjectStats(true);
  });
  $('btnHome')?.addEventListener('click', () => { openHomeHub(); audio.ui('click'); });
  $('btnEditor')?.addEventListener('click', () => {
    if (!engine) return;
    if (activeModal) closeModal();
    if (blankTesting) {
      exitBlankTest(true);
      audio.ui('click');
      return;
    }
    if (studio?.isOpen()) studio.close();
    else {
      if (editor?.isOpen()) editor.close();
      studio?.open();
    }
    audio.ui('click');
  });
  $('spectatePrev')?.addEventListener('click', () => {
    if (!game || !game.spectating) return;
    game.cycleSpectate(-1);
    if (net && net.connected) net.watchTarget(game.spectateTargetId);
    audio.ui('click');
    updateHud(game.getHudState());
  });
  $('spectateNext')?.addEventListener('click', () => {
    if (!game || !game.spectating) return;
    game.cycleSpectate(1);
    if (net && net.connected) net.watchTarget(game.spectateTargetId);
    audio.ui('click');
    updateHud(game.getHudState());
  });
  $('spectateRespawn')?.addEventListener('click', () => {
    if (!game || !game.spectating) return;
    game.respawnSpectator();
    audio.ui('click');
    updateHud(game.getHudState());
  });
  const zoomSpectate = (dir) => {
    if (!game || !game.spectating) return;
    game.zoomSpectate(dir);
    audio.ui('click');
    updateHud(game.getHudState());
  };
  $('spectateZoomOut')?.addEventListener('click', () => zoomSpectate(-1));
  $('spectateZoomIn')?.addEventListener('click', () => zoomSpectate(1));
  $('btnSettings')?.addEventListener('click', () => { openSettings(); });
  $('btnMultiplayer')?.addEventListener('click', () => { toggleMultiplayer(); });
  $('btnChat')?.addEventListener('click', () => { toggleChat(); });
  $('chatClose')?.addEventListener('click', () => { setChatOpen(false); audio.ui('close'); });
  $('chatSend')?.addEventListener('click', () => { sendChatMessage(); });
  $('chatInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendChatMessage();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setChatOpen(false);
    }
  });
  $('btnSave')?.addEventListener('click', () => {
    if (!game) return;
    if (isBlankProject()) {
      if (studio) studio.saveAll();
      else game.save();
    } else {
      game.save();
    }
    syncProjectStats(true);
    audio.ui('click');
    if (!isBlankProject()) updateHud(game.getHudState());
  });
  $('blankEditBtn')?.addEventListener('click', () => {
    exitBlankTest(true);
  });
  $('btnPause')?.addEventListener('click', () => {
    if (!engine) return;
    if (editor?.isOpen() || homeHub?.isOpen() || projectChooser?.isOpen()) return;
    engine.togglePause();
    audio.ui('click');
    syncPauseUi();
  });
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => closeButton(b.dataset.close));
  });
  const questToggle = $('questToggle'), colonyToggle = $('colonyToggle');
  const setPanel = (btn, body, open) => {
    if (!btn || !body) return;
    body.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    const chev = btn.querySelector('.chev');
    if (chev) chev.textContent = open ? '▾' : '▸';
  };
  setPanel(questToggle, $('questBody'), true);
  setPanel(colonyToggle, $('colonyBody'), false);
  questToggle?.addEventListener('click', () => setPanel(questToggle, $('questBody'), $('questBody')?.hidden));
  colonyToggle?.addEventListener('click', () => setPanel(colonyToggle, $('colonyBody'), $('colonyBody')?.hidden));

  $('hotbar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-slot]');
    if (!btn || !game) return;
    game.selectHotbarSlot(Number(btn.dataset.slot));
    audio.ui('click');
    updateHud(game.getHudState());
  });
  $('touchControls')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-touch]');
    if (!btn || !game || !engine || activeModal || editor?.isOpen() || homeHub?.isOpen() || projectChooser?.isOpen()) return;
    const action = btn.dataset.touch;
    if (action === 'interact') {
      game._interact();
    } else if (action === 'build') {
      const def = game.getSelectedItemDef();
      if (def && def.buildable) game._setBuildMode(!game.buildMode);
      else toast('Selecciona un objeto colocable en la hotbar.');
    } else if (action === 'craft') {
      toggleCraft();
    } else if (action === 'attack') {
      const p = game._entityTile(game.playerId);
      const a = game.ecs.component('actor');
      const dir = a ? a.dir[game.playerId] : 0;
      const fx = dir === 2 ? 1 : dir === 1 ? -1 : 0;
      const fy = dir === 0 ? 1 : dir === 3 ? -1 : 0;
      game._playerSwing(p.tx + 0.5 + fx * 0.8, p.ty + 0.5 + fy * 0.8);
    }
    audio.ui('click');
    updateHud(game.getHudState());
  });

  // Joystick virtual visible en pantallas táctiles (mitad izquierda, abajo).
  const joystick = $('joystick');
  const joystickStick = $('joystickStick');
  let joyId = -1;
  const resetJoystick = () => {
    const oldId = joyId;
    joyId = -1;
    if (oldId !== -1) {
      try { if (joystick?.hasPointerCapture?.(oldId)) joystick.releasePointerCapture(oldId); } catch (err) { /* ignorar */ }
    }
    if (joystickStick) joystickStick.style.transform = 'translate(0px, 0px)';
    const tm = engine?.input?.touchMove;
    if (tm) {
      tm.active = false;
      tm.id = -1;
      tm.dx = 0;
      tm.dy = 0;
    }
  };
  const updateJoystick = (e) => {
    if (!joystick || joyId !== e.pointerId || !engine) return;
    // Coordenadas locales del joystick: funcionan también con #app girado.
    const p = localPointer(joystick, e.clientX, e.clientY);
    const r = joystick.getBoundingClientRect();
    const w = Number(joystick.clientWidth) > 0 ? Number(joystick.clientWidth) : r.width;
    const h = Number(joystick.clientHeight) > 0 ? Number(joystick.clientHeight) : r.height;
    const cx = w / 2;
    const cy = h / 2;
    let dx = p.x - cx;
    let dy = p.y - cy;
    const max = Math.max(18, w * 0.30);
    const len = Math.hypot(dx, dy);
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    if (joystickStick) joystickStick.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const tm = engine.input.touchMove;
    tm.active = true;
    tm.id = e.pointerId;
    tm.startX = cx;
    tm.startY = cy;
    tm.dx = dx;
    tm.dy = dy;
  };
  if (joystick) {
    joystick.addEventListener('pointerdown', (e) => {
      if (!engine) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (activeModal || editor?.isOpen() || homeHub?.isOpen() || projectChooser?.isOpen()) return;
      if (studio?.isOpen() && !game?.testing) return;
      if (joyId !== -1) return;
      e.preventDefault();
      e.stopPropagation();
      joyId = e.pointerId;
      try { joystick.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ }
      updateJoystick(e);
    });
    joystick.addEventListener('pointermove', (e) => {
      if (joyId !== e.pointerId) return;
      e.preventDefault();
      updateJoystick(e);
    });
    const endJoy = (e) => { if (joyId === e.pointerId) resetJoystick(); };
    joystick.addEventListener('pointerup', endJoy);
    joystick.addEventListener('pointercancel', endJoy);
    joystick.addEventListener('lostpointercapture', () => { if (joyId !== -1) resetJoystick(); });
    window.addEventListener('blur', () => { if (joyId !== -1) resetJoystick(); });
  }
  const touchJump = $('touchJump');
  if (touchJump) {
    const pressJump = (e) => {
      if (!engine || !game?.testing) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      try { touchJump.setPointerCapture?.(e.pointerId); } catch (err) { /* ignorar */ }
      engine.input.virtualAction?.('jump', true);
      touchJump.classList.add('active');
      audio.ui('click');
    };
    const releaseJump = () => {
      engine?.input?.virtualAction?.('jump', false);
      touchJump.classList.remove('active');
    };
    touchJump.addEventListener('pointerdown', pressJump);
    touchJump.addEventListener('pointerup', releaseJump);
    touchJump.addEventListener('pointercancel', releaseJump);
    touchJump.addEventListener('lostpointercapture', releaseJump);
    window.addEventListener('blur', releaseJump);
  }
  const touchJump2 = $('touchJump2');
  if (touchJump2) {
    const pressJump2 = (e) => {
      if (!engine || !game?.testing) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      try { touchJump2.setPointerCapture?.(e.pointerId); } catch (err) { /* ignorar */ }
      engine.input.virtualAction?.('jump', true, 2);
      touchJump2.classList.add('active');
      audio.ui('click');
    };
    const releaseJump2 = () => {
      engine?.input?.virtualAction?.('jump', false, 2);
      touchJump2.classList.remove('active');
    };
    touchJump2.addEventListener('pointerdown', pressJump2);
    touchJump2.addEventListener('pointerup', releaseJump2);
    touchJump2.addEventListener('pointercancel', releaseJump2);
    touchJump2.addEventListener('lostpointercapture', releaseJump2);
    window.addEventListener('blur', releaseJump2);
  }
  $('colonyBody')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-col-action]');
    if (!btn || !game) return;
    const id = Number(btn.dataset.colId);
    if (btn.dataset.colAction === 'role') game.cycleColonistRole(id);
    else if (btn.dataset.colAction === 'priority') game.cycleColonistPriority(id);
    audio.ui('click');
    updateHud(game.getHudState());
  });
  $('craftBody')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-recipe]');
    if (!btn || !game) return;
    if (game.craftRecipe(btn.dataset.recipe)) {
      renderCraft();
      updateHud(game.getHudState());
    }
  });
  canvas.addEventListener('wheel', (e) => {
    if (!game || activeModal || editor?.isOpen() || homeHub?.isOpen() || projectChooser?.isOpen()) return;
    game.cycleHotbar(Math.sign(e.deltaY));
    audio.ui('click');
    updateHud(game.getHudState());
    e.preventDefault();
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (!game || activeModal || editor?.isOpen() || homeHub?.isOpen() || projectChooser?.isOpen()) return;
    if (e.key === 'Escape' && blankTesting) {
      e.preventDefault();
      exitBlankTest(true);
      return;
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (/^Digit[1-9]$/.test(e.code)) {
      const slot = Number(e.code.slice(5)) - 1;
      game.selectHotbarSlot(slot);
      audio.ui('click');
      updateHud(game.getHudState());
    }
  });
  // Desbloqueo de audio en el primer gesto del usuario.
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true });
  window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('orientationchange', () => { handleViewportChange(); setTimeout(handleViewportChange, 260); });
  window.addEventListener('pageshow', handleViewportChange);
  window.visualViewport?.addEventListener('resize', handleViewportChange);
  if (typeof ResizeObserver !== 'undefined') {
    const bar = $('topbar');
    if (bar) new ResizeObserver(() => measureTopbar()).observe(bar);
  }
  window.addEventListener('probon-error', (e) => toast(`Error del motor: ${String(e.detail).split('\n')[0]}`));
}

async function boot() {
  // El almacén de IndexedDB se abre antes que nada: ajustes, guía de aprender,
  // historial de consola y código del motor usan el mismo almacén que los
  // proyectos. Si no hay IndexedDB se cae a localStorage.
  const projectStorage = await openIdbStorage().catch(() => null);
  let fallbackStorage = null;
  try { fallbackStorage = typeof localStorage !== 'undefined' ? localStorage : null; } catch (err) { fallbackStorage = null; }
  setAppStorage(projectStorage || fallbackStorage);
  loadSettings();
  applySettings();
  bindUi();
  registerServiceWorker();
  // Al entrar al motor en un teléfono vertical, la interfaz se pone en
  // horizontal (giro del escenario y bloqueo del navegador si lo permite).
  initForcedLandscape(() => handleViewportChange());
  setLoading('Cargando datos del juego…', 12);
  await frameWait();
  setLoading('Generando fuentes SDF y texto nítido…', 20);
  await frameWait();
  ui.ensureDefaultSdfFont();
  setLoading('Preparando mundo, colonia y HUD…', 24);
  await frameWait();

  const hooks = {
    toast: (m) => toast(m),
    subtitle: (t, s) => subtitle(t, s),
    updateHud: (state) => updateHud(state),
    toggleCraft: () => toggleCraft(),
    openDialogue: (d) => openDialogue(d),
    closeDialogue: () => closeDialogueHook(),
    onModError: (id, msg, err) => {
      diagnostics.capture(new Error(msg), {
        source: `mod:${id}`, file: err?.file || `mods/${id}.pbs`,
        line: Number(err?.line) || 0, col: Number(err?.col) || 0,
        hint: 'Corrige el script del mod y pulsa Validar y aplicar.',
      });
    },
    // Eventos de los sensores del mapa: los reciben los mods y ProbonScript.
    mapEvent: (ev) => {
      if (!ev) return;
      if (mods) {
        mods.emit('sensor', ev);
        if (ev.event) mods.emit(ev.event, ev);
      }
      const code = studio?.engineCode;
      if (code) {
        code.emit('sensor', ev);
        if (ev.event) code.emit(ev.event, ev);
      }
    },
    // Modo espectador: la muerte avisa al servidor, la cámara sigue al
    // objetivo observado y reaparecer devuelve el cuerpo al mundo.
    spectateStart: () => { if (net && net.connected) net.sendDied(); },
    spectateEnd: () => { if (net && net.connected) net.sendRespawn(); },
    spectatePos: (id) => {
      const p = (net?.lastPeers || []).find((x) => x.id === id);
      return p ? { x: p.x, y: p.y } : null;
    },
    // Cambios locales de colliders y joints del mapa: el multijugador los
    // manda al servidor para aplicarlos en caliente en todos los clientes.
    mapPhysicsChange: (state) => {
      if (net && net.connected) net.sendMapPhysics(state);
    },
    // Cambios locales de recursos retirados y edificaciones: el multijugador
    // manda el mundo de la sala al servidor para guardarlo y compartirlo.
    worldChange: (world) => {
      if (net && net.connected) net.sendWorld(world);
    },
  };
  // Biblioteca de proyectos: el proyecto activo decide las claves de su guardado,
  // su partida, sus versiones y su modo (colonia de ejemplo o escena 2D vacía).
  // Los proyectos (con sus imágenes y versiones) viven en IndexedDB; si el
  // navegador no lo ofrece se sigue usando localStorage.
  projectLibrary = new ProjectLibrary(projectStorage ? { storage: projectStorage } : undefined);
  const activeProjectId = projectLibrary.activeId() || '';
  const activeEntry = activeProjectId ? projectLibrary.get(activeProjectId) : null;
  // Sin proyecto activo se arranca en un proyecto 2D vacío (tu propio juego);
  // solo un proyecto antiguo guardado como colonia sigue abriendo SampleGame.
  const projectMode = activeEntry ? normalizeProjectMode(activeEntry.mode) : PROJECT_MODE_BLANK;
  const blankProject = projectMode === PROJECT_MODE_BLANK;
  app.classList.toggle('blank-mode', blankProject);
  if (blankProject) {
    // 2D vacío: sin SampleGame, mundo procedural, HUD, misiones ni mods.
    game = new BlankGame({
      audio, hooks,
      saveKey: projectLibrary.saveKey(activeProjectId),
      projectKey: projectLibrary.projectKey(activeProjectId),
    });
    mods = null;
  } else {
    game = new SampleGame({
      audio, hooks,
      saveKey: projectLibrary.saveKey(activeProjectId),
      projectKey: projectLibrary.projectKey(activeProjectId),
    });
    setLoading('Cargando mods por capas…', 28);
    await frameWait();
    mods = new ModManager(game);
    mods.loadBuiltin();
    try {
      const custom = projectLibrary.storage?.getItem(CUSTOM_MOD_KEY) || getAppStorage()?.getItem(CUSTOM_MOD_KEY);
      if (custom) mods.addCustom(custom, 'Mod personalizado');
    } catch (err) { /* sin almacenamiento: seguimos con el mod integrado */ }
  }
  // La partida del proyecto también pasa a IndexedDB para que Biblioteca y
  // copias de seguridad vean el mismo almacén.
  if (projectStorage && game?.saveManager) game.saveManager.storage = projectStorage;
  if (blankProject) setLoading('Preparando escena 2D vacía…', 40);
  setLoading('Creando atlas, shaders y renderizador WebGL2…', 45);
  await frameWait();
  try {
    engine = new Engine(canvas, { seed: 1337, radius: 3, workers: 2 });
  } catch (err) {
    console.error(err);
    setLoading(`No se pudo iniciar Void2D: ${err.message}`, 100);
    const s = $('loadingStep');
    if (s) s.style.color = '#ffb0b0';
    return;
  }
  setLoading(blankProject ? 'Preparando escena y cámara…' : 'Iniciando mundo procedural por chunks…', 64);
  await frameWait();
  engine.resize();
  measureTopbar();
  try {
    engine.setGame(game);
  } catch (err) {
    console.error(err);
    setLoading(`Error al crear el mundo: ${err.message}`, 100);
    return;
  }
  if (blankProject) {
    blankDialoguePanel = createDialoguePanel({
      doc: document,
      engine,
      getAtlas: () => engine?.atlas || null,
      container: app || document.body,
      onAdvance: () => { try { game?.advanceDialogue?.(); } catch (err) { /* ignorar */ } },
      onChoose: (index) => { try { game?.chooseDialogue?.(index); } catch (err) { /* ignorar */ } },
      onMove: (delta) => { try { game?.moveDialogueCursor?.(delta); } catch (err) { /* ignorar */ } },
      onConfirm: () => { try { game?.confirmDialogue?.(); } catch (err) { /* ignorar */ } },
    });
  }
  // Estadísticas por proyecto: si hay partida guardada se continúa su sesión;
  // si empieza de cero, la sesión arranca a cero sin borrar el récord.
  const initialStats = ensureStatsStore();
  if (initialStats && game) {
    if (game.hadSave) {
      const savedStats = initialStats.snapshot();
      if (hasStatsValues(savedStats.session) && typeof game.applyTelemetryStats === 'function') {
        game.applyTelemetryStats(savedStats.session);
      }
    } else {
      initialStats.startNewSession();
    }
    syncProjectStats(true);
  }
  engine.input.setBindings(settings.bindings);
  engine.renderer.setQuality(settings.quality);
  // Perfil móvil automático al arrancar: elige calidad, luces, chunks y
  // partículas según la memoria y los núcleos del dispositivo.
  const bootDevice = deviceInfoSafe();
  if (bootDevice.mobile) {
    const profileRes = optimizer.applyMobileProfile(engine, game, bootDevice);
    mobileProfileApplied = profileRes?.profile || detectMobileProfile(bootDevice);
  }
  if (mods) engine.addSystem('mods', (e, dt) => { mods.emit('tick', { dt, engine: e, game }); });

  editor = new Editor({
    engine, game, mods, audio, ui, focus, diagnostics,
    onToast: (m) => toast(m),
    onApplied: (m) => appliedNotice(m),
    onSubtitle: (t, s) => subtitle(t, s),
    onHome: () => openHomeHub(),
    onClose: () => handleEditorClosed(),
    getNet: () => ensureNet(),
    getStudio: () => studio,
    getLibrary: () => projectLibrary,
    getStats: () => syncProjectStats(false),
    onResetStats: () => resetProjectStats(),
    onConsoleResult: (text, kind) => pushNetConsole(text, kind),
    onLoadTestResult: (result) => {
      if (!result) return;
      netLoadTest = {
        running: false, request: netLoadTest.request, result, error: '',
        startedAt: netLoadTest.startedAt || Date.now(),
      };
      if (activeModal?.id === 'multiplayerPanel') renderLoadTestPanel();
    },
  });
  studio = new Studio({
    engine, game, mods, audio, ui, editor, focus, diagnostics, optimizer,
    library: projectLibrary,
    onToast: (m) => toast(m),
    onApplied: (m) => appliedNotice(m),
    onSubtitle: (t, s) => subtitle(t, s),
    onHome: () => openHomeHub(),
    onClose: () => { engine.input.clearClicks(); syncPauseUi(); },
    onPlay: () => playBlankScene(),
    onModeImport: (data) => importProjectWithMode(data),
    onGuide: () => openLearnGuide(),
    onWebGameExported: () => {
      const state = loadLearnGuideState();
      if (!state || !state.copyId) return;
      const activeId = projectLibrary?.activeId ? projectLibrary.activeId() : '';
      if (activeId !== state.copyId) return;
      saveLearnGuideState({ ...state, exported: true });
      refreshLearnGuide();
    },
  });
  homeHub = new HomeHub({
    onPlay: () => {
      if (isBlankProject()) {
        closeHomeHub(false);
        if (!playBlankScene() && studio) {
          studio.rightTab = 'escena';
          studio.open();
        }
      } else {
        closeHomeHub(true);
        if (game) updateHud(game.getHudState());
      }
      audio.ui('click');
    },
    onEditor: (tab) => {
      closeHomeHub(false);
      if (!editor) return;
      const target = tab || 'mapa';
      editor.open(target);
      if (target === 'mapa') editor.setPeek(true, true);
      audio.ui('click');
    },
    onStudio: (tab) => {
      closeHomeHub(false);
      if (!studio) return;
      studio.open();
      studio.showRight(tab || 'ia');
      audio.ui('click');
    },
    onShader: () => {
      closeHomeHub(false);
      if (!studio) return;
      studio.open();
      studio.openShader();
      audio.ui('click');
    },
    onSave: () => {
      if (studio) studio.saveAll();
      else if (game) game.save();
      syncProjectStats(true);
      audio.ui('click');
    },
    onSettings: () => { closeHomeHub(false); openSettings(); },
    onMultiplayer: () => { closeHomeHub(false); toggleMultiplayer(); },
    onProjects: () => { closeHomeHub(false); openProjectChooser(); audio.ui('click'); },
    onResetStats: () => {
      const snapshot = resetProjectStats();
      audio.ui('click');
      toast('Estadísticas puestas a cero.');
      return snapshot;
    },
  });
  projectChooser = new ProjectChooser({
    library: projectLibrary,
    onNew: (name, mode) => createProjectFromChooser(name, mode),
    onNewGame: (gameId, typedName) => createLearnGameFromChooser(gameId, typedName),
    onGuide: () => openLearnGuide(),
    onOpen: (id) => openProjectFromChooser(id),
    onDelete: (id) => deleteProjectFromChooser(id),
    onHome: () => { closeProjectChooser(false); openHomeHub(); audio.ui('click'); },
    onImport: (file) => importProjectFromChooser(file),
    onExportBackup: () => exportProjectBackupFromChooser(),
    onImportBackup: (file) => importProjectBackupFromChooser(file),
  });
  learnGuide = new LearnGuide({
    onPickGame: (gameId) => { learnGuide?.close(); createLearnGameFromChooser(gameId, ''); },
    onCreateCopy: () => { createLearnGuideCopy(); },
    onOpenCopy: () => { openLearnGuideCopy(); },
    onOpenRule: () => {
      const status = computeLearnGuideStatus();
      learnGuide?.close();
      openGuideRule(status.guide?.rule?.nodeId || '');
    },
    onOpenResources: () => { learnGuide?.close(); openGuideResources(); },
    onOpenExport: () => { learnGuide?.close(); openGuideExport(); },
    onCheck: () => { refreshLearnGuide(); },
  });
  // Planificador externo: la app consulta /api/planner y ejecuta las órdenes
  // que envían Buffy u otras IA de chat; el resultado vuelve al servidor.
  plannerBridge = createPlannerBridge({
    onOrder: async (order) => handlePlannerOrder(order),
    onJobs: (jobs) => {
      try { studio?.syncExternalJobs?.(jobs); } catch (err) { /* ignorar */ }
    },
    onContextRequest: () => buildPlannerContextPayload(),
    onResult: (result) => {
      try {
        studio?.log?.(`Planificador externo → ${result.ok ? 'ok' : 'error'}${result.reply ? `: ${result.reply.slice(0, 120)}` : ''}`, result.ok ? 'ok' : 'err');
      } catch (err) { /* ignorar */ }
    },
  });
  plannerBridge.start();
  // Acceso directo para la consola, Buffy en el navegador y las pruebas de
  // rendimiento (medir FPS reales y lanzar órdenes 2D sin tocar la interfaz).
  window.__void2d = {
    get engine() { return engine; },
    get game() { return game; },
    get studio() { return studio; },
    get editor() { return editor; },
    get net() { return net; },
    get ready() { return gameReady; },
    get plannerBridge() { return plannerBridge; },
    get lastFpsReport() { return lastFpsReport; },
    measureFps: (seconds = FPS_MEASURE_SECONDS) => measureFpsNow(seconds),
    planner: {
      limits: PLANNER_LIMITS,
      handle: (order) => handlePlannerOrder(order),
      submit: (order) => submitPlannerOrder(order),
      status: () => fetch('/api/planner').then((res) => res.json()).catch(() => null),
    },
    profile: () => ({ recommended: detectMobileProfile(deviceInfoSafe()), applied: mobileProfileApplied }),
    console: {
      run: (line) => (editor ? editor.executeCommand(line) : null),
      last: () => (editor ? editor.lastConsoleResult : null),
      results: () => (editor && Array.isArray(editor.consoleResults) ? editor.consoleResults.slice(-30) : []),
    },
  };
  engine.addFrameListener((e, dt) => {
    if (engine.skipRender) return;
    editor.frame(dt);
    studio.frame(dt);
    updatePauseBannerSafe();
    updateMusicMood(dt);
    updateGamepadUi();
    if (net && gameReady) net.updateRemotes();
    updateChatBubbles();
    updatePlayerLabels();
    updatePlayerTrails();
    if (net && net.room) updateMinimapPlayers();
    statsFrameTimer -= dt;
    if (statsFrameTimer <= 0) {
      statsFrameTimer = 1;
      if (gameReady) syncProjectStats(false);
    }
    if (isBlankProject() && gameReady) {
      blankHudTimer -= dt;
      if (blankHudTimer <= 0) {
        blankHudTimer = 0.25;
        updateHud(game.getHudState());
      }
      const jumpBtn = $('touchJump');
      if (jumpBtn) {
        const showJump = !!game.testing && !!engine?.input?.touchButtonEnabled?.('jump');
        jumpBtn.classList.toggle('hidden', !showJump);
      }
      const jumpBtn2 = $('touchJump2');
      if (jumpBtn2) {
        const coop = typeof game.isCoopEnabled === 'function' ? game.isCoopEnabled() : false;
        const showJump2 = !!game.testing && coop && !!engine?.input?.touchButtonEnabled?.('jump', 2);
        jumpBtn2.classList.toggle('hidden', !showJump2);
      }
      if (blankDialoguePanel) {
        const canShow = !!game.testing && !studio?.isOpen() && !editor?.isOpen()
          && !activeModal && !homeHub?.isOpen() && !projectChooser?.isOpen();
        blankDialoguePanel.update(canShow ? game.getDialogueState() : null);
      }
    }
  });
  handleViewportChange();
  setLoading(blankProject ? 'Listo · escena 2D vacía' : 'Listo · colonia de Void2D', 100);
  await frameWait();
  gameReady = true;
  updateHud(game.getHudState());
  syncPauseUi();
  hideLoading();
  // El proyecto activo se aplica en silencio; al entrar se ve la lista de
  // proyectos, salvo que se venga de crear o abrir uno para el Studio.
  studio?.openActiveProject();
  const launch = projectLibrary ? projectLibrary.takeLaunch() : '';
  if (launch === 'studio' && studio) studio.open();
  else openProjectChooser();
  const guideState = loadLearnGuideState();
  if (guideState && guideState.pendingOpen) {
    saveLearnGuideState({ ...guideState, pendingOpen: false });
    openLearnGuide();
  }
  engine.start();
}

function updatePauseBannerSafe() {
  const banner = $('pauseBanner');
  if (!banner || !engine) return;
  const btn = $('btnPause');
  const show = engine.paused && !activeModal && !(editor && editor.isOpen()) && !(homeHub && homeHub.isOpen()) && !(projectChooser && projectChooser.isOpen());
  if (lastBannerVisible !== show) {
    lastBannerVisible = show;
    banner.classList.toggle('hidden', !show);
  }
  if (btn && document.activeElement !== btn) setPauseButton(engine.paused);
}

boot().catch((err) => {
  console.error(err);
  setLoading(`Error fatal al iniciar: ${err.message}`, 100);
});
