// Runtime independiente de los juegos de colonia exportados por Probon:
// arranca el motor y SampleGame con los datos, acciones, física del mapa,
// mods y scripts del paquete, más un HUD mínimo jugable sin Studio.
import { Engine } from '../engine.js';
import { SampleGame } from '../game/sample.js';
import { normalizeActionBindings } from '../core/actions.js';
import { normalizeAutotileRules, defaultAutotileRules } from '../core/autotile.js';
import { normalizeWangRules, defaultWangRules } from '../core/wang.js';
import { normalizeMapPhysics } from '../core/map-defs.js';
import { ModManager } from '../mods/mods.js';
import { ScriptRuntime } from '../scripting/probon-script.js';
import { AudioSystem } from '../audio/audio.js';
import { SaveManager } from '../core/save.js';
import { normalizeProjectExtensions, applyExtensionRuntime } from '../core/extensions.js';

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function slugify(value) {
  return String(value || 'juego').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 40) || 'juego';
}

function defaultColonyStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = '__probon_colony_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return localStorage;
    }
  } catch (err) { /* almacenamiento bloqueado o ausente */ }
  return null;
}

function clonePlain(value) {
  if (!value || typeof value !== 'object') return null;
  try { return JSON.parse(JSON.stringify(value)); } catch (err) { return null; }
}

function normalizeColonyData(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  let data = null;
  if (src.data && typeof src.data === 'object') {
    data = {
      items: clonePlain(src.data.items) || {},
      recipes: clonePlain(src.data.recipes) || {},
      buildings: clonePlain(src.data.buildings) || {},
      enemies: clonePlain(src.data.enemies) || {},
      biomes: clonePlain(src.data.biomes) || {},
    };
  }
  const scripts = {
    engine: typeof src.scripts?.engine === 'string' ? src.scripts.engine : (typeof src.engineCode === 'string' ? src.engineCode : ''),
    custom: typeof src.scripts?.custom === 'string' ? src.scripts.custom : (typeof src.customMod === 'string' ? src.customMod : ''),
  };
  const images = [];
  for (const entry of Array.isArray(src.images) ? src.images : []) {
    if (!entry || typeof entry !== 'object') continue;
    const frames = [];
    for (const f of Array.isArray(entry.frames) ? entry.frames : []) {
      if (!f || !cleanText(f.name, 120)) continue;
      const x = Math.trunc(Number(f.x)), y = Math.trunc(Number(f.y));
      const w = Math.trunc(Number(f.w)), h = Math.trunc(Number(f.h));
      if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0) continue;
      frames.push({ name: cleanText(f.name, 120), x, y, w, h });
    }
    images.push({
      id: cleanText(entry.id, 60) || `img_${images.length + 1}`,
      name: cleanText(entry.name, 60) || 'Imagen',
      file: cleanText(entry.file, 200),
      frames,
    });
  }
  const name = cleanText(src.name, 60) || 'Juego';
  return {
    format: 'probon-web-game',
    version: Math.max(1, Math.trunc(Number(src.version) || 1)),
    mode: 'colony',
    name,
    slug: slugify(name),
    seed: Number.isFinite(Number(src.seed)) ? Math.trunc(Number(src.seed)) : 1337,
    data,
    autotile: normalizeAutotileRules(src.autotile || defaultAutotileRules()),
    wang: normalizeWangRules(src.wang || defaultWangRules()),
    actions: normalizeActionBindings(src.actions),
    mapPhysics: normalizeMapPhysics(src.mapPhysics || { version: 1, colliders: [], joints: [] }),
    scripts,
    images,
    extensions: normalizeProjectExtensions(src.extensions),
    persist: !!src.persist,
  };
}

function registerColonyImages(engine, images, imageElements) {
  if (!engine || !engine.atlas || typeof engine.atlas.registerExternalFrames !== 'function') return 0;
  let total = 0;
  const load = imageElements instanceof Map
    ? (entry) => imageElements.get(entry.id) || imageElements.get(entry.file)
    : (entry) => (imageElements ? (imageElements[entry.id] || imageElements[entry.file]) : null);
  for (const entry of images || []) {
    const image = load(entry);
    if (!image || !entry.frames.length) continue;
    try {
      const res = engine.atlas.registerExternalFrames(image, entry.frames);
      total += Number(res?.added || 0) + Number(res?.updated || 0);
    } catch (err) { /* imagen inválida: sigue el resto */ }
  }
  if (total > 0 && typeof engine.renderer?.refreshAtlas === 'function') engine.renderer.refreshAtlas();
  return total;
}

