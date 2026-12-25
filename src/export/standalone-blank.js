// Runtime independiente de los juegos 2D exportados por Probon: arranca el
// motor y BlankGame con las escenas, reglas, imágenes y scripts del paquete,
// sin Studio ni servidor de Probon. Incluye la página de inicio y el final.
import { Engine } from '../engine.js';
import { BlankGame, defaultBlankScene, normalizeBlankScene } from '../game/blank.js';
import { normalizeActionBindings, normalizePlayer2Bindings } from '../core/actions.js';
import { normalizeRuleGraphState } from '../core/visual-rules.js';
import { normalizeDialogueLibrary } from '../core/dialogues.js';
import { normalizeProjectExtensions, applyExtensionRuntime } from '../core/extensions.js';
import { normalizeWorldLayers } from '../core/chunks.js';
import { normalizeAutotileRules, defaultAutotileRules } from '../core/autotile.js';
import { normalizeWangRules, defaultWangRules } from '../core/wang.js';
import { ScriptRuntime } from '../scripting/probon-script.js';
import { createDialoguePanel } from '../ui/dialogue-panel.js';
import { AudioSystem } from '../audio/audio.js';

const WEB_GAME_FORMAT = 'probon-web-game';

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function slugify(value) {
  return String(value || 'juego').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 40) || 'juego';
}

function defaultStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = '__probon_webgame_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return localStorage;
    }
  } catch (err) { /* almacenamiento bloqueado o ausente */ }
  return null;
}

function cleanPositions(raw) {
  const out = new Map();
  if (!Array.isArray(raw)) return out;
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const id = cleanText(entry[0], 60);
    const pos = entry[1];
    if (!id || !pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) continue;
    out.set(id, { x: Number(pos.x), y: Number(pos.y) });
  }
  return out;
}

function cleanFrameSpecs(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') continue;
    const name = cleanText(raw.name, 120);
    if (!name || seen.has(name)) continue;
    const x = Math.trunc(Number(raw.x)), y = Math.trunc(Number(raw.y));
    const w = Math.trunc(Number(raw.w)), h = Math.trunc(Number(raw.h));
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0) continue;
    seen.add(name);
    out.push({ name, x, y, w, h });
  }
  return out;
}

