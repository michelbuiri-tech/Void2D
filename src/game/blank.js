// Proyecto 2D vacío: escena inicial con fondo, cámara y sprites importados.
// No crea SampleGame, ni su mundo procedural, ni HUD, misiones o mods.
import { FP } from '../core/fixed.js';
import { SaveManager } from '../core/save.js';
import { createData } from './data.js';
import { PROJECT_KEY } from '../studio/project-store.js';
import { PROJECT_MODE_BLANK } from '../studio/project-mode.js';

export const BLANK_MOVE_SPEED = 4.5;
export const BLANK_SPRITE_LIMIT = 256;
export const BLANK_CAMERA_ZOOM_MIN = 0.5;
export const BLANK_CAMERA_ZOOM_MAX = 4;
export const BLANK_BACKGROUND_DEFAULT = '#0b2033';

function finite(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round3(v, fallback = 0) {
  const n = finite(v, fallback);
  return Math.round(n * 1000) / 1000;
}

function cleanText(v, max) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cleanColor(v) {
  const s = String(v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s.slice(1).split('').map((c) => c + c).join('')}`.toLowerCase();
  return BLANK_BACKGROUND_DEFAULT;
}

function linearColor(hex) {
  const h = cleanColor(hex).slice(1);
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
}

export function defaultBlankScene() {
  return {
    version: 1,
    name: 'Escena 1',
    background: BLANK_BACKGROUND_DEFAULT,
    camera: { x: 0, y: 0, zoom: 1.5 },
    sprites: [],
    controlledId: '',
  };
}

// Normaliza la escena que llega del .probon, de la partida o del editor:
// conserva el modo, el fondo, la cámara y los sprites con posiciones finitas.
export function normalizeBlankScene(raw) {
  const base = defaultBlankScene();
  if (!raw || typeof raw !== 'object') return base;
  const cam = raw.camera && typeof raw.camera === 'object' ? raw.camera : {};
  const out = {
    version: 1,
    name: cleanText(raw.name, 40) || base.name,
    background: cleanColor(raw.background),
    camera: {
      x: round3(cam.x, 0),
      y: round3(cam.y, 0),
      zoom: Math.max(BLANK_CAMERA_ZOOM_MIN, Math.min(BLANK_CAMERA_ZOOM_MAX, round3(cam.zoom, 1.5))),
    },
    sprites: [],
    controlledId: '',
  };
  const seen = new Set();
  const list = Array.isArray(raw.sprites) ? raw.sprites.slice(0, BLANK_SPRITE_LIMIT) : [];
  for (const src of list) {
    if (!src || typeof src !== 'object') continue;
    const frame = cleanText(src.frame, 120);
    if (!frame) continue;
    let id = cleanText(src.id, 60).replace(/[^a-zA-Z0-9_-]/g, '') || `sprite_${out.sprites.length + 1}`;
    if (seen.has(id)) {
      let n = out.sprites.length + 1;
      let next = `sprite_${n}`;
      while (seen.has(next)) { n++; next = `sprite_${n}`; }
      id = next;
    }
    seen.add(id);
    out.sprites.push({
      id,
      name: cleanText(src.name, 40) || `Sprite ${out.sprites.length + 1}`,
      frame,
      x: round3(src.x, 0),
      y: round3(src.y, 0),
    });
  }
  if (out.sprites.some((s) => s.id === raw.controlledId)) out.controlledId = String(raw.controlledId);
  else out.controlledId = out.sprites[0]?.id || '';
  return out;
}

export class BlankGame {
  constructor(options = {}) {
    this.mode = PROJECT_MODE_BLANK;
    this.hooks = options.hooks || {};
    this.audio = options.audio || null;
    this.data = createData();
    this.itemNumeric = new Map();
    this.itemIds = [];
    for (const id of Object.keys(this.data.items)) this._registerItemId(id);
    this.projectKey = options.projectKey || PROJECT_KEY;
    this.saveManager = new SaveManager(options.saveKey || 'probon.blank.save');
    this.inventory = {};
    // Colecciones mínimas para que las herramientas compartidas de Studio y
    // del editor funcionen sin cargar el mundo de la colonia.
    this.buildings = new Map();
    this.chunkResources = new Map();
    this.removedResources = new Set();
    this.occupancy = new Set();
    this.colonistIds = [];
    this.stockpile = { wood: 0, stone: 0, berry: 0, fiber: 0, mushroom: 0, copperOre: 0 };
    this.kills = {};
    this.playerId = 0;
    this.playerEnergy = 100;
    this.playerHunger = 100;
    this.playerExp = 0;
    this.playerLevel = 1;
    this.timeOfDay = 0.5;
    this.weather = { kind: 'clear', timer: 50 };
    this.day = 1;
    this.cameraZoom = 1.5;
    this.studioMode = false;
    this.testing = false;
    this.ready = false;
    this._hudDirty = false;
    this.engine = null;
    this.world = null;
    this.ecs = null;
    this.atlas = null;
    this.stream = null;
    this.scene = defaultBlankScene();
    this.onSceneChange = null;
    this._entities = new Map();
    this._entityBySprite = new Map();
    this._testPos = new Map();
    this._bgRgb = linearColor(this.scene.background);
  }

  _registerItemId(id) {
    if (this.itemNumeric.has(id)) return this.itemNumeric.get(id);
    const n = this.itemIds.length;
    this.itemNumeric.set(id, n);
    this.itemIds.push(id);
    return n;
  }

  setup(engine) {
    this.engine = engine;
    this.world = engine.world;
    this.ecs = engine.ecs;
    this.atlas = engine.atlas;
    this.stream = engine.stream;
    if (engine.renderer && typeof engine.renderer.setOccluderCheck === 'function') engine.renderer.setOccluderCheck(null);
    engine.addSystem('escena2d', (e, dt) => this._fixedStep(dt));
    const saved = this.saveManager.load();
    if (saved && saved.scene) {
      try { this.scene = normalizeBlankScene(saved.scene); } catch (err) { this.scene = defaultBlankScene(); }
    }
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    this.ready = true;
  }

  useProjectKeys(keys = {}) {
    if (keys.saveKey) this.saveManager = new SaveManager(String(keys.saveKey));
    if (keys.projectKey) this.projectKey = String(keys.projectKey);
  }

  _applyBackground() {
    this._bgRgb = linearColor(this.scene.background);
  }

  _resetCamera() {
    const s = this.scene.camera;
    if (this.engine && this.engine.camera) {
      const cam = this.engine.camera;
      cam.x = s.x;
      cam.y = s.y;
      cam.zoom = s.zoom;
      cam.shakeX = 0;
      cam.shakeY = 0;
    }
    this.cameraZoom = s.zoom;
  }

  controlledSprite() {
    const scene = this.scene;
    if (!scene || !Array.isArray(scene.sprites) || !scene.sprites.length) return null;
    return scene.sprites.find((s) => s.id === scene.controlledId) || scene.sprites[0] || null;
  }

  // Refleja los sprites de la escena en el ECS del motor: usa el atlas en vivo
  // (también al reimportar PNG) y muestra la posición de prueba mientras se juega.
  _syncEntities() {
    if (!this.ecs || !this.engine || !this.atlas) return;
    const ecs = this.ecs;
    const live = new Set();
    for (const rec of this.scene.sprites) {
      live.add(rec.id);
      let ent = this._entities.get(rec.id);
      if (ent && !ecs.alive[ent]) {
        this._entities.delete(rec.id);
        this._entityBySprite.delete(ent);
        ent = 0;
      }
      const pos = this.testing && this._testPos.has(rec.id) ? this._testPos.get(rec.id) : rec;
      const tx = Math.round(finite(pos.x, 0) * FP);
      const ty = Math.round(finite(pos.y, 0) * FP);
      if (!ent) {
        ent = this.engine.spawnSprite({
          x: finite(pos.x, 0), y: finite(pos.y, 0), frame: rec.frame,
          layer: 1, unlit: 1, shadow: 0, outline: 0,
        });
        if (!ent) continue;
        this._entities.set(rec.id, ent);
        this._entityBySprite.set(ent, rec.id);
        continue;
      }
      const t = ecs.component('transform');
      if (t.x[ent] !== tx || t.y[ent] !== ty) ecs.set(ent, 'transform', { x: tx, y: ty });
      const sp = ecs.component('sprite');
      const fid = this.atlas.frameId(rec.frame);
      if (sp.frame[ent] !== fid) ecs.set(ent, 'sprite', { frame: fid });
    }
    for (const [id, ent] of [...this._entities]) {
      if (live.has(id)) continue;
      if (ecs.alive[ent]) ecs.destroy(ent);
      this._entities.delete(id);
      this._entityBySprite.delete(ent);
    }
    const ctrl = this.controlledSprite();
    this.playerId = ctrl ? (this._entities.get(ctrl.id) || 0) : 0;
  }

  // Movimiento a 60 Hz fijos del sprite controlado: teclado, mando y táctil
  // pasan por Input.moveVector(), igual que en el resto del motor.
  _fixedStep(dt) {
    if (!this.testing || !this.engine || this.engine.paused) return;
    const ctrl = this.controlledSprite();
    if (!ctrl) return;
    const input = this.engine.input;
    if (!input || typeof input.moveVector !== 'function') return;
    const mv = input.moveVector();
    if (!mv || (!mv.x && !mv.y)) return;
    const cur = this._testPos.get(ctrl.id) || { x: ctrl.x, y: ctrl.y };
    let dx = mv.x, dy = mv.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    this._testPos.set(ctrl.id, {
      x: round3(cur.x + dx * BLANK_MOVE_SPEED * dt),
      y: round3(cur.y + dy * BLANK_MOVE_SPEED * dt),
    });
  }

  frame(engine, dt) {
    if (!this.ready) return;
    this._syncEntities();
    const cam = engine.camera;
    const sceneCam = this.scene.camera;
    if (this.testing) {
      const ctrl = this.controlledSprite();
      const pos = ctrl ? (this._testPos.get(ctrl.id) || ctrl) : null;
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        const k = Math.min(1, Math.max(0, dt * 9));
        cam.x += (pos.x - cam.x) * k;
        cam.y += (pos.y - cam.y) * k;
      }
      cam.zoom = sceneCam.zoom;
    } else {
      cam.x = sceneCam.x;
      cam.y = sceneCam.y;
      cam.zoom = sceneCam.zoom;
    }
    cam.shakeX = 0;
    cam.shakeY = 0;
    const env = { ambient: [1, 1, 1], sunColor: [0, 0, 0], sunDir: [0, 0], bloom: 0, clouds: 0 };
    engine.renderer.beginFrame({ camera: cam, environment: env, ecs: this.ecs, time: engine.simTime });
    if (typeof engine.renderer.drawBlankBackdrop === 'function') engine.renderer.drawBlankBackdrop(this._bgRgb);
    engine.renderer.drawECSSprites(this.ecs, dt);
    engine.renderer.endFrame();
  }

  // ---------- Escena editable ----------
  getScene() {
    return normalizeBlankScene(JSON.parse(JSON.stringify(this.scene)));
  }

  applyScene(raw, options = {}) {
    this.scene = normalizeBlankScene(raw);
    this.testing = false;
    this._testPos.clear();
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    this._notifyScene();
    return this.getScene();
  }

  _notifyScene() {
    if (typeof this.onSceneChange !== 'function') return;
    try { this.onSceneChange(); } catch (err) { /* una vista rota no cambia la escena */ }
  }

  _newSpriteId() {
    const used = new Set(this.scene.sprites.map((s) => s.id));
    let n = this.scene.sprites.length + 1;
    let id = `sprite_${n}`;
    while (used.has(id)) { n++; id = `sprite_${n}`; }
    return id;
  }

  _spawnOffset(index) {
    const spots = [[0, 0], [0.9, 0], [0, 0.9], [0.9, 0.9], [-0.9, 0], [0, -0.9], [-0.9, 0.9], [-0.9, -0.9]];
    const spot = spots[index % spots.length];
    const ring = Math.floor(index / spots.length) * 0.4 + 1;
    return [spot[0] * ring, spot[1] * ring];
  }

  addSceneSprite(frameName, options = {}) {
    const frame = cleanText(frameName, 120);
    if (!frame) return null;
    if (this.scene.sprites.length >= BLANK_SPRITE_LIMIT) return null;
    if (!this.atlas || !this.atlas.frames || !this.atlas.frames[frame]) return null;
    const off = this._spawnOffset(this.scene.sprites.length);
    const cam = this.scene.camera;
    const rec = {
      id: this._newSpriteId(),
      name: cleanText(options.name, 40) || `Sprite ${this.scene.sprites.length + 1}`,
      frame,
      x: round3(options.x ?? cam.x + off[0]),
      y: round3(options.y ?? cam.y + off[1]),
    };
    this.scene.sprites.push(rec);
    if (!this.scene.controlledId) this.scene.controlledId = rec.id;
    this._syncEntities();
    this._notifyScene();
    return { ...rec };
  }

  updateSceneSprite(id, patch = {}) {
    const rec = this.scene.sprites.find((s) => s.id === id);
    if (!rec) return null;
    if (patch.name !== undefined) {
      const name = cleanText(patch.name, 40);
      if (name) rec.name = name;
    }
    if (patch.frame !== undefined) {
      const frame = cleanText(patch.frame, 120);
      if (!frame || !this.atlas || !this.atlas.frames || !this.atlas.frames[frame]) return null;
      rec.frame = frame;
    }
    if (patch.x !== undefined && Number.isFinite(Number(patch.x))) rec.x = round3(patch.x, rec.x);
    if (patch.y !== undefined && Number.isFinite(Number(patch.y))) rec.y = round3(patch.y, rec.y);
    this._syncEntities();
    this._notifyScene();
    return { ...rec };
  }

  setControlledSprite(id) {
    if (!this.scene.sprites.some((s) => s.id === id)) return false;
    this.scene.controlledId = id;
    this._syncEntities();
    this._notifyScene();
    return true;
  }

  removeSceneSprite(id) {
    const idx = this.scene.sprites.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    this.scene.sprites.splice(idx, 1);
    if (this.scene.controlledId === id) this.scene.controlledId = this.scene.sprites[0]?.id || '';
    this._testPos.delete(id);
    this._syncEntities();
    this._notifyScene();
    return true;
  }

  // ---------- Probar y volver a editar ----------
  startTest() {
    if (!this.scene.sprites.length || !this.controlledSprite()) return false;
    this.testing = true;
    this._testPos.clear();
    for (const rec of this.scene.sprites) this._testPos.set(rec.id, { x: rec.x, y: rec.y });
    this._resetCamera();
    this._syncEntities();
    return true;
  }

  stopTest() {
    if (!this.testing) return false;
    this.testing = false;
    this._testPos.clear();
    this._syncEntities();
    this._resetCamera();
    return true;
  }

  testPosition(id) {
    const pos = this._testPos.get(id);
    return pos ? { x: pos.x, y: pos.y } : null;
  }

  // ---------- Guardado y API compatible con las herramientas ----------
  serialize() {
    return { mode: PROJECT_MODE_BLANK, scene: this.getScene() };
  }

  save() {
    return this.saveManager.save(this.serialize());
  }

  getHudState() {
    const ctrl = this.controlledSprite();
    const cpos = ctrl ? (this.testing && this._testPos.has(ctrl.id) ? this._testPos.get(ctrl.id) : ctrl) : null;
    return {
      blank: true,
      fps: this.engine?.fps || 60,
      entities: this.ecs?.aliveCount || 0,
      chunks: 0,
      timeText: 'Escena 2D',
      weatherText: 'Sin clima',
      weatherKind: 'clear',
      dayness: 1,
      health: 100,
      maxHealth: 100,
      energy: 100,
      hunger: 100,
      hotbar: [],
      selectedSlot: 0,
      selectedName: '',
      selectedHint: '',
      quests: [],
      colonists: [],
      seed: this.world?.seed ?? 1337,
      playerTile: cpos ? { tx: Math.floor(finite(cpos.x, 0)), ty: Math.floor(finite(cpos.y, 0)) } : { tx: 0, ty: 0 },
      spectating: false,
      spectateCount: 0,
    };
  }

  getCraftState() { return { recipes: [] }; }
  craftRecipe() { return false; }
  getSelectedItemDef() { return null; }
  selectHotbarSlot() {}
  cycleHotbar() {}
  chooseDialogue() {}
  closeDialogue() {}
  updateQuests() {}
  _ensureHotbar() {}
  setWeather(kind) { this.weather = { kind: String(kind || 'clear'), timer: 50 }; }
  setTimeOfDay(t) { const n = Number(t); if (Number.isFinite(n)) this.timeOfDay = Math.max(0, Math.min(1, n)); }
  addItem(id, n = 1) {
    if (!id) return 0;
    const amount = Math.max(1, Math.trunc(Number(n) || 1));
    this.inventory[id] = (this.inventory[id] || 0) + amount;
    return amount;
  }
  countItem(id) { return this.inventory[id] || 0; }
  addPlayerExp(n) {
    this.playerExp = Math.max(0, this.playerExp + Math.trunc(Number(n) || 0));
    this.playerLevel = 1 + Math.floor(this.playerExp / 100);
    return this.playerExp;
  }
  getTelemetry() {
    return {
      playSeconds: 0,
      counters: { harvested: 0, crafted: 0, placed: 0, kills: 0, deaths: 0, chunksLoaded: 0 },
    };
  }

  _entityTile(id) {
    const sid = this._entityBySprite.get(id);
    if (sid) {
      const rec = this.scene.sprites.find((s) => s.id === sid);
      if (rec) {
        const pos = this.testing && this._testPos.has(sid) ? this._testPos.get(sid) : rec;
        return { tx: Math.floor(finite(pos.x, 0)), ty: Math.floor(finite(pos.y, 0)) };
      }
    }
    const cam = this.engine?.camera || this.scene.camera;
    return { tx: Math.floor(cam.x), ty: Math.floor(cam.y) };
  }

  _canPlaceAt() { return false; }
  _findFreeTileNear() { return null; }
  _createColonist() { return 0; }
  _spawnEnemyNearPlayer() { return 0; }
  _removeBuilding() { return false; }
  _removeResourceEntity() { return null; }
}