export function createExportedColony(options = {}) {
  const data = normalizeColonyData(options.data || {});
  const engine = options.engine || null;
  const audio = options.audio || null;
  const hooks = options.hooks && typeof options.hooks === 'object' ? options.hooks : {};
  const storage = options.storage !== undefined ? options.storage : defaultColonyStorage();
  const persistent = !!(options.persist ?? data.persist) && !!storage;
  const saveKey = options.saveKey || `probon.webgame.${data.slug}.save`;
  if (engine && engine.world) {
    engine.world.autotileRules = data.autotile;
    engine.world.wangRules = data.wang;
  }
  const game = new SampleGame({
    audio, hooks, seed: data.seed,
    saveKey,
    projectKey: `probon.webgame.${data.slug}.project`,
  });
  // El paquete web normal empieza limpio; el de Android activa `persist` y
  // guarda la colonia en el almacenamiento local del WebView.
  game.saveManager = persistent
    ? new SaveManager(saveKey, storage)
    : { load: () => null, save: () => true, lastError: null };
  if (data.data) {
    if (data.data.items) game.data.items = data.data.items;
    if (data.data.recipes) game.data.recipes = data.data.recipes;
    if (data.data.buildings) game.data.buildings = data.data.buildings;
    if (data.data.enemies) game.data.enemies = data.data.enemies;
    if (data.data.biomes) game.data.biomes = data.data.biomes;
    for (const id of Object.keys(game.data.items)) game._registerItemId(id);
  }
  game.setActionBindings(data.actions);
  applyExtensionRuntime({ extState: data.extensions, engine: engine || null, game });
  const mods = new ModManager(game);
  try { mods.loadBuiltin(); } catch (err) { /* el juego sigue sin el mod integrado */ }
  if (data.scripts.custom && data.scripts.custom.trim()) {
    try { mods.addCustom(data.scripts.custom, 'Mod personalizado'); } catch (err) { /* mod opcional */ }
  }
  if (engine && options.imageElements) registerColonyImages(engine, data.images, options.imageElements);
  if (engine) engine.setGame(game);
  if (engine && data.mapPhysics) {
    try { game.setMapPhysics(data.mapPhysics, { remote: true }); } catch (err) { /* física opcional */ }
  }
  if (engine && typeof engine.addSystem === 'function') {
    engine.addSystem('mods', (e, dt) => {
      try { mods.emit('tick', { dt, engine: e, game }); } catch (err) { /* mod roto: sigue el juego */ }
    });
  }

  let scriptRuntime = null;
  let scriptError = null;
  let lastSaveAt = Date.now();
  let lastSaveError = '';
  function reportScriptError(err) {
    const error = err && err.message ? err : new Error(String(err || 'Error'));
    scriptError = error;
    try { hooks.onScriptError?.(error); } catch (e) { /* ignorar */ }
  }
  if (data.scripts.engine && data.scripts.engine.trim()) {
    try {
      const runtime = new ScriptRuntime({
        filename: 'juego.pbs',
        game, engine, mods,
        log: (...args) => {
          const text = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
          try { hooks.onLog?.(text); } catch (err) { /* ignorar */ }
        },
        toast: (message) => { try { hooks.toast?.(String(message ?? '')); } catch (err) { /* ignorar */ } },
        onError: (err) => reportScriptError(err),
        player: () => {
          try {
            if (!game || typeof game._entityTile !== 'function') return null;
            const p = game._entityTile(game.playerId);
            return p ? { tx: p.tx, ty: p.ty, id: game.playerId } : null;
          } catch (err) { return null; }
        },
        changeScene: () => false,
      });
      runtime.run(data.scripts.engine);
      scriptRuntime = runtime;
    } catch (err) {
      reportScriptError(err);
    }
  }

  function save() {
    if (!persistent || !engine || !game.ready) return false;
    try {
      const ok = !!game.save(true);
      if (ok) {
        lastSaveAt = Date.now();
        lastSaveError = '';
      } else {
        lastSaveError = game.saveManager?.lastError || 'No se pudo guardar la partida.';
      }
      return ok;
    } catch (err) {
      lastSaveError = err && err.message ? err.message : String(err);
      return false;
    }
  }

  function tick(dt = 0) {
    if (scriptRuntime) {
      try { scriptRuntime.emit('tick', { dt, engine, game }); }
      catch (err) { reportScriptError(err); }
    }
    if (persistent && Date.now() - lastSaveAt >= 10000) save();
  }

  function stop() {
    if (engine && typeof engine.stop === 'function') engine.stop();
  }

  function pause() {
    let ok = true;
    try {
      if (engine && typeof engine.setPaused === 'function') engine.setPaused(true);
      if (audio && audio.ctx && typeof audio.ctx.suspend === 'function') audio.ctx.suspend().catch(() => {});
    } catch (err) { ok = false; }
    save();
    return ok;
  }

  function resume() {
    try {
      if (engine && typeof engine.setPaused === 'function') engine.setPaused(false);
      if (audio && typeof audio.unlock === 'function') audio.unlock();
      return true;
    } catch (err) {
      return false;
    }
  }

  return {
    data, game, engine, audio, hooks, mods,
    get scriptRuntime() { return scriptRuntime; },
    get scriptError() { return scriptError; },
    get persistent() { return persistent; },
    get lastSaveAt() { return lastSaveAt; },
    get lastSaveError() { return lastSaveError; },
    save, tick, stop, pause, resume,
  };
}