export function normalizeExportedGameData(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const isExport = src.format === WEB_GAME_FORMAT;
  const sceneRaw = isExport ? (src.scene || src.blankScene) : (src.blankScene || src.scene);
  const scene = normalizeBlankScene(sceneRaw || defaultBlankScene());
  const rulesRaw = isExport ? (src.rules || src.graph) : (src.graph || src.rules);
  const rules = normalizeRuleGraphState(rulesRaw && typeof rulesRaw === 'object' ? rulesRaw : { nodes: [], edges: [], variables: {} });
  const actions = normalizeActionBindings(src.actions);
  const coop = !!src.coop;
  const actions2 = normalizePlayer2Bindings(src.actions2);
  const dialogues = normalizeDialogueLibrary(src.dialogues || src.dialogueLibrary);
  const name = cleanText(src.name, 60) || 'Juego';
  const seed = Number.isFinite(Number(src.seed)) ? Math.trunc(Number(src.seed)) : 1337;
  const images = [];
  for (const entry of Array.isArray(src.images) ? src.images : []) {
    if (!entry || typeof entry !== 'object') continue;
    const frames = cleanFrameSpecs(entry.frames);
    const animations = [];
    for (const anim of Array.isArray(entry.animations) ? entry.animations : []) {
      if (!anim || !Array.isArray(anim.frames) || !anim.frames.length) continue;
      animations.push({
        name: cleanText(anim.name, 60) || 'animacion',
        frames: anim.frames.map((f) => cleanText(f, 120)).filter(Boolean),
        fps: Math.max(1, Math.min(60, Number(anim.fps) || 12)),
        loop: anim.loop !== false,
        direction: cleanText(anim.direction, 30),
      });
    }
    images.push({
      id: cleanText(entry.id, 60) || `img_${images.length + 1}`,
      name: cleanText(entry.name, 60) || 'Imagen',
      kind: cleanText(entry.kind, 20) || 'image',
      file: cleanText(entry.file, 200),
      frames,
      animations,
    });
  }
  let engineScript = '';
  if (src.scripts && typeof src.scripts === 'object' && typeof src.scripts.engine === 'string') engineScript = src.scripts.engine;
  else if (typeof src.engineCode === 'string') engineScript = src.engineCode;
  // Mapa exportado: tiles pintados y capas de decorado, techo y colisión.
  const rawWorld = src.world && typeof src.world === 'object' ? src.world : null;
  const worldChunks = Array.isArray(rawWorld?.chunks)
    ? rawWorld.chunks.filter((item) => Array.isArray(item) && item.length >= 3).slice(0, 512)
    : [];
  const worldLayers = normalizeWorldLayers(rawWorld?.layers);
  const hasWorld = worldChunks.length > 0 || ['decor', 'roof', 'collision'].some((layer) => worldLayers[layer].length > 0);
  const sounds = [];
  for (const entry of Array.isArray(src.sounds) ? src.sounds : []) {
    if (!entry || typeof entry !== 'object') continue;
    const id = cleanText(entry.id, 60) || `snd_${sounds.length + 1}`;
    const file = cleanText(entry.file, 200);
    const dataUrl = typeof entry.dataUrl === 'string' ? entry.dataUrl : '';
    if (!file && !dataUrl) continue;
    sounds.push({
      id,
      name: cleanText(entry.name, 60) || id,
      mime: cleanText(entry.mime, 80),
      file,
      dataUrl,
    });
  }
  return {
    format: WEB_GAME_FORMAT,
    version: Math.max(1, Math.trunc(Number(src.version) || 1)),
    mode: 'blank',
    name,
    slug: slugify(name),
    seed,
    scene,
    rules,
    actions,
    actions2,
    coop,
    dialogues,
    dialogueLocale: cleanText(src.dialogueLocale, 12),
    particlePresets: Array.isArray(src.particlePresets) ? JSON.parse(JSON.stringify(src.particlePresets)) : null,
    animationMachines: src.animationMachines && typeof src.animationMachines === 'object' && !Array.isArray(src.animationMachines)
      ? JSON.parse(JSON.stringify(src.animationMachines)) : null,
    images,
    sounds,
    scripts: { engine: engineScript },
    extensions: normalizeProjectExtensions(src.extensions),
    autotile: normalizeAutotileRules(src.autotile || defaultAutotileRules()),
    wang: normalizeWangRules(src.wang || defaultWangRules()),
    world: hasWorld ? { chunks: worldChunks, layers: worldLayers } : null,
    persist: !!src.persist,
  };
}

// Registra en el audio los sonidos del paquete a partir de sus búferes ya
// descargados (o dataURL incrustados), por id y por nombre.
export function registerExportedSounds(audio, sounds, soundBuffers) {
  if (!audio || typeof audio.loadSound !== 'function' || !Array.isArray(sounds)) return 0;
  let loaded = 0;
  for (const entry of sounds) {
    if (!entry) continue;
    let src = null;
    if (entry.dataUrl) src = entry.dataUrl;
    else if (soundBuffers) {
      const lookup = soundBuffers instanceof Map ? (k) => soundBuffers.get(k) : (k) => soundBuffers[k];
      src = lookup(entry.id) || lookup(entry.file) || null;
      if (src instanceof Promise) src = null;
    }
    if (!src) continue;
    audio.loadSound(entry.id, src, entry.name && entry.name !== entry.id ? [entry.name] : []);
    loaded++;
  }
  return loaded;
}

