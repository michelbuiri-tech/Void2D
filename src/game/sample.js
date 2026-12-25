// Juego de ejemplo de Probon: colonia top-down, recolección, crafteo, colonos,
// clima, misiones, guardado y combate. Usa únicamente la API del motor.
import { FP, clamp, floorDiv, fdist2, fdist } from '../core/fixed.js';
import { baseTileAt, isSolidTile, resourceKindAt, spawnTile, Tile } from '../core/worldgen.js';
import { ACTOR_RADIUS, collideCircleWorld, lineOfSight, speedForDirection } from '../core/physics.js';
import { findSmoothedPath } from '../core/pathfinding.js';
import { SaveManager } from '../core/save.js';
import { QuestManager } from '../core/quests.js';
import { Rng, windAt, hash2 } from '../core/rng.js';
import { MapPhysicsRuntime } from '../core/map-runtime.js';
import { LiquidSystem, LIQUID_STATES } from '../core/liquids.js';
import { normalizeParticlePresets, particlePresetBurstOptions } from '../core/particle-presets.js';
import { PROJECT_KEY, PROJECT_FORMAT } from '../studio/project-store.js';
import { normalizeRoomWorld } from '../net/room-world.js';
import {
  PROJECT_ACTIONS, defaultProjectActions, normalizeActionBindings,
} from '../core/actions.js';
import {
  BUILDING_INDEX, BUILDING_ORDER, DEFAULT_QUESTS, RESOURCE_INFO,
  RESOURCE_KINDS, STARTING_HOTBAR, STARTING_INVENTORY, WEATHER_NAMES, createData,
} from './data.js';

const DIR_NAMES = ['down', 'left', 'right', 'up'];
const ACTOR_KIND = { player: 0, colonist: 1, enemy: 2, elder: 3 };
const ACTOR_STATE = { idle: 0, walk: 1, attack: 2, hurt: 3, sleep: 4, dead: 5 };
// Modo espectador: medio segundo de deslizamiento de la cámara al cambiar de
// objetivo y zoom para alejar o acercar la vista (vuelve al normal al morir).
export const SPECTATE_BLEND_S = 0.5;
export const SPECTATE_ZOOM_MIN = 0.8;
export const SPECTATE_ZOOM_MAX = 2.6;
export const SPECTATE_ZOOM_STEP = 1.18;
const COLONIST_ROLES = ['Recolector', 'Leñador', 'Minero', 'Descanso'];
const ROLE_NAMES = COLONIST_ROLES;
const PRIORITY_NAMES = ['Baja', 'Normal', 'Alta'];
const JOB_NAMES = ['Inactivo', 'Yendo al recurso', 'Recolectando', 'Llevando al almacén', 'Descansando', 'Buscando comida'];
const RES_COLORS = {
  tree: [0.4, 0.68, 0.35, 0.9], pine: [0.28, 0.55, 0.42, 0.9],
  rock: [0.55, 0.6, 0.62, 0.9], ore: [0.85, 0.55, 0.32, 0.95],
  bush: [0.75, 0.3, 0.36, 0.95], fiber: [0.58, 0.72, 0.42, 0.85],
  flower: [0.95, 0.83, 0.4, 0.9], mushroom: [0.9, 0.75, 0.68, 0.9],
};
const BUILDING_COLORS = {
  workbench: 0xffc67d, campfire: 0xff9a4d, wall: 0xd0b18d,
  door: 0xd9a66f, bed: 0xa8a0ff, storage: 0xd6b06a, torch: 0xffd27d,
};

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// Empieza el deslizamiento de la cámara del espectador desde donde está. Se
// usa como función para que también valga con objetos de prueba sin el método.
function beginSpectateBlend(game) {
  const cam = game.engine?.camera;
  const ok = !!cam && Number.isFinite(cam.x) && Number.isFinite(cam.y);
  game.spectateFrom = ok ? { x: cam.x, y: cam.y } : null;
  game.spectateBlend = SPECTATE_BLEND_S;
}

export class SampleGame {
  constructor(options = {}) {
    this.hooks = options.hooks || {};
    this.audio = options.audio || null;
    this.data = createData();
    this.itemNumeric = new Map();
    this.itemIds = [];
    for (const id of Object.keys(this.data.items)) this._registerItemId(id);
    this.questManager = new QuestManager();
    for (const q of DEFAULT_QUESTS) if (!q.mod) this.questManager.add({ ...q });
    this.projectKey = options.projectKey || PROJECT_KEY;
    this.actionBindings = defaultProjectActions();
    this.saveManager = new SaveManager(options.saveKey || 'probon.probony.save');
    this.inventory = {};
    this.hotbarItems = STARTING_HOTBAR.filter((id) => this.data.items[id]);
    this.selectedSlot = 0;
    this.hotbarOffset = 0;
    this.stockpile = { wood: 0, stone: 0, berry: 0, fiber: 0, mushroom: 0, copperOre: 0 };
    this.day = 1;
    this.timeOfDay = 0.32;
    this.dayLength = 200;
    this.weather = { kind: 'clear', timer: 50 };
    this.lightningTimer = 3;
    this.lightning = 0;
    this.playerHunger = 88;
    this.playerEnergy = 92;
    this.playerExp = 0;
    this.playerLevel = 1;
    this.kills = {};
    this.telemetry = { sessionStart: nowMs(), playSeconds: 0, counters: { harvested: 0, crafted: 0, placed: 0, kills: 0, deaths: 0, chunksLoaded: 0, daysSurvived: 0 } };
    this.hadSave = false;
    this.removedResources = new Set();
    this.occupancy = new Set();
    this.claimedResources = new Map();
    this.chunkResources = new Map();
    this.buildings = new Map();
    this.buildingCounts = new Map();
    this.colonistPaths = new Map();
    this.colonistNames = new Map();
    this.colonistIds = [];
    this.playerId = 0;
    this.elderId = 0;
    this.homeEntityId = 0;
    this.ghostId = 0;
    this.buildMode = false;
    this.studioMode = false;
    this.dialogue = null;
    this.flashEntities = new Set();
    this.fireFxTimer = 0;
    this.ambientFxTimer = 0;
    this.streamCooldown = 0;
    this.enemySpawnTimer = 4;
    this.autosaveTimer = 40;
    this.regenTimer = 0;
    this.hudTimer = 0;
    this.shake = 0;
    this.cameraZoom = 1.55;
    this.mapPhysics = new MapPhysicsRuntime({ game: this, onEvent: (ev) => this._onMapEvent(ev) });
    this.liquidSystem = new LiquidSystem(options.liquids || null);
    this.liquidStates = new Map();
    this.particlePresets = normalizeParticlePresets(options.particlePresets || null);
    this.sensorCounts = new Map();
    this.engine = null;
    this.world = null;
    this.ecs = null;
    this.atlas = null;
    this.stream = null;
    this.ready = false;
    this.rng = new Rng((options.seed ?? 1337) ^ 0x51a3);
    this.spawn = { tx: 0, ty: 0 };
    // Modo espectador: al morir queda fuera del mundo (sin movimiento) hasta
    // reaparecer, con la cámara siguiendo a un jugador vivo de la sala.
    this.spectating = false;
    this.spectateTargets = [];
    this.spectateIndex = -1;
    this.spectateTargetId = 0;
    // Cámara del espectador: deslizamiento al cambiar de objetivo y zoom
    // propio (dentro de límites) que se restaura al reaparecer.
    this.spectateZoom = this.cameraZoom;
    this.spectateBlend = 0;
    this.spectateFrom = null;
    // Mientras se aplica el mundo de la sala no se reenvían los cambios.
    this._applyingRoomWorld = false;
    this.colonistSerial = 0;
    this._hudDirty = true;
    this._tickEvents = [];
    this.questManager.onComplete = (q) => this._onQuestComplete(q);
    this.questManager.onChange = () => { this._hudDirty = true; };
  }

  // ---------- datos e inventario ----------
  _registerItemId(id) {
    if (this.itemNumeric.has(id)) return this.itemNumeric.get(id);
    const n = this.itemIds.length;
    this.itemNumeric.set(id, n);
    this.itemIds.push(id);
    return n;
  }

  itemNum(id) {
    return this.itemNumeric.has(id) ? this.itemNumeric.get(id) : -1;
  }

  itemId(num) {
    return this.itemIds[num] || null;
  }

  getItemFrame(id) {
    return this.data.items[id]?.frame || 'item_wood';
  }

  defineModItem(id, name, color, kind = 'resource', value = 0, hotbar = 1) {
    if (!id) return false;
    const existing = this.data.items[id];
    if (existing && !existing.mod) return false;
    const def = existing || {};
    def.name = name || id;
    def.frame = `item_${id}`;
    def.desc = 'Contenido añadido por un mod.';
    def.stack = kind === 'food' ? 20 : (def.stack || 999);
    def.hotbar = !!hotbar;
    def.mod = true;
    if (kind === 'food') def.food = value || 10;
    if (kind === 'weapon') def.damage = value || 4;
    if (kind === 'tool') { def.tool = value || 'axe'; def.damage = 3; }
    if (kind === 'building') { def.buildable = true; def.building = id; }
    this.data.items[id] = def;
    this._registerItemId(id);
    return true;
  }