function el(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function mountColonyHud(doc, stage, game, engine, getController) {
  const root = el(doc, 'div', 'colony-hud');
  root.innerHTML = `
    <div class="ch-top">
      <span data-hud="time"></span>
      <span data-hud="weather"></span>
      <span data-hud="stock"></span>
    </div>
    <div class="ch-vitals">
      <div class="ch-vital"><span>Vida</span><div class="ch-bar"><i data-hud="healthBar"></i></div><b data-hud="health"></b></div>
      <div class="ch-vital"><span>Energía</span><div class="ch-bar energy"><i data-hud="energyBar"></i></div><b data-hud="energy"></b></div>
      <div class="ch-vital"><span>Hambre</span><div class="ch-bar hunger"><i data-hud="hungerBar"></i></div><b data-hud="hunger"></b></div>
    </div>
    <div class="ch-selected"><strong data-hud="selectedName"></strong><span data-hud="selectedHint"></span></div>
    <div class="ch-quests" data-hud="quests"></div>
    <div class="ch-colonists" data-hud="colonists"></div>
    <div class="ch-hotbar" data-hud="hotbar"></div>
    <div class="ch-actions">
      <button type="button" data-touch-action="interact">Usar</button>
      <button type="button" data-touch-action="attack">Atacar</button>
      <button type="button" data-touch-action="craft">Crafteo</button>
      <button type="button" data-touch-action="build">Construir</button>
    </div>
    <section class="ch-panel ch-craft" data-hud="craftPanel" hidden>
      <header><strong>Crafteo</strong><button type="button" data-craft-close aria-label="Cerrar">✕</button></header>
      <div class="ch-craft-list" data-hud="craftList"></div>
    </section>
    <section class="ch-panel ch-dialogue" data-hud="dialogue" hidden>
      <strong data-hud="dialogueSpeaker"></strong>
      <p data-hud="dialogueText"></p>
      <div data-hud="dialogueChoices"></div>
    </section>
    <div class="ch-toast" data-hud="toast" role="status" aria-live="polite"></div>
    <div class="ch-subtitle" data-hud="subtitle" aria-live="polite"></div>
  `;
  stage.appendChild(root);
  const q = (name) => root.querySelector(`[data-hud="${name}"]`);
  const elems = {
    time: q('time'), weather: q('weather'), stock: q('stock'),
    healthBar: q('healthBar'), health: q('health'),
    energyBar: q('energyBar'), energy: q('energy'),
    hungerBar: q('hungerBar'), hunger: q('hunger'),
    selectedName: q('selectedName'), selectedHint: q('selectedHint'),
    quests: q('quests'), colonists: q('colonists'), hotbar: q('hotbar'),
    craftPanel: q('craftPanel'), craftList: q('craftList'),
    dialogue: q('dialogue'), dialogueSpeaker: q('dialogueSpeaker'), dialogueText: q('dialogueText'), dialogueChoices: q('dialogueChoices'),
    toast: q('toast'), subtitle: q('subtitle'),
  };
  let craftOpen = false;
  let toastTimer = 0;
  let subtitleTimer = 0;

  const setBar = (node, value, max) => {
    if (node) node.style.width = `${Math.max(0, Math.min(100, max > 0 ? (Number(value) / Number(max)) * 100 : 0))}%`;
  };
  const itemName = (id) => (game.data.items[id] && game.data.items[id].name) || id;

  function renderHotbar(state) {
    const box = elems.hotbar;
    if (!box) return;
    box.innerHTML = '';
    const slots = Array.isArray(state.hotbar) ? state.hotbar : [];
    for (let i = 0; i < 9; i++) {
      const data = slots[i];
      const btn = el(doc, 'button', `ch-slot${i === state.selectedSlot ? ' active' : ''}`);
      btn.type = 'button';
      btn.dataset.slot = String(i);
      if (data && data.itemId) {
        btn.textContent = `${itemName(data.itemId)} ×${data.count || 0}`;
        btn.title = itemName(data.itemId);
      } else {
        btn.textContent = '·';
        btn.title = 'Vacío';
      }
      btn.addEventListener('click', () => { game.selectHotbarSlot(i); refreshHud(); });
      box.appendChild(btn);
    }
  }

  function renderCraftPanel() {
    if (!elems.craftList) return;
    elems.craftList.innerHTML = '';
    let state = null;
    try { state = game.getCraftState(); } catch (err) { state = null; }
    const recipes = state && Array.isArray(state.recipes) ? state.recipes : [];
    if (!recipes.length) {
      elems.craftList.appendChild(el(doc, 'p', 'ch-empty', 'No hay recetas disponibles.'));
      return;
    }
    for (const recipe of recipes) {
      const row = el(doc, 'div', `ch-recipe${recipe.can ? '' : ' disabled'}`);
      const info = el(doc, 'div', 'ch-recipe-info');
      info.appendChild(el(doc, 'strong', '', `${recipe.name} ×${recipe.count || 1}`));
      const inputs = (recipe.inputs || []).map((inp) => `${inp.name} ${inp.have}/${inp.count}`).join(' · ');
      info.appendChild(el(doc, 'small', '', `${inputs} · ${recipe.stationName || recipe.station}${recipe.can ? '' : ' · falta'}`));
      const btn = el(doc, 'button', 'ch-btn', 'Fabricar');
      btn.type = 'button';
      btn.disabled = !recipe.can;
      btn.addEventListener('click', () => {
        game.craftRecipe(recipe.id);
        refreshHud();
      });
      row.append(info, btn);
      elems.craftList.appendChild(row);
    }
  }

  function toggleCraft() {
    craftOpen = !craftOpen;
    if (elems.craftPanel) elems.craftPanel.hidden = !craftOpen;
    if (craftOpen) renderCraftPanel();
  }

  function refreshHud() {
    let state = null;
    try { state = game.getHudState(); } catch (err) { state = null; }
    if (!state) return;
    if (elems.time) elems.time.textContent = state.timeText || '';
    if (elems.weather) elems.weather.textContent = state.weatherText || '';
    if (elems.stock) {
      const parts = Object.entries(state.stockpile || {})
        .filter(([, n]) => Number(n) > 0)
        .map(([id, n]) => `${itemName(id)}: ${n}`);
      elems.stock.textContent = parts.join(' · ');
    }
    if (elems.health) elems.health.textContent = String(state.health ?? '');
    if (elems.energy) elems.energy.textContent = String(state.energy ?? '');
    if (elems.hunger) elems.hunger.textContent = String(state.hunger ?? '');
    setBar(elems.healthBar, state.health, state.maxHealth || 100);
    setBar(elems.energyBar, state.energy, 100);
    setBar(elems.hungerBar, state.hunger, 100);
    if (elems.selectedName) elems.selectedName.textContent = state.selectedName || 'Manos';
    if (elems.selectedHint) elems.selectedHint.textContent = state.selectedHint || '';
    renderHotbar(state);
    if (elems.quests) {
      elems.quests.innerHTML = '';
      for (const quest of state.quests || []) {
        const card = el(doc, 'div', 'ch-quest');
        card.appendChild(el(doc, 'strong', '', `${quest.state === 'completed' ? '✓ ' : ''}${quest.title}`));
        if (quest.description) card.appendChild(el(doc, 'small', '', quest.description));
        for (const obj of quest.objectives || []) card.appendChild(el(doc, 'small', '', `· ${obj.label} ${obj.have}/${obj.count}`));
        elems.quests.appendChild(card);
      }
    }
    if (elems.colonists) {
      elems.colonists.innerHTML = '';
      for (const c of state.colonists || []) {
        elems.colonists.appendChild(el(doc, 'small', '', `${c.name} · ${c.roleName} · ${c.jobName}`));
      }
    }
    if (craftOpen) renderCraftPanel();
  }

  function showDialogue(dialogue) {
    if (!elems.dialogue || !dialogue) return;
    elems.dialogue.hidden = false;
    if (elems.dialogueSpeaker) elems.dialogueSpeaker.textContent = dialogue.speaker || '';
    if (elems.dialogueText) elems.dialogueText.textContent = dialogue.text || '';
    if (elems.dialogueChoices) {
      elems.dialogueChoices.innerHTML = '';
      const choices = Array.isArray(dialogue.choices) ? dialogue.choices : [];
      choices.forEach((choice, index) => {
        const btn = el(doc, 'button', 'ch-btn', choice.label || `Opción ${index + 1}`);
        btn.type = 'button';
        btn.addEventListener('click', () => { game.chooseDialogue(index); closeDialogue(); });
        elems.dialogueChoices.appendChild(btn);
      });
      const close = el(doc, 'button', 'ch-btn ghost', 'Cerrar');
      close.type = 'button';
      close.addEventListener('click', () => { game.closeDialogue(); closeDialogue(); });
      elems.dialogueChoices.appendChild(close);
    }
  }
  function closeDialogue() { if (elems.dialogue) elems.dialogue.hidden = true; }
  function showToast(text) {
    if (!elems.toast) return;
    elems.toast.textContent = String(text || '');
    elems.toast.hidden = !elems.toast.textContent;
    if (toastTimer) clearTimeout(toastTimer);
    if (elems.toast.textContent) toastTimer = setTimeout(() => { elems.toast.hidden = true; }, 2400);
  }
  function showSubtitle(text, seconds = 2.5) {
    if (!elems.subtitle) return;
    elems.subtitle.textContent = String(text || '');
    elems.subtitle.hidden = !elems.subtitle.textContent;
    if (subtitleTimer) clearTimeout(subtitleTimer);
    if (elems.subtitle.textContent) subtitleTimer = setTimeout(() => { elems.subtitle.hidden = true; }, Math.max(400, Number(seconds) * 1000 || 2500));
  }

  root.querySelector('[data-craft-close]')?.addEventListener('click', () => { craftOpen = false; if (elems.craftPanel) elems.craftPanel.hidden = true; });
  for (const btn of root.querySelectorAll('[data-touch-action]')) {
    const action = btn.dataset.touchAction;
    const press = (e) => {
      try { btn.setPointerCapture?.(e.pointerId); } catch (err) { /* ignorar */ }
      engine?.input?.virtualAction?.(action, true);
    };
    const release = () => { engine?.input?.virtualAction?.(action, false); };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }
  refreshHud();
  return {
    refreshHud,
    updateHud: refreshHud,
    toggleCraft,
    openDialogue: showDialogue,
    closeDialogue,
    toast: showToast,
    subtitle: showSubtitle,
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
    data = normalizeColonyData(await response.json());
  } catch (err) {
    showError(`No se pudo cargar el juego: ${err.message}`);
    return { start: async () => { throw err; }, data: null };
  }
  const startBtn = doc.getElementById('exportStart');
  const landing = doc.getElementById('exportLanding');
  const stage = doc.getElementById('exportStage');
  const canvas = doc.getElementById('exportCanvas');
  const completeEl = doc.getElementById('exportComplete');
  let controller = null;
  let engine = null;
  let audio = null;
  let hud = null;
  let starting = false;
  const hooks = {};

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
      if (!canvas) throw new Error('falta el lienzo del juego.');
      audio = audio || new AudioSystem();
      engine = new Engine(canvas, { seed: data.seed, radius: 3, workers: 2 });
      engine.resize();
      win.addEventListener('resize', () => { try { engine.resize(); } catch (err) { /* ignorar */ } });
      win.addEventListener('orientationchange', () => { try { engine.resize(); } catch (err) { /* ignorar */ } });
      if (landing) landing.hidden = true;
      if (stage) stage.hidden = false;
      if (completeEl) completeEl.hidden = true;
      controller = createExportedColony({ data, engine, audio, imageElements, hooks });
      hud = mountColonyHud(doc, stage || doc.body, controller.game, engine, () => controller);
      hooks.updateHud = (state) => { try { hud.updateHud(state); } catch (err) { /* ignorar */ } };
      hooks.toggleCraft = () => { try { hud.toggleCraft(); } catch (err) { /* ignorar */ } };
      hooks.openDialogue = (dialogue) => { try { hud.openDialogue(dialogue); } catch (err) { /* ignorar */ } };
      hooks.closeDialogue = () => { try { hud.closeDialogue(); } catch (err) { /* ignorar */ } };
      hooks.toast = (text) => { try { hud.toast(text); } catch (err) { /* ignorar */ } };
      hooks.subtitle = (text, seconds) => { try { hud.subtitle(text, seconds); } catch (err) { /* ignorar */ } };
      hooks.onLog = (line) => { try { console.log('[Juego]', line); } catch (err) { /* ignorar */ } };
      hooks.onScriptError = (err) => { showError(`Error del script: ${err.message || err}`); };
      hooks.onModError = (id, msg) => { try { console.warn(`[Mod ${id}]`, msg); } catch (err) { /* ignorar */ } };
      hooks.mapEvent = (ev) => {
        if (!ev) return;
        try {
          controller.mods?.emit('sensor', ev);
          if (ev.event) controller.mods?.emit(ev.event, ev);
        } catch (err) { /* ignorar */ }
      };
      const unlock = () => { try { audio.unlock(); } catch (err) { /* ignorar */ } };
      win.addEventListener('pointerdown', unlock, { capture: true, passive: true });
      win.addEventListener('keydown', unlock, { capture: true });
      win.addEventListener('touchstart', unlock, { capture: true, passive: true });
      const persistGame = () => {
        try { return controller ? controller.save() : false; } catch (err) { return false; }
      };
      const pauseController = () => {
        try { return controller ? controller.pause() : false; } catch (err) { return false; }
      };
      const resumeController = () => {
        try { return controller ? controller.resume() : true; } catch (err) { return false; }
      };
      win.addEventListener('pagehide', persistGame);
      win.addEventListener('beforeunload', persistGame);
      doc.addEventListener('visibilitychange', () => {
        if (doc.visibilityState === 'hidden') persistGame();
      });
      win.__probonSave = persistGame;
      win.__probonPause = pauseController;
      win.__probonResume = resumeController;
      engine.addFrameListener((e, dt) => { controller.tick(dt); });
      win.addEventListener('probon-error', (e) => {
        const first = String((e && e.detail) || 'Error del juego').split('\n')[0];
        try { hud?.toast(first); } catch (err) { /* ignorar */ }
      });
      engine.start();
      try { hud.updateHud(controller.game.getHudState()); } catch (err) { /* ignorar */ }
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
  if (options.autoStart) await start();
  return {
    start,
    data,
    get controller() { return controller; },
    get engine() { return engine; },
  };
}