export function applyExportedProject(game, data, engine = null) {
  if (!game || !data) return false;
  // Las extensiones incluidas en el paquete se cargan antes del grafo para
  // que sus nodos visuales se reconozcan al montar las reglas.
  applyExtensionRuntime({ extState: data.extensions, engine: engine || null, game });
  const world = engine?.world || game?.world || null;
  if (world) {
    if (data.autotile) world.autotileRules = data.autotile;
    if (data.wang) world.wangRules = data.wang;
    if (data.world) {
      try { world.load({ chunks: data.world.chunks, layers: data.world.layers }); }
      catch (err) { /* mapa opcional: el juego sigue con el fondo plano */ }
    }
  }
  game.setActionBindings(data.actions);
  if (typeof game.setPlayer2Bindings === 'function') game.setPlayer2Bindings(data.actions2);
  if (typeof game.setDialogues === 'function') game.setDialogues(data.dialogues);
  if (data.dialogueLocale && typeof game.setDialogueLocale === 'function') {
    try { game.setDialogueLocale(data.dialogueLocale); } catch (err) { /* idioma opcional */ }
  }
  if (data.particlePresets && typeof game.setParticlePresets === 'function') {
    try { game.setParticlePresets(data.particlePresets); } catch (err) { /* partículas opcionales */ }
  }
  if (data.animationMachines && typeof game.setAnimationMachines === 'function') {
    try { game.setAnimationMachines(data.animationMachines); } catch (err) { /* animación opcional */ }
  }
  game.setRuleGraph(data.rules);
  game.applyScene(data.scene);
  if (typeof game.setCoopEnabled === 'function') game.setCoopEnabled(!!data.coop, { ensurePlayer: false });
  const animations = [];
  for (const image of data.images || []) {
    for (const anim of image.animations || []) {
      animations.push({
        name: anim.name,
        frames: anim.frames.slice(),
        fps: anim.fps,
        loop: anim.loop,
        direction: anim.direction || '',
        source: image.id,
      });
    }
  }
  if (animations.length && typeof game.setSpriteAnimations === 'function') game.setSpriteAnimations(animations);
  if (game.audio && typeof game.audio.setSoundLibrary === 'function') {
    const inlineSounds = (data.sounds || [])
      .filter((entry) => entry && entry.dataUrl)
      .map((entry) => ({ type: 'sound', id: entry.id, name: entry.name, dataUrl: entry.dataUrl }));
    if (inlineSounds.length) {
      try { game.audio.setSoundLibrary(inlineSounds); } catch (err) { /* audio opcional */ }
    }
  }
  registerExportedSounds(game.audio, data.sounds, game._soundBuffers || null);
  return true;
}

// Registra en el atlas las hojas importadas del paquete a partir de las
// imágenes ya cargadas en el navegador (o de cualquier objeto con width/height).
export function registerExportedImages(engine, images, imageElements) {
  if (!engine || !engine.atlas || typeof engine.atlas.registerExternalFrames !== 'function') return 0;
  let total = 0;
  const load = imageElements instanceof Map
    ? (entry) => imageElements.get(entry.id) || imageElements.get(entry.file)
    : (entry) => (imageElements ? (imageElements[entry.id] || imageElements[entry.file]) : null);
  for (const entry of images || []) {
    const image = load(entry);
    if (!image || !Array.isArray(entry.frames) || !entry.frames.length) continue;
    try {
      const res = engine.atlas.registerExternalFrames(image, entry.frames.map((f) => ({
        name: f.name, x: f.x, y: f.y, w: f.w, h: f.h,
      })));
      total += Number(res?.added || 0) + Number(res?.updated || 0);
    } catch (err) {
      /* una imagen inválida no impide jugar el resto */
    }
  }
  if (total > 0 && typeof engine.renderer?.refreshAtlas === 'function') engine.renderer.refreshAtlas();
  return total;
}

// Botón táctil de salto para un jugador local (1 o 2). El jugador 2 usa su
// propio botón cuando el juego exportado incluye cooperativo local.
export function createTouchJumpButton(doc, input, options = {}) {
  if (!doc) return null;
  const player = Number(options.player) === 2 ? 2 : 1;
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.id = options.id || (player === 2 ? 'exportJump2' : 'exportJump');
  btn.className = `export-jump${player === 2 ? ' second' : ''}`;
  btn.textContent = options.label || (player === 2 ? 'Saltar J2' : 'Saltar');
  btn.setAttribute('aria-label', options.ariaLabel || (player === 2 ? 'Saltar jugador 2' : 'Saltar'));
  const press = (e) => {
    try { btn.setPointerCapture?.(e?.pointerId); } catch (err) { /* ignorar */ }
    input?.virtualAction?.('jump', true, player);
  };
  const release = () => { input?.virtualAction?.('jump', false, player); };
  btn.addEventListener('pointerdown', press);
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('lostpointercapture', release);
  return btn;
}