  defineModRecipe(outputId, count, station, ...pairs) {
    if (!this.data.items[outputId]) return null;
    const inputs = {};
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const item = String(pairs[i]);
      const amount = Math.floor(Number(pairs[i + 1]));
      if (amount > 0) inputs[item] = (inputs[item] || 0) + amount;
    }
    if (!Object.keys(inputs).length) return null;
    const stationName = station || 'hand';
    const signature = JSON.stringify(Object.entries(inputs).sort());
    for (const [rid, r] of Object.entries(this.data.recipes)) {
      if (!r.mod || r.output !== outputId || (r.station || 'hand') !== stationName) continue;
      if (JSON.stringify(Object.entries(r.inputs).sort()) === signature) {
        r.count = Math.max(1, Math.floor(Number(count)) || 1);
        return rid;
      }
    }
    const id = `mod_${outputId}_${Object.keys(this.data.recipes).length}`;
    this.data.recipes[id] = {
      id, output: outputId, count: Math.max(1, Math.floor(Number(count)) || 1),
      inputs, station: stationName, mod: true,
    };
    return id;
  }

  defineModQuest(id, title, desc, objectiveItem, objectiveCount, rewardItem, rewardCount) {
    if (!id || this.questManager.has(id)) return false;
    const objectives = [];
    if (objectiveItem) objectives.push({ type: 'item', id: objectiveItem, count: Math.max(1, objectiveCount | 0) });
    const rewards = [];
    if (rewardItem) rewards.push({ item: rewardItem, count: Math.max(1, rewardCount | 0) });
    return this.questManager.add({
      id, title: title || id, description: desc || '', objectives, rewards, mod: true,
    });
  }

  addItem(id, count = 1) {
    const def = this.data.items[id];
    if (!def || count <= 0) return 0;
    const before = this.inventory[id] || 0;
    const stack = def.stack || 999;
    const next = Math.min(stack, before + count);
    this.inventory[id] = next;
    if (next > 0 && def.hotbar && !this.hotbarItems.includes(id)) this.hotbarItems.push(id);
    if (next > before && this.ready) this._hudDirty = true;
    return next - before;
  }

  removeItem(id, count = 1) {
    const have = this.inventory[id] || 0;
    if (have < count) return false;
    const next = have - count;
    if (next > 0) this.inventory[id] = next;
    else delete this.inventory[id];
    this._hudDirty = true;
    return true;
  }

  countItem(id) {
    return this.inventory[id] || 0;
  }

  countBuilding(kind) {
    return this.buildingCounts.get(kind) || 0;
  }

  countKill(kind) {
    return this.kills[kind] || 0;
  }

  countSensor(name) {
    return this.sensorCounts.get(String(name)) || 0;
  }

  updateQuests() {
    if (!this.ready) return [];
    return this.questManager.evaluate({
      itemCount: (id) => this.countItem(id),
      buildingCount: (id) => this.countBuilding(id),
      killCount: (id) => this.countKill(id),
      sensorCount: (id) => this.countSensor(id),
    });
  }

  _onQuestComplete(q) {
    let rewards = [];
    for (const r of q.rewards || []) {
      if (!r.item) continue;
      const def = this.data.items[r.item];
      if (!def) continue;
      const added = this.addItem(r.item, r.count || 1);
      if (added > 0) rewards.push(`${def.name} ×${added}`);
    }
    this._sfx('quest');
    const msg = rewards.length ? `Misión completada: ${q.title}. Recompensa: ${rewards.join(', ')}.` : `Misión completada: ${q.title}.`;
    this._subtitle(msg, 5);
    this._toast(msg);
    this.telemetry.counters.quests = (this.telemetry.counters.quests || 0) + 1;
    this._hudDirty = true;
  }

  // ---------- selección / hotbar ----------
  _ensureHotbar() {
    this.hotbarItems = this.hotbarItems.filter((id) => this.data.items[id]);
    for (const id of Object.keys(this.data.items)) {
      const def = this.data.items[id];
      if (def.hotbar && this.countItem(id) > 0 && !this.hotbarItems.includes(id)) this.hotbarItems.push(id);
    }
    if (!this.hotbarItems.length) this.hotbarItems.push('axe', 'pickaxe', 'sword');
  }

  getSelectedItem() {
    const id = this.getHotbarSlots()[this.selectedSlot];
    return id && (this.inventory[id] || 0) > 0 ? id : null;
  }

  getSelectedItemDef() {
    const id = this.getSelectedItem();
    return id ? this.data.items[id] : null;
  }

  getHotbarSlots() {
    const items = this.hotbarItems;
    const count = Math.min(9, Math.max(0, items.length - this.hotbarOffset));
    const out = [];
    for (let i = 0; i < 9; i++) {
      const idx = this.hotbarOffset + i;
      const id = idx < items.length ? items[idx] : null;
      out.push(id ? { itemId: id, count: this.inventory[id] || 0, slot: i, frame: this.getItemFrame(id) } : null);
    }
    return out;
  }

  selectHotbarSlot(slot) {
    this.selectedSlot = clamp(slot | 0, 0, 8);
    const def = this.getSelectedItemDef();
    if (this.buildMode && (!def || !def.buildable)) this._setBuildMode(false);
  }

  cycleHotbar(delta) {
    if (!this.hotbarItems.length) return;
    let idx = this.hotbarOffset + this.selectedSlot + Math.sign(delta || 0);
    idx = ((idx % this.hotbarItems.length) + this.hotbarItems.length) % this.hotbarItems.length;
    this.hotbarOffset = Math.max(0, Math.min(idx, Math.max(0, this.hotbarItems.length - 9)));
    this.selectedSlot = idx - this.hotbarOffset;
    const def = this.getSelectedItemDef();
    if (this.buildMode && (!def || !def.buildable)) this._setBuildMode(false);
  }

  setSelectedItem(id) {
    this._ensureHotbar();
    const idx = this.hotbarItems.indexOf(id);
    if (idx < 0) return false;
    this.hotbarOffset = Math.max(0, Math.min(idx, Math.max(0, this.hotbarItems.length - 9)));
    this.selectedSlot = idx - this.hotbarOffset;
    return true;
  }

  // ---------- ciclo de vida ----------
  setup(engine) {
    this.engine = engine;
    this.world = engine.world;
    this.ecs = engine.ecs;
    this.atlas = engine.atlas;
    this.stream = engine.stream;
    engine.input?.setActionBindings?.(this.actionBindings);
    engine.renderer.setOccluderCheck((tx, ty) => this.world.tileForPhysics(tx, ty) === 10);
    this._defineComponents();
    // El proyecto (.probon) decide qué colliders y joints están activos en la
    // partida en marcha; solo se aplican las definiciones habilitadas.
    this.mapPhysics.setGame(this);
    this.mapPhysics.setDefinitions(this._projectMapPhysics());
    const ecs = this.ecs;
    this.sensorCounts = new Map();
    this.questManager.setContext({
      itemCount: (id) => this.countItem(id),
      buildingCount: (id) => this.countBuilding(id),
      killCount: (id) => this.countKill(id),
      sensorCount: (id) => this.countSensor(id),
    });

    for (const id of Object.keys(this.data.items)) this._registerItemId(id);

    const save = this.saveManager.load();
    this.hadSave = !!save;
    if (save) {
      if (Number.isFinite(save.seed)) {
        engine.seed = save.seed | 0;
        this.world.seed = save.seed | 0;
      }
      this.world.load(save.world);
      if (Array.isArray(save.particlePresets)) this.particlePresets = normalizeParticlePresets(save.particlePresets);
      if (Array.isArray(save.removedResources)) {
        for (const k of save.removedResources) this.removedResources.add(String(k));
      }
      if (Number.isFinite(save.timeOfDay)) this.timeOfDay = save.timeOfDay;
      if (Number.isFinite(save.day)) this.day = save.day;
      if (save.telemetry && typeof save.telemetry === 'object') {
        const tel = save.telemetry;
        const counters = tel.counters && typeof tel.counters === 'object' ? tel.counters : tel;
        for (const key of ['harvested', 'crafted', 'placed', 'kills', 'deaths', 'chunksLoaded', 'daysSurvived']) {
          if (Number.isFinite(Number(counters[key]))) {
            this.telemetry.counters[key] = Math.max(0, Math.trunc(Number(counters[key])));
          }
        }
        if (!Number.isFinite(Number(counters.daysSurvived))) {
          this.telemetry.counters.daysSurvived = Math.max(0, Math.trunc(Number(this.day) || 1) - 1);
        }
        if (Number.isFinite(Number(tel.playSeconds))) this.telemetry.playSeconds = Math.max(0, Number(tel.playSeconds));
      } else {
        this.telemetry.counters.daysSurvived = Math.max(0, Math.trunc(Number(this.day) || 1) - 1);
      }
      if (save.weather && WEATHER_NAMES[save.weather.kind]) {
        this.weather = { kind: save.weather.kind, timer: Number(save.weather.timer) || 45 };
      }
      if (save.inventory && typeof save.inventory === 'object') {
        this.inventory = {};
        for (const [id, n] of Object.entries(save.inventory)) {
          if (this.data.items[id] && Number(n) > 0) this.inventory[id] = Math.min(this.data.items[id].stack || 999, Number(n) | 0);
        }
      }
      if (Array.isArray(save.hotbarItems)) {
        this.hotbarItems = save.hotbarItems.filter((id) => this.data.items[id]);
      }
      if (save.stockpile && typeof save.stockpile === 'object') {
        for (const k of Object.keys(this.stockpile)) {
          this.stockpile[k] = Math.max(0, Number(save.stockpile[k]) || 0);
        }
      }
      this.playerHunger = clamp(Number(save.playerHunger ?? 88), 0, 100);
      this.playerEnergy = clamp(Number(save.playerEnergy ?? 92), 0, 100);
      this.playerExp = Math.max(0, Math.trunc(Number(save.player?.exp ?? save.playerExp ?? 0)) || 0);
      this._syncPlayerLevel();
      this.kills = save.kills && typeof save.kills === 'object' ? { ...save.kills } : {};
      if (save.spawn) this.spawn = { tx: save.spawn.tx | 0, ty: save.spawn.ty | 0 };
      this.questManager.restore(save.quests);
      this._restorePlayer = save.player || null;
      this._restoreColonists = Array.isArray(save.colonists) ? save.colonists : null;
    }

    this.rng = new Rng((engine.seed ^ 0x51a3) | 0);
    this.enemySpawnTimer = 4;
    this.timeout = 0;
    this._ensureHotbar();

    if (!save) {
      for (const [id, count] of Object.entries(STARTING_INVENTORY)) this.addItem(id, count);
      this._ensureHotbar();
    } else if (!this.hotbarItems.length) {
      this._ensureHotbar();
    }

    let playerFixed;
    if (this._restorePlayer && Number.isFinite(this._restorePlayer.x) && Number.isFinite(this._restorePlayer.y)) {
      playerFixed = { x: this._restorePlayer.x | 0, y: this._restorePlayer.y | 0 };
    } else {
      const st = save?.spawn ? { x: save.spawn.tx | 0, y: save.spawn.ty | 0 } : spawnTile(this.world.seed);
      this.spawn = { tx: st.x, ty: st.y };
      playerFixed = { x: Math.round((st.x + 0.5) * FP), y: Math.round((st.y + 0.5) * FP) };
    }
    this.playerId = this._createHumanoid(ACTOR_KIND.player, playerFixed.x, playerFixed.y, 0);
    const ptx = floorDiv(playerFixed.x, FP), pty = floorDiv(playerFixed.y, FP);
    this.removedResources.add(`${ptx},${pty}`);

    // Edificios guardados o almacén inicial.
    const savedBuildings = Array.isArray(save?.buildings) ? save.buildings : [];
    let storageFound = false;
    for (const rec of savedBuildings) {
      if (!rec || !this.data.buildings[rec.kind]) continue;
      const ent = this._createBuilding(rec.kind, rec.tx | 0, rec.ty | 0, rec.opened | 0, false);
      if (ent && rec.kind === 'storage') {
        if (!this.homeEntityId) this.homeEntityId = ent;
        storageFound = true;
      }
    }
    if (!storageFound) {
      const home = this._findFreeTileNear(this.spawn.tx, this.spawn.ty, 2, 8);
      if (home) {
        const ent = this._createBuilding('storage', home.tx, home.ty, 0, false);
        this.homeEntityId = ent;
      }
    }

    // Anciano (NPC de diálogo), siempre cerca del origen.
    const elderSpot = this._findFreeTileNear(this.spawn.tx, this.spawn.ty, 2, 6);
    if (elderSpot) {
      this.elderId = this._createHumanoid(ACTOR_KIND.elder, Math.round((elderSpot.tx + 0.5) * FP), Math.round((elderSpot.ty + 0.5) * FP), 0);
      this.occupancy.add(`${elderSpot.tx},${elderSpot.ty}`);
      this.removedResources.add(`${elderSpot.tx},${elderSpot.ty}`);
    }

    // Colonos.
    if (this._restoreColonists) {
      for (const c of this._restoreColonists) {
        if (!c) continue;
        const id = this._createColonist(c.x | 0, c.y | 0, c.name || null);
        if (!id) continue;
        const col = ecs.component('colonist');
        col.role[id] = clamp(c.role | 0, 0, ROLE_NAMES.length - 1);
        col.priority[id] = clamp(c.priority | 0, 0, 2);
        col.hunger[id] = clamp(c.hunger ?? 85, 0, 100);
        col.energy[id] = clamp(c.energy ?? 90, 0, 100);
        const name = c.name || `Colono ${this.colonistIds.length + 1}`;
        this.colonistNames.set(id, name);
        this.removedResources.add(`${floorDiv(c.x | 0, FP)},${floorDiv(c.y | 0, FP)}`);
      }
    } else {
      this._spawnInitialColonists();
    }

    if (save && save.health) {
      const hp = this.ecs.component('health');
      const max = hp.maxHp[this.playerId];
      hp.hp[this.playerId] = clamp(save.health | 0, 1, max);
    }

    this._createGhost();
    engine.onChunkLoaded((chunk) => this._onChunkLoaded(chunk));
    engine.onChunkUnloaded((chunk) => this._onChunkUnloaded(chunk));
    const focusTx = floorDiv(this.ecs.component('transform').x[this.playerId], FP);
    const focusTy = floorDiv(this.ecs.component('transform').y[this.playerId], FP);
    this.stream.primeSync(focusTx, focusTy, 2);
    this.stream.enableWorkers();
    this.streamCooldown = 0.2;

    engine.camera.x = playerFixed.x / FP;
    engine.camera.y = playerFixed.y / FP;
    engine.camera.zoom = this.cameraZoom;
    this._hudDirty = true;
    this.ready = true;
    this._ensureHotbar();
    this._updateSelectedBuildHint();
    this.updateQuests();

    // Sistemas en orden de simulación. El motor los ejecuta a 60 Hz fijos.
    // El primero guarda las posiciones previas para interpolar el dibujo.
    engine.addSystem('interpolación', () => this._snapshotTransforms());
    engine.addSystem('líquidos', (e, dt) => this._systemLiquids(e, dt));
    engine.addSystem('física del mapa', (e, dt) => this._systemMapPhysics(e, dt));
    engine.addSystem('jugador', (e, dt) => this._systemPlayer(e, dt));
    engine.addSystem('colonos', (e, dt) => this._systemColonists(e, dt));
    engine.addSystem('enemigos', (e, dt) => this._systemEnemies(e, dt));
    engine.addSystem('mundo y clima', (e, dt) => this._systemWorld(e, dt));
    engine.addSystem('efectos', (e, dt) => this._systemEffects(e, dt));
    engine.addSystem('streaming', (e, dt) => this._systemStreaming(e, dt));

    for (const def of Object.values(this.data.buildings)) {
      if (def.light) this._registerAnimatedLightKind(def);
    }
    this._registerAnimatedLightKind = this._registerAnimatedLightKind.bind(this);
  }

  _defineComponents() {
    const ecs = this.ecs;
    ecs.defineComponent('actor', {
      kind: ['u8', 0],
      state: ['u8', 0],
      dir: ['u8', 0],
      stateTimer: ['u16', 0],
      cooldown: ['u16', 0],
    });
    ecs.defineComponent('health', { hp: ['i32', 100], maxHp: ['i32', 100] });
    ecs.defineComponent('resource', {
      kind: ['u8', 0], hp: ['i32', 1], maxHp: ['i32', 1],
      amount: ['u8', 1], tx: ['i32', 0], ty: ['i32', 0],
    });
    ecs.defineComponent('colonist', {
      role: ['u8', 0], priority: ['u8', 1], hunger: ['i16', 85], energy: ['i16', 90],
      job: ['u8', 0], target: ['i32', 0], carryItem: ['u16', 0], carryCount: ['i16', 0],
      jobTimer: ['i16', 0], destX: ['i32', 0], destY: ['i32', 0],
    });
    ecs.defineComponent('enemy', { kind: ['u8', 0], cooldown: ['i16', 0] });
    ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
    ecs.defineComponent('dying', { ttl: ['i16', 0], maxTtl: ['i16', 0] });
  }

  _registerAnimatedLightKind(def) {
    // marcador para que el módulo de presentación sepa qué frames animar;
    // la lista real se obtiene de this.buildings.
    void def;
  }

  _spawnInitialColonists() {
    const homeTx = this.homeEntityId ? this._entityTile(this.homeEntityId).tx : this.spawn.tx;
    const homeTy = this.homeEntityId ? this._entityTile(this.homeEntityId).ty : this.spawn.ty;
    const names = ['Mika', 'Tomas'];
    for (let i = 0; i < 2; i++) {
      const spot = this._findFreeTileNear(homeTx, homeTy, 1, 5);
      if (!spot) continue;
      const id = this._createColonist(Math.round((spot.tx + 0.5) * FP), Math.round((spot.ty + 0.5) * FP), names[i]);
      if (id) this.removedResources.add(`${spot.tx},${spot.ty}`);
    }
  }

  _createHumanoid(kind, x, y, dir = 0) {
    const who = kind === ACTOR_KIND.player ? 'player' : kind === ACTOR_KIND.colonist ? 'colonist' : kind === ACTOR_KIND.elder ? 'elder' : 'colonist';
    const frame = `${who}_${DIR_NAMES[dir] || 'down'}0`;
    const components = {
      actor: { kind, dir, state: 0, stateTimer: 0, cooldown: 0 },
      health: { hp: kind === ACTOR_KIND.colonist ? 60 : 100, maxHp: kind === ACTOR_KIND.colonist ? 60 : 100 },
      collider: { type: 0, r: kind === ACTOR_KIND.player ? ACTOR_RADIUS : Math.round(FP * 0.28), solid: 0 },
    };
    const id = this.engine.spawnSprite({
      fixed: true, x, y, frame, layer: 1, shadow: 55, outline: kind === ACTOR_KIND.player ? 1 : 0,
      components,
    });
    return id;
  }

  _createColonist(x, y, name = null) {
    const id = this._createHumanoid(ACTOR_KIND.colonist, x, y, 0);
    if (!id) return 0;
    const col = this.ecs.component('colonist');
    col.role[id] = 0;
    col.priority[id] = 1;
    col.hunger[id] = 82;
    col.energy[id] = 90;
    this.colonistIds.push(id);
    this.colonistSerial++;
    const finalName = name || `Colono ${this.colonistSerial}`;
    this.colonistNames.set(id, finalName);
    this._hudDirty = true;
    return id;
  }

  _entityTile(id) {
    const t = this.ecs.component('transform');
    return { tx: floorDiv(t.x[id], FP), ty: floorDiv(t.y[id], FP) };
  }

  _createGhost() {
    this.ghostId = this.engine.spawnSprite({
      x: 0, y: 0, frame: 'blueprint', layer: 1, alpha: 0, unlit: 1, outline: 0, shadow: 0,
    });
  }

  _createBuilding(kind, tx, ty, opened = 0, count = true) {
    const def = this.data.buildings[kind];
    if (!def) return 0;
    const idx = BUILDING_INDEX[kind];
    if (idx === undefined) return 0;
    const key = `${tx},${ty}`;
    if (this.occupancy.has(key)) return 0;
    let frameName = def.frame;
    if (kind === 'campfire') frameName = `campfire${this.engine.simTime ? 0 : 0}`;
    if (kind === 'door') frameName = opened ? 'door1' : 'door0';
    const components = {
      building: { kind: idx, opened: opened ? 1 : 0 },
      collider: {
        type: def.collider.type,
        w: Math.round((def.collider.w || 0) * FP),
        h: Math.round((def.collider.h || 0) * FP),
        r: Math.round((def.collider.r || 0) * FP),
        solid: def.collider.solid ? 1 : 0,
      },
    };
    let light = null;
    if (def.light) {
      light = {
        color: def.light.color, intensity: def.light.intensity,
        radius: Math.round(def.light.radius * FP), flicker: def.light.flicker || 0,
      };
      components.light = light;
    }
    const id = this.engine.spawnSprite({
      x: tx + 0.5, y: ty + 0.5, frame: frameName, layer: def.layer ?? 1,
      shadow: def.shadow ?? 0, sway: def.sway ?? 0, glow: kind === 'campfire' || kind === 'torch' ? 90 : 0,
      components,
    });
    if (!id) return 0;
    const rec = { entityId: id, kind, tx, ty, opened: opened ? 1 : 0 };
    this.buildings.set(id, rec);
    this.occupancy.add(key);
    this.buildingCounts.set(kind, (this.buildingCounts.get(kind) || 0) + 1);
    if (kind === 'storage') {
      if (!this.homeEntityId) this.homeEntityId = id;
    }
    if (count) this._hudDirty = true;
    this._worldChanged();
    return id;
  }

  _removeBuilding(id) {
    const rec = this.buildings.get(id);
    if (!rec) return;
    this.occupancy.delete(`${rec.tx},${rec.ty}`);
    this.buildingCounts.set(rec.kind, Math.max(0, (this.buildingCounts.get(rec.kind) || 1) - 1));
    this.buildings.delete(id);
    if (this.homeEntityId === id) this.homeEntityId = 0;
    this.ecs.destroy(id);
    this._hudDirty = true;
    this._worldChanged();
  }

  _findFreeTileNear(tx, ty, rMin = 1, rMax = 8) {
    for (let r = rMin; r <= rMax; r++) {
      const best = [];
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const nx = tx + dx, ny = ty + dy;
          const key = `${nx},${ny}`;
          if (this.occupancy.has(key)) continue;
          const tile = this.world.tileForPhysics(nx, ny);
          if (isSolidTile(tile)) continue;
          if (resourceKindAt(this.world.seed, nx, ny) && !this.removedResources.has(key)) continue;
          best.push({ tx: nx, ty: ny, d: dx * dx + dy * dy });
        }
      }
      if (best.length) {
        best.sort((a, b) => a.d - b.d);
        return { tx: best[0].tx, ty: best[0].ty };
      }
    }
    return null;
  }

  _adjacentFreeTile(tx, ty, preferX = tx, preferY = ty) {
    let best = null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx, ny = ty + dy;
        const key = `${nx},${ny}`;
        if (this.occupancy.has(key)) continue;
        if (isSolidTile(this.world.tileForPhysics(nx, ny))) continue;
        const d = (nx - preferX) * (nx - preferX) + (ny - preferY) * (ny - preferY);
        if (!best || d < best.d) best = { tx: nx, ty: ny, d };
      }
    }
    return best;
  }

  // ---------- chunks y recursos ----------
  _onChunkLoaded(chunk) {
    this.telemetry.counters.chunksLoaded++;
    this._spawnResourcesForChunk(chunk);
  }

  _onChunkUnloaded(chunk) {
    const key = `${chunk.cx},${chunk.cy}`;
    const ids = this.chunkResources.get(key);
    if (!ids) return;
    const r = this.ecs.component('resource');
    for (const id of ids) {
      if (!this.ecs.alive[id]) continue;
      const tx = r.tx[id], ty = r.ty[id];
      const okey = `${tx},${ty}`;
      this.occupancy.delete(okey);
      this.claimedResources.delete(id);
      this.ecs.destroy(id);
    }
    this.chunkResources.delete(key);
  }

  _spawnResourcesForChunk(chunk, set = null) {
    const key = `${chunk.cx},${chunk.cy}`;
    if (!set) {
      if (this.chunkResources.has(key)) return;
      set = new Set();
      this.chunkResources.set(key, set);
    }
    const ox = chunk.cx * 32;
    const oy = chunk.cy * 32;
    for (let ly = 0; ly < 32; ly++) {
      for (let lx = 0; lx < 32; lx++) {
        const tx = ox + lx, ty = oy + ly;
        const okey = `${tx},${ty}`;
        if (this.occupancy.has(okey) || this.removedResources.has(okey)) continue;
        const hint = resourceKindAt(this.world.seed, tx, ty);
        if (!hint) continue;
        // Los recursos también chocan con los colliders del mapa: si su casilla
        // queda dentro de un collider activo, el recurso no aparece ahí.
        if (this.mapPhysics.blocksPoint(tx + 0.5, ty + 0.5, hint.radius, tx, ty)) continue;
        const kidx = RESOURCE_KINDS.indexOf(hint.kind);
        if (kidx < 0) continue;
        const h = hash2((this.world.seed ^ 0x71e5) | 0, tx, ty);
        let frameName;
        if (hint.kind === 'tree') frameName = `tree${h % 3}`;
        else if (hint.kind === 'pine') frameName = `pine${h % 2}`;
        else if (hint.kind === 'rock') frameName = `rock${h % 2}`;
        else frameName = hint.kind;
        const solid = hint.kind === 'tree' || hint.kind === 'pine' || hint.kind === 'rock' || hint.kind === 'ore';
        const shadow = hint.kind === 'tree' ? 130 : hint.kind === 'pine' ? 100 : hint.kind === 'rock' || hint.kind === 'ore' ? 80 : (hint.kind === 'bush' ? 60 : 0);
        const sway = hint.kind === 'tree' ? 75 : hint.kind === 'pine' ? 55 : hint.kind === 'bush' ? 45 : hint.kind === 'fiber' || hint.kind === 'flower' ? 25 : 0;
        const id = this.engine.spawnSprite({
          x: tx + 0.5, y: ty + 0.5, frame: frameName, layer: 1, shadow, sway,
          components: {
            resource: {
              kind: kidx, hp: hint.hp, maxHp: hint.hp, amount: hint.amount, tx, ty,
            },
            collider: { type: 0, r: Math.round(hint.radius * FP), solid: solid ? 1 : 0 },
          },
        });
        if (!id) continue;
        set.add(id);
        this.occupancy.add(okey);
      }
    }
  }

  // Vuelve a generar los recursos que falten en los chunks ya cargados, por
  // ejemplo al restaurar el mundo de una sala con menos casillas retiradas.
  _respawnChunkResources() {
    for (const [key, set] of [...this.chunkResources]) {
      const parts = key.split(',');
      const cx = Number(parts[0]), cy = Number(parts[1]);
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      for (const id of [...set]) {
        if (!this.ecs.alive[id] || !this.ecs.has(id, 'resource')) set.delete(id);
      }
      this._spawnResourcesForChunk({ cx, cy }, set);
    }
  }

  _removeResourceEntity(id) {
    if (!this.ecs.alive[id] || !this.ecs.has(id, 'resource')) return null;
    const r = this.ecs.component('resource');
    const tx = r.tx[id], ty = r.ty[id];
    const kindName = RESOURCE_KINDS[r.kind[id]] || 'tree';
    const info = RESOURCE_INFO[kindName];
    const amount = r.amount[id];
    const itemId = info?.item || 'wood';
    const key = `${tx},${ty}`;
    this.occupancy.delete(key);
    this.removedResources.add(key);
    this.claimedResources.delete(id);
    const cx = floorDiv(tx, 32), cy = floorDiv(ty, 32);
    const set = this.chunkResources.get(`${cx},${cy}`);
    if (set) set.delete(id);
    this.ecs.destroy(id);
    this._worldChanged();
    return { itemId, amount, tx, ty, kindName };
  }

  _harvestResource(id, power, byPlayer, actorId) {
    if (!this.ecs.alive[id] || !this.ecs.has(id, 'resource')) return null;
    const r = this.ecs.component('resource');
    const kindName = RESOURCE_KINDS[r.kind[id]] || 'tree';
    const info = RESOURCE_INFO[kindName] || { tool: null, item: 'wood' };
    const dmg = Math.max(1, power | 0);
    r.hp[id] -= dmg;
    const tx = r.tx[id], ty = r.ty[id];
    const color = RES_COLORS[kindName] || [1, 1, 1, 1];
    if (r.hp[id] > 0) {
      this.engine.particles.burst(tx + 0.5, ty + 0.5, {
        count: 5, speed: 1.4, color, life: 0.35, size: 6, frame: 'fx_spark', gravity: 2.2,
      });
      this._sfx(kindName === 'rock' || kindName === 'ore' ? 'mine' : 'chop', tx, ty);
      return null;
    }
    this.engine.particles.burst(tx + 0.5, ty + 0.5, {
      count: 14, speed: 2.6, color, life: 0.65, size: 8, frame: 'fx_spark', gravity: 2.3,
    });
    this._sfx(kindName === 'rock' || kindName === 'ore' ? 'break' : 'chop', tx, ty);
    this.telemetry.counters.harvested++;
    const drop = this._removeResourceEntity(id);
    if (byPlayer && drop) {
      this.addItem(drop.itemId, drop.amount);
      const itemDef = this.data.items[drop.itemId];
      if (itemDef) this._subtitle(`+${drop.amount} ${itemDef.name}`, 2);
    }
    return drop;
  }

  // Al crear el primer proyecto desde el Studio cambian las claves del proyecto
  // y de la partida sin recargar: el siguiente guardado ya usa las nuevas.
  useProjectKeys(keys = {}) {
    if (keys.saveKey) this.saveManager = new SaveManager(String(keys.saveKey), this.saveManager?.storage || null);
    if (keys.projectKey) this.projectKey = String(keys.projectKey);
    return true;
  }

  setParticlePresets(raw) {
    this.particlePresets = normalizeParticlePresets(raw);
    return this.getParticlePresets();
  }

  getParticlePresets() {
    return this.particlePresets.map((preset) => ({ ...preset }));
  }

  emitParticlePreset(ref, x = 0, y = 0, overrides = {}) {
    const key = String(ref ?? '').trim().toLowerCase();
    const preset = this.particlePresets.find((p) => p.id.toLowerCase() === key || String(p.name).toLowerCase() === key);
    const particles = this.engine?.particles;
    if (!preset || !particles || typeof particles.burst !== 'function') return false;
    particles.burst(Number(x) || 0, Number(y) || 0, particlePresetBurstOptions(preset, overrides));
    return true;
  }

  getActionBindings() {
    return normalizeActionBindings(this.actionBindings);
  }

  setActionBindings(raw) {
    this.actionBindings = normalizeActionBindings(raw);
    this.engine?.input?.setActionBindings?.(this.actionBindings);
    return this.getActionBindings();
  }

  updateActionBinding(action, patch = {}) {
    if (!PROJECT_ACTIONS.includes(action)) return null;
    const current = this.getActionBindings();
    const merge = patch && typeof patch === 'object' ? patch : {};
    return this.setActionBindings({
      ...current,
      [action]: { ...current[action], ...merge },
    });
  }

  // ---------- física del mapa en runtime ----------
  _projectMapPhysics() {
    try {
      const storage = this.saveManager?.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!storage) return null;
      const raw = storage.getItem(this.projectKey || PROJECT_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.format !== PROJECT_FORMAT) return null;
      return data.mapPhysics || null;
    } catch (err) { return null; }
  }

  // El proyecto decide qué definiciones de colliders y joints están activas
  // durante la partida; guardar o cargar el proyecto las actualiza. Un cambio
  // local avisa a los hooks (el multijugador lo manda en caliente al servidor);
  // las definiciones que llegan del servidor no se reenvían.
  setMapPhysics(raw, options = {}) {
    this.mapPhysics.setDefinitions(raw);
    const state = this.mapPhysics.getState();
    if (!options || options.remote !== true) {
      try { this.hooks.mapPhysicsChange?.(state); } catch (err) { /* un hook roto no rompe el juego */ }
    }
    return this.mapPhysics;
  }

  // Mundo de la sala: recursos retirados, edificaciones y capas pintadas del
  // mapa (decorado, techo y colisión) que se comparten con el servidor.
  getRoomWorld() {
    const buildings = [];
    for (const rec of this.buildings.values()) {
      buildings.push({ kind: rec.kind, tx: rec.tx, ty: rec.ty, opened: rec.opened ? 1 : 0 });
    }
    const layers = { decor: [], roof: [], collision: [] };
    for (const layer of ['decor', 'roof', 'collision']) {
      const map = this.world?.layers?.[layer];
      if (!map) continue;
      for (const [key, value] of map) {
        const [tx, ty] = key.split(',').map(Number);
        layers[layer].push([tx, ty, value]);
      }
    }
    return { removedResources: [...this.removedResources], buildings, layers };
  }

  // Avisa a los hooks cuando cambia el mundo de la sala (recursos retirados o
  // edificaciones); el multijugador lo manda al servidor. Mientras se aplica
  // el mundo recibido del servidor no se reenvía de vuelta para no hacer eco.
  _worldChanged() {
    if (this._applyingRoomWorld) return;
    const hook = this.hooks && this.hooks.worldChange;
    if (typeof hook !== 'function') return;
    try { hook(this.getRoomWorld()); } catch (err) { /* un hook roto no rompe el juego */ }
  }

  // Mundo de la sala que llega del servidor (al entrar o en caliente): sus
  // recursos retirados y sus edificaciones quedan como los de la sala. Si un
  // cambio es local (sin options.remote) se avisa a los hooks.
  setRoomWorld(raw, options = {}) {
    const state = normalizeRoomWorld(raw);
    const removed = new Set(state.removedResources);
    const wanted = new Map();
    for (const b of state.buildings) wanted.set(`${b.tx},${b.ty}`, b);
    const rcomp = this.ecs ? this.ecs.component('resource') : null;
    this._applyingRoomWorld = true;
    try {
      this.removedResources.clear();
      for (const key of removed) this.removedResources.add(key);
      // Recursos ya creados en casillas retiradas desaparecen.
      if (rcomp) {
        for (const id of this.ecs.query(['resource'])) {
          if (!this.ecs.alive[id]) continue;
          if (this.removedResources.has(`${rcomp.tx[id]},${rcomp.ty[id]}`)) this._removeResourceEntity(id);
        }
      }
      // Edificaciones: quita las que la sala no tiene y crea o actualiza las suyas.
      for (const [id, rec] of [...this.buildings]) {
        if (!wanted.has(`${rec.tx},${rec.ty}`)) this._removeBuilding(id);
      }
      for (const b of wanted.values()) {
        const key = `${b.tx},${b.ty}`;
        let foundId = 0;
        for (const [id, rec] of this.buildings) {
          if (rec.tx === b.tx && rec.ty === b.ty) { foundId = id; break; }
        }
        if (!foundId) {
          // Si un recurso local ocupa la casilla de una edificación de la sala,
          // se retira para que la edificación pueda aparecer.
          if (rcomp && this.occupancy.has(key)) {
            for (const id of this.ecs.query(['resource'])) {
              if (this.ecs.alive[id] && rcomp.tx[id] === b.tx && rcomp.ty[id] === b.ty) {
                this._removeResourceEntity(id);
                if (!removed.has(key)) this.removedResources.delete(key);
                break;
              }
            }
          }
          this._createBuilding(b.kind, b.tx, b.ty, b.opened, false);
          continue;
        }
        const rec = this.buildings.get(foundId);
        if (rec.kind !== b.kind) {
          // La sala cambió el tipo de edificación en esa casilla.
          this._removeBuilding(foundId);
          this._createBuilding(b.kind, b.tx, b.ty, b.opened, false);
          continue;
        }
        if (rec.opened !== b.opened) {
          rec.opened = b.opened;
          const bc = this.ecs.component('building');
          if (bc && this.ecs.alive[foundId]) bc.opened[foundId] = b.opened;
          if (rec.kind === 'door') {
            this.ecs.set(foundId, 'collider', { solid: b.opened ? 0 : 1 });
            if (this.atlas && typeof this.atlas.frameId === 'function') {
              this.ecs.set(foundId, 'sprite', { frame: this.atlas.frameId(b.opened ? 'door1' : 'door0') });
            }
          }
        }
      }
      // Capas pintadas del mapa: la sala es la fuente de verdad; se sustituyen
      // las locales por las suyas (incluye lápidas -1 que ya no están).
      if (this.world) {
        for (const layer of ['decor', 'roof', 'collision']) {
          if (Array.isArray(state.layers?.[layer])) this.world.clearLayer?.(layer);
          for (const entry of state.layers?.[layer] || []) {
            if (!Array.isArray(entry) || entry.length < 3) continue;
            if (entry[2] < 0) continue;
            this.world.setLayerTile?.(layer, entry[0], entry[1], entry[2]);
          }
        }
      }
      // Vuelve a generar lo que falte en los chunks ya cargados.
      this._respawnChunkResources();
      this._hudDirty = true;
    } finally {
      this._applyingRoomWorld = false;
    }
    if (!options || options.remote !== true) this._worldChanged();
    return this.getRoomWorld();
  }

  _systemMapPhysics(engine, dt) {
    void engine; void dt;
    this.mapPhysics.frame();
  }

  // Eventos de los sensores del mapa: se reparten a misiones, mods y scripts,
  // y cuentan para los objetivos de tipo «sensor».
  _onMapEvent(ev) {
    if (!ev) return;
    if (this.hooks.mapEvent) {
      try { this.hooks.mapEvent(ev); } catch (err) { /* ignorar */ }
    }
    if (ev.type === 'enter' && ev.sensor) {
      const name = String(ev.sensor);
      this.sensorCounts.set(name, (this.sensorCounts.get(name) || 0) + 1);
      this.updateQuests();
    }
    this._hudDirty = true;
  }

  // ---------- acciones del jugador ----------
  // Líquidos por datos: evalúa cada entidad sobre su tile en el paso fijo de
  // 60 Hz, guarda el estado (seco/mojado/nadando/sumergido) y aplica daño.
  _systemLiquids(engine, dt) {
    const ecs = this.ecs;
    if (!ecs || !this.liquidSystem) return;
    const t = ecs.component('transform');
    const hp = ecs.component('health');
    const ids = ecs.query(['transform']);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const x = t.x[id] / FP, y = t.y[id] / FP;
      const tile = this.world.tileForPhysics(Math.floor(x), Math.floor(y));
      const prev = this.liquidStates.get(id) || null;
      const next = this.liquidSystem.step(prev, tile, dt);
      if (next.damage > 0 && hp && hp.hp[id] > 0) {
        next.damageAcc = (Number(next.damageAcc) || 0) + next.damage * dt;
        if (next.damageAcc >= 1) {
          const amount = Math.floor(next.damageAcc);
          next.damageAcc -= amount;
          hp.hp[id] = Math.max(0, hp.hp[id] - amount);
        }
      }
      this.liquidStates.set(id, next);
    }
    if (this.liquidStates.size > ids.length) {
      for (const id of [...this.liquidStates.keys()]) if (!ecs.alive[id]) this.liquidStates.delete(id);
    }
  }

  setLiquids(table) {
    if (!this.liquidSystem) this.liquidSystem = new LiquidSystem(null);
    return this.liquidSystem.setTable(table);
  }

  getLiquids() {
    return this.liquidSystem ? this.liquidSystem.toJSON() : [];
  }

  getLiquidState(id = this.playerId) {
    const state = this.liquidStates.get(id);
    if (state) return { ...state };
    return { state: LIQUID_STATES.DRY, liquidId: '', inLiquid: false, submerged: false, wetTimer: 0, drag: 1, swimSpeed: 1, damage: 0, damageAcc: 0, color: '' };
  }

  getLiquidStates() {
    const out = {};
    for (const [id, state] of this.liquidStates) out[id] = { ...state };
    return out;
  }

  _systemPlayer(engine, dt) {
    const ecs = this.ecs;
    const id = this.playerId;
    if (!id || !ecs.alive[id]) return;
    // En modo espectador el jugador queda fuera del mundo: no se mueve ni actúa.
    if (this.spectating) return;
    const input = engine.input;
    if (input.blockGameInput) return;
    const actor = ecs.component('actor');
    const t = ecs.component('transform');
    const s = ecs.component('sprite');
    const hp = ecs.component('health');
    const radius = ecs.component('collider').r[id] || ACTOR_RADIUS;

    if (actor.cooldown[id] > 0) actor.cooldown[id]--;
    if (actor.stateTimer[id] > 0) {
      actor.stateTimer[id]--;
      if (actor.stateTimer[id] === 0 && actor.state[id] !== ACTOR_STATE.sleep) actor.state[id] = ACTOR_STATE.idle;
    }

    this.playerEnergy = clamp(this.playerEnergy - dt * 0.12, 0, 100);
    this.playerHunger = clamp(this.playerHunger - dt * 0.24, 0, 100);
    if (this.playerHunger > 35 && this.playerEnergy > 20) {
      this.regenTimer -= dt;
      if (this.regenTimer <= 0) {
        this.regenTimer = 1.2;
        hp.hp[id] = Math.min(hp.maxHp[id], hp.hp[id] + 2);
      }
    }
    if (hp.hp[id] <= 0) {
      this._respawnPlayer();
      return;
    }

    // Construcción con B.
    if (input.pressed('build')) {
      const def = this.getSelectedItemDef();
      if (def && def.buildable) {
        this._setBuildMode(!this.buildMode);
      } else {
        this._toast('Selecciona una hoguera, muro, suelo, puerta, cama, mesa o antorcha para construir.');
      }
    }
    if (input.pressed('interact')) this._interact();
    if (input.pressed('craft') && this.hooks.toggleCraft) this.hooks.toggleCraft();
    if (input.pressed('save')) this.save();

    // Movimiento.
    const mv = input.moveVector();
    let moving = false;
    if (mv.x !== 0 || mv.y !== 0) {
      let speed = 2.35;
      const liquid = this.liquidStates.get(id);
      if (liquid) speed *= this.liquidSystem.speedMultiplier(liquid);
      const w = this.weather.kind;
      if (w === 'storm') speed *= 0.82;
      else if (w === 'rain') speed *= 0.92;
      else if (w === 'snow') speed *= 0.86;
      if (this.playerEnergy < 15) speed *= 0.7;
      if (this.playerHunger <= 0) speed *= 0.86;
      const speedFix = Math.max(1, Math.round(speed * FP * dt));
      const v = speedForDirection(mv.x, mv.y, speedFix);
      // El jugador puede entrar en tiles de líquido: nada y se ralentiza según la tabla.
      const pos = this._moveEntity(id, v.vx, v.vy, radius, {
        passable: (tile) => this.liquidSystem.isLiquidTile(tile),
      });
      if (v.x !== 0 || v.y !== 0) moving = true;
      if (Math.abs(pos.x) > 0 || Math.abs(pos.y) > 0) {
        if (Math.abs(mv.x) > Math.abs(mv.y)) actor.dir[id] = mv.x < 0 ? 1 : 2;
        else if (mv.y !== 0) actor.dir[id] = mv.y < 0 ? 3 : 0;
      }
      if (actor.stateTimer[id] === 0) actor.state[id] = ACTOR_STATE.walk;
      this.playerEnergy = clamp(this.playerEnergy - dt * 0.32, 0, 100);
    } else if (actor.stateTimer[id] === 0) {
      actor.state[id] = ACTOR_STATE.idle;
    }

    // Ataque por teclado (Space) hacia el puntero o la dirección actual.
    if (input.pressed('attack') && actor.cooldown[id] <= 0) {
      let aimX, aimY;
      if (input.mouse.inside) {
        const w = engine.renderer.screenToWorld(input.mouse.x, input.mouse.y);
        aimX = w.x; aimY = w.y;
      } else {
        const d = actor.dir[id];
        const fx = t.x[id] / FP, fy = t.y[id] / FP;
        aimX = fx + (d === 2 ? 1 : d === 1 ? -1 : 0);
        aimY = fy + (d === 0 ? 1 : d === 3 ? -1 : 0);
      }
      this._playerSwing(aimX, aimY);
    }

    // Clics: construir, recolectar o atacar.
    let click;
    while ((click = input.consumeClick())) {
      if (this.buildMode) {
        this._tryPlaceAt(click.worldX, click.worldY);
      } else if (actor.cooldown[id] <= 0) {
        this._primaryAction(click.worldX, click.worldY);
      }
    }
    void moving;
  }

  _primaryAction(worldX, worldY) {
    const id = this.playerId;
    if (!id || !this.ecs.alive[id]) return;
    const t = this.ecs.component('transform');
    const actor = this.ecs.component('actor');
    const px = t.x[id] / FP, py = t.y[id] / FP;
    this._faceTowards(px, py, worldX, worldY);
    const resId = this._resourceAt(worldX, worldY, 0.95, px, py, 1.65);
    if (resId) {
      this._harvestByPlayer(resId);
      return;
    }
    this._playerSwing(worldX, worldY);
  }

  _resourceAt(worldX, worldY, clickRadius, px, py, playerRange) {
    const ids = this.ecs.query(['transform', 'resource']);
    const t = this.ecs.component('transform');
    const r = this.ecs.component('resource');
    let best = 0, bestD = clickRadius * clickRadius;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const rx = r.tx[id] + 0.5, ry = r.ty[id] + 0.5;
      const dx = rx - worldX, dy = ry - worldY;
      const d2 = dx * dx + dy * dy;
      if (d2 > bestD) continue;
      const pdx = rx - px, pdy = ry - py;
      if (pdx * pdx + pdy * pdy > playerRange * playerRange) continue;
      best = id;
      bestD = d2;
    }
    return best;
  }

  _harvestByPlayer(id) {
    const r = this.ecs.component('resource');
    const kindName = RESOURCE_KINDS[r.kind[id]];
    const info = RESOURCE_INFO[kindName] || { tool: null };
    const selectedId = this.getSelectedItem();
    const selectedDef = selectedId ? this.data.items[selectedId] : null;
    let power = 1;
    if (info.tool && selectedDef && selectedDef.tool === info.tool) power = 2;
    else if (!info.tool && selectedDef?.damage) power = 1;
    else if (selectedDef && selectedDef.damage && !info.tool) power = 1;
    // Cualquier herramienta sirve, pero la correcta tala/rompe mucho más rápido.
    const actor = this.ecs.component('actor');
    const t = this.ecs.component('transform');
    actor.state[id] = ACTOR_STATE.attack;
    actor.stateTimer[id] = 10;
    actor.cooldown[id] = 14;
    actor.dir[id] = this._dirTo(t.x[this.playerId] / FP, t.y[this.playerId] / FP, r.tx[id] + 0.5, r.ty[id] + 0.5);
    this._sfx('swing', r.tx[id], r.ty[id]);
    const drop = this._harvestResource(id, power, true, this.playerId);
    if (drop) {
      this.engine.particles.burst(drop.tx + 0.5, drop.ty + 0.5, {
        count: 8, speed: 1.8, color: [1, 0.95, 0.6, 1], life: 0.55, size: 7, frame: 'fx_spark', gravity: 1.8,
      });
      this._updateSelectedBuildHint();
    }
  }

  _playerSwing(worldX, worldY) {
    const id = this.playerId;
    const actor = this.ecs.component('actor');
    const t = this.ecs.component('transform');
    const selectedId = this.getSelectedItem();
    const def = selectedId ? this.data.items[selectedId] : null;
    const damage = def?.damage || 2;
    actor.state[id] = ACTOR_STATE.attack;
    actor.stateTimer[id] = 12;
    actor.cooldown[id] = 18;
    const px = t.x[id] / FP, py = t.y[id] / FP;
    const dir = this._dirTo(px, py, worldX, worldY);
    actor.dir[id] = dir;
    this._sfx('swing', px, py);
    const enemies = this.ecs.query(['transform', 'enemy', 'health']);
    const et = this.ecs.component('transform');
    const eh = this.ecs.component('health');
    let hit = false;
    for (let i = 0; i < enemies.length; i++) {
      const eid = enemies[i];
      const ex = et.x[eid] / FP, ey = et.y[eid] / FP;
      const dx = ex - px, dy = ey - py;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.55) continue;
      if (dist > 0.75) {
        const fx = dir === 2 ? 1 : dir === 1 ? -1 : 0;
        const fy = dir === 0 ? 1 : dir === 3 ? -1 : 0;
        if (dx * fx + dy * fy < -0.1) continue;
      }
      this._damageEnemy(eid, damage + Math.floor(this.rng.next() * 3), 'player');
      const kb = 0.35;
      this._moveEntity(eid, Math.round((dx / Math.max(dist, 0.001)) * kb * FP), Math.round((dy / Math.max(dist, 0.001)) * kb * FP), this.ecs.component('collider').r[eid] || Math.round(FP * 0.28));
      hit = true;
    }
    this.engine.particles.burst(px + (dir === 2 ? 0.55 : dir === 1 ? -0.55 : 0), py + (dir === 0 ? 0.55 : dir === 3 ? -0.55 : 0), {
      count: hit ? 9 : 4, speed: 1.6, color: [1, 0.9, 0.65, 1], life: 0.28, size: 6, frame: 'fx_spark', gravity: 0.8,
    });
    if (hit) this._sfx('hit', px, py);
  }

  _interact() {
    const id = this.playerId;
    if (!id || !this.ecs.alive[id]) return;
    const t = this.ecs.component('transform');
    const px = t.x[id] / FP, py = t.y[id] / FP;
    let bestId = 0, bestKind = '';
    let bestD = 2.0 * 2.0;
    if (this.elderId && this.ecs.alive[this.elderId]) {
      const et = this.ecs.component('transform');
      const d2 = ((et.x[this.elderId] / FP - px) ** 2) + ((et.y[this.elderId] / FP - py) ** 2);
      if (d2 <= 2.0 * 2.0) { bestId = this.elderId; bestKind = 'elder'; bestD = d2; }
    }
    for (const [eid, rec] of this.buildings) {
      if (!this.ecs.alive[eid]) continue;
      const d2 = ((rec.tx + 0.5 - px) ** 2) + ((rec.ty + 0.5 - py) ** 2);
      if (d2 <= 1.85 * 1.85 && d2 < bestD) {
        bestId = eid; bestKind = rec.kind; bestD = d2;
      }
    }
    if (bestKind === 'elder') {
      this._openElderDialogue();
      return;
    }
    if (bestKind === 'door') {
      this._toggleDoor(bestId);
      return;
    }
    if (bestKind === 'bed') {
      this._sleep();
      return;
    }
    if (bestKind === 'storage') {
      const text = Object.entries(this.stockpile).map(([k, v]) => `${this.data.items[k]?.name || k}: ${v}`).join(' · ');
      this._toast(`Almacén de la colonia · ${text}`);
      return;
    }
    // Comer si no hay interactuable cerca.
    const selected = this.getSelectedItem();
    const def = selected ? this.data.items[selected] : null;
    if (def && def.food) {
      if (this.playerHunger >= 99) { this._toast('No tienes hambre.'); return; }
      if (this.removeItem(selected, 1)) {
        this.playerHunger = clamp(this.playerHunger + def.food, 0, 100);
        this._sfx('eat');
        this._subtitle(`Has comido ${def.name}.`, 2);
        this._hudDirty = true;
      }
    }
  }

  _toggleDoor(id) {
    const rec = this.buildings.get(id);
    if (!rec) return;
    rec.opened = rec.opened ? 0 : 1;
    const b = this.ecs.component('building');
    b.opened[id] = rec.opened;
    this.ecs.set(id, 'collider', { solid: rec.opened ? 0 : 1 });
    this.ecs.set(id, 'sprite', { frame: this.atlas.frameId(rec.opened ? 'door1' : 'door0') });
    this._sfx('door', rec.tx, rec.ty);
    this._toast(rec.opened ? 'Puerta abierta.' : 'Puerta cerrada.');
    this._worldChanged();
  }

  _sleep() {
    this.day++;
    this.telemetry.counters.daysSurvived = Math.max(0, Math.trunc(Number(this.telemetry.counters.daysSurvived) || 0) + 1);
    this.timeOfDay = 0.3;
    this.playerEnergy = 100;
    this.playerHunger = clamp(this.playerHunger - 4, 0, 100);
    const hp = this.ecs.component('health');
    hp.hp[this.playerId] = hp.maxHp[this.playerId];
    if (this.weather.kind === 'storm') { this.weather.kind = 'cloudy'; this.weather.timer = 40; }
    this._subtitle('Descansas hasta el amanecer.', 4);
    this._sfx('sleep');
    this._toast('Nuevo día. La simulación sigue.');
    this._hudDirty = true;
  }

  _faceTowards(px, py, wx, wy) {
    const actor = this.ecs.component('actor');
    actor.dir[this.playerId] = this._dirTo(px, py, wx, wy);
  }

  _dirTo(px, py, tx, ty) {
    const dx = tx - px, dy = ty - py;
    if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 1 : 2;
    return dy < 0 ? 3 : 0;
  }

  _setBuildMode(enabled) {
    this.buildMode = !!enabled;
    if (!this.buildMode && this.ghostId) {
      const s = this.ecs.component('sprite');
      s.alpha[this.ghostId] = 0;
    }
    const def = this.getSelectedItemDef();
    if (this.buildMode && def) this._toast(`${def.name}: haz clic en una casilla libre.`);
    this._hudDirty = true;
  }

  _canPlaceAt(tx, ty, floor = false) {
    const tile = this.world.tileForPhysics(tx, ty);
    if (isSolidTile(tile)) return false;
    if (this.occupancy.has(`${tx},${ty}`)) return false;
    const pt = this._entityTile(this.playerId);
    if (pt.tx === tx && pt.ty === ty) return false;
    if (!floor && this.elderId && this._entityTile(this.elderId).tx === tx && this._entityTile(this.elderId).ty === ty) return false;
    return true;
  }

  _tryPlaceAt(worldX, worldY) {
    const def = this.getSelectedItemDef();
    const itemId = this.getSelectedItem();
    if (!def || !def.buildable || !itemId) { this._setBuildMode(false); return; }
    const tx = Math.floor(worldX), ty = Math.floor(worldY);
    const pt = this._entityTile(this.playerId);
    if (Math.hypot(tx - pt.tx, ty - pt.ty) > 6.0) { this._toast('Demasiado lejos.'); return; }
    if (def.floorTile !== undefined) {
      if (!this._canPlaceAt(tx, ty, true)) { this._toast('No se puede construir ahí.'); return; }
      this.world.setTile(tx, ty, def.floorTile);
      this.removeItem(itemId, 1);
      this._sfx('place', tx, ty);
      this.engine.particles.burst(tx + 0.5, ty + 0.5, { count: 5, speed: 1.2, color: [0.85, 0.7, 0.45, 1], life: 0.3, size: 6, frame: 'fx_spark', gravity: 1.4 });
      this.telemetry.counters.placed++;
      this._hudDirty = true;
      this._subtitle('Suelo colocado.', 1.5);
      if (!this.countItem(itemId)) this._setBuildMode(false);
      return;
    }
    if (!def.building || !this.data.buildings[def.building]) { this._toast('Este objeto no se puede colocar.'); return; }
    if (!this._canPlaceAt(tx, ty, false)) { this._toast('No se puede construir ahí.'); return; }
    const ent = this._createBuilding(def.building, tx, ty, 0);
    if (!ent) { this._toast('No se puede construir ahí.'); return; }
    this.removeItem(itemId, 1);
    this._sfx('place', tx, ty);
    this.engine.particles.burst(tx + 0.5, ty + 0.5, { count: 8, speed: 1.6, color: [0.9, 0.78, 0.5, 1], life: 0.45, size: 7, frame: 'fx_spark', gravity: 1.5 });
    this.telemetry.counters.placed++;
    this._subtitle(`${def.name} colocada.`, 2);
    this._setBuildMode(false);
    this.updateQuests();
    this._hudDirty = true;
  }

  // ---------- modo espectador ----------
  _enterSpectator() {
    if (this.spectating) return;
    this.spectating = true;
    this.spectateTargets = [];
    this.spectateIndex = -1;
    this.spectateTargetId = 0;
    this.spectateZoom = Number.isFinite(this.cameraZoom) ? this.cameraZoom : this.spectateZoom;
    this.spectateBlend = 0;
    this.spectateFrom = null;
    const actor = this.ecs.component('actor');
    if (this.ecs.alive[this.playerId]) actor.state[this.playerId] = ACTOR_STATE.dead;
    this.shake = Math.min(1.2, this.shake + 0.3);
    if (this.hooks.spectateStart) {
      try { this.hooks.spectateStart(); } catch (err) { /* ignorar */ }
    }
    this._subtitle('Has caído. Elige a quién observar.', 3.5);
    this._hudDirty = true;
  }

  // Lista de jugadores vivos que el servidor permite observar.
  setSpectateTargets(list) {
    const prevId = this.spectateTargetId;
    const out = [];
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p !== 'object') continue;
      const id = Number(p.id) || 0;
      if (!id || id === this.playerId) continue;
      out.push({ id, name: String(p.name || `Jugador ${id}`) });
    }
    this.spectateTargets = out;
    if (!out.length) {
      this.spectateIndex = -1;
      this.spectateTargetId = 0;
    } else {
      let idx = out.findIndex((t) => t.id === prevId);
      if (idx < 0) idx = 0;
      this.spectateIndex = idx;
      this.spectateTargetId = out[idx].id;
      // Si el objetivo cambió solo (p. ej. el observado salió), también desliza.
      if (this.spectating && prevId && prevId !== this.spectateTargetId) beginSpectateBlend(this);
    }
    this._hudDirty = true;
    return out;
  }

  spectateTarget() {
    if (this.spectateIndex < 0 || this.spectateIndex >= this.spectateTargets.length) return null;
    return this.spectateTargets[this.spectateIndex];
  }

  // Cambia el objetivo que sigue la cámara (-1 anterior, +1 siguiente). La
  // cámara desliza desde el objetivo anterior hasta el nuevo en medio segundo.
  cycleSpectate(dir = 1) {
    const list = this.spectateTargets;
    if (!this.spectating || !list.length) return null;
    const n = list.length;
    const step = dir < 0 ? -1 : 1;
    let idx = this.spectateIndex < 0 ? 0 : (this.spectateIndex + step + n) % n;
    this.spectateIndex = idx;
    this.spectateTargetId = list[idx].id;
    beginSpectateBlend(this);
    this._subtitle(`Observando a ${list[idx].name}.`, 1.5);
    this._hudDirty = true;
    return list[idx];
  }

  // Empieza el deslizamiento de medio segundo desde donde está la cámara.
  _beginSpectateBlend() {
    beginSpectateBlend(this);
  }

  // Botones del espectador: -1 aleja la vista (ve más de la sala) y +1 acerca.
  zoomSpectate(dir = 1) {
    const cur = Number.isFinite(this.spectateZoom) ? this.spectateZoom : (this.cameraZoom || 1);
    const step = dir < 0 ? 1 / SPECTATE_ZOOM_STEP : SPECTATE_ZOOM_STEP;
    const next = Math.max(SPECTATE_ZOOM_MIN, Math.min(SPECTATE_ZOOM_MAX, cur * step));
    this.spectateZoom = Math.round(next * 1000) / 1000;
    this._hudDirty = true;
    return this.spectateZoom;
  }

  // Vuelve al cuerpo: reaparece en el campamento, sale del modo espectador y
  // restaura el zoom normal de la cámara.
  respawnSpectator() {
    if (!this.spectating) return false;
    this.spectating = false;
    this.spectateTargets = [];
    this.spectateIndex = -1;
    this.spectateTargetId = 0;
    if (Number.isFinite(this.cameraZoom)) this.spectateZoom = this.cameraZoom;
    this.spectateBlend = 0;
    this.spectateFrom = null;
    this._respawnPlayer();
    if (this.hooks.spectateEnd) {
      try { this.hooks.spectateEnd(); } catch (err) { /* ignorar */ }
    }
    this._hudDirty = true;
    return true;
  }

  _respawnPlayer() {
    const id = this.playerId;
    if (!id || !this.ecs.alive[id]) return;
    const hp = this.ecs.component('health');
    hp.hp[id] = hp.maxHp[id];
    let spot = this._adjacentFreeTile(this.spawn.tx, this.spawn.ty, this.spawn.tx, this.spawn.ty) || this.spawn;
    const t = this.ecs.component('transform');
    t.x[id] = Math.round((spot.tx + 0.5) * FP);
    t.y[id] = Math.round((spot.ty + 0.5) * FP);
    t.rot[id] = 0;
    this.playerHunger = Math.max(this.playerHunger, 55);
    this.playerEnergy = Math.max(this.playerEnergy, 65);
    this.telemetry.counters.deaths++;
    this._subtitle('Has caído. Despiertas en el campamento.', 4);
    this._toast('Respawn en el campamento.');
    this._sfx('hurt');
    this.shake = Math.max(this.shake, 0.5);
  }

  _damagePlayer(amount, fromId = 0) {
    const id = this.playerId;
    if (!id || !this.ecs.alive[id]) return;
    if (this.studioMode) return;
    const hp = this.ecs.component('health');
    hp.hp[id] = Math.max(0, hp.hp[id] - Math.max(1, amount | 0));
    const s = this.ecs.component('sprite');
    const actor = this.ecs.component('actor');
    s.flash[id] = 220;
    this.flashEntities.add(id);
    actor.state[id] = ACTOR_STATE.hurt;
    actor.stateTimer[id] = 10;
    this.shake = Math.min(1.2, this.shake + 0.28);
    this._sfx('hurt', this.ecs.component('transform').x[id] / FP, this.ecs.component('transform').y[id] / FP);
    if (hp.hp[id] <= 0) this._enterSpectator();
    else this._subtitle(`Recibes ${amount} de daño.`, 1.5);
    void fromId;
    this._hudDirty = true;
  }

  // ---------- colonos (utilidad, A*, trabajos y necesidades) ----------
  _systemColonists(engine, dt) {
    const ids = this.ecs.query(['colonist', 'actor', 'transform']);
    if (!ids.length) return;
    const col = this.ecs.component('colonist');
    const actor = this.ecs.component('actor');
    const sorted = this._colonistOrder || (this._colonistOrder = []);
    sorted.length = ids.length;
    for (let i = 0; i < ids.length; i++) sorted[i] = ids[i];
    sorted.sort((a, b) => (col.priority[b] - col.priority[a]) || (a - b));
    for (const id of sorted) {
      if (!this.ecs.alive[id]) continue;
      col.hunger[id] = clamp(col.hunger[id] - dt * 0.17, 0, 100);
      col.energy[id] = clamp(col.energy[id] - dt * 0.045, 0, 100);
      if (actor.stateTimer[id] > 0) actor.stateTimer[id]--;
      if (actor.stateTimer[id] === 0 && actor.state[id] === ACTOR_STATE.attack) actor.state[id] = ACTOR_STATE.idle;
      const job = col.job[id];
      const role = col.role[id];
      if (job === 0) {
        if (col.jobTimer[id] > 0) { col.jobTimer[id]--; continue; }
        if (role === 3 || col.energy[id] < 22 || ((this.timeOfDay > 0.8 || this.timeOfDay < 0.2) && col.energy[id] < 78)) {
          if (!this._colonistGoHome(id, 4)) col.jobTimer[id] = 45;
          continue;
        }
        if (col.hunger[id] < 38 && this.stockpile.berry > 0) {
          if (!this._colonistGoHome(id, 5)) col.jobTimer[id] = 45;
          continue;
        }
        if (col.carryCount[id] > 0) {
          if (!this._colonistGoHome(id, 3)) col.jobTimer[id] = 45;
          continue;
        }
        this._assignColonistJob(id);
        continue;
      }
      if (job === 1) {
        const target = col.target[id];
        if (!target || !this.ecs.alive[target] || !this.ecs.has(target, 'resource')) {
          this._releaseClaim(id);
          col.target[id] = 0; col.job[id] = 0; col.jobTimer[id] = 25;
          actor.state[id] = ACTOR_STATE.idle;
          continue;
        }
        if (this._followColonistPath(id, dt, 1.95)) {
          col.job[id] = 2;
          col.jobTimer[id] = 55;
          actor.state[id] = ACTOR_STATE.idle;
          const rt = this.ecs.component('transform');
          actor.dir[id] = this._dirTo(this.ecs.component('transform').x[id] / FP, this.ecs.component('transform').y[id] / FP, rt.x[target] / FP, rt.y[target] / FP);
        }
        continue;
      }
      if (job === 2) {
        actor.state[id] = ACTOR_STATE.attack;
        const target = col.target[id];
        if (!target || !this.ecs.alive[target]) {
          this._releaseClaim(id); col.target[id] = 0; col.job[id] = 0; actor.state[id] = ACTOR_STATE.idle;
          continue;
        }
        if (col.jobTimer[id] > 0) { col.jobTimer[id]--; continue; }
        col.jobTimer[id] = 75;
        const drop = this._harvestResource(target, 1, false, id);
        actor.stateTimer[id] = 8;
        if (drop) {
          col.carryItem[id] = this.itemNum(drop.itemId);
          col.carryCount[id] = drop.amount;
          col.target[id] = 0;
          this._releaseClaim(id);
          this._colonistGoHome(id, 3);
        }
        continue;
      }
      if (job === 3) {
        if (col.carryCount[id] <= 0) { col.job[id] = 0; col.jobTimer[id] = 20; actor.state[id] = ACTOR_STATE.idle; continue; }
        if (this._colonistNearHome(id, 1.9)) {
          const itemId = this.itemId(col.carryItem[id]);
          if (itemId && this.stockpile[itemId] !== undefined) {
            this.stockpile[itemId] += col.carryCount[id];
          }
          col.carryCount[id] = 0; col.carryItem[id] = 0;
          col.job[id] = 0; col.jobTimer[id] = 30;
          actor.state[id] = ACTOR_STATE.idle;
          this._sfx('deposit', this.ecs.component('transform').x[id] / FP, this.ecs.component('transform').y[id] / FP);
          this._hudDirty = true;
        } else if (!this._followColonistPath(id, dt, 2.0)) {
          if (!this._colonistGoHome(id, 3)) col.jobTimer[id] = 40;
        }
        continue;
      }
      if (job === 4) {
        if (this._colonistNearHome(id, 2.0)) {
          actor.state[id] = ACTOR_STATE.sleep;
          col.energy[id] = clamp(col.energy[id] + dt * 9.0, 0, 100);
          col.hunger[id] = clamp(col.hunger[id] - dt * 0.035, 0, 100);
          if (col.energy[id] >= 99 || ((this.timeOfDay <= 0.25 || this.timeOfDay >= 0.75) && col.energy[id] > 78)) {
            col.job[id] = 0; col.jobTimer[id] = 35; actor.state[id] = ACTOR_STATE.idle;
          }
        } else if (!this._followColonistPath(id, dt, 1.9)) {
          if (!this._colonistGoHome(id, 4)) col.jobTimer[id] = 45;
        }
        continue;
      }
      if (job === 5) {
        if (this._colonistNearHome(id, 1.9)) {
          if (this.stockpile.berry > 0) {
            this.stockpile.berry--;
            col.hunger[id] = clamp(col.hunger[id] + 40, 0, 100);
            col.energy[id] = clamp(col.energy[id] + 5, 0, 100);
            this._sfx('eat', this.ecs.component('transform').x[id] / FP, this.ecs.component('transform').y[id] / FP);
          }
          col.job[id] = 0; col.jobTimer[id] = 25; actor.state[id] = ACTOR_STATE.idle;
          this._hudDirty = true;
        } else if (!this._followColonistPath(id, dt, 2.0)) {
          if (!this._colonistGoHome(id, 5)) col.jobTimer[id] = 45;
        }
        continue;
      }
    }
  }

  _assignColonistJob(id) {
    const col = this.ecs.component('colonist');
    const t = this.ecs.component('transform');
    const role = col.role[id];
    const home = this.homeEntityId && this.ecs.alive[this.homeEntityId] ? this._entityTile(this.homeEntityId) : this.spawn;
    const ids = this.ecs.query(['resource', 'transform']);
    const r = this.ecs.component('resource');
    const rt = this.ecs.component('transform');
    const cx = t.x[id] / FP, cy = t.y[id] / FP;
    let bestId = 0, bestScore = Infinity, bestSpot = null;
    for (let i = 0; i < ids.length; i++) {
      const rid = ids[i];
      if (r.hp[rid] <= 0) continue;
      if (this.claimedResources.has(rid)) continue;
      const kindName = RESOURCE_KINDS[r.kind[rid]];
      if (role === 1 && kindName !== 'tree' && kindName !== 'pine') continue;
      if (role === 2 && kindName !== 'rock' && kindName !== 'ore') continue;
      const tx = r.tx[rid], ty = r.ty[rid];
      const homeDist = Math.hypot(tx - home.tx, ty - home.ty);
      if (homeDist > 24) continue;
      const d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
      const score = d + homeDist * 0.35 - (role === 0 ? 0 : 1.5);
      if (score < bestScore) {
        const spot = this._adjacentFreeTile(tx, ty, Math.floor(cx), Math.floor(cy));
        if (!spot) continue;
        bestScore = score; bestId = rid; bestSpot = spot;
      }
    }
    if (!bestId) { col.jobTimer[id] = 55; return; }
    const path = findSmoothedPath(this.world, Math.floor(cx), Math.floor(cy), bestSpot.tx, bestSpot.ty, 2800, (tx, ty) => this.occupancy.has(`${tx},${ty}`));
    if (!path) {
      col.jobTimer[id] = 55;
      return;
    }
    this.claimedResources.set(bestId, id);
    col.target[id] = bestId;
    col.job[id] = 1;
    col.destX[id] = bestSpot.tx;
    col.destY[id] = bestSpot.ty;
    col.jobTimer[id] = 0;
    this.colonistPaths.set(id, { path, index: 0 });
  }

  _releaseClaim(colonistId) {
    for (const [resId, cid] of [...this.claimedResources]) {
      if (cid === colonistId) this.claimedResources.delete(resId);
    }
  }

  _colonistClearingJob(id) {
    this._releaseClaim(id);
    const col = this.ecs.component('colonist');
    col.target[id] = 0;
    col.job[id] = 0;
    this.colonistPaths.delete(id);
  }

  _colonistGoHome(id, job) {
    const col = this.ecs.component('colonist');
    if (!this.homeEntityId || !this.ecs.alive[this.homeEntityId]) { col.jobTimer[id] = 60; return false; }
    const h = this._entityTile(this.homeEntityId);
    const pt = this._entityTile(id);
    if (this._colonistNearHome(id, 1.9)) {
      col.job[id] = job;
      col.destX[id] = h.tx; col.destY[id] = h.ty;
      col.jobTimer[id] = 0;
      this.colonistPaths.delete(id);
      return true;
    }
    const spot = this._adjacentFreeTile(h.tx, h.ty, pt.tx, pt.ty);
    if (!spot) return false;
    const path = findSmoothedPath(this.world, pt.tx, pt.ty, spot.tx, spot.ty, 2800, (tx, ty) => this.occupancy.has(`${tx},${ty}`));
    if (!path) return false;
    col.job[id] = job;
    col.destX[id] = spot.tx; col.destY[id] = spot.ty;
    col.jobTimer[id] = 0;
    this.colonistPaths.set(id, { path, index: 0 });
    return true;
  }

  _colonistNearHome(id, range) {
    if (!this.homeEntityId || !this.ecs.alive[this.homeEntityId]) return false;
    const p = this._entityTile(id);
    const h = this._entityTile(this.homeEntityId);
    return Math.hypot(p.tx - h.tx, p.ty - h.ty) <= range;
  }

  _followColonistPath(id, dt, speed) {
    const state = this.colonistPaths.get(id);
    if (!state || !state.path) return true;
    if (state.index >= state.path.length) { this.colonistPaths.delete(id); return true; }
    const col = this.ecs.component('colonist');
    const t = this.ecs.component('transform');
    const actor = this.ecs.component('actor');
    const pt = state.path[state.index];
    const px = t.x[id] / FP, py = t.y[id] / FP;
    const dx = pt.x + 0.5 - px, dy = pt.y + 0.5 - py;
    const dist = Math.hypot(dx, dy);
    const step = speed * dt;
    if (dist <= step + 0.05) {
      t.x[id] = Math.round((pt.x + 0.5) * FP);
      t.y[id] = Math.round((pt.y + 0.5) * FP);
      state.index++;
      if (state.index >= state.path.length) {
        this.colonistPaths.delete(id);
        actor.state[id] = ACTOR_STATE.idle;
        return true;
      }
      return false;
    }
    const speedFix = Math.max(1, Math.round(speed * FP * dt));
    const v = speedForDirection(dx, dy, speedFix);
    const radius = this.ecs.component('collider').r[id] || Math.round(FP * 0.28);
    const pos = this._moveEntity(id, v.vx, v.vy, radius);
    if (Math.abs(dx) > Math.abs(dy)) actor.dir[id] = dx < 0 ? 1 : 2;
    else actor.dir[id] = dy < 0 ? 3 : 0;
    actor.state[id] = ACTOR_STATE.walk;
    // Si la colisión nos deja atascados, se invalida la ruta y se reintenta.
    if (pos.stuck) {
      this.colonistPaths.delete(id);
      col.jobTimer[id] = 35;
      return false;
    }
    return false;
  }

  // ---------- enemigos ----------
  _systemEnemies(engine, dt) {
    const ids = this.ecs.query(['enemy', 'transform', 'health']);
    const e = this.ecs.component('enemy');
    const t = this.ecs.component('transform');
    const actor = this.ecs.component('actor');
    const hp = this.ecs.component('health');
    const pt = this.ecs.component('transform');
    const px = pt.x[this.playerId] / FP, py = pt.y[this.playerId] / FP;
    const dayness = this.getDayness();
    let count = ids.length;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!this.ecs.alive[id]) continue;
      if (e.cooldown[id] > 0) e.cooldown[id]--;
      if (actor.stateTimer[id] > 0) {
        actor.stateTimer[id]--;
        if (actor.stateTimer[id] === 0) actor.state[id] = ACTOR_STATE.idle;
      }
      if (hp.hp[id] <= 0) continue;
      const ex = t.x[id] / FP, ey = t.y[id] / FP;
      const dx = px - ex, dy = py - ey;
      const dist = Math.hypot(dx, dy);
      if (dist > 42) {
        this.ecs.destroy(id);
        count--;
        continue;
      }
      // El sol quema a los limos al amanecer.
      if (dayness > 0.62 && (this.tick % 60) === 0) {
        this._damageEnemy(id, 2, 'sun');
        if (!this.ecs.alive[id]) { count--; continue; }
      }
      const def = this.data.enemies.slime;
      if (dist < def.sight && lineOfSight(this.world, t.x[id], t.y[id], pt.x[this.playerId], pt.y[this.playerId], 14)) {
        if (dist > def.attackRange) {
          const speedFix = Math.max(1, Math.round(def.speed * FP * dt));
          const v = speedForDirection(dx, dy, speedFix);
          const radius = this.ecs.component('collider').r[id] || Math.round(FP * def.radius);
          this._moveEntity(id, v.vx, v.vy, radius);
          if (Math.abs(dx) > Math.abs(dy)) actor.dir[id] = dx < 0 ? 1 : 2;
          else actor.dir[id] = dy < 0 ? 3 : 0;
          actor.state[id] = ACTOR_STATE.walk;
        } else if (e.cooldown[id] <= 0) {
          e.cooldown[id] = Math.round(def.attackCooldown * 60);
          actor.state[id] = ACTOR_STATE.attack;
          actor.stateTimer[id] = 12;
          this._damagePlayer(def.damage, id);
        } else {
          actor.state[id] = ACTOR_STATE.idle;
        }
      } else if (actor.state[id] !== ACTOR_STATE.attack) {
        actor.state[id] = ACTOR_STATE.idle;
      }
    }
    if (count < 8) {
      this.enemySpawnTimer -= dt;
      if (this.enemySpawnTimer <= 0) {
        this.enemySpawnTimer = 2.4;
        if (dayness < 0.32 && this.timeOfDay > 0.75 || this.timeOfDay < 0.22) {
          this._spawnEnemyNearPlayer();
        }
      }
    }
  }

  _spawnEnemyAt(tx, ty) {
    const x = Math.round(Number(tx));
    const y = Math.round(Number(ty));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
    if (!this.world || !this.ecs) return 0;
    if (isSolidTile(this.world.tileForPhysics(x, y))) return 0;
    if (this.occupancy.has(`${x},${y}`)) return 0;
    const def = this.data.enemies.slime;
    const id = this.engine.spawnSprite({
      x: x + 0.5, y: y + 0.5, frame: 'slime0', layer: 1, shadow: 55, outline: 1,
      components: {
        actor: { kind: ACTOR_KIND.enemy, dir: 0, state: 0, stateTimer: 0, cooldown: 0 },
        health: { hp: def.hp, maxHp: def.hp },
        enemy: { kind: 0, cooldown: 0 },
        collider: { type: 0, r: Math.round(def.radius * FP), solid: 0 },
      },
    });
    if (id) this._sfx('spawn', x, y);
    return id;
  }

  _spawnEnemyNearPlayer() {
    const pt = this._entityTile(this.playerId);
    const angle = this.rng.next() * Math.PI * 2;
    const r = 7 + this.rng.next() * 6;
    return this._spawnEnemyAt(Math.round(pt.tx + Math.cos(angle) * r), Math.round(pt.ty + Math.sin(angle) * r));
  }

  _damageEnemy(id, amount, source) {
    if (!this.ecs.alive[id] || !this.ecs.has(id, 'health')) return false;
    const hp = this.ecs.component('health');
    if (hp.hp[id] <= 0) return false;
    hp.hp[id] -= Math.max(1, amount | 0);
    const s = this.ecs.component('sprite');
    s.flash[id] = 220;
    this.flashEntities.add(id);
    const t = this.ecs.component('transform');
    this.engine.particles.burst(t.x[id] / FP, t.y[id] / FP, {
      count: 5, speed: 1.8, color: [0.72, 0.58, 1, 1], life: 0.35, size: 7, frame: 'fx_spark', gravity: 1.8,
    });
    if (hp.hp[id] > 0) return false;
    // Muerte: se convierte en cadáver disolviéndose.
    const col = this.ecs.component('colonist');
    const a = this.ecs.component('actor');
    a.state[id] = ACTOR_STATE.dead;
    a.stateTimer[id] = 0;
    this.ecs.remove(id, 'enemy');
    this.ecs.remove(id, 'collider');
    this.ecs.set(id, 'dying', { ttl: 28, maxTtl: 28 });
    s.dissolve[id] = 1;
    if (source === 'player') {
      this.telemetry.counters.kills++;
      this.kills.slime = (this.kills.slime || 0) + 1;
      const def = this.data.enemies.slime;
      if (this.rng.next() < def.dropChance) {
        this.addItem(def.dropItem, 1);
        this._subtitle('+1 Gel de limo', 2);
      }
    }
    this._sfx('enemyDie', t.x[id] / FP, t.y[id] / FP);
    this._hudDirty = true;
    void col;
    return true;
  }

  // ---------- mundo, clima y tiempo ----------
  _systemWorld(engine, dt) {
    this.telemetry.playSeconds += dt;
    this.autosaveTimer -= dt;
    if (this.autosaveTimer <= 0) {
      this.autosaveTimer = 45;
      this.save(true);
    }
    this.timeOfDay += dt / this.dayLength;
    if (this.timeOfDay >= 1) {
      this.timeOfDay -= 1;
      this.day++;
      this.telemetry.counters.daysSurvived = Math.max(0, Math.trunc(Number(this.telemetry.counters.daysSurvived) || 0) + 1);
      this._hudDirty = true;
    }
    this.weather.timer -= dt;
    if (this.weather.timer <= 0) this._chooseNextWeather();

    // Relámpagos en tormenta.
    this.lightning = Math.max(0, this.lightning - dt * 4.5);
    if (this.weather.kind === 'storm') {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 2.2 + this.rng.next() * 5.5;
        this.lightning = 1;
        this.shake = Math.min(1.2, this.shake + 0.35);
        this._sfx('thunder');
        this._subtitle('Un relámpago ilumina la tormenta.', 1.8);
      }
    } else {
      this.lightningTimer = Math.max(1.5, this.lightningTimer);
    }

    // Luces de hogueras y antorchas con parpadeo determinista en el tick.
    const light = engine.ecs.component('light');
    for (const [id, rec] of this.buildings) {
      if (!this.ecs.alive[id]) continue;
      const def = this.data.buildings[rec.kind];
      if (!def || !def.light) continue;
      const phase = id * 1.71;
      const flick = 1 + Math.sin(engine.simTime * 7.3 + phase) * 0.07 + Math.sin(engine.simTime * 17.1 + phase * 0.7) * 0.04;
      light.intensity[id] = clamp(Math.round(def.light.intensity * flick), 0, 255);
    }
    const dayness = this.getDayness();
    if (dayness < 0.25) this.weather.timer = Math.min(this.weather.timer, 42);
  }

  _chooseNextWeather() {
    const roll = this.rng.next();
    let kind;
    if (roll < 0.38) kind = 'clear';
    else if (roll < 0.63) kind = 'cloudy';
    else if (roll < 0.86) kind = 'rain';
    else if (roll < 0.95) kind = 'storm';
    else kind = 'snow';
    if (kind === this.weather.kind) {
      kind = this.weather.kind === 'clear' ? 'cloudy' : 'clear';
    }
    this.weather.kind = kind;
    this.weather.timer = 32 + this.rng.next() * 42;
    this.lightningTimer = 2 + this.rng.next() * 4;
    this._subtitle(`El clima cambia: ${WEATHER_NAMES[kind]}.`, 3);
    this._toast(`Clima: ${WEATHER_NAMES[kind]}${kind === 'storm' ? ' · cuidado con los rayos' : ''}`);
    this._sfx(kind === 'storm' || kind === 'rain' ? 'rain' : 'wind');
    this._hudDirty = true;
  }

  _systemEffects(engine, dt) {
    // Disolución de cadáveres.
    const dids = engine.ecs.query(['dying']);
    const d = engine.ecs.component('dying');
    const s = engine.ecs.component('sprite');
    for (let i = 0; i < dids.length; i++) {
      const id = dids[i];
      d.ttl[id] -= 1;
      if (d.ttl[id] <= 0) {
        this.flashEntities.delete(id);
        engine.ecs.destroy(id);
        continue;
      }
      const t = 1 - d.ttl[id] / Math.max(1, d.maxTtl[id]);
      s.dissolve[id] = Math.round(t * 255);
    }
    for (const id of [...this.flashEntities]) {
      if (!engine.ecs.alive[id] || !engine.ecs.has(id, 'sprite')) { this.flashEntities.delete(id); continue; }
      s.flash[id] = Math.max(0, s.flash[id] - Math.max(1, Math.round(dt * 900)));
      if (s.flash[id] <= 0) this.flashEntities.delete(id);
    }
    if (this.dialogue && (!Number.isFinite(this.dialogue.ttl) || this.dialogue.ttl <= 0)) void d;
  }

  _systemStreaming(engine, dt) {
    this.streamCooldown -= dt;
    if (this.streamCooldown > 0) return;
    this.streamCooldown = 0.16;
    const p = this._entityTile(this.playerId);
    engine.stream.pump(p.tx, p.ty, 6);
    this.telemetry.counters.chunksLoaded = engine.stream.stats.loaded;
  }

  // ---------- movimiento y colisiones con entidades ----------
  _moveEntity(id, vx, vy, radius, options = {}) {
    const ecs = this.ecs;
    const t = ecs.component('transform');
    if (!ecs.alive[id]) return { x: 0, y: 0, stuck: true };
    const ox = t.x[id], oy = t.y[id];
    let x = ox + vx, y = oy + vy;
    for (let iter = 0; iter < 2; iter++) {
      const tileRes = collideCircleWorld(this.world, x, y, radius, options);
      x = tileRes.x; y = tileRes.y;
      const entRes = this._collideSolidEntities(id, x, y, radius);
      x = entRes.x; y = entRes.y;
      const mapRes = this.mapPhysics.collideCircle(id, x, y, radius);
      if (mapRes) { x = mapRes.x; y = mapRes.y; }
    }
    t.x[id] = x;
    t.y[id] = y;
    const dx = x - ox, dy = y - oy;
    const moved = Math.abs(dx) + Math.abs(dy);
    const stuck = moved < Math.abs(vx) + Math.abs(vy) * 0.25 && (vx !== 0 || vy !== 0);
    return { x, y, stuck: false && stuck };
  }

  _collideSolidEntities(skipId, px, py, radius) {
    const ecs = this.ecs;
    const ids = ecs.query(['transform', 'collider']);
    const t = ecs.component('transform');
    const c = ecs.component('collider');
    let x = px, y = py;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (id === skipId || !c.solid[id]) continue;
      const cx = t.x[id], cy = t.y[id];
      if (Math.abs(cx - x) > radius + Math.max(c.w[id], c.r[id] * 2) + FP) continue;
      if (c.type[id] === 0) {
        const rr = radius + c.r[id];
        let dx = x - cx, dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        if (d2 === 0) { x += radius; continue; }
        const d = Math.trunc(Math.sqrt(d2));
        const push = rr - d;
        x += Math.trunc((dx * push) / d);
        y += Math.trunc((dy * push) / d);
      } else {
        const hw = c.w[id] >> 1, hh = c.h[id] >> 1;
        const bx = cx - hw, by = cy - hh;
        const nx = clamp(x, bx, bx + hw * 2);
        const ny = clamp(y, by, by + hh * 2);
        let dx = x - nx, dy = y - ny;
        let d2 = dx * dx + dy * dy;
        if (d2 >= radius * radius) continue;
        if (d2 > 0) {
          const d = Math.trunc(Math.sqrt(d2));
          const push = radius - d;
          x += Math.trunc((dx * push) / d);
          y += Math.trunc((dy * push) / d);
        } else {
          const left = x - bx, right = bx + hw * 2 - x, top = y - by, bottom = by + hh * 2 - y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) x = bx - radius;
          else if (m === right) x = bx + hw * 2 + radius;
          else if (m === top) y = by - radius;
          else y = by + hh * 2 + radius;
        }
      }
    }
    return { x, y };
  }

  // ---------- diálogo, guardado y HUD ----------
  _openElderDialogue() {
    const available = this.questManager.available();
    const active = this.questManager.active();
    const choices = [];
    for (const q of available) {
      choices.push({
        label: `Aceptar: ${q.title}`,
        action: () => {
          this.questManager.accept(q.id);
          this._toast(`Misión aceptada: ${q.title}`);
          this._sfx('quest');
          this.updateQuests();
        },
      });
    }
    choices.push({ label: 'Adiós', action: () => {} });
    let text;
    if (available.length) {
      text = 'Bienvenido, forastero. Las tierras de Void2D necesitan manos. ¿Aceptarás uno de mis encargos?';
    } else if (active.length) {
      text = 'Sigue tu misión. El diario de la izquierda te recuerda lo que falta. Cuando termines, tráeme la buena noticia.';
    } else {
      text = 'La colonia respira tranquila gracias a ti. Explora, construye y cuida de los colonos.';
    }
    this.dialogue = { speaker: 'Anciano', text, choices, ttl: 0 };
    if (this.hooks.openDialogue) this.hooks.openDialogue(this.dialogue);
    this._sfx('dialogue');
  }

  chooseDialogue(index) {
    if (!this.dialogue) return;
    const choice = this.dialogue.choices[index];
    this.dialogue = null;
    if (this.hooks.closeDialogue) this.hooks.closeDialogue();
    if (choice && typeof choice.action === 'function') choice.action();
    this._hudDirty = true;
  }

  closeDialogue() {
    this.dialogue = null;
    if (this.hooks.closeDialogue) this.hooks.closeDialogue();
  }

  // Experiencia y nivel del jugador: nivel = 1 + floor(exp / 100).
  _syncPlayerLevel() {
    const exp = Math.max(0, Math.trunc(Number(this.playerExp) || 0));
    this.playerExp = exp;
    this.playerLevel = 1 + Math.floor(exp / 100);
    return this.playerLevel;
  }

  addPlayerExp(n) {
    const delta = Math.trunc(Number(n) || 0);
    this.playerExp = Math.max(0, Math.trunc(Number(this.playerExp) || 0) + delta);
    this._syncPlayerLevel();
    this._hudDirty = true;
    return this.playerExp;
  }

  serialize() {
    const ecs = this.ecs;
    const t = ecs.component('transform');
    const col = ecs.component('colonist');
    const hp = ecs.component('health');
    const buildings = [];
    for (const rec of this.buildings.values()) buildings.push({ kind: rec.kind, tx: rec.tx, ty: rec.ty, opened: rec.opened });
    const colonists = [];
    for (const id of this.colonistIds) {
      if (!ecs.alive[id] || !ecs.has(id, 'colonist')) continue;
      colonists.push({
        name: this.colonistNames.get(id) || 'Colono',
        x: t.x[id], y: t.y[id], role: col.role[id], priority: col.priority[id],
        hunger: col.hunger[id], energy: col.energy[id],
      });
    }
    return {
      seed: this.engine.seed,
      world: this.world.serialize(),
      timeOfDay: this.timeOfDay,
      day: this.day,
      weather: { kind: this.weather.kind, timer: this.weather.timer },
      inventory: { ...this.inventory },
      hotbarItems: [...this.hotbarItems],
      selectedSlot: this.selectedSlot,
      stockpile: { ...this.stockpile },
      removedResources: Array.from(this.removedResources),
      buildings,
      player: {
        x: t.x[this.playerId], y: t.y[this.playerId],
        hunger: this.playerHunger, energy: this.playerEnergy,
        exp: this.playerExp, level: this.playerLevel,
      },
      health: hp.hp[this.playerId],
      spawn: { ...this.spawn },
      colonists,
      quests: this.questManager.serialize(),
      kills: { ...this.kills },
      telemetry: { ...this.telemetry.counters, playSeconds: this.telemetry.playSeconds },
      particlePresets: this.getParticlePresets(),
    };
  }

  save(silent = false) {
    if (!this.engine) return false;
    const ok = this.saveManager.save(this.serialize());
    if (!silent) {
      this._toast(ok ? 'Partida guardada.' : 'No se pudo guardar en este navegador.');
      this._sfx(ok ? 'save' : 'error');
    }
    return ok;
  }

  getHudState() {
    const ecs = this.ecs;
    const hp = ecs.component('health');
    const selectedId = this.getSelectedItem();
    const selectedDef = selectedId ? this.data.items[selectedId] : null;
    const p = this.ecs?.alive[this.playerId] ? this._entityTile(this.playerId) : this.spawn;
    const hour = Math.floor(this.timeOfDay * 24);
    const minute = Math.floor((this.timeOfDay * 24 - hour) * 60);
    const timeText = `Día ${this.day} · ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const hpNow = this.ecs?.alive[this.playerId] ? hp.hp[this.playerId] : 100;
    return {
      fps: this.engine?.fps || 60,
      frameMs: this.engine?.frameMs || 16.7,
      entities: ecs?.aliveCount || 0,
      chunks: this.stream?.stats.loaded || 0,
      drawCalls: this.engine?.renderer?.drawCalls || 0,
      timeText,
      weatherText: WEATHER_NAMES[this.weather.kind] || this.weather.kind,
      seed: this.engine?.seed || this.world?.seed || 0,
      health: hpNow,
      maxHealth: this.ecs?.alive[this.playerId] ? hp.maxHp[this.playerId] : 100,
      hunger: Math.round(this.playerHunger),
      energy: Math.round(this.playerEnergy),
      hotbar: this.getHotbarSlots(),
      selectedSlot: this.selectedSlot,
      selectedItem: selectedId,
      selectedName: selectedDef?.name || 'Manos',
      selectedHint: this.buildMode
        ? 'Modo construcción: clic para colocar · B cancelar'
        : (selectedDef?.hint || (selectedDef?.tool ? `Herramienta: ${selectedDef.tool}` : selectedDef?.food ? 'E: comer' : 'E: interactuar')),
      buildMode: this.buildMode,
      spectating: this.spectating,
      spectateTarget: (this.spectateTarget() || {}).name || '',
      spectateTargetId: this.spectateTargetId,
      spectateCount: this.spectateTargets.length,
      spectateZoom: Number.isFinite(this.spectateZoom) ? this.spectateZoom : this.cameraZoom,
      spectateZoomMin: SPECTATE_ZOOM_MIN,
      spectateZoomMax: SPECTATE_ZOOM_MAX,
      paused: this.engine?.paused || false,
      quests: this.getQuestsForHud(),
      colonists: this.getColonistsInfo(),
      stockpile: { ...this.stockpile },
      craftOpen: false,
      playerTile: p,
      dayness: this.getDayness(),
      weatherKind: this.weather.kind,
      hasSave: !!this.saveManager,
      profiler: this.engine?.profiler?.report() || null,
      telemetry: { ...this.telemetry.counters, playSeconds: this.telemetry.playSeconds },
      buildItems: Object.values(this.data.items).filter((d) => d.buildable).map((d) => d.name),
    };
  }

  getQuestsForHud() {
    const ctx = {
      itemCount: (id) => this.countItem(id),
      buildingCount: (id) => this.countBuilding(id),
      killCount: (id) => this.countKill(id),
      sensorCount: (id) => this.countSensor(id),
    };
    return this.questManager.list().map((q) => {
      let objectives = [];
      if (q.objectives.length) {
        objectives = q.objectives.map((o) => {
          const count = o.count || 1;
          let have = 0;
          if (o.type === 'item') have = ctx.itemCount(o.id);
          else if (o.type === 'place') have = ctx.buildingCount(o.id);
          else if (o.type === 'kill') have = ctx.killCount(o.id);
          else if (o.type === 'sensor') have = ctx.sensorCount(o.id);
          const name = o.type === 'item' ? (this.data.items[o.id]?.name || o.id)
            : o.type === 'place' ? (this.data.buildings[o.id]?.name || o.id)
            : o.id;
          const verb = o.type === 'item' ? 'Consigue' : o.type === 'place' ? 'Coloca'
            : o.type === 'sensor' ? 'Activa' : 'Derrota';
          return { label: `${verb} ${name}`, have: Math.min(have, count), count };
        });
      }
      return {
        id: q.id, title: q.title, description: q.description, state: q.state, mod: q.mod,
        objectives,
        reward: (q.rewards || []).map((r) => `${this.data.items[r.item]?.name || r.item} ×${r.count}`).join(', '),
      };
    }).filter((q) => q.state !== 'available' || q.mod);
  }

  getCraftState() {
    const recipes = [];
    for (const r of Object.values(this.data.recipes)) {
      const outDef = this.data.items[r.output];
      if (!outDef) continue;
      const stationOk = this._nearStation(r.station);
      const inputs = Object.entries(r.inputs).map(([id, count]) => ({
        id, name: this.data.items[id]?.name || id, count, have: this.countItem(id),
        frame: this.getItemFrame(id),
      }));
      const can = stationOk && inputs.every((i) => i.have >= i.count);
      const stationName = r.station === 'hand' ? 'A mano' : (this.data.buildings[r.station]?.name || r.station);
      recipes.push({ id: r.id, output: r.output, count: r.count, name: outDef.name, frame: this.getItemFrame(r.output), inputs, station: r.station, stationName, stationOk, can });
    }
    recipes.sort((a, b) => (a.station === 'hand' ? 0 : 1) - (b.station === 'hand' ? 0 : 1) || a.name.localeCompare(b.name));
    return { recipes, selected: this.getSelectedItem(), inventory: { ...this.inventory } };
  }

  getColonistsInfo() {
    const list = [];
    const col = this.ecs.component('colonist');
    for (const id of this.colonistIds) {
      if (!this.ecs.alive[id] || !this.ecs.has(id, 'colonist')) continue;
      list.push({
        id, name: this.colonistNames.get(id) || 'Colono',
        role: col.role[id], roleName: ROLE_NAMES[col.role[id]] || 'Recolector',
        priority: col.priority[id], priorityName: PRIORITY_NAMES[col.priority[id]] || 'Normal',
        hunger: Math.round(col.hunger[id]), energy: Math.round(col.energy[id]),
        job: col.job[id], jobName: JOB_NAMES[col.job[id]] || 'Inactivo',
        carryCount: col.carryCount[id] || 0,
        carryItem: this.itemId(col.carryItem[id]) || '',
      });
    }
    return list;
  }

  cycleColonistRole(id) {
    const col = this.ecs.component('colonist');
    if (!this.ecs.alive[id] || !this.ecs.has(id, 'colonist')) return;
    this._colonistClearingJob(id);
    col.role[id] = (col.role[id] + 1) % COLONIST_ROLES.length;
    col.jobTimer[id] = 15;
    this._hudDirty = true;
  }

  cycleColonistPriority(id) {
    const col = this.ecs.component('colonist');
    if (!this.ecs.alive[id] || !this.ecs.has(id, 'colonist')) return;
    col.priority[id] = (col.priority[id] + 1) % 3;
    this._hudDirty = true;
  }

  getCraftRecipesPublic() {
    return this.getCraftState();
  }

  craftRecipe(id) {
    const r = this.data.recipes[id];
    if (!r) return false;
    if (!this._nearStation(r.station)) {
      const sn = r.station === 'hand' ? 'Mano' : (this.data.buildings[r.station]?.name || r.station);
      this._toast(`Necesitas estar cerca de: ${sn}.`);
      return false;
    }
    for (const [item, count] of Object.entries(r.inputs)) {
      if (this.countItem(item) < count) {
        this._toast(`Falta ${this.data.items[item]?.name || item}.`);
        return false;
      }
    }
    for (const [item, count] of Object.entries(r.inputs)) this.removeItem(item, count);
    this.addItem(r.output, r.count || 1);
    this._ensureHotbar();
    this.telemetry.counters.crafted++;
    this._sfx('craft');
    this._subtitle(`Fabricado: ${this.data.items[r.output]?.name || r.output}`, 2);
    this._toast(`Fabricado: ${this.data.items[r.output]?.name || r.output} ×${r.count || 1}`);
    this.updateQuests();
    this._hudDirty = true;
    return true;
  }

  _nearStation(station) {
    if (!station || station === 'hand') return true;
    const pt = this._entityTile(this.playerId);
    for (const rec of this.buildings.values()) {
      const def = this.data.buildings[rec.kind];
      if (!def || def.station !== station) continue;
      if (Math.hypot(rec.tx + 0.5 - (pt.tx + 0.5), rec.ty + 0.5 - (pt.ty + 0.5)) <= 3.1) return true;
    }
    return false;
  }

  // ---------- HUD helpers / telemetría / depuración ----------
  getDayness() {
    const angle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const elev = Math.sin(angle);
    return clamp((elev + 0.08) / 0.56, 0, 1);
  }

  getEnvironment() {
    const dayness = this.getDayness();
    const kind = this.weather.kind;
    const angle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const weatherDim = kind === 'storm' ? 0.55 : kind === 'rain' ? 0.82 : kind === 'cloudy' ? 0.9 : kind === 'snow' ? 0.88 : 1;
    const nightAmbient = [0.17, 0.225, 0.34];
    const dayAmbient = [0.74, 0.78, 0.7];
    const ambient = [
      (nightAmbient[0] + (dayAmbient[0] - nightAmbient[0]) * dayness) * weatherDim,
      (nightAmbient[1] + (dayAmbient[1] - nightAmbient[1]) * dayness) * weatherDim,
      (nightAmbient[2] + (dayAmbient[2] - nightAmbient[2]) * dayness) * weatherDim,
    ];
    const flash = this.lightning * 0.55;
    ambient[0] += flash; ambient[1] += flash * 0.95; ambient[2] += flash * 0.8;
    const sun = [
      (0.52 * dayness + 0.1 * (1 - dayness)) * weatherDim,
      (0.46 * dayness + 0.14 * (1 - dayness)) * weatherDim,
      (0.3 * dayness + 0.24 * (1 - dayness)) * weatherDim,
    ];
    const sunDir = [Math.cos(angle) * 0.8, dayness > 0.1 ? -0.55 : 0.55];
    const len = Math.hypot(sunDir[0], sunDir[1]) || 1;
    sunDir[0] /= len; sunDir[1] /= len;
    return {
      ambient, sunColor: sun, sunDir,
      bloom: (0.16 + 0.42 * (1 - dayness)) * (kind === 'storm' ? 0.7 : 1),
      clouds: 0.05 + (kind === 'cloudy' ? 0.12 : kind === 'rain' ? 0.18 : kind === 'storm' ? 0.25 : kind === 'snow' ? 0.16 : 0),
    };
  }

  getWind() {
    const w = windAt((this.engine?.seed || 1337) ^ 0x5117, this.tick | 0);
    return { x: w.x / 900, y: w.y / 900 };
  }

  _toast(text) {
    if (this.hooks.toast) this.hooks.toast(text);
  }

  _subtitle(text, seconds = 2.5) {
    if (this.hooks.subtitle) this.hooks.subtitle(text, seconds);
  }

  _sfx(name, x = null, y = null) {
    if (!this.audio) return;
    try {
      if (x !== null && this.audio.playAt) {
        const p = this._entityTile(this.playerId);
        this.audio.playAt(name, x, y, p.tx, p.ty);
      } else if (this.audio.play) {
        this.audio.play(name);
      }
    } catch (err) { /* el audio nunca debe romper la simulación */ }
  }

  _updateSelectedBuildHint() {
    if (this.hudDirty === undefined) this._hudDirty = true;
  }

  setWeather(kind) {
    if (!WEATHER_NAMES[kind]) return false;
    this.weather.kind = kind;
    this.weather.timer = 35 + this.rng.next() * 35;
    this._hudDirty = true;
    return true;
  }

  setTimeOfDay(t) {
    this.timeOfDay = ((Number(t) % 1) + 1) % 1;
    this._hudDirty = true;
  }

  getProfilerReport() {
    return this.engine?.profiler?.report() || null;
  }

  getTelemetry() {
    return { ...this.telemetry, counters: { ...this.telemetry.counters } };
  }

  // Aplica al juego las estadísticas de la sesión guardadas del proyecto para
  // continuar la partida donde estaba al recargar la página.
  applyTelemetryStats(stats = {}) {
    const c = this.telemetry.counters;
    c.daysSurvived = Math.max(0, Math.trunc(Number(stats.daysSurvived) || 0));
    c.kills = Math.max(0, Math.trunc(Number(stats.enemiesDefeated) || 0));
    c.crafted = Math.max(0, Math.trunc(Number(stats.itemsCrafted) || 0));
    c.harvested = Math.max(0, Math.trunc(Number(stats.resourcesCollected) || 0));
    this.telemetry.playSeconds = Math.max(0, Number(stats.timePlayed) || 0);
    this._hudDirty = true;
    return this.getTelemetry();
  }

  // Pone a cero los contadores de la sesión sin tocar el mundo ni el guardado.
  resetTelemetry() {
    const c = this.telemetry.counters;
    for (const key of Object.keys(c)) c[key] = 0;
    this.telemetry.playSeconds = 0;
    this.telemetry.sessionStart = nowMs();
    this._hudDirty = true;
    return this.getTelemetry();
  }

  // Un paso de la cámara normal: sigue al jugador con suavizado exponencial
  // y usa el zoom normal.
  _followCamera(cam, dt, x, y) {
    const follow = 1 - Math.exp(-dt * 8);
    cam.x += (x - cam.x) * follow;
    cam.y += (y - cam.y) * follow;
    cam.zoom = this.cameraZoom;
  }

  // Un paso de la cámara del espectador: si cambió el objetivo, desliza desde
  // la posición anterior hasta el nuevo en medio segundo (curva suave); si no,
  // sigue al jugador observado. El zoom es el del espectador, con sus límites.
  _spectateCameraStep(cam, dt, x, y) {
    const zoom = Number.isFinite(this.spectateZoom) ? this.spectateZoom : this.cameraZoom;
    const blend = Number.isFinite(this.spectateBlend) ? this.spectateBlend : 0;
    if (blend > 0) {
      const from = this.spectateFrom || {};
      const fx = Number.isFinite(from.x) ? from.x : cam.x;
      const fy = Number.isFinite(from.y) ? from.y : cam.y;
      const t = Math.max(0, Math.min(SPECTATE_BLEND_S, SPECTATE_BLEND_S - blend + dt));
      const u = t / SPECTATE_BLEND_S;
      const k = u * u * (3 - 2 * u);
      cam.x = fx + (x - fx) * k;
      cam.y = fy + (y - fy) * k;
      this.spectateBlend = Math.max(0, blend - dt);
      if (this.spectateBlend === 0) this.spectateFrom = null;
    } else {
      const follow = 1 - Math.exp(-dt * 8);
      cam.x += (x - cam.x) * follow;
      cam.y += (y - cam.y) * follow;
    }
    cam.zoom = Number.isFinite(zoom) ? zoom : this.cameraZoom;
  }

  // Guarda las posiciones de todos los transform al principio de cada paso fijo:
  // el render interpola entre esta foto y el estado actual con el alpha del motor.
  _snapshotTransforms() {
    const t = this.ecs?.component?.('transform');
    if (!t || !t.x) return;
    const size = t.x.length;
    let prev = this._interpPrev;
    if (!prev || prev.x.length < size) {
      const cap = Math.max(size, t.x.length);
      prev = this._interpPrev = {
        x: new Float64Array(cap),
        y: new Float64Array(cap),
        valid: new Uint8Array(cap),
      };
    }
    prev.valid.fill(0, 0, size);
    const alive = this.ecs.alive;
    for (let i = 0; i < size; i++) {
      prev.x[i] = t.x[i];
      prev.y[i] = t.y[i];
      if (alive ? alive[i] : t.x[i] !== 0 || t.y[i] !== 0) prev.valid[i] = 1;
    }
  }

  // ---------- presentación (frame) ----------
  frame(engine, dt, alpha) {
    if (!this.ready) return;
    const mix = Math.max(0, Math.min(1, Number.isFinite(Number(alpha)) ? Number(alpha) : 1));
    const cam = engine.camera;
    const t = this.ecs.component('transform');
    let pt = t.x[this.playerId] / FP, py = t.y[this.playerId] / FP;
    // La cámara sigue al jugador en su posición interpolada, igual que el sprite.
    const prev = this._interpPrev;
    if (mix < 1 && prev && prev.valid?.[this.playerId]) {
      pt = (prev.x[this.playerId] + (t.x[this.playerId] - prev.x[this.playerId]) * mix) / FP;
      py = (prev.y[this.playerId] + (t.y[this.playerId] - prev.y[this.playerId]) * mix) / FP;
    }
    // En modo espectador la cámara sigue al jugador observado de la sala,
    // deslizando al cambiar de objetivo y con su zoom propio.
    if (this.spectating) {
      const target = this.spectateTarget();
      let pos = null;
      if (target && this.hooks.spectatePos) {
        try { pos = this.hooks.spectatePos(target.id); } catch (err) { pos = null; }
      }
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) { pt = pos.x; py = pos.y; }
      this._spectateCameraStep(cam, dt, pt, py);
    } else {
      this._followCamera(cam, dt, pt, py);
    }
    this.shake *= Math.exp(-dt * 5.5);
    if (this.shake < 0.002) this.shake = 0;
    cam.shakeX = Math.sin(engine.simTime * 74) * this.shake * 9;
    cam.shakeY = Math.cos(engine.simTime * 63) * this.shake * 7;

    // Partículas y clima: presentación pura, no modifica la simulación.
    const wind = this.getWind();
    engine.particles.setWind(wind.x, wind.y);
    engine.particles.update(dt, this.world);
    const viewW = engine.renderer.cssWidth / (32 * this.cameraZoom);
    const viewH = engine.renderer.cssHeight / (32 * this.cameraZoom);
    const wkind = this.weather.kind;
    if ((wkind === 'rain' || wkind === 'storm' || wkind === 'snow') && !engine.paused) {
      const strength = (wkind === 'storm' ? 1.7 : wkind === 'rain' ? 1.15 : 0.85) * Math.min(1.2, dt * 60);
      engine.particles.emitWeather(wkind === 'storm' ? 'rain' : wkind, { x: cam.x, y: cam.y }, viewW, viewH, strength, { x: wind.x * 3.5, y: 0 });
    }
    this.fireFxTimer -= dt;
    if (this.fireFxTimer <= 0) {
      this.fireFxTimer = 0.075;
      for (const [id, rec] of this.buildings) {
        if (!this.ecs.alive[id]) continue;
        if (rec.kind === 'campfire') {
          engine.particles.emit({
            x: rec.tx + 0.5 + (this.rng.next() - 0.5) * 0.25, y: rec.ty + 0.42,
            vx: wind.x * 0.25 + (this.rng.next() - 0.5) * 0.35, vy: -0.75 - this.rng.next() * 0.5,
            life: 1.6 + this.rng.next() * 1.2, size: 12 + this.rng.next() * 8,
            frame: 'fx_smoke', color: [0.64, 0.69, 0.67, 0.32], gravity: -0.6, drag: 0.8,
            windFactor: 1.0, glow: 0.15,
          });
          engine.particles.emit({
            x: rec.tx + 0.5 + (this.rng.next() - 0.5) * 0.35, y: rec.ty + 0.45,
            vx: (this.rng.next() - 0.5) * 0.7, vy: -0.9 - this.rng.next() * 0.6,
            life: 0.5 + this.rng.next() * 0.4, size: 5 + this.rng.next() * 4,
            frame: 'fx_spark', color: [1, 0.65, 0.28, 0.9], gravity: -0.35, drag: 0.6, glow: 2.0,
          });
        } else if (rec.kind === 'torch' && this.rng.next() < 0.16) {
          engine.particles.emit({
            x: rec.tx + 0.5, y: rec.ty + 0.35, vx: (this.rng.next() - 0.5) * 0.3, vy: -0.45,
            life: 0.35, size: 5, frame: 'fx_spark', color: [1, 0.74, 0.38, 0.8], gravity: -0.2, glow: 2.0,
          });
        }
      }
    }
    this.ambientFxTimer -= dt;
    if (this.ambientFxTimer <= 0 && !engine.paused) {
      this.ambientFxTimer = 0.32;
      const dayness = this.getDayness();
      if (dayness < 0.28 && this.rng.next() < 0.7) {
        const x = cam.x + (this.rng.next() - 0.5) * viewW;
        const y = cam.y + (this.rng.next() - 0.5) * viewH;
        if (!isSolidTile(this.world.tileForPhysics(Math.floor(x), Math.floor(y)))) engine.particles.ambientFirefly(x, y);
      } else if (dayness > 0.35 && this.rng.next() < 0.5) {
        const x = cam.x + (this.rng.next() - 0.5) * viewW;
        const y = cam.y + (this.rng.next() - 0.5) * viewH;
        if (!isSolidTile(this.world.tileForPhysics(Math.floor(x), Math.floor(y)))) engine.particles.ambientLeaf(x, y);
      }
    }

    this._updateActorSprites(engine);
    this._updateBuildingSprites(engine);
    this._updateGhost(engine);

    const env = this.getEnvironment();
    engine.renderer.beginFrame({ camera: cam, environment: env, ecs: this.ecs, time: engine.simTime });
    engine.renderer.drawTiles(this.world, engine.simTime);
    engine.renderer.drawECSSprites(this.ecs, dt, mix, prev);
    engine.renderer.drawRoofTiles?.(this.world, engine.simTime);
    engine.renderer.drawParticles(engine.particles);
    engine.renderer.endFrame();
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      if (this.hooks.updateHud) this.hooks.updateHud(this.getHudState());
    }
  }

  _updateActorSprites(engine) {
    const ids = engine.ecs.query(['transform', 'sprite', 'actor']);
    const a = engine.ecs.component('actor');
    const s = engine.ecs.component('sprite');
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const kind = a.kind[id];
      const state = a.state[id];
      const dir = a.dir[id] || 0;
      let frameName;
      if (kind === ACTOR_KIND.enemy) {
        const f = (state === ACTOR_STATE.walk || state === ACTOR_STATE.attack)
          ? Math.floor(engine.simTime * 6 + id) % 2 : 0;
        frameName = `slime${f}`;
      } else {
        const who = kind === ACTOR_KIND.player ? 'player' : kind === ACTOR_KIND.elder ? 'elder' : 'colonist';
        let step = 0;
        if (state === ACTOR_STATE.walk) step = Math.floor(engine.simTime * 8.5 + id) % 2;
        else if (state === ACTOR_STATE.attack) step = 1;
        frameName = `${who}_${DIR_NAMES[dir] || 'down'}${step}`;
      }
      const fid = engine.atlas.frameId(frameName);
      if (fid !== undefined) s.frame[id] = fid;
    }
  }

  _updateBuildingSprites(engine) {
    const s = engine.ecs.component('sprite');
    for (const [id, rec] of this.buildings) {
      if (!engine.ecs.alive[id]) continue;
      if (rec.kind === 'campfire') {
        s.frame[id] = engine.atlas.frameId(`campfire${Math.floor(engine.simTime * 6 + id) % 4}`);
      } else if (rec.kind === 'door') {
        s.frame[id] = engine.atlas.frameId(rec.opened ? 'door1' : 'door0');
      }
      // pequeña animación de "respiración" de antorchas
      if (rec.kind === 'torch') s.frame[id] = engine.atlas.frameId('torch');
    }
  }

  _updateGhost(engine) {
    if (!this.ghostId || !engine.ecs.alive[this.ghostId]) return;
    const s = engine.ecs.component('sprite');
    const t = engine.ecs.component('transform');
    const def = this.getSelectedItemDef();
    if (!this.buildMode || !def || !def.buildable) {
      s.alpha[this.ghostId] = 0;
      return;
    }
    const mouse = engine.input.mouse;
    if (!mouse.inside) { s.alpha[this.ghostId] = 0; return; }
    const w = engine.renderer.screenToWorld(mouse.x, mouse.y);
    const tx = Math.floor(w.x), ty = Math.floor(w.y);
    const pt = this._entityTile(this.playerId);
    const ok = Math.hypot(tx - pt.tx, ty - pt.ty) <= 6.0 && (def.floorTile !== undefined ? this._canPlaceAt(tx, ty, true) : this._canPlaceAt(tx, ty, false));
    t.x[this.ghostId] = Math.round((tx + 0.5) * FP);
    t.y[this.ghostId] = Math.round((ty + 0.5) * FP);
    s.alpha[this.ghostId] = 175;
    s.unlit[this.ghostId] = 1;
    s.tint[this.ghostId] = ok ? 0x9fffc2ff : 0xff9a9aff;
  }
}

export { ROLE_NAMES, PRIORITY_NAMES, WEATHER_NAMES, COLONIST_ROLES };