export function createExportedGame(options = {}) {
  const data = normalizeExportedGameData(options.data || {});
  const engine = options.engine || null;
  const hooks = options.hooks && typeof options.hooks === 'object' ? options.hooks : {};
  const storage = options.storage !== undefined ? options.storage : defaultStorage();
  const persistent = !!(options.persist ?? data.persist) && !!storage;
  const saveKey = options.saveKey || `probon.webgame.${data.slug}.save`;
  const game = new BlankGame({
    audio: options.audio || null,
    hooks,
    saveKey,
    projectKey: `probon.webgame.${data.slug}.project`,
  });
  // Un juego web normal empieza siempre limpio, sin partidas de Probon ni de
  // otras ejecuciones. El paquete Android activa `persist` y guarda aquí su
  // partida para recuperarla al cerrar y volver a abrir la app.
  game.saveManager = { load: () => null, save: () => true, lastError: null };
  game._soundBuffers = options.soundBuffers || null;
  if (engine && options.imageElements) registerExportedImages(engine, data.images, options.imageElements);
  applyExportedProject(game, data, engine);
  if (engine) engine.setGame(game);

  const sceneIds = (data.scene.scenes || []).map((scene) => scene.id);
  const initialId = data.scene.initialSceneId || sceneIds[0] || '';
  const visited = new Set();
  if (initialId) visited.add(initialId);
  let completed = false;
  let scriptRuntime = null;
  let scriptError = null;
  let lastSaveAt = 0;
  let lastSaveError = '';
  let restoredInventory = null;

  function reportScriptError(err) {
    const error = err && err.message ? err : new Error(String(err || 'Error'));
    scriptError = error;
    try { hooks.onScriptError?.(error); } catch (e) { /* ignorar */ }
  }

  let storedSnapshot = null;
  if (persistent) {
    try {
      const raw = storage.getItem(saveKey);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && parsed.scene) storedSnapshot = parsed;
    } catch (err) { storedSnapshot = null; }
  }

  function restoreSnapshot(snapshot) {
    let scene;
    try { scene = normalizeBlankScene(snapshot.scene); } catch (err) { return false; }
    if (!Array.isArray(scene.scenes) || !scene.scenes.length) return false;
    const active = scene.scenes.find((entry) => entry.id === scene.activeSceneId)
      || scene.scenes.find((entry) => entry.id === scene.initialSceneId)
      || scene.scenes[0];
    if (!active) return false;
    scene.activeSceneId = active.id;
    game.applyScene(scene);
    const sandbox = typeof game.createTestSandbox === 'function' ? game.createTestSandbox('scene') : null;
    if (!sandbox) return false;
    const savedPositions = cleanPositions(snapshot.positions);
    if (savedPositions.size && Array.isArray(sandbox.scene.sprites) && sandbox.scene.sprites.length) {
      const filled = new Map();
      for (const rec of sandbox.scene.sprites) {
        const saved = savedPositions.get(rec.id);
        filled.set(rec.id, saved || { x: rec.x, y: rec.y });
      }
      if (filled.size) sandbox.positions = filled;
    }
    sandbox.mode = 'game';
    sandbox.skipDialogueStart = true;
    sandbox.restoreDialogue = snapshot.dialogue && typeof snapshot.dialogue === 'object' ? snapshot.dialogue : null;
    if (!game.attachTestSandbox(sandbox)) return false;
    visited.clear();
    if (Array.isArray(snapshot.visited)) {
      for (const id of snapshot.visited) if (sceneIds.includes(id)) visited.add(id);
    }
    visited.add(active.id);
    completed = !!snapshot.completed;
    if (completed) game.testSandbox.paused = true;
    if (snapshot.inventory && typeof snapshot.inventory === 'object') {
      restoredInventory = { ...snapshot.inventory };
    }
    return true;
  }

  function activeSceneId() {
    const sandbox = game.testSandbox;
    if (sandbox && sandbox.scene) return sandbox.scene.activeSceneId || '';
    return (game.scene && game.scene.activeSceneId) || '';
  }

  let started = false;
  let restored = false;
  if (storedSnapshot) {
    try { restored = restoreSnapshot(storedSnapshot); } catch (err) { restored = false; }
  }
  if (restored) started = true;
  else started = options.autoStart === false ? !!game.testing : !!game.startTest();

  const engineScript = (data.scripts && data.scripts.engine) || '';
  if (engineScript.trim()) {
    try {
      const host = {
        filename: 'juego.pbs',
        game,
        engine,
        log: (...args) => {
          const text = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
          try { hooks.onLog?.(text); } catch (err) { /* ignorar */ }
        },
        toast: (message) => { try { hooks.toast?.(String(message ?? '')); } catch (err) { /* ignorar */ } },
        onError: (err) => reportScriptError(err),
        changeScene: (ref) => {
          try { return !!(typeof game.changeScene === 'function' && game.changeScene(ref)); }
          catch (err) { return false; }
        },
        player: () => {
          try { return typeof game._entityTile === 'function' ? game._entityTile(game.playerId) : null; }
          catch (err) { return null; }
        },
      };
      scriptRuntime = new ScriptRuntime(host);
      scriptRuntime.run(engineScript);
    } catch (err) {
      reportScriptError(err);
      scriptRuntime = null;
    }
  }
  if (restored && restoredInventory) {
    game.inventory = {};
    for (const [id, n] of Object.entries(restoredInventory)) {
      const amount = Math.trunc(Number(n));
      if (Number.isFinite(amount) && amount > 0) game.inventory[id] = amount;
    }
  }

  function snapshotState() {
    const sandbox = game.testSandbox;
    if (!sandbox || !sandbox.scene) return null;
    const savedVisited = new Set(visited);
    const current = activeSceneId();
    if (current) savedVisited.add(current);
    return {
      version: 1,
      savedAt: Date.now(),
      scene: sandbox.scene,
      positions: [...(sandbox.positions || new Map()).entries()].map(([id, pos]) => [id, { x: pos.x, y: pos.y }]),
      visited: [...savedVisited],
      completed: !!completed,
      inventory: game.inventory && typeof game.inventory === 'object' ? { ...game.inventory } : null,
      dialogue: typeof game.getDialogueSaveState === 'function' ? game.getDialogueSaveState() : null,
    };
  }

  function save() {
    if (!persistent) return false;
    const snapshot = snapshotState();
    if (!snapshot) return false;
    try {
      storage.setItem(saveKey, JSON.stringify(snapshot));
      lastSaveAt = Date.now();
      lastSaveError = '';
      return true;
    } catch (err) {
      lastSaveError = err && err.message ? err.message : String(err);
      return false;
    }
  }

  function autoSave() {
    if (!persistent) return false;
    const now = Date.now();
    if (lastSaveAt && now - lastSaveAt < 3000) return false;
    return save();
  }

  function update() {
    const id = activeSceneId();
    if (id) visited.add(id);
    if (!completed && sceneIds.length > 1 && sceneIds.every((sceneId) => visited.has(sceneId))) {
      completed = true;
      if (game.testSandbox) game.testSandbox.paused = true;
      if (persistent) save();
      try { hooks.onComplete?.({ visited: [...visited] }); } catch (err) { /* ignorar */ }
    }
    return completed;
  }

  function tick(dt = 0) {
    if (scriptRuntime) {
      try { scriptRuntime.emit('tick', { dt, engine, game }); }
      catch (err) { reportScriptError(err); }
    }
    autoSave();
    return update();
  }

  function restart() {
    if (game.testSandbox || game.testing) game.stopTest();
    game.applyScene(data.scene);
    visited.clear();
    if (initialId) visited.add(initialId);
    completed = false;
    restoredInventory = null;
    scriptError = null;
    const ok = game.startTest();
    if (engine && typeof engine.setPaused === 'function') engine.setPaused(false);
    if (persistent) save();
    return ok;
  }

  function stop() {
    if (game.testSandbox || game.testing) game.stopTest();
    if (engine && typeof engine.stop === 'function') engine.stop();
  }

  function pause() {
    let ok = true;
    try {
      if (engine && typeof engine.setPaused === 'function') engine.setPaused(true);
    } catch (err) { ok = false; }
    save();
    return ok;
  }

  function resume() {
    try {
      if (engine && typeof engine.setPaused === 'function') engine.setPaused(false);
      return true;
    } catch (err) {
      return false;
    }
  }

  return {
    data, game, engine, hooks, visited,
    started,
    get activeSceneId() { return activeSceneId(); },
    get completed() { return completed; },
    get scriptRuntime() { return scriptRuntime; },
    get scriptError() { return scriptError; },
    get sceneIds() { return sceneIds.slice(); },
    get persistent() { return persistent; },
    get lastSaveAt() { return lastSaveAt; },
    get lastSaveError() { return lastSaveError; },
    save, update, tick, restart, stop, pause, resume,
  };
}

function loadImageElement(url, win) {
  return new Promise((resolve, reject) => {
    const img = new win.Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar la imagen ${url}`));
    img.src = url;
  });
}

// Arranca la página exportada: carga game.json y las imágenes del paquete,
// espera al botón «Jugar» y entonces crea el motor y el juego.
export async function bootExportedGame(options = {}) {
  const doc = options.document || document;
  const win = options.window || window;
  const baseUrl = options.baseUrl || './';
  const fetchImpl = options.fetch || (typeof win.fetch === 'function' ? win.fetch.bind(win) : fetch);
  const errorEl = doc.getElementById('exportError');
  const showError = (message) => {
    if (!errorEl) return;
    errorEl.hidden = false;
    errorEl.textContent = String(message || 'No se pudo iniciar el juego.');
  };
  let data;
  try {
    const response = await fetchImpl(`${baseUrl}game.json`, { cache: 'no-store' });
    if (!response || !response.ok) throw new Error(`no se encontró game.json (${response ? response.status : 'sin respuesta'})`);
    data = normalizeExportedGameData(await response.json());
  } catch (err) {
    showError(`No se pudo cargar el juego: ${err.message}`);
    return { start: async () => { throw err; }, data: null };
  }
  const startBtn = doc.getElementById('exportStart');
  const landing = doc.getElementById('exportLanding');
  const stage = doc.getElementById('exportStage');
  const canvas = doc.getElementById('exportCanvas');
  const completeEl = doc.getElementById('exportComplete');
  const restartBtn = doc.getElementById('exportRestart');
  const toastEl = doc.getElementById('exportToast');
  let controller = null;
  let engine = null;
  let starting = false;
  let toastTimer = 0;
  let jumpBtn = null;

  const showToast = (message) => {
    if (!toastEl) return;
    toastEl.textContent = String(message || '');
    toastEl.hidden = !toastEl.textContent;
    if (toastTimer) win.clearTimeout(toastTimer);
    if (toastEl.textContent) toastTimer = win.setTimeout(() => { toastEl.hidden = true; }, 2400);
  };

  async function start() {
    if (controller) return controller;
    if (starting) return null;
    starting = true;
    if (startBtn) startBtn.disabled = true;
    try {
      const imageElements = {};
      for (const entry of data.images || []) {
        if (!entry.file) continue;
        imageElements[entry.id] = await loadImageElement(`${baseUrl}${entry.file}`, win);
      }
      const soundBuffers = {};
      for (const entry of data.sounds || []) {
        if (!entry.file) continue;
        try {
          const res = await fetchImpl(`${baseUrl}${entry.file}`, { cache: 'force-cache' });
          if (res && res.ok) soundBuffers[entry.id] = await res.arrayBuffer();
        } catch (err) { /* un sonido que falta no impide jugar */ }
      }
      let audio = null;
      try {
        audio = new AudioSystem();
        if (typeof window !== 'undefined') audio.unlock();
      } catch (err) { audio = null; }
      if (!canvas) throw new Error('falta el lienzo del juego.');
      engine = new Engine(canvas, { seed: data.seed, radius: 2, workers: 1 });
      engine.resize();
      win.addEventListener('resize', () => { try { engine.resize(); } catch (err) { /* ignorar */ } });
      win.addEventListener('orientationchange', () => { try { engine.resize(); } catch (err) { /* ignorar */ } });
      if (landing) landing.hidden = true;
      if (stage) stage.hidden = false;
      controller = createExportedGame({
        data, engine, imageElements, audio, soundBuffers,
        hooks: {
          toast: showToast,
          onLog: (line) => { try { console.log('[Juego]', line); } catch (err) { /* ignorar */ } },
          onScriptError: (err) => showToast(`Error del script: ${err.message || err}`),
          onComplete: () => { if (completeEl) completeEl.hidden = false; },
        },
      });
      if (!controller.started) showToast('La escena inicial no tiene objetos visibles.');
      if (controller.completed && completeEl) completeEl.hidden = false;
      const persistGame = () => {
        try { return controller ? controller.save() : false; } catch (err) { return false; }
      };
      const pauseGame = () => {
        try { return controller ? controller.pause() : false; } catch (err) { return false; }
      };
      const resumeGame = () => {
        try { return controller ? controller.resume() : true; } catch (err) { return false; }
      };
      win.addEventListener('pagehide', persistGame);
      win.addEventListener('beforeunload', persistGame);
      doc.addEventListener('visibilitychange', () => {
        if (doc.visibilityState === 'hidden') persistGame();
      });
      win.__probonSave = persistGame;
      win.__probonPause = pauseGame;
      win.__probonResume = resumeGame;
      const touchStage = stage || doc.body;
      const dialoguePanel = createDialoguePanel({
        doc,
        engine,
        getAtlas: () => engine?.atlas || null,
        container: touchStage,
        onAdvance: () => { try { controller.game.advanceDialogue(); } catch (err) { /* ignorar */ } },
        onChoose: (index) => { try { controller.game.chooseDialogue(index); } catch (err) { /* ignorar */ } },
        onMove: (delta) => { try { controller.game.moveDialogueCursor(delta); } catch (err) { /* ignorar */ } },
        onConfirm: () => { try { controller.game.confirmDialogue(); } catch (err) { /* ignorar */ } },
      });
      const p1Jump = data.actions.jump.touch === 'button';
      const p2Jump = !!(data.coop && data.actions2 && data.actions2.jump && data.actions2.jump.touch === 'button');
      if (p1Jump) {
        jumpBtn = createTouchJumpButton(doc, engine.input, { player: 1 });
        if (jumpBtn) touchStage.appendChild(jumpBtn);
      }
      if (p2Jump) {
        const jumpBtn2 = createTouchJumpButton(doc, engine.input, { player: 2 });
        if (jumpBtn2) touchStage.appendChild(jumpBtn2);
      }
      if (stage) stage.classList.toggle('coop', p1Jump && p2Jump);
      engine.addFrameListener((e, dt) => {
        try { dialoguePanel?.update(controller.game.getDialogueState()); } catch (err) { /* ignorar */ }
        controller.tick(dt);
        controller.update();
      });
      win.addEventListener('probon-error', (e) => {
        const first = String(e && e.detail || 'Error del juego').split('\n')[0];
        showToast(first);
      });
      engine.start();
      return controller;
    } catch (err) {
      showError(`No se pudo iniciar el juego: ${err.message || err}`);
      if (startBtn) startBtn.disabled = false;
      return null;
    } finally {
      starting = false;
    }
  }

  if (startBtn) startBtn.addEventListener('click', () => { start().catch((err) => showError(err.message || err)); });
  if (restartBtn) restartBtn.addEventListener('click', () => {
    if (completeEl) completeEl.hidden = true;
    if (controller) controller.restart();
    if (engine) engine.setPaused(false);
  });
  if (options.autoStart) await start();
  return {
    start,
    data,
    get controller() { return controller; },
    get engine() { return engine; },
  };
}
