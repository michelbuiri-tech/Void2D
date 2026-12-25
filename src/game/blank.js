// Proyecto 2D vacío: escenas con objetos jerárquicos, sprites importados,
// cámara y guardado. No crea SampleGame, ni su mundo procedural, ni HUD,
// misiones o mods.
import { FP, TURNS } from '../core/fixed.js';
import { SaveManager } from '../core/save.js';
import { createData } from './data.js';
import { PROJECT_KEY } from '../studio/project-store.js';
import { PROJECT_MODE_BLANK } from '../studio/project-mode.js';
import { AnimStateMachine, normalizeAnimMachine } from '../core/anim-state-machine.js';
import { normalizeParticlePresets, particlePresetBurstOptions } from '../core/particle-presets.js';
import {
  SCENE_BACKGROUND_DEFAULT, SCENE_CAMERA_ZOOM_MIN, SCENE_CAMERA_ZOOM_MAX,
  SCENE_OBJECT_LIMIT, SCENE_BACKGROUND_LAYERS_LIMIT,
  defaultSceneDefinition, defaultSceneState, normalizeSceneLibrary,
  resolveSceneRenderObjects, findSceneByRef, findObjectById,
  objectSubtreeIds, siblingsOf, uniqueNameInList, normalizeAngleDegrees, cleanSceneName,
  prefabRootPart, findPrefabByRef, findPrefabCycle,
} from '../core/scene-tree.js';
import {
  normalizeCharacter, normalizeCollider, normalizeCameraFollow,
  DEFAULT_CHARACTER, DEFAULT_COLLIDER, DEFAULT_CAMERA_FOLLOW,
} from '../core/character.js';
import {
  PROJECT_ACTIONS, defaultProjectActions, normalizeActionBindings,
  defaultProjectActions2, normalizePlayer2Bindings,
} from '../core/actions.js';
import {
  normalizeRuleGraphState, validateRuleGraph, VisualRuleRuntime, isRuleLikeKind,
} from '../core/visual-rules.js';
import {
  normalizeDialogueLibrary, DialogueRuntime, initialDialogueId, findDialogue, normalizeDialogueLocale,
} from '../core/dialogues.js';

export const BLANK_MOVE_SPEED = 4.5;
export const BLANK_SPRITE_LIMIT = SCENE_OBJECT_LIMIT;
export const BLANK_CAMERA_ZOOM_MIN = SCENE_CAMERA_ZOOM_MIN;
export const BLANK_CAMERA_ZOOM_MAX = SCENE_CAMERA_ZOOM_MAX;
export const BLANK_BACKGROUND_DEFAULT = SCENE_BACKGROUND_DEFAULT;
const SANDBOX_EVENT_LIMIT = 32;
const RESOURCE_REF_FIELDS = ['image', 'imageResourceId', 'imageId', 'sound', 'soundId', 'audio', 'audioId', 'clip', 'font', 'fontId', 'script', 'scriptId'];

function copyResourceFields(source, target) {
  if (!source || !target) return target;
  for (const field of RESOURCE_REF_FIELDS) {
    if (typeof source[field] === 'string' && source[field]) target[field] = source[field];
  }
  return target;
}

function copyExtensionFields(source, target) {
  if (!source || !target) return target;
  if (source.ext && typeof source.ext === 'object') {
    try { target.ext = JSON.parse(JSON.stringify(source.ext)); }
    catch (err) { target.ext = { ...source.ext }; }
  }
  return target;
}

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

function rotationToTurn(degrees) {
  const deg = Number(degrees) || 0;
  return ((Math.round((deg / 360) * TURNS) % TURNS) + TURNS) % TURNS;
}

// Resolución de colisiones AABB por eje para el personaje controlado.
function resolveAxisX(px, py, dx, halfW, halfH, solids) {
  let nx = px + dx;
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (const s of solids) {
      if (Math.abs(nx - s.x) < halfW + s.halfW && Math.abs(py - s.y) < halfH + s.halfH) {
        if (dx > 0) nx = Math.min(nx, s.x - (halfW + s.halfW));
        else nx = Math.max(nx, s.x + (halfW + s.halfW));
        hit = true;
      }
    }
    if (!hit) break;
  }
  return nx;
}

function resolveAxisY(px, py, dy, halfW, halfH, solids) {
  let ny = py + dy;
  let hitDown = false;
  let hitUp = false;
  if (dy === 0) return { y: ny, hitDown, hitUp };
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (const s of solids) {
      if (Math.abs(px - s.x) < halfW + s.halfW && Math.abs(ny - s.y) < halfH + s.halfH) {
        if (dy > 0) { ny = Math.min(ny, s.y - (halfH + s.halfH)); hitDown = true; }
        else { ny = Math.max(ny, s.y + (halfH + s.halfH)); hitUp = true; }
        hit = true;
      }
    }
    if (!hit) break;
  }
  return { y: ny, hitDown, hitUp };
}

function standingOnSolid(px, py, halfW, halfH, solids) {
  for (const s of solids) {
    if (Math.abs(px - s.x) >= halfW + s.halfW) continue;
    const foot = py + halfH;
    if (foot >= s.y - s.halfH - 0.001 && foot <= s.y - s.halfH + 0.03) return true;
  }
  return false;
}

export function defaultBlankScene() {
  return defaultSceneState();
}

// Acepta una escena antigua plana (name/background/camera/sprites) o el estado
// nuevo con varias escenas y objetos jerárquicos.
export function normalizeBlankScene(raw) {
  return normalizeSceneLibrary(raw);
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
    this.actionBindings = defaultProjectActions();
    this.actionBindings2 = defaultProjectActions2();
    this.coopEnabled = false;
    this.saveManager = new SaveManager(options.saveKey || 'probon.blank.save');
    this._autosaveAcc = 0;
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
    this.player2Id = 0;
    this.playerEnergy = 100;
    this.playerHunger = 100;
    this.playerExp = 0;
    this.playerLevel = 1;
    this.timeOfDay = 0.5;
    this.weather = { kind: 'clear', timer: 50 };
    this.day = 1;
    this.cameraZoom = 1.5;
    this.playSeconds = 0;
    this.hadSave = false;
    this.studioMode = false;
    this.testing = false;
    this.ready = false;
    this.extensionState = null;
    this.extensionData = {};
    this._hudDirty = false;
    this.engine = null;
    this.world = null;
    this.ecs = null;
    this.atlas = null;
    this.stream = null;
    this.scene = defaultBlankScene();
    this.ruleGraph = normalizeRuleGraphState({ nodes: [], edges: [], variables: {} });
    this.dialogueLibrary = normalizeDialogueLibrary(null);
    this.dialogueLocale = '';
    this._dialogueRuntime = null;
    this._dialogueLocalVars = {};
    this._dialogueCursor = 0;
    this._dialogueNodeKey = '';
    this._savedDialogueState = null;
    this.spriteAnimations = [];
    this._frameAnimations = new Map();
    this._animClips = new Map();
    this.animationMachines = new Map();
    this._spriteMachines = new Map();
    this.animParameters = {};
    this.particlePresets = normalizeParticlePresets(null);
    this.onSceneChange = null;
    this.testReturnSceneId = '';
    this.testSandbox = null;
    this.lastPrefabError = '';
    this._entities = new Map();
    this._entityBySprite = new Map();
    this._testPos = new Map();
    this._interpPrev = null;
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
    // El primer sistema guarda las posiciones previas para interpolar el dibujo.
    engine.addSystem('interpolación', () => this._snapshotTransforms());
    engine.addSystem('escena2d', (e, dt) => this._fixedStep(dt));
    const saved = this.saveManager.load();
    this.hadSave = !!saved;
    if (saved) this._applyLoadedSave(saved);
    engine.input?.setActionBindings?.(this.actionBindings, this.actionBindings2);
    engine.input?.setCoop?.(this.coopEnabled);
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    this.ready = true;
  }

  useProjectKeys(keys = {}) {
    if (keys.saveKey) this.saveManager = new SaveManager(String(keys.saveKey), this.saveManager?.storage || null);
    if (keys.projectKey) this.projectKey = String(keys.projectKey);
  }

  // Estado de extensiones del proyecto (datos compartidos con Studio): los
  // nodos de extensión leen y escriben aquí sus valores en tiempo de juego.
  setExtensionState(state = {}) {
    const raw = state && typeof state === 'object' ? state : {};
    this.extensionState = raw;
    this.extensionData = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : {};
    return this.extensionData;
  }

  getExtensionData() {
    return this.extensionData || {};
  }

  // Acciones del proyecto: teclado, mando y controles táctiles.
  getActionBindings() {
    return normalizeActionBindings(this.actionBindings);
  }

  setActionBindings(raw) {
    this.actionBindings = normalizeActionBindings(raw);
    this.engine?.input?.setActionBindings?.(this.actionBindings, this.actionBindings2);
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

  // Acciones propias del segundo jugador local (movimiento y salto).
  getPlayer2Bindings() {
    return normalizePlayer2Bindings(this.actionBindings2);
  }

  setPlayer2Bindings(raw) {
    this.actionBindings2 = normalizePlayer2Bindings(raw);
    const input = this.engine?.input;
    if (input && typeof input.setActionBindings2 === 'function') input.setActionBindings2(this.actionBindings2);
    else input?.setActionBindings?.(this.actionBindings, this.actionBindings2);
    return this.getPlayer2Bindings();
  }

  updatePlayer2Binding(action, patch = {}) {
    if (!PROJECT_ACTIONS.includes(action)) return null;
    const current = this.getPlayer2Bindings();
    const merge = patch && typeof patch === 'object' ? patch : {};
    return this.setPlayer2Bindings({
      ...current,
      [action]: { ...current[action], ...merge },
    });
  }

  isCoopEnabled() {
    return !!this.coopEnabled;
  }

  // Activa o desactiva el cooperativo local. Al activarlo sin un objeto válido
  // para el jugador 2, asigna otro objeto visible o añade una copia del
  // jugador 1 para que ambos aparezcan en la escena.
  setCoopEnabled(enabled, options = {}) {
    this.coopEnabled = !!enabled;
    if (this.coopEnabled && !(options && options.ensurePlayer === false)) this._ensureCoopPlayer();
    this.engine?.input?.setCoop?.(this.coopEnabled);
    return this.coopEnabled;
  }

  _ensureCoopPlayer() {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    if (!scene || !scene.objects.length) return '';
    const visible = resolveSceneRenderObjects(scene);
    if (!visible.length) return '';
    const p1 = visible.find((s) => s.id === scene.controlledId) || visible[0];
    if (scene.controlled2Id && scene.controlled2Id !== p1?.id && visible.some((s) => s.id === scene.controlled2Id)) {
      return scene.controlled2Id;
    }
    const other = visible.find((s) => s.id !== p1?.id);
    if (other) {
      scene.controlled2Id = other.id;
      this._commitScene(draft);
      return other.id;
    }
    const p1Obj = p1 ? findObjectById(scene, p1.id) : null;
    if (!p1Obj) return '';
    const used = this._usedObjectIds(draft);
    const id = this._nextObjectIdIn(used);
    const copy = {
      id,
      name: uniqueNameInList(scene.objects.map((o) => o.name), 'Jugador 2'),
      frame: p1Obj.frame,
      parentId: '',
      visible: true,
      order: siblingsOf(scene, '').reduce((max, s) => Math.max(max, s.order), -1) + 1,
      x: round3(finite(p1.x, 0) + 1, 1),
      y: round3(finite(p1.y, 0), 0),
      rotation: 0,
      character: normalizeCharacter(p1Obj.character, DEFAULT_CHARACTER),
      collider: normalizeCollider(p1Obj.collider, DEFAULT_COLLIDER),
      cameraFollow: normalizeCameraFollow(p1Obj.cameraFollow, DEFAULT_CAMERA_FOLLOW),
    };
    copyExtensionFields(p1Obj, copyResourceFields(p1Obj, copy));
    scene.objects.push(copy);
    scene.controlled2Id = id;
    this._commitScene(draft);
    return id;
  }

  setSecondControlledSprite(id) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    if (!scene) return false;
    const wanted = cleanText(id, 60);
    if (!wanted) {
      scene.controlled2Id = '';
      this._commitScene(draft);
      return true;
    }
    const obj = findObjectById(scene, wanted);
    if (!obj || !obj.visible || wanted === scene.controlledId) return false;
    scene.controlled2Id = wanted;
    this._commitScene(draft);
    return true;
  }

  // Diálogos ramificados del proyecto: biblioteca de conversaciones y runtime
  // de la conversación activa, con variables compartidas con las reglas.
  setDialogues(raw) {
    this.dialogueLibrary = normalizeDialogueLibrary(raw);
    if (this.testSandbox?.dialogueRuntime) {
      this.testSandbox.dialogueRuntime.setLibrary(this.dialogueLibrary);
    }
    if (this._dialogueRuntime) this._dialogueRuntime.setLibrary(this.dialogueLibrary);
    return this.getDialogues();
  }

  getDialogues() {
    return normalizeDialogueLibrary(this.dialogueLibrary);
  }

  // Variables de los diálogos: durante la prueba viven en el runtime de
  // reglas (así las condiciones leen el mismo valor que el juego); fuera de la
  // prueba se guardan en un mapa local inicializado con las del grafo.
  _dialogueVariableHost(sandbox = null) {
    if (sandbox) {
      const rules = sandbox.rules;
      return {
        getVariable: (name) => {
          if (rules && typeof rules.getVariable === 'function') return rules.getVariable(name);
          const value = Number(sandbox.dialogueVars?.[name]);
          return Number.isFinite(value) ? value : 0;
        },
        setVariable: (name, value) => {
          if (rules && typeof rules.setVariable === 'function') rules.setVariable(name, value);
          if (!sandbox.dialogueVars || typeof sandbox.dialogueVars !== 'object') sandbox.dialogueVars = {};
          sandbox.dialogueVars[name] = value;
        },
        changeScene: (ref) => {
          const before = this._activeScene(sandbox.scene)?.id || '';
          const ok = this._changeTestSandboxScene(sandbox, ref);
          if (ok) {
            const after = this._activeScene(sandbox.scene)?.id || '';
            if (after !== before && sandbox.rules) this._notifySandboxRuleScene(sandbox);
          }
          return ok;
        },
      };
    }
    const graphVars = normalizeRuleGraphState(this.ruleGraph).variables;
    if (!this._dialogueLocalVars || typeof this._dialogueLocalVars !== 'object') this._dialogueLocalVars = {};
    return {
      getVariable: (name) => {
        if (Object.prototype.hasOwnProperty.call(this._dialogueLocalVars, name)) return Number(this._dialogueLocalVars[name]) || 0;
        return Number(graphVars[name]) || 0;
      },
      setVariable: (name, value) => {
        this._dialogueLocalVars[name] = value;
      },
      changeScene: (ref) => this.changeScene(ref),
    };
  }

  _ensureDialogueRuntime() {
    if (this.testSandbox) {
      const sb = this.testSandbox;
      if (!sb.dialogueRuntime) {
        const graphVars = normalizeRuleGraphState(this.ruleGraph).variables;
        sb.dialogueVars = { ...graphVars };
        sb.dialogueRuntime = new DialogueRuntime(this.dialogueLibrary, {
          host: this._dialogueVariableHost(sb),
          locale: this.dialogueLocale,
        });
      } else {
        sb.dialogueRuntime.setLibrary(this.dialogueLibrary);
        sb.dialogueRuntime.setLocale?.(this.dialogueLocale);
      }
      return sb.dialogueRuntime;
    }
    if (!this._dialogueRuntime) {
      const graphVars = normalizeRuleGraphState(this.ruleGraph).variables;
      this._dialogueLocalVars = { ...graphVars };
      this._dialogueRuntime = new DialogueRuntime(this.dialogueLibrary, {
        variables: graphVars,
        host: this._dialogueVariableHost(),
        locale: this.dialogueLocale,
      });
    } else {
      this._dialogueRuntime.setLibrary(this.dialogueLibrary);
      this._dialogueRuntime.setLocale?.(this.dialogueLocale);
    }
    return this._dialogueRuntime;
  }

  setDialogueLocale(locale) {
    this.dialogueLocale = normalizeDialogueLocale(locale);
    if (this._dialogueRuntime) this._dialogueRuntime.setLocale?.(this.dialogueLocale);
    if (this.testSandbox?.dialogueRuntime) this.testSandbox.dialogueRuntime.setLocale?.(this.dialogueLocale);
    return this.dialogueLocale;
  }

  getDialogueLocale() { return this.dialogueLocale; }

  startDialogue(ref = '') {
    const runtime = this._ensureDialogueRuntime();
    const wanted = ref || initialDialogueId(this.dialogueLibrary);
    if (!wanted && !this.dialogueLibrary.dialogues.length) return this.getDialogueState();
    runtime.start(wanted);
    return this.getDialogueState();
  }

  _emptyDialogueState() {
    return {
      active: false, finished: false, dialogueId: '', dialogueName: '', nodeId: '',
      kind: '', speaker: '', text: '', portrait: '', options: [], step: 0, history: [], cursor: 0, error: '',
    };
  }

  getDialogueState() {
    const runtime = this.testSandbox?.dialogueRuntime || this._dialogueRuntime || null;
    if (!runtime) return this._emptyDialogueState();
    const state = runtime.getState();
    const options = Array.isArray(state.options) ? state.options : [];
    const sig = [
      state.dialogueId || '', state.nodeId || '', state.kind || '',
      options.map((opt) => opt.index).join(','),
    ].join('|');
    if (sig !== this._dialogueNodeKey) {
      this._dialogueNodeKey = sig;
      this._dialogueCursor = 0;
    }
    if (options.length) {
      this._dialogueCursor = Math.max(0, Math.min(options.length - 1, this._dialogueCursor | 0));
    } else {
      this._dialogueCursor = 0;
    }
    return { ...state, cursor: this._dialogueCursor, history: Array.isArray(state.history) ? state.history : [] };
  }

  isDialogueActive() {
    return !!this.getDialogueState().active;
  }

  moveDialogueCursor(delta = 1) {
    const state = this.getDialogueState();
    if (!state.active || state.kind !== 'choice' || !state.options.length) return state;
    const count = state.options.length;
    const step = Number(delta) >= 0 ? 1 : -1;
    this._dialogueCursor = ((this._dialogueCursor + step) % count + count) % count;
    return this.getDialogueState();
  }

  confirmDialogue() {
    const state = this.getDialogueState();
    if (!state.active) return state;
    if (state.kind === 'line') return this.advanceDialogue();
    if (state.kind !== 'choice') return state;
    const option = state.options[this._dialogueCursor];
    if (!option) return state;
    return this.chooseDialogue(option.index);
  }

  advanceDialogue() {
    const runtime = this.testSandbox?.dialogueRuntime || this._dialogueRuntime || null;
    if (!runtime) return this.getDialogueState();
    runtime.advance();
    return this.getDialogueState();
  }

  chooseDialogue(index) {
    const runtime = this.testSandbox?.dialogueRuntime || this._dialogueRuntime || null;
    if (!runtime) return this.getDialogueState();
    runtime.choose(index);
    return this.getDialogueState();
  }

  closeDialogue() {
    const runtime = this.testSandbox?.dialogueRuntime || this._dialogueRuntime || null;
    if (!runtime) return this.getDialogueState();
    runtime.close();
    this._dialogueNodeKey = '';
    this._dialogueCursor = 0;
    return this.getDialogueState();
  }

  // Comprueba si un objeto sólido de la escena se interpone entre dos puntos
  // (para no hablar con un NPC a través de una pared).
  _dialogueLineBlocked(active, from, to, ignoreIds) {
    const sb = this.testSandbox;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    for (const obj of active?.objects || []) {
      if (!obj || obj.visible === false || ignoreIds.has(obj.id)) continue;
      const col = obj.collider;
      if (!col || !col.enabled || !col.solid) continue;
      const pos = sb?.positions?.get(obj.id) || obj;
      const ox = finite(pos.x, 0);
      const oy = finite(pos.y, 0);
      const hw = Math.max(0.05, finite(col.width, 1) / 2);
      const hh = Math.max(0.05, finite(col.height, 1) / 2);
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      const axes = [
        [from.x, dx, ox - hw, ox + hw],
        [from.y, dy, oy - hh, oy + hh],
      ];
      for (const [origin, delta, lo, hi] of axes) {
        if (Math.abs(delta) < 1e-9) {
          if (origin < lo || origin > hi) { hit = false; break; }
          continue;
        }
        let a = (lo - origin) / delta;
        let b = (hi - origin) / delta;
        if (a > b) { const tmp = a; a = b; b = tmp; }
        t0 = Math.max(t0, a);
        t1 = Math.min(t1, b);
        if (t0 > t1) { hit = false; break; }
      }
      if (hit && t1 >= 0 && t0 <= 1) return true;
    }
    return false;
  }

  // Objeto visible de la escena activa con conversación asignada a menos de
  // `maxTiles` tiles del punto indicado y con la línea despejada. El objeto
  // controlado no cuenta.
  _dialogueTargetNear(x, y, maxTiles = 2) {
    const state = this._sceneState();
    const active = this._activeScene(state);
    if (!active || !Array.isArray(active.objects)) return null;
    const px = finite(x, 0);
    const py = finite(y, 0);
    const limit = Math.max(0.1, Number(maxTiles) > 0 ? Number(maxTiles) : 2);
    const maxD2 = limit * limit;
    const controlledId = this.testSandbox?.scene?.controlledId || this.scene?.controlledId || active.controlledId || '';
    let best = null;
    let bestD = maxD2;
    for (const obj of active.objects) {
      if (!obj || obj.visible === false) continue;
      const ref = typeof obj.dialogue === 'string' ? obj.dialogue.trim() : '';
      if (!ref) continue;
      if (controlledId && obj.id === controlledId) continue;
      if (!findDialogue(this.dialogueLibrary, ref)) continue;
      const pos = (this.testSandbox?.positions?.get(obj.id)) || { x: finite(obj.x, 0), y: finite(obj.y, 0) };
      const tx = finite(pos.x, 0);
      const ty = finite(pos.y, 0);
      const dx = tx - px;
      const dy = ty - py;
      const d2 = dx * dx + dy * dy;
      if (d2 > bestD) continue;
      const ignore = new Set([obj.id]);
      if (controlledId) ignore.add(controlledId);
      if (this._dialogueLineBlocked(active, { x: px, y: py }, { x: tx, y: ty }, ignore)) continue;
      bestD = d2;
      best = obj;
    }
    return best;
  }

  // Abre la conversación del objeto con diálogo más cercano al sprite indicado
  // (por defecto el controlado). Devuelve el estado o null si no hay ninguno.
  interactWithDialogue(spriteId = '') {
    const sb = this.testSandbox;
    const ctrlId = spriteId || (sb?.scene?.controlledId || this.scene?.controlledId || '');
    const sbPos = ctrlId && sb?.positions?.get(ctrlId);
    const sceneObj = ctrlId ? findObjectById(this._activeScene(this._sceneState()), ctrlId) : null;
    const pos = sbPos || (sceneObj ? { x: finite(sceneObj.x, 0), y: finite(sceneObj.y, 0) } : null);
    if (!pos) return null;
    const target = this._dialogueTargetNear(pos.x, pos.y, 2);
    if (!target) return null;
    return this.startDialogue(target.dialogue);
  }

  // Estado completo del diálogo para el guardado: variables del grafo y de los
  // diálogos, y la conversación activa con su nodo, paso y opciones visibles.
  getDialogueSaveState() {
    const state = this.getDialogueState();
    const vars = {};
    const graphVars = normalizeRuleGraphState(this.ruleGraph).variables;
    for (const [name, value] of Object.entries(graphVars)) vars[name] = Number(value) || 0;
    if (this._dialogueLocalVars && typeof this._dialogueLocalVars === 'object') {
      for (const [name, value] of Object.entries(this._dialogueLocalVars)) {
        if (Number.isFinite(Number(value))) vars[name] = Number(value);
      }
    }
    const sb = this.testSandbox;
    if (sb) {
      if (sb.rules && typeof sb.rules.getVariables === 'function') {
        for (const [name, value] of Object.entries(sb.rules.getVariables())) {
          if (Number.isFinite(Number(value))) vars[name] = Number(value);
        }
      }
      if (sb.dialogueVars && typeof sb.dialogueVars === 'object') {
        for (const [name, value] of Object.entries(sb.dialogueVars)) {
          if (Number.isFinite(Number(value))) vars[name] = Number(value);
        }
      }
    }
    return {
      version: 1,
      vars,
      active: !!state.active,
      dialogueId: state.active ? state.dialogueId || '' : '',
      nodeId: state.active ? state.nodeId || '' : '',
      step: state.active ? Math.max(0, Math.trunc(Number(state.step) || 0)) : 0,
      kind: state.active ? state.kind || '' : '',
      options: state.active ? (state.options || []).map((opt) => opt.index) : [],
      cursor: state.active ? this._dialogueCursor | 0 : 0,
    };
  }

  restoreDialogueState(saved) {
    if (!saved || typeof saved !== 'object') return false;
    const vars = saved.vars && typeof saved.vars === 'object' ? saved.vars : {};
    const graph = normalizeRuleGraphState(this.ruleGraph || { nodes: [], edges: [], variables: {} });
    let graphChanged = false;
    for (const [name, value] of Object.entries(vars)) {
      const n = Number(value);
      if (!Number.isFinite(n)) continue;
      graph.variables[name] = n;
      graphChanged = true;
    }
    if (graphChanged) this.ruleGraph = graph;
    const sb = this.testSandbox;
    if (sb && sb.rules) {
      if (typeof sb.rules.setVariable === 'function') {
        for (const [name, value] of Object.entries(vars)) sb.rules.setVariable(name, Number(value) || 0);
      }
      sb.dialogueVars = { ...(sb.dialogueVars || {}), ...vars };
    }
    this._dialogueLocalVars = { ...(this._dialogueLocalVars || {}), ...vars };
    let restored = false;
    if (saved.active && saved.dialogueId && saved.nodeId) {
      const runtime = this._ensureDialogueRuntime();
      if (runtime && typeof runtime.restore === 'function') {
        restored = !!runtime.restore({
          dialogueId: saved.dialogueId, nodeId: saved.nodeId,
          step: saved.step, options: saved.options,
        });
        this._dialogueNodeKey = '';
        const st = this.getDialogueState();
        const maxCursor = Math.max(0, (st.options?.length || 1) - 1);
        this._dialogueCursor = Math.max(0, Math.min(maxCursor, Math.trunc(Number(saved.cursor) || 0)));
      }
    }
    return restored;
  }

  // Reglas visuales del grafo de Studio: se ejecutan sobre la copia temporal
  // de la prueba, nunca sobre la escena guardada.
  setRuleGraph(raw) {
    this.ruleGraph = normalizeRuleGraphState(raw || { nodes: [], edges: [], variables: {} });
    return this.getRuleGraph();
  }

  getRuleGraph() {
    return normalizeRuleGraphState(this.ruleGraph);
  }

  _ruleValidationContext(state = this.scene) {
    const loaded = normalizeBlankScene(state);
    const active = this._activeScene(loaded);
    const objects = [];
    for (const scene of loaded.scenes || []) {
      for (const obj of scene.objects || []) {
        objects.push({ id: obj.id, name: obj.name, sceneId: scene.id, visible: obj.visible !== false });
      }
    }
    return {
      sceneId: active?.id || '',
      sceneObjects: active ? active.objects.map((o) => ({ id: o.id, name: o.name, visible: o.visible !== false })) : [],
      allObjects: objects,
      objects,
      scenes: (loaded.scenes || []).map((s) => ({ id: s.id, name: s.name })),
      prefabs: (loaded.prefabs || []).map((p) => ({ id: p.id, name: p.name })),
      controlledId: active?.controlledId || '',
    };
  }

  getRuleState() {
    const runtime = this.testSandbox?.rules || null;
    const graph = runtime ? runtime.graphState : normalizeRuleGraphState(this.ruleGraph);
    const hasRules = (graph.nodes || []).some((node) => isRuleLikeKind(node?.kind));
    const validation = hasRules
      ? validateRuleGraph(graph, this._ruleValidationContext(this.scene))
      : { ok: true, valid: true, issues: [], invalidEdgeKeys: [], invalidNodeIds: [] };
    if (!runtime) {
      return {
        active: false, running: false, variables: {}, activeNodeIds: [],
        issues: validation.issues, valid: validation.valid,
        transitions: 0, sceneId: this._activeScene(this.scene)?.id || '',
        trace: [], error: '',
      };
    }
    return {
      active: true, running: true,
      variables: runtime.getVariables(),
      activeNodeIds: runtime.getActiveNodeIds(),
      issues: validation.issues, valid: validation.valid,
      transitions: runtime.sceneTransitions,
      sceneId: runtime.sceneId,
      trace: runtime.trace.slice(-40),
      error: this.testSandbox?.ruleError || '',
    };
  }

  // Animaciones de hojas importadas (por ejemplo las horneadas desde RigLab):
  // asocia cada frame de una fila a su secuencia y FPS para reproducirla en el
  // juego como cualquier otro sprite.
  setSpriteAnimations(list) {
    const entries = [];
    const frameMap = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || typeof raw !== 'object') continue;
      const frames = (Array.isArray(raw.frames) ? raw.frames : [])
        .map((f) => cleanText(f, 120))
        .filter(Boolean);
      if (!frames.length) continue;
      const fps = Math.max(1, Math.min(60, Number(raw.fps) || 12));
      const entry = {
        name: cleanText(raw.name, 60) || 'Animación',
        frames,
        fps,
        loop: raw.loop !== false,
        direction: cleanText(raw.direction, 30),
        source: cleanText(raw.source, 120),
      };
      entries.push(entry);
      for (const frame of frames) {
        if (!frameMap.has(frame)) frameMap.set(frame, entry);
      }
    }
    this.spriteAnimations = entries;
    this._frameAnimations = frameMap;
    const clips = new Map();
    for (const entry of entries) clips.set(entry.name, entry);
    this._animClips = clips;
    return entries.length;
  }

  getSpriteAnimations() {
    return this.spriteAnimations.map((entry) => ({ ...entry, frames: entry.frames.slice() }));
  }

  // Máquinas de estados de animación con parámetros: se guardan en el
  // proyecto y cada objeto de escena puede referenciar una con `animMachine`.
  setAnimationMachines(raw) {
    const list = Array.isArray(raw)
      ? raw.map((entry) => ({ name: entry?.name, def: entry }))
      : Object.entries(raw && typeof raw === 'object' ? raw : {}).map(([name, def]) => ({ name, def }));
    this.animationMachines = new Map();
    for (const { name, def } of list) {
      const key = cleanText(name, 60);
      if (!key) continue;
      const normalized = normalizeAnimMachine(def);
      if (normalized) this.animationMachines.set(key, normalized);
    }
    this._spriteMachines = new Map();
    return this.animationMachines.size;
  }

  setAnimationMachine(name, def) {
    const key = cleanText(name, 60);
    if (!key) return false;
    const normalized = normalizeAnimMachine(def);
    if (!normalized) return false;
    this.animationMachines.set(key, normalized);
    for (const [spriteId, inst] of [...this._spriteMachines]) if (inst.name === key) this._spriteMachines.delete(spriteId);
    return true;
  }

  getAnimationMachines() {
    const out = {};
    for (const [name, def] of this.animationMachines) out[name] = JSON.parse(JSON.stringify(def));
    return out;
  }

  setAnimParameter(name, value) {
    const key = cleanText(name, 60);
    if (!key) return false;
    this.animParameters[key] = typeof value === 'boolean' ? value : Number(value);
    for (const inst of this._spriteMachines.values()) inst.machine.setParameter(key, value);
    return true;
  }

  setAnimTrigger(name) {
    const key = cleanText(name, 60);
    if (!key) return false;
    for (const inst of this._spriteMachines.values()) inst.machine.setTrigger(key);
    return true;
  }

  getAnimationState(spriteId) {
    const inst = this._spriteMachines.get(spriteId);
    return inst ? inst.machine.getState() : null;
  }

  _spriteMachineFrame(obj, rec, fallback) {
    const def = this.animationMachines.get(String(obj.animMachine || ''));
    if (!def) return fallback;
    let inst = this._spriteMachines.get(rec.id);
    if (!inst || inst.def !== def) {
      inst = { name: String(obj.animMachine), def, machine: new AnimStateMachine(def), lastTime: null };
      for (const [name, value] of Object.entries(this.animParameters || {})) inst.machine.setParameter(name, value);
      this._spriteMachines.set(rec.id, inst);
    }
    const time = this.testSandbox ? Number(this.testSandbox.time) || 0 : (Number(this.engine?.simTime) || 0);
    const dt = inst.lastTime === null ? 0 : Math.max(0, Math.min(0.25, time - inst.lastTime));
    inst.lastTime = time;
    inst.machine.update(dt);
    const frame = inst.machine.currentFrameName(this._animClips);
    return frame && (!this.atlas || this.atlas.frames?.[frame]) ? frame : fallback;
  }

  _animatedFrameName(frameName, time = this.testSandbox ? Number(this.testSandbox.time) || 0 : 0) {
    const entry = this._frameAnimations.get(frameName);
    if (!entry || !this.testing) return frameName;
    const count = entry.frames.length;
    if (!count) return frameName;
    const step = Math.floor(Math.max(0, Number(time) || 0) * entry.fps);
    let index;
    if (entry.loop) index = ((step % count) + count) % count;
    else index = Math.max(0, Math.min(count - 1, step));
    return entry.frames[index] || frameName;
  }

  _sceneState() {
    return this.testSandbox ? this.testSandbox.scene : this.scene;
  }

  _applyBackground() {
    this._bgRgb = linearColor(this._sceneState().background);
  }

  _resetCamera() {
    const s = this.testSandbox && this.testSandbox.camera
      ? this.testSandbox.camera
      : this._sceneState().camera;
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
    const scene = this._sceneState();
    if (!scene || !Array.isArray(scene.sprites) || !scene.sprites.length) return null;
    return scene.sprites.find((s) => s.id === scene.controlledId) || scene.sprites[0] || null;
  }

  // Objeto del jugador 2: el designado en la escena o, si no hay, el primer
  // objeto visible distinto del controlado por el jugador 1.
  _secondControlledSprite() {
    const scene = this._sceneState();
    if (!scene || !Array.isArray(scene.sprites) || !scene.sprites.length) return null;
    const p1 = this.controlledSprite();
    const wanted = scene.controlled2Id || '';
    const byId = wanted ? scene.sprites.find((s) => s.id === wanted) : null;
    if (byId && (!p1 || byId.id !== p1.id)) return byId;
    return scene.sprites.find((s) => !p1 || s.id !== p1.id) || null;
  }

  _playerLabels() {
    if (!this.coopEnabled) return [];
    const p1 = this.controlledSprite();
    const p2 = this._secondControlledSprite();
    const out = [];
    const posOf = (rec) => (this.testing && this._testPos.has(rec.id) ? this._testPos.get(rec.id) : rec);
    if (p1) {
      const pos = posOf(p1);
      out.push({ player: 1, id: p1.id, x: finite(pos.x, 0), y: finite(pos.y, 0) });
    }
    if (p2 && (!p1 || p2.id !== p1.id)) {
      const pos = posOf(p2);
      out.push({ player: 2, id: p2.id, x: finite(pos.x, 0), y: finite(pos.y, 0) });
    }
    return out;
  }

  _extensionComponentsFor(obj) {
    if (!obj || !obj.ext || typeof obj.ext !== 'object') return null;
    const ecs = this.ecs;
    if (!ecs || typeof ecs.hasComponent !== 'function') return null;
    const components = {};
    let any = false;
    for (const [name, values] of Object.entries(obj.ext)) {
      if (!ecs.hasComponent(name) || !values || typeof values !== 'object') continue;
      components[name] = values;
      any = true;
    }
    return any ? components : null;
  }

  // Refleja los objetos visibles de la escena activa en el ECS del motor: usa
  // el atlas en vivo (también al reimportar PNG) y muestra la posición de
  // prueba mientras se juega. Al cambiar de escena destruye las entidades que
  // ya no están y crea las nuevas sin duplicarlas.
  _syncEntities() {
    if (!this.ecs || !this.engine || !this.atlas) return;
    const ecs = this.ecs;
    const sceneState = this._sceneState();
    const activeScene = this._activeScene(sceneState);
    const rawObjects = new Map((Array.isArray(activeScene?.objects) ? activeScene.objects : []).map((obj) => [obj.id, obj]));
    const sprites = Array.isArray(sceneState.sprites) ? sceneState.sprites : [];
    const live = new Set(sprites.map((rec) => rec.id));
    // Libera primero las entidades que ya no están en la escena activa: al
    // cambiar de escena el ECS reutiliza sus huecos para las nuevas.
    for (const [id, ent] of [...this._entities]) {
      if (live.has(id)) continue;
      if (ecs.alive[ent]) ecs.destroy(ent);
      this._entities.delete(id);
      this._entityBySprite.delete(ent);
    }
    for (const rec of sprites) {
      let ent = this._entities.get(rec.id);
      if (ent && !ecs.alive[ent]) {
        this._entities.delete(rec.id);
        this._entityBySprite.delete(ent);
        ent = 0;
      }
      const rawObj = rawObjects.get(rec.id);
      const pos = this.testing && this._testPos.has(rec.id) ? this._testPos.get(rec.id) : rec;
      let frameName = this._animatedFrameName(rec.frame);
      if (rawObj && typeof rawObj.animMachine === 'string' && rawObj.animMachine) {
        frameName = this._spriteMachineFrame(rawObj, rec, frameName);
      }
      const tx = Math.round(finite(pos.x, 0) * FP);
      const ty = Math.round(finite(pos.y, 0) * FP);
      const turn = rotationToTurn(rec.rotation);
      const components = this._extensionComponentsFor(rawObjects.get(rec.id));
      if (!ent) {
        const spawnOptions = {
          x: finite(pos.x, 0), y: finite(pos.y, 0), frame: frameName, rot: turn,
          layer: 1, unlit: 1, shadow: 0, outline: 0,
        };
        if (components) spawnOptions.components = components;
        ent = this.engine.spawnSprite(spawnOptions);
        if (!ent) continue;
        this._entities.set(rec.id, ent);
        this._entityBySprite.set(ent, rec.id);
        continue;
      }
      const t = ecs.component('transform');
      if (t.x[ent] !== tx || t.y[ent] !== ty) ecs.set(ent, 'transform', { x: tx, y: ty });
      if (t.rot && t.rot[ent] !== turn) ecs.set(ent, 'transform', { rot: turn });
      const sp = ecs.component('sprite');
      const fid = this.atlas.frameId(frameName);
      if (sp.frame[ent] !== fid) ecs.set(ent, 'sprite', { frame: fid });
      if (components && typeof ecs.has === 'function' && typeof ecs.add === 'function') {
        for (const [name, values] of Object.entries(components)) {
          if (!ecs.has(ent, name)) ecs.add(ent, name, values);
        }
      }
    }
    const ctrl = this.controlledSprite();
    this.playerId = ctrl ? (this._entities.get(ctrl.id) || 0) : 0;
    const ctrl2 = this.coopEnabled ? this._secondControlledSprite() : null;
    this.player2Id = ctrl2 && ctrl2.id !== ctrl?.id ? (this._entities.get(ctrl2.id) || 0) : 0;
  }

  // Movimiento a 60 Hz fijos del sprite controlado: teclado, mando y táctil
  // pasan por Input.moveVector(), igual que en el resto del motor. La prueba
  // corre sobre la copia temporal, con su propio tiempo y su propia entrada.
  _fixedStep(dt) {
    if (!this.testSandbox || !this.engine || this.engine.paused) return;
    if (this.testSandbox.paused) return;
    this.stepTestSandbox(dt);
  }

  // Guarda las posiciones del ECS al principio de cada paso fijo: el render
  // interpola entre esta foto y el estado actual con el alpha del motor, igual
  // que el juego de ejemplo, para que a 90/120 Hz no se dibuje a saltos.
  _snapshotTransforms() {
    if (!this.testing) return;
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

  frame(engine, dt, alpha) {
    if (!this.ready) return;
    this._syncEntities();
    const cam = engine.camera;
    const sceneState = this._sceneState();
    const sceneCam = sceneState.camera;
    if (this.testing) {
      const testCam = this.testSandbox?.camera || sceneCam;
      cam.x = testCam.x;
      cam.y = testCam.y;
      cam.zoom = testCam.zoom;
    } else {
      cam.x = sceneCam.x;
      cam.y = sceneCam.y;
      cam.zoom = sceneCam.zoom;
    }
    cam.shakeX = 0;
    cam.shakeY = 0;
    const mix = this.testing && this._interpPrev && Number.isFinite(Number(alpha))
      ? Math.max(0, Math.min(1, Number(alpha)))
      : 1;
    const env = { ambient: [1, 1, 1], sunColor: [0, 0, 0], sunDir: [0, 0], bloom: 0, clouds: 0 };
    // Los sprites de la escena 2D son texturas sRGB sin luces: el render las
    // pasa a lineal para mostrar su color real (el fondo ya va lineal).
    engine.renderer.beginFrame({ camera: cam, environment: env, ecs: this.ecs, time: engine.simTime, srgbTextures: true });
    if (typeof engine.renderer.drawBlankBackdrop === 'function') engine.renderer.drawBlankBackdrop(this._bgRgb);
    const layers = Array.isArray(sceneState.backgroundLayers) ? sceneState.backgroundLayers : [];
    if (layers.length && typeof engine.renderer.drawParallaxLayers === 'function') {
      engine.renderer.drawParallaxLayers(layers);
    }
    // Tiles y capas pintadas en el editor Mapa: fondo pintado, decorado bajo
    // los sprites y techo por encima de ellos.
    const world = this.world;
    if (world) {
      if (typeof engine.renderer.drawPaintedTiles === 'function') engine.renderer.drawPaintedTiles(world, engine.simTime);
      if (typeof engine.renderer.drawLayerTiles === 'function') engine.renderer.drawLayerTiles(world, 'decor', engine.simTime);
    }
    engine.renderer.drawECSSprites(this.ecs, dt, mix, mix < 1 ? this._interpPrev : null);
    if (world && typeof engine.renderer.drawRoofTiles === 'function') {
      engine.renderer.drawRoofTiles(world, engine.simTime);
    }
    if (this.coopEnabled) {
      const labels = this._playerLabels();
      if (labels.length && typeof engine.renderer.drawBlankPlayerLabels === 'function') {
        engine.renderer.drawBlankPlayerLabels(labels);
      }
    }
    engine.renderer.endFrame();
  }

  // ---------- Escenas y objetos jerárquicos ----------
  _activeScene(state = this._sceneState()) {
    const scenes = Array.isArray(state?.scenes) ? state.scenes : [];
    return scenes.find((s) => s.id === state.activeSceneId)
      || scenes.find((s) => s.id === state.initialSceneId)
      || scenes[0] || null;
  }

  _draftState() {
    return normalizeBlankScene(this.scene);
  }

  _usedObjectIds(state) {
    const used = new Set();
    for (const scene of state.scenes || []) for (const obj of scene.objects || []) used.add(obj.id);
    return used;
  }

  _nextObjectIdIn(used) {
    let n = 1;
    while (used.has(`sprite_${n}`)) n++;
    const id = `sprite_${n}`;
    used.add(id);
    return id;
  }

  _nextSceneIdIn(state) {
    const used = new Set((state.scenes || []).map((s) => s.id));
    let n = 1;
    while (used.has(`scene_${n}`)) n++;
    return `scene_${n}`;
  }

  _nextPrefabIdIn(state) {
    const used = new Set((state.prefabs || []).map((p) => p.id));
    let n = 1;
    while (used.has(`prefab_${n}`)) n++;
    return `prefab_${n}`;
  }

  _nextInstanceIdIn(state) {
    const used = new Set();
    for (const scene of state.scenes || []) {
      for (const obj of scene.objects || []) {
        if (obj.prefabInstanceId) used.add(obj.prefabInstanceId);
      }
    }
    let n = 1;
    while (used.has(`inst_${n}`)) n++;
    return `inst_${n}`;
  }

  _prefabById(state, ref) {
    return findPrefabByRef(state, ref);
  }

  _prefabInstanceCount(state, prefabId) {
    const ids = new Set();
    for (const scene of state.scenes || []) {
      for (const obj of scene.objects || []) {
        if (obj.prefabId === prefabId && obj.prefabInstanceId) ids.add(obj.prefabInstanceId);
      }
    }
    return ids.size;
  }

  _prefabParentCycle(objects) {
    const byId = new Map((objects || []).map((o) => [o.id, o]));
    for (const obj of objects || []) {
      const seen = new Set([obj.id]);
      let parentId = obj.parentId;
      while (parentId) {
        if (seen.has(parentId)) return true;
        seen.add(parentId);
        parentId = byId.get(parentId)?.parentId || '';
      }
    }
    return false;
  }

  listPrefabs() {
    return (this.scene.prefabs || []).map((prefab) => ({
      id: prefab.id,
      name: prefab.name,
      parts: prefab.objects.length,
      dependencies: [...(prefab.dependencies || [])],
      instances: this._prefabInstanceCount(this.scene, prefab.id),
    }));
  }

  prefabCycle() {
    return findPrefabCycle(this.scene.prefabs || []);
  }

  _templateFromBranch(scene, objectId) {
    const rootObj = findObjectById(scene, objectId);
    if (!rootObj) return null;
    const branchIds = objectSubtreeIds(scene, objectId);
    const branch = scene.objects.filter((o) => branchIds.has(o.id));
    if (!branch.length) return null;
    const partMap = new Map();
    branch.forEach((obj, idx) => partMap.set(obj.id, idx === 0 ? 'root' : `part_${idx + 1}`));
    const dependencies = new Set();
    const objects = branch.map((obj, idx) => {
      if (obj.prefabId) dependencies.add(obj.prefabId);
      const isRoot = obj.id === objectId;
      const part = {
        id: partMap.get(obj.id),
        name: obj.name,
        frame: obj.frame,
        parentId: isRoot ? '' : (partMap.get(obj.parentId) || 'root'),
        visible: obj.visible !== false,
        order: isRoot ? 0 : obj.order,
        x: isRoot ? 0 : obj.x,
        y: isRoot ? 0 : obj.y,
        rotation: isRoot ? 0 : obj.rotation,
        character: { ...normalizeCharacter(obj.character, DEFAULT_CHARACTER) },
        collider: { ...normalizeCollider(obj.collider, DEFAULT_COLLIDER) },
        cameraFollow: { ...normalizeCameraFollow(obj.cameraFollow, DEFAULT_CAMERA_FOLLOW) },
      };
      if (obj.dialogue) part.dialogue = obj.dialogue;
      return copyExtensionFields(obj, copyResourceFields(obj, part));
    });
    return { objects, dependencies: [...dependencies] };
  }

  _newSpriteId() {
    return this._nextObjectIdIn(this._usedObjectIds(this.scene));
  }

  _spawnOffset(index) {
    const spots = [[0, 0], [0.9, 0], [0, 0.9], [0.9, 0.9], [-0.9, 0], [0, -0.9], [-0.9, 0.9], [-0.9, -0.9]];
    const spot = spots[index % spots.length];
    const ring = Math.floor(index / spots.length) * 0.4 + 1;
    return [spot[0] * ring, spot[1] * ring];
  }

  _syncTestPositions() {
    const state = this._sceneState();
    const positions = this.testSandbox ? this.testSandbox.positions : this._testPos;
    const live = new Set((state.sprites || []).map((s) => s.id));
    for (const id of [...positions.keys()]) {
      if (!live.has(id)) positions.delete(id);
    }
    for (const rec of state.sprites || []) {
      if (!positions.has(rec.id)) positions.set(rec.id, { x: rec.x, y: rec.y });
    }
  }

  _commitScene(state, options = {}) {
    this.scene = normalizeBlankScene(state);
    if (this.testing) this._syncTestPositions();
    this._applyBackground();
    if (options.resetCamera) this._resetCamera();
    this._syncEntities();
    this._notifyScene();
    return this.getScene();
  }

  getScene() {
    return normalizeBlankScene(this.scene);
  }

  applyScene(raw) {
    this.testSandbox = null;
    this.scene = normalizeBlankScene(raw);
    this.testing = false;
    this.testReturnSceneId = '';
    this._testPos = new Map();
    this._interpPrev = null;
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

  getScenes() {
    return this.scene.scenes.map((scene) => ({
      id: scene.id,
      name: scene.name,
      initial: scene.id === this.scene.initialSceneId,
      active: scene.id === this.scene.activeSceneId,
      objects: scene.objects.length,
      visible: resolveSceneRenderObjects(scene).length,
    }));
  }

  // Crea una escena nueva después de la activa y la deja seleccionada.
  addScene(name = '') {
    const draft = this._draftState();
    const id = this._nextSceneIdIn(draft);
    const baseName = cleanSceneName(name, `Escena ${draft.scenes.length + 1}`);
    const sceneName = uniqueNameInList(draft.scenes.map((s) => s.name), baseName);
    const scene = defaultSceneDefinition(id, sceneName);
    const activeIdx = draft.scenes.findIndex((s) => s.id === draft.activeSceneId);
    draft.scenes.splice(activeIdx >= 0 ? activeIdx + 1 : draft.scenes.length, 0, scene);
    draft.activeSceneId = scene.id;
    if (!this.testSandbox) {
      this.testing = false;
      this.testReturnSceneId = '';
      this._testPos = new Map();
    }
    this._commitScene(draft, { resetCamera: true });
    return JSON.parse(JSON.stringify(this._activeScene(this.scene)));
  }

  renameScene(ref, name) {
    const draft = this._draftState();
    const scene = findSceneByRef(draft, ref);
    if (!scene) return false;
    const clean = cleanSceneName(name, '');
    if (!clean) return false;
    const others = draft.scenes.filter((s) => s.id !== scene.id).map((s) => s.name);
    scene.name = uniqueNameInList(others, clean);
    this._commitScene(draft);
    return true;
  }

  duplicateScene(ref) {
    const draft = this._draftState();
    const src = findSceneByRef(draft, ref);
    if (!src) return null;
    const idx = draft.scenes.indexOf(src);
    const id = this._nextSceneIdIn(draft);
    const name = uniqueNameInList(draft.scenes.map((s) => s.name), `Copia de ${src.name}`);
    const scene = defaultSceneDefinition(id, name);
    scene.background = src.background;
    scene.backgroundLayers = (src.backgroundLayers || []).map((layer) => ({ ...layer }));
    scene.camera = { ...src.camera };
    const used = this._usedObjectIds(draft);
    const usedInstances = new Set();
    for (const sc of draft.scenes) for (const o of sc.objects) if (o.prefabInstanceId) usedInstances.add(o.prefabInstanceId);
    const nextInstance = () => {
      let n = 1;
      while (usedInstances.has(`inst_${n}`)) n++;
      const value = `inst_${n}`;
      usedInstances.add(value);
      return value;
    };
    const instanceMap = new Map();
    const idMap = new Map();
    for (const obj of src.objects) idMap.set(obj.id, this._nextObjectIdIn(used));
    scene.objects = src.objects.map((obj) => {
      const copy = {
        ...obj,
        id: idMap.get(obj.id),
        parentId: obj.parentId && idMap.has(obj.parentId) ? idMap.get(obj.parentId) : '',
      };
      if (obj.prefabOverrides) copy.prefabOverrides = { ...obj.prefabOverrides };
      if (obj.prefabInstanceId) {
        if (!instanceMap.has(obj.prefabInstanceId)) instanceMap.set(obj.prefabInstanceId, nextInstance());
        copy.prefabInstanceId = instanceMap.get(obj.prefabInstanceId);
      }
      return copy;
    });
    scene.controlledId = src.controlledId && idMap.has(src.controlledId)
      ? idMap.get(src.controlledId)
      : (scene.objects[0]?.id || '');
    scene.controlled2Id = src.controlled2Id && idMap.has(src.controlled2Id)
      ? idMap.get(src.controlled2Id)
      : '';
    draft.scenes.splice(idx + 1, 0, scene);
    draft.activeSceneId = scene.id;
    if (!this.testSandbox) {
      this.testing = false;
      this.testReturnSceneId = '';
      this._testPos = new Map();
    }
    this._commitScene(draft, { resetCamera: true });
    return JSON.parse(JSON.stringify(this._activeScene(this.scene)));
  }

  removeScene(ref) {
    const draft = this._draftState();
    const scene = findSceneByRef(draft, ref);
    if (!scene) return false;
    if (draft.scenes.length <= 1) return false;
    const idx = draft.scenes.indexOf(scene);
    draft.scenes.splice(idx, 1);
    if (draft.initialSceneId === scene.id) {
      const fallback = draft.scenes[Math.min(idx, draft.scenes.length - 1)] || draft.scenes[0];
      draft.initialSceneId = fallback.id;
    }
    let reset = false;
    if (draft.activeSceneId === scene.id) {
      draft.activeSceneId = draft.initialSceneId;
      if (!this.testSandbox) {
        this.testing = false;
        this.testReturnSceneId = '';
        this._testPos = new Map();
      }
      reset = true;
    }
    this._commitScene(draft, { resetCamera: reset });
    return true;
  }

  moveScene(ref, direction) {
    const draft = this._draftState();
    const scene = findSceneByRef(draft, ref);
    if (!scene) return false;
    const idx = draft.scenes.indexOf(scene);
    const delta = (direction === 1 || direction === 'down' || direction === 'bajar' || direction === 'abajo') ? 1 : -1;
    const to = idx + delta;
    if (to < 0 || to >= draft.scenes.length) return false;
    draft.scenes.splice(idx, 1);
    draft.scenes.splice(to, 0, scene);
    this.scene = normalizeBlankScene(draft);
    this._notifyScene();
    return true;
  }

  setInitialScene(ref) {
    const draft = this._draftState();
    const scene = findSceneByRef(draft, ref);
    if (!scene) return false;
    draft.initialSceneId = scene.id;
    this.scene = normalizeBlankScene(draft);
    this._applyBackground();
    this._syncEntities();
    this._notifyScene();
    return true;
  }

  // Cambia la escena de la copia temporal sin tocar la escena editada.
  _changeTestSandboxScene(sandbox, ref) {
    if (!sandbox) return false;
    const draft = normalizeBlankScene(sandbox.scene);
    const scene = findSceneByRef(draft, ref);
    if (!scene) return false;
    if (draft.activeSceneId === scene.id) return true;
    draft.activeSceneId = scene.id;
    sandbox.scene = normalizeBlankScene(draft);
    sandbox.positions = this._sandboxPositions(sandbox.scene);
    sandbox.controlledId = sandbox.scene.controlledId || '';
    sandbox.controlled2Id = sandbox.scene.controlled2Id || '';
    sandbox.camera = { ...sandbox.scene.camera };
    sandbox.bodies = new Map();
    sandbox.jumpPrev = false;
    sandbox.jumpPrev2 = false;
    sandbox.interactPrev = false;
    sandbox.input2 = { x: 0, y: 0, jump: false };
    sandbox.transitions = Math.max(0, Math.trunc(Number(sandbox.transitions) || 0) + 1);
    if (Array.isArray(sandbox.events) && sandbox.events.length < SANDBOX_EVENT_LIMIT) {
      sandbox.events.push({ type: 'scene', sceneId: scene.id, time: Number(sandbox.time) || 0 });
    }
    this._testPos = sandbox.positions;
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    return true;
  }

  _notifySandboxRuleScene(sandbox) {
    if (!sandbox || !sandbox.rules) return;
    if (!sandbox.ruleEnv) sandbox.ruleEnv = this._createRuleEnv(sandbox);
    try {
      sandbox.rules.enterScene(sandbox.ruleEnv);
    } catch (err) {
      sandbox.ruleError = err.message || String(err);
    }
  }

  // Cambia la escena activa (también desde ProbonScript con game.changeScene).
  // Durante una prueba cambia solo la copia temporal, nunca la escena editada.
  changeScene(ref) {
    if (this.testSandbox) {
      const sandbox = this.testSandbox;
      const before = this._activeScene(sandbox.scene)?.id || '';
      const ok = this._changeTestSandboxScene(sandbox, ref);
      if (!ok) return false;
      const after = this._activeScene(sandbox.scene)?.id || '';
      if (after !== before && sandbox.rules) this._notifySandboxRuleScene(sandbox);
      return true;
    }
    const draft = this._draftState();
    const scene = findSceneByRef(draft, ref);
    if (!scene) return false;
    if (draft.activeSceneId === scene.id) return true;
    draft.activeSceneId = scene.id;
    this.scene = normalizeBlankScene(draft);
    this._testPos = new Map();
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    this._notifyScene();
    return true;
  }

  setActiveScene(ref) {
    return this.changeScene(ref);
  }

  addSceneSprite(frameName, options = {}) {
    const frame = cleanText(frameName, 120);
    if (!frame) return null;
    if (!this.atlas || !this.atlas.frames || !this.atlas.frames[frame]) return null;
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    if (!scene || scene.objects.length >= BLANK_SPRITE_LIMIT) return null;
    const used = this._usedObjectIds(draft);
    const id = this._nextObjectIdIn(used);
    let parentId = typeof options.parentId === 'string' ? options.parentId.trim() : '';
    if (parentId && !findObjectById(scene, parentId)) parentId = '';
    const siblings = siblingsOf(scene, parentId);
    const cam = scene.camera || { x: 0, y: 0, zoom: 1.5 };
    const off = this._spawnOffset(scene.objects.length);
    const defaultX = parentId ? 0 : round3(finite(cam.x, 0) + off[0], 0);
    const defaultY = parentId ? 0 : round3(finite(cam.y, 0) + off[1], 0);
    const rec = {
      id,
      name: cleanText(options.name, 40) || `Sprite ${scene.objects.length + 1}`,
      frame,
      parentId,
      visible: options.visible === undefined ? true : options.visible !== false && options.visible !== 0,
      order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0,
      x: round3(options.x ?? defaultX, defaultX),
      y: round3(options.y ?? defaultY, defaultY),
      rotation: normalizeAngleDegrees(options.rotation ?? 0),
      character: normalizeCharacter(options.character, DEFAULT_CHARACTER),
      collider: normalizeCollider(options.collider, DEFAULT_COLLIDER),
      cameraFollow: normalizeCameraFollow(options.cameraFollow, DEFAULT_CAMERA_FOLLOW),
    };
    scene.objects.push(rec);
    if (!scene.controlledId || !findObjectById(scene, scene.controlledId)) scene.controlledId = rec.id;
    this._commitScene(draft);
    const created = findObjectById(this._activeScene(this.scene), id);
    return created ? { ...created } : null;
  }

  addSceneChild(parentId, frameName, options = {}) {
    return this.addSceneSprite(frameName, { ...options, parentId });
  }

  // ---------- Fondo por capas (parallax) ----------
  _nextLayerIdIn(scene) {
    const used = new Set((scene?.backgroundLayers || []).map((layer) => layer.id));
    let n = 1;
    while (used.has(`layer_${n}`)) n++;
    return `layer_${n}`;
  }

  _validLayerImage(image) {
    const name = cleanText(image, 120);
    if (!name) return '';
    if (this.atlas && this.atlas.frames && Object.keys(this.atlas.frames).length && !this.atlas.frames[name]) return '';
    return name;
  }

  addBackgroundLayer(options = {}) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    if (!scene) return null;
    if (!Array.isArray(scene.backgroundLayers)) scene.backgroundLayers = [];
    if (scene.backgroundLayers.length >= SCENE_BACKGROUND_LAYERS_LIMIT) return null;
    const image = this._validLayerImage(options.image);
    if (!image) return null;
    const layer = {
      id: this._nextLayerIdIn(scene),
      image,
      speedX: round3(finite(options.speedX, 0.5), 0.5),
      speedY: round3(finite(options.speedY, 0.5), 0.5),
      repeat: !(options.repeat === false || options.repeat === 0 || options.repeat === 'false'),
      opacity: round3(finite(options.opacity, 1), 1),
    };
    if (typeof options.imageResourceId === 'string' && options.imageResourceId.trim()) {
      layer.imageResourceId = cleanText(options.imageResourceId, 120);
    }
    scene.backgroundLayers.push(layer);
    this._commitScene(draft);
    const created = (this._activeScene(this.scene)?.backgroundLayers || []).find((l) => l.id === layer.id);
    return created ? { ...created } : null;
  }

  updateBackgroundLayer(id, patch = {}) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const layer = (scene?.backgroundLayers || []).find((l) => l.id === id);
    if (!layer) return null;
    if (patch.image !== undefined) {
      const image = this._validLayerImage(patch.image);
      if (!image) return null;
      layer.image = image;
    }
    if (patch.imageResourceId !== undefined) {
      const rid = typeof patch.imageResourceId === 'string' ? cleanText(patch.imageResourceId, 120) : '';
      if (rid) layer.imageResourceId = rid;
      else delete layer.imageResourceId;
    }
    if (patch.speedX !== undefined && Number.isFinite(Number(patch.speedX))) layer.speedX = round3(patch.speedX, layer.speedX);
    if (patch.speedY !== undefined && Number.isFinite(Number(patch.speedY))) layer.speedY = round3(patch.speedY, layer.speedY);
    if (patch.opacity !== undefined && Number.isFinite(Number(patch.opacity))) layer.opacity = round3(patch.opacity, layer.opacity);
    if (patch.repeat !== undefined) layer.repeat = !(patch.repeat === false || patch.repeat === 0 || patch.repeat === 'false');
    this._commitScene(draft);
    const updated = (this._activeScene(this.scene)?.backgroundLayers || []).find((l) => l.id === id);
    return updated ? { ...updated } : null;
  }

  removeBackgroundLayer(id) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    if (!scene || !Array.isArray(scene.backgroundLayers)) return false;
    const before = scene.backgroundLayers.length;
    scene.backgroundLayers = scene.backgroundLayers.filter((layer) => layer.id !== id);
    if (scene.backgroundLayers.length === before) return false;
    this._commitScene(draft);
    return true;
  }

  moveBackgroundLayer(id, direction) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const layers = Array.isArray(scene?.backgroundLayers) ? scene.backgroundLayers : null;
    if (!layers) return false;
    const idx = layers.findIndex((layer) => layer.id === id);
    if (idx < 0) return false;
    const delta = (direction === 1 || direction === 'down' || direction === 'bajar' || direction === 'abajo') ? 1 : -1;
    const to = idx + delta;
    if (to < 0 || to >= layers.length) return false;
    const tmp = layers[idx];
    layers[idx] = layers[to];
    layers[to] = tmp;
    this._commitScene(draft);
    return true;
  }

  updateSceneSprite(id, patch = {}) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const obj = findObjectById(scene, id);
    if (!obj) return null;
    if (patch.name !== undefined) {
      const name = cleanText(patch.name, 40);
      if (name) obj.name = name;
    }
    if (patch.frame !== undefined) {
      const frame = cleanText(patch.frame, 120);
      if (!frame || !this.atlas || !this.atlas.frames || !this.atlas.frames[frame]) return null;
      obj.frame = frame;
    }
    if (patch.x !== undefined && Number.isFinite(Number(patch.x))) obj.x = round3(patch.x, obj.x);
    if (patch.y !== undefined && Number.isFinite(Number(patch.y))) obj.y = round3(patch.y, obj.y);
    if (patch.rotation !== undefined && Number.isFinite(Number(patch.rotation))) {
      obj.rotation = normalizeAngleDegrees(patch.rotation);
    }
    if (patch.visible !== undefined) {
      obj.visible = patch.visible !== false && patch.visible !== 0 && patch.visible !== 'false';
    }
    if (patch.parentId !== undefined) {
      const nextParent = typeof patch.parentId === 'string' ? patch.parentId.trim() : '';
      if (nextParent) {
        if (nextParent === id || !findObjectById(scene, nextParent)) return null;
        if (objectSubtreeIds(scene, id).has(nextParent)) return null;
      }
      if ((obj.parentId || '') !== nextParent) {
        obj.parentId = nextParent;
        obj.order = siblingsOf(scene, nextParent).reduce((max, s) => Math.max(max, s.order), -1) + 1;
      }
    }
    if (patch.order !== undefined && Number.isFinite(Number(patch.order))) {
      obj.order = Math.max(0, Math.trunc(Number(patch.order)));
    }
    if (patch.character && typeof patch.character === 'object') {
      obj.character = normalizeCharacter({ ...obj.character, ...patch.character }, obj.character);
    }
    if (patch.collider && typeof patch.collider === 'object') {
      obj.collider = normalizeCollider({ ...obj.collider, ...patch.collider }, obj.collider);
    }
    if (patch.cameraFollow && typeof patch.cameraFollow === 'object') {
      obj.cameraFollow = normalizeCameraFollow({ ...obj.cameraFollow, ...patch.cameraFollow }, obj.cameraFollow);
    }
    if (patch.dialogue !== undefined) {
      const next = typeof patch.dialogue === 'string' ? cleanText(patch.dialogue, 120) : '';
      if (next) obj.dialogue = next;
      else delete obj.dialogue;
    }
    if (obj.prefabId) {
      const prefab = findPrefabByRef(draft, obj.prefabId);
      const tpl = prefab?.objects.find((o) => o.id === obj.prefabPartId);
      if (prefab && tpl) {
        if (!obj.prefabOverrides) obj.prefabOverrides = {};
        const ov = obj.prefabOverrides;
        for (const prop of ['name', 'frame', 'visible', 'x', 'y', 'rotation', 'dialogue']) {
          if (patch[prop] === undefined) continue;
          const a = obj[prop];
          const b = tpl[prop];
          const same = (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) < 0.001 : (a ?? '') === (b ?? '');
          if (same) delete ov[prop]; else ov[prop] = true;
        }
        if (patch.parentId !== undefined) {
          const rootTpl = prefabRootPart(prefab);
          if (rootTpl && tpl.id === rootTpl.id) {
            if (obj.parentId) ov.parentId = true; else delete ov.parentId;
          } else {
            const expectedParentPart = tpl.parentId;
            const parentObj = expectedParentPart
              ? scene.objects.find((o) => o.prefabId === obj.prefabId && o.prefabInstanceId === obj.prefabInstanceId && o.prefabPartId === expectedParentPart)
              : null;
            if ((obj.parentId || '') === (parentObj?.id || '')) delete ov.parentId; else ov.parentId = true;
          }
        }
        if (patch.order !== undefined) {
          const rootTpl = prefabRootPart(prefab);
          if (rootTpl && tpl.id === rootTpl.id) { /* la raíz conserva su orden de escena */ }
          else if (obj.order === tpl.order) delete ov.order; else ov.order = true;
        }
      }
    }
    this._commitScene(draft);
    const updated = findObjectById(this._activeScene(this.scene), id);
    return updated ? { ...updated } : null;
  }

  setSceneObjectVisible(id, visible) {
    return this.updateSceneSprite(id, { visible }) !== null;
  }

  setSceneObjectParent(id, parentId) {
    return this.updateSceneSprite(id, { parentId }) !== null;
  }

  setSceneObjectTransform(id, transform = {}) {
    const patch = {};
    if (transform.x !== undefined) patch.x = transform.x;
    if (transform.y !== undefined) patch.y = transform.y;
    if (transform.rotation !== undefined) patch.rotation = transform.rotation;
    return this.updateSceneSprite(id, patch);
  }

  setControlledSprite(id) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const obj = findObjectById(scene, id);
    if (!obj || !obj.visible) return false;
    scene.controlledId = id;
    this._commitScene(draft);
    return true;
  }

  removeSceneSprite(id) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const target = findObjectById(scene, id);
    if (!target) return false;
    const removeIds = objectSubtreeIds(scene, id);
    if (target.prefabId && target.prefabInstanceId && target.prefabPartId) {
      const prefab = findPrefabByRef(draft, target.prefabId);
      const rootTpl = prefab ? prefabRootPart(prefab) : null;
      if (rootTpl && target.prefabPartId === rootTpl.id) {
        for (const obj of scene.objects) {
          if (obj.prefabId === target.prefabId && obj.prefabInstanceId === target.prefabInstanceId) {
            removeIds.add(obj.id);
            for (const subId of objectSubtreeIds(scene, obj.id)) removeIds.add(subId);
          }
        }
      }
    }
    scene.objects = scene.objects.filter((obj) => !removeIds.has(obj.id));
    if (!scene.controlledId || removeIds.has(scene.controlledId) || !findObjectById(scene, scene.controlledId)) {
      scene.controlledId = scene.objects.find((obj) => obj.visible)?.id || scene.objects[0]?.id || '';
    }
    for (const rid of removeIds) {
      if (!this.testSandbox) this._testPos.delete(rid);
    }
    this._commitScene(draft);
    return true;
  }

  duplicateSceneSprite(id) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const target = findObjectById(scene, id);
    if (!target) return null;
    const subtree = objectSubtreeIds(scene, id);
    if (scene.objects.length + subtree.size > BLANK_SPRITE_LIMIT) return null;
    const used = this._usedObjectIds(draft);
    const usedInstances = new Set();
    for (const sc of draft.scenes) for (const o of sc.objects) if (o.prefabInstanceId) usedInstances.add(o.prefabInstanceId);
    const nextInstance = () => {
      let n = 1;
      while (usedInstances.has(`inst_${n}`)) n++;
      const value = `inst_${n}`;
      usedInstances.add(value);
      return value;
    };
    const idMap = new Map();
    for (const obj of scene.objects) {
      if (subtree.has(obj.id)) idMap.set(obj.id, this._nextObjectIdIn(used));
    }
    const prefab = target.prefabId ? findPrefabByRef(draft, target.prefabId) : null;
    const rootTpl = prefab ? prefabRootPart(prefab) : null;
    const isPrefabRoot = !!(prefab && rootTpl && target.prefabPartId === rootTpl.id);
    const stripPrefab = !!target.prefabId && !isPrefabRoot;
    const instanceMap = new Map();
    const clones = [];
    for (const obj of scene.objects) {
      if (!subtree.has(obj.id)) continue;
      const isRoot = obj.id === id;
      const clone = {
        ...obj,
        id: idMap.get(obj.id),
        name: isRoot ? uniqueNameInList(scene.objects.map((o) => o.name), `${obj.name} copia`) : obj.name,
        parentId: isRoot ? (obj.parentId || '') : (idMap.get(obj.parentId) || obj.parentId || ''),
        order: isRoot ? obj.order + 0.5 : obj.order,
      };
      if (obj.prefabOverrides) clone.prefabOverrides = { ...obj.prefabOverrides };
      if (stripPrefab) {
        delete clone.prefabId;
        delete clone.prefabInstanceId;
        delete clone.prefabPartId;
        delete clone.prefabOverrides;
      } else if (obj.prefabId && obj.prefabInstanceId) {
        if (!instanceMap.has(obj.prefabInstanceId)) instanceMap.set(obj.prefabInstanceId, nextInstance());
        clone.prefabInstanceId = instanceMap.get(obj.prefabInstanceId);
        if (isRoot && isPrefabRoot && obj.prefabPartId === rootTpl.id && clone.name !== rootTpl.name) {
          clone.prefabOverrides = clone.prefabOverrides || {};
          clone.prefabOverrides.name = true;
        }
      }
      clones.push(clone);
    }
    scene.objects.push(...clones);
    this._commitScene(draft);
    const created = findObjectById(this._activeScene(this.scene), idMap.get(id));
    return created ? { ...created } : null;
  }

  moveSceneObject(id, direction) {
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const obj = findObjectById(scene, id);
    if (!obj) return false;
    const siblings = siblingsOf(scene, obj.parentId);
    const idx = siblings.findIndex((s) => s.id === id);
    const delta = (direction === 1 || direction === 'down' || direction === 'bajar' || direction === 'abajo') ? 1 : -1;
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= siblings.length) return false;
    const other = siblings[to];
    const tmp = obj.order;
    obj.order = other.order;
    other.order = tmp;
    if (obj.prefabId) {
      obj.prefabOverrides = obj.prefabOverrides || {};
      obj.prefabOverrides.order = true;
    }
    if (other.prefabId) {
      other.prefabOverrides = other.prefabOverrides || {};
      other.prefabOverrides.order = true;
    }
    this._commitScene(draft);
    return true;
  }

  // ---------- Prefabs ----------
  saveSceneBranchAsPrefab(objectId, name = '') {
    this.lastPrefabError = '';
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const rootObj = findObjectById(scene, objectId);
    if (!rootObj) {
      this.lastPrefabError = 'No hay ningún objeto seleccionado en la escena activa.';
      return null;
    }
    const built = this._templateFromBranch(scene, objectId);
    if (!built || !built.objects.length) {
      this.lastPrefabError = 'La rama seleccionada está vacía.';
      return null;
    }
    const prefabId = this._nextPrefabIdIn(draft);
    const prefabName = uniqueNameInList((draft.prefabs || []).map((p) => p.name), cleanSceneName(name || rootObj.name, 'Prefab'));
    const existingIds = new Set((draft.prefabs || []).map((p) => p.id));
    const prefab = {
      id: prefabId,
      name: prefabName,
      objects: built.objects,
      dependencies: built.dependencies.filter((id) => existingIds.has(id) && id !== prefabId),
    };
    if (!Array.isArray(draft.prefabs)) draft.prefabs = [];
    draft.prefabs.push(prefab);
    const cycle = findPrefabCycle(draft.prefabs);
    if (cycle && cycle.includes(prefabId)) {
      this.lastPrefabError = `Referencia circular entre prefabs: ${cycle.join(' → ')}.`;
      return null;
    }
    this._commitScene(draft);
    const savedPrefab = (this.scene.prefabs || []).find((p) => p.id === prefabId);
    return savedPrefab ? JSON.parse(JSON.stringify(savedPrefab)) : null;
  }

  _instantiatePrefabIntoState(draft, prefabRef, options = {}) {
    this.lastPrefabError = '';
    const prefab = findPrefabByRef(draft, prefabRef);
    if (!prefab) {
      this.lastPrefabError = 'Ese prefab no existe.';
      return null;
    }
    const cycle = findPrefabCycle(draft.prefabs || []);
    if (cycle && cycle.includes(prefab.id)) {
      this.lastPrefabError = `La plantilla tiene una referencia circular entre prefabs: ${cycle.join(' → ')}.`;
      return null;
    }
    let scene = this._activeScene(draft);
    if (options.scene) {
      const target = findSceneByRef(draft, options.scene);
      if (!target) {
        this.lastPrefabError = 'La escena de destino no existe.';
        return null;
      }
      scene = target;
    }
    if (!scene) return null;
    const rootPart = prefabRootPart(prefab);
    if (!rootPart) {
      this.lastPrefabError = 'La plantilla del prefab está vacía.';
      return null;
    }
    if (scene.objects.length + prefab.objects.length > BLANK_SPRITE_LIMIT) {
      this.lastPrefabError = 'La escena ha alcanzado el límite de objetos.';
      return null;
    }
    const used = this._usedObjectIds(draft);
    const instanceId = this._nextInstanceIdIn(draft);
    const idMap = new Map();
    for (const part of prefab.objects) idMap.set(part.id, this._nextObjectIdIn(used));
    const cam = scene.camera || { x: 0, y: 0, zoom: 1.5 };
    const off = this._spawnOffset(scene.objects.length);
    let parentId = typeof options.parentId === 'string' ? options.parentId.trim() : '';
    if (parentId && !findObjectById(scene, parentId)) parentId = '';
    const defaultX = round3(finite(cam.x, 0) + off[0], 0);
    const defaultY = round3(finite(cam.y, 0) + off[1], 0);
    const rootX = round3(options.x ?? defaultX, defaultX);
    const rootY = round3(options.y ?? defaultY, defaultY);
    const hasRotation = options.rotation !== undefined && Number.isFinite(Number(options.rotation));
    const rootRot = hasRotation ? normalizeAngleDegrees(options.rotation) : rootPart.rotation;
    const rootOrder = siblingsOf(scene, parentId).reduce((max, s) => Math.max(max, s.order), -1) + 1;
    const newObjects = [];
    for (const part of prefab.objects) {
      const isRoot = part.id === rootPart.id;
      const overrides = {};
      if (isRoot) {
        overrides.x = true;
        overrides.y = true;
        if (hasRotation) overrides.rotation = true;
        if (options.name) overrides.name = true;
      }
      newObjects.push({
        id: idMap.get(part.id),
        name: isRoot && options.name ? (cleanText(options.name, 40) || part.name) : part.name,
        frame: part.frame,
        parentId: isRoot ? parentId : (idMap.get(part.parentId) || idMap.get(rootPart.id)),
        visible: part.visible !== false,
        order: isRoot ? rootOrder : part.order,
        x: isRoot ? rootX : part.x,
        y: isRoot ? rootY : part.y,
        rotation: isRoot ? rootRot : part.rotation,
        character: { ...normalizeCharacter(part.character, DEFAULT_CHARACTER) },
        collider: { ...normalizeCollider(part.collider, DEFAULT_COLLIDER) },
        cameraFollow: { ...normalizeCameraFollow(part.cameraFollow, DEFAULT_CAMERA_FOLLOW) },
        prefabId: prefab.id,
        prefabInstanceId: instanceId,
        prefabPartId: part.id,
        prefabOverrides: overrides,
      });
      copyExtensionFields(part, copyResourceFields(part, newObjects[newObjects.length - 1]));
    }
    scene.objects.push(...newObjects);
    const rootNewId = idMap.get(rootPart.id);
    if (!scene.controlledId || !findObjectById(scene, scene.controlledId)) scene.controlledId = rootNewId;
    const created = newObjects.find((o) => o.id === rootNewId) || null;
    return { prefab, scene, rootId: rootNewId, created: created ? { ...created } : null, objects: newObjects };
  }

  instantiatePrefab(prefabRef, options = {}) {
    const draft = this._draftState();
    const res = this._instantiatePrefabIntoState(draft, prefabRef, options);
    if (!res) return null;
    this._commitScene(draft);
    const updatedScene = this.scene.scenes.find((s) => s.id === res.scene.id);
    const created = findObjectById(updatedScene, res.rootId);
    return created ? { ...created } : null;
  }

  _syncPrefabInstances(state, prefabId) {
    const prefab = (state.prefabs || []).find((p) => p.id === prefabId);
    if (!prefab) return false;
    const rootTpl = prefabRootPart(prefab);
    if (!rootTpl) return false;
    const tplIds = new Set(prefab.objects.map((o) => o.id));
    let changed = false;
    for (const scene of state.scenes || []) {
      const groups = new Map();
      for (const obj of scene.objects || []) {
        if (obj.prefabId !== prefabId || !obj.prefabInstanceId) continue;
        if (!groups.has(obj.prefabInstanceId)) groups.set(obj.prefabInstanceId, new Map());
        groups.get(obj.prefabInstanceId).set(obj.prefabPartId, obj);
      }
      for (const [instanceId, existing] of groups) {
        const place = new Map();
        for (const [partId, obj] of existing) place.set(partId, { obj, sceneId: obj.id });
        let usedIds = null;
        const ensureUsed = () => { if (!usedIds) usedIds = this._usedObjectIds(state); };
        if (!place.has(rootTpl.id)) {
          ensureUsed();
          const newId = this._nextObjectIdIn(usedIds);
          const order = siblingsOf(scene, '').reduce((max, s) => Math.max(max, s.order), -1) + 1;
          const rootObj = {
            id: newId, name: rootTpl.name, frame: rootTpl.frame, parentId: '',
            visible: rootTpl.visible !== false, order,
            x: rootTpl.x, y: rootTpl.y, rotation: rootTpl.rotation,
            character: { ...normalizeCharacter(rootTpl.character, DEFAULT_CHARACTER) },
            collider: { ...normalizeCollider(rootTpl.collider, DEFAULT_COLLIDER) },
            cameraFollow: { ...normalizeCameraFollow(rootTpl.cameraFollow, DEFAULT_CAMERA_FOLLOW) },
            prefabId, prefabInstanceId: instanceId, prefabPartId: rootTpl.id,
            prefabOverrides: {},
          };
          if (rootTpl.dialogue) rootObj.dialogue = rootTpl.dialogue;
          copyExtensionFields(rootTpl, copyResourceFields(rootTpl, rootObj));
          scene.objects.push(rootObj);
          place.set(rootTpl.id, { obj: rootObj, sceneId: newId });
          changed = true;
        }
        const rootSceneId = place.get(rootTpl.id)?.sceneId || '';
        for (const tpl of prefab.objects) {
          const isRoot = tpl.id === rootTpl.id;
          let entry = place.get(tpl.id);
          if (!entry) {
            ensureUsed();
            const newId = this._nextObjectIdIn(usedIds);
            let parentSceneId = rootSceneId;
            if (!isRoot && tpl.parentId && place.has(tpl.parentId)) parentSceneId = place.get(tpl.parentId).sceneId;
            const newObj = {
              id: newId, name: tpl.name, frame: tpl.frame, parentId: parentSceneId,
              visible: tpl.visible !== false, order: tpl.order,
              x: tpl.x, y: tpl.y, rotation: tpl.rotation,
              character: { ...normalizeCharacter(tpl.character, DEFAULT_CHARACTER) },
              collider: { ...normalizeCollider(tpl.collider, DEFAULT_COLLIDER) },
              cameraFollow: { ...normalizeCameraFollow(tpl.cameraFollow, DEFAULT_CAMERA_FOLLOW) },
              prefabId, prefabInstanceId: instanceId, prefabPartId: tpl.id,
              prefabOverrides: {},
            };
            if (tpl.dialogue) newObj.dialogue = tpl.dialogue;
            copyExtensionFields(tpl, copyResourceFields(tpl, newObj));
            scene.objects.push(newObj);
            entry = { obj: newObj, sceneId: newId };
            place.set(tpl.id, entry);
            changed = true;
          } else {
            const obj = entry.obj;
            if (!obj.prefabOverrides) obj.prefabOverrides = {};
            const ov = obj.prefabOverrides;
            if (!ov.name && obj.name !== tpl.name) { obj.name = tpl.name; changed = true; }
            if (!ov.frame && obj.frame !== tpl.frame) { obj.frame = tpl.frame; changed = true; }
            if (!ov.visible && obj.visible !== (tpl.visible !== false)) { obj.visible = tpl.visible !== false; changed = true; }
            if (!ov.x && obj.x !== tpl.x) { obj.x = tpl.x; changed = true; }
            if (!ov.y && obj.y !== tpl.y) { obj.y = tpl.y; changed = true; }
            if (!ov.rotation && obj.rotation !== tpl.rotation) { obj.rotation = tpl.rotation; changed = true; }
            if (!ov.dialogue && (obj.dialogue || '') !== (tpl.dialogue || '')) {
              if (tpl.dialogue) obj.dialogue = tpl.dialogue; else delete obj.dialogue;
              changed = true;
            }
            if (!isRoot && !ov.order && obj.order !== tpl.order) { obj.order = tpl.order; changed = true; }
            if (!isRoot && !ov.parentId) {
              const mappedParent = tpl.parentId && place.has(tpl.parentId) ? place.get(tpl.parentId).sceneId : rootSceneId;
              if (mappedParent && obj.parentId !== mappedParent) { obj.parentId = mappedParent; changed = true; }
            }
            obj.prefabId = prefabId;
            obj.prefabInstanceId = instanceId;
            obj.prefabPartId = tpl.id;
          }
        }
        const removeIds = new Set();
        for (const [partId, entry] of place) {
          if (!tplIds.has(partId)) removeIds.add(entry.sceneId);
        }
        if (removeIds.size) {
          const byId = new Map(scene.objects.map((o) => [o.id, o]));
          for (const obj of scene.objects) {
            if (removeIds.has(obj.id)) continue;
            if (removeIds.has(obj.parentId)) {
              let target = byId.get(obj.parentId)?.parentId || '';
              if (!target || removeIds.has(target)) target = rootSceneId || '';
              obj.parentId = target;
              changed = true;
            }
          }
          scene.objects = scene.objects.filter((o) => !removeIds.has(o.id));
          changed = true;
        }
      }
    }
    return changed;
  }

  updatePrefabPart(prefabRef, partId, patch = {}) {
    this.lastPrefabError = '';
    const draft = this._draftState();
    const prefab = findPrefabByRef(draft, prefabRef);
    if (!prefab) { this.lastPrefabError = 'Ese prefab no existe.'; return null; }
    const part = prefab.objects.find((o) => o.id === partId);
    if (!part) { this.lastPrefabError = 'Esa parte de la plantilla no existe.'; return null; }
    if (patch.name !== undefined) {
      const name = cleanText(patch.name, 40);
      if (name) part.name = name;
    }
    if (patch.frame !== undefined) {
      const frame = cleanText(patch.frame, 120);
      if (!frame) return null;
      if (this.atlas && this.atlas.frames && Object.keys(this.atlas.frames).length && !this.atlas.frames[frame]) return null;
      part.frame = frame;
    }
    if (patch.visible !== undefined) part.visible = patch.visible !== false && patch.visible !== 0 && patch.visible !== 'false';
    if (patch.x !== undefined && Number.isFinite(Number(patch.x))) part.x = round3(patch.x, part.x);
    if (patch.y !== undefined && Number.isFinite(Number(patch.y))) part.y = round3(patch.y, part.y);
    if (patch.rotation !== undefined && Number.isFinite(Number(patch.rotation))) part.rotation = normalizeAngleDegrees(patch.rotation);
    if (patch.order !== undefined && Number.isFinite(Number(patch.order))) part.order = Math.max(0, Math.trunc(Number(patch.order)));
    if (patch.parentId !== undefined) {
      const nextParent = typeof patch.parentId === 'string' ? patch.parentId.trim() : '';
      if (nextParent) {
        if (nextParent === part.id || !prefab.objects.some((o) => o.id === nextParent)) {
          this.lastPrefabError = 'El padre indicado no existe en la plantilla.';
          return null;
        }
        let cur = prefab.objects.find((o) => o.id === nextParent);
        const seen = new Set([part.id]);
        while (cur) {
          if (seen.has(cur.id)) { this.lastPrefabError = 'Referencia circular en la plantilla del prefab.'; return null; }
          seen.add(cur.id);
          cur = cur.parentId ? prefab.objects.find((o) => o.id === cur.parentId) : null;
        }
      }
      part.parentId = nextParent;
    }
    if (this._prefabParentCycle(prefab.objects)) {
      this.lastPrefabError = 'Referencia circular en la plantilla del prefab.';
      return null;
    }
    this._syncPrefabInstances(draft, prefab.id);
    this._commitScene(draft);
    const updated = (this.scene.prefabs || []).find((p) => p.id === prefab.id)?.objects.find((o) => o.id === partId);
    return updated ? { ...updated } : null;
  }

  applyPrefabOverrides(objectId) {
    this.lastPrefabError = '';
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const obj = findObjectById(scene, objectId);
    if (!obj || !obj.prefabId || !obj.prefabPartId) {
      this.lastPrefabError = 'El objeto no pertenece a un prefab.';
      return null;
    }
    const prefab = findPrefabByRef(draft, obj.prefabId);
    const part = prefab?.objects.find((o) => o.id === obj.prefabPartId);
    if (!prefab || !part) {
      this.lastPrefabError = 'La plantilla del prefab no está disponible.';
      return null;
    }
    const ov = obj.prefabOverrides || {};
    if (!Object.keys(ov).length) {
      this.lastPrefabError = 'El objeto no tiene cambios locales que aplicar.';
      return null;
    }
    for (const prop of Object.keys(ov)) {
      if (prop === 'parentId') {
        const parent = obj.parentId ? findObjectById(scene, obj.parentId) : null;
        if (parent && parent.prefabId === obj.prefabId && parent.prefabInstanceId === obj.prefabInstanceId && parent.prefabPartId) {
          part.parentId = parent.prefabPartId;
          delete ov.parentId;
        }
      } else if (prop === 'order') {
        part.order = Math.max(0, Math.trunc(Number(obj.order) || 0));
        delete ov.order;
      } else if (prop === 'name') {
        const name = cleanText(obj.name, 40);
        if (name) { part.name = name; delete ov.name; }
      } else if (prop === 'frame') {
        const frame = cleanText(obj.frame, 120);
        if (frame) { part.frame = frame; delete ov.frame; }
      } else if (prop === 'visible') {
        part.visible = obj.visible !== false;
        delete ov.visible;
      } else if (prop === 'x') {
        part.x = round3(obj.x, part.x);
        delete ov.x;
      } else if (prop === 'y') {
        part.y = round3(obj.y, part.y);
        delete ov.y;
      } else if (prop === 'rotation') {
        part.rotation = normalizeAngleDegrees(obj.rotation);
        delete ov.rotation;
      } else if (prop === 'dialogue') {
        if (obj.dialogue) part.dialogue = obj.dialogue; else delete part.dialogue;
        delete ov.dialogue;
      }
    }
    if (this._prefabParentCycle(prefab.objects)) {
      this.lastPrefabError = 'Aplicar los cambios crearía una referencia circular en la plantilla.';
      return null;
    }
    obj.prefabOverrides = ov;
    this._syncPrefabInstances(draft, prefab.id);
    this._commitScene(draft);
    const updated = findObjectById(this._activeScene(this.scene), objectId);
    return updated ? { ...updated } : true;
  }

  revertPrefabOverrides(objectId) {
    this.lastPrefabError = '';
    const draft = this._draftState();
    const scene = this._activeScene(draft);
    const obj = findObjectById(scene, objectId);
    if (!obj || !obj.prefabId || !obj.prefabPartId) {
      this.lastPrefabError = 'El objeto no pertenece a un prefab.';
      return null;
    }
    const prefab = findPrefabByRef(draft, obj.prefabId);
    const part = prefab?.objects.find((o) => o.id === obj.prefabPartId);
    if (!prefab || !part) {
      this.lastPrefabError = 'La plantilla del prefab no está disponible.';
      return null;
    }
    const ov = obj.prefabOverrides || {};
    if (!Object.keys(ov).length) {
      this.lastPrefabError = 'El objeto no tiene cambios locales que revertir.';
      return null;
    }
    const rootTpl = prefabRootPart(prefab);
    const instanceParts = new Map();
    for (const other of scene.objects) {
      if (other.prefabId === obj.prefabId && other.prefabInstanceId === obj.prefabInstanceId && other.prefabPartId) {
        instanceParts.set(other.prefabPartId, other);
      }
    }
    for (const prop of Object.keys(ov)) {
      if (prop === 'parentId') {
        if (rootTpl && part.id === rootTpl.id) obj.parentId = '';
        else {
          const parentPart = part.parentId ? instanceParts.get(part.parentId) : null;
          obj.parentId = parentPart ? parentPart.id : '';
        }
        delete ov.parentId;
      } else if (prop === 'name') { obj.name = part.name; delete ov.name; }
      else if (prop === 'frame') { obj.frame = part.frame; delete ov.frame; }
      else if (prop === 'visible') { obj.visible = part.visible !== false; delete ov.visible; }
      else if (prop === 'x') { obj.x = part.x; delete ov.x; }
      else if (prop === 'y') { obj.y = part.y; delete ov.y; }
      else if (prop === 'rotation') { obj.rotation = part.rotation; delete ov.rotation; }
      else if (prop === 'dialogue') {
        if (part.dialogue) obj.dialogue = part.dialogue; else delete obj.dialogue;
        delete ov.dialogue;
      }
      else if (prop === 'order') { obj.order = part.order; delete ov.order; }
    }
    obj.prefabOverrides = ov;
    this._commitScene(draft);
    const updated = findObjectById(this._activeScene(this.scene), objectId);
    return updated ? { ...updated } : true;
  }

  updatePrefabTemplateFromBranch(prefabRef, objectId) {
    this.lastPrefabError = '';
    const draft = this._draftState();
    const prefab = findPrefabByRef(draft, prefabRef);
    const scene = this._activeScene(draft);
    const rootObj = findObjectById(scene, objectId);
    if (!prefab) { this.lastPrefabError = 'Ese prefab no existe.'; return false; }
    if (!rootObj) { this.lastPrefabError = 'No hay ningún objeto seleccionado en la escena activa.'; return false; }
    const branchIds = objectSubtreeIds(scene, objectId);
    const branch = scene.objects.filter((o) => branchIds.has(o.id));
    if (branch.some((o) => o.prefabId === prefab.id)) {
      this.lastPrefabError = 'La rama contiene una copia del mismo prefab: referencia circular.';
      return false;
    }
    const built = this._templateFromBranch(scene, objectId);
    if (!built || !built.objects.length) {
      this.lastPrefabError = 'La rama seleccionada está vacía.';
      return false;
    }
    const existingIds = new Set((draft.prefabs || []).map((p) => p.id));
    prefab.objects = built.objects;
    prefab.dependencies = built.dependencies.filter((id) => existingIds.has(id) && id !== prefab.id);
    const cycle = findPrefabCycle(draft.prefabs || []);
    if (cycle) {
      this.lastPrefabError = `Referencia circular entre prefabs: ${cycle.join(' → ')}.`;
      return false;
    }
    if (this._prefabParentCycle(prefab.objects)) {
      this.lastPrefabError = 'Referencia circular en la plantilla del prefab.';
      return false;
    }
    this._syncPrefabInstances(draft, prefab.id);
    this._commitScene(draft);
    return true;
  }

  // ---------- Copia temporal de prueba ----------
  // La prueba corre sobre una copia de las escenas con posiciones, tiempo y
  // entrada propios; la escena editada y el proyecto guardado no cambian.
  canTest(mode = 'scene') {
    const scene = mode === 'game'
      ? (this.scene.scenes.find((s) => s.id === this.scene.initialSceneId) || this.scene.scenes[0] || null)
      : this._activeScene(this.scene);
    return !!scene && resolveSceneRenderObjects(scene).length > 0;
  }

  canStartTest() {
    return this.canTest('game');
  }

  _sandboxPositions(sceneState) {
    const out = new Map();
    const active = this._activeScene(sceneState);
    if (!active) return out;
    for (const rec of resolveSceneRenderObjects(active)) out.set(rec.id, { x: rec.x, y: rec.y });
    return out;
  }

  _sandboxControlled(sandbox) {
    const scene = sandbox?.scene;
    if (!scene || !Array.isArray(scene.sprites) || !scene.sprites.length) return null;
    return scene.sprites.find((s) => s.id === scene.controlledId) || scene.sprites[0] || null;
  }

  _sandboxControlled2(sandbox) {
    const scene = sandbox?.scene;
    if (!scene || !Array.isArray(scene.sprites) || !scene.sprites.length) return null;
    const p1 = scene.sprites.find((s) => s.id === scene.controlledId) || scene.sprites[0] || null;
    const wanted = scene.controlled2Id || '';
    const byId = wanted ? scene.sprites.find((s) => s.id === wanted) : null;
    if (byId && (!p1 || byId.id !== p1.id)) return byId;
    return scene.sprites.find((s) => !p1 || s.id !== p1.id) || null;
  }

  _moveSandboxRuleObject(sandbox, objectId, dx, dy) {
    if (!sandbox) return false;
    const dxv = round3(finite(dx, 0), 0);
    const dyv = round3(finite(dy, 0), 0);
    if (!dxv && !dyv) return false;
    const draft = normalizeBlankScene(sandbox.scene);
    const scene = this._activeScene(draft);
    if (!scene) return false;
    const wanted = String(objectId || '');
    const obj = findObjectById(scene, wanted)
      || (scene.objects || []).find((o) => String(o.name || '').toLowerCase() === wanted.toLowerCase());
    if (!obj) return false;
    obj.x = round3(finite(obj.x, 0) + dxv, 0);
    obj.y = round3(finite(obj.y, 0) + dyv, 0);
    const movedIds = objectSubtreeIds(scene, obj.id);
    const normalized = normalizeBlankScene(draft);
    if (!sandbox.positions || typeof sandbox.positions.set !== 'function') sandbox.positions = new Map();
    for (const id of movedIds) {
      const pos = sandbox.positions.get(id);
      if (pos) sandbox.positions.set(id, { x: round3(finite(pos.x, 0) + dxv, 0), y: round3(finite(pos.y, 0) + dyv, 0) });
    }
    for (const rec of normalized.sprites || []) {
      if (movedIds.has(rec.id) && !sandbox.positions.has(rec.id)) {
        sandbox.positions.set(rec.id, { x: rec.x, y: rec.y });
      }
    }
    sandbox.scene = normalized;
    sandbox.controlledId = normalized.controlledId || sandbox.controlledId || '';
    this._testPos = sandbox.positions;
    this._syncEntities();
    return true;
  }

  _instantiatePrefabInSandbox(sandbox, prefabRef, options = {}) {
    if (!sandbox) return null;
    const draft = normalizeBlankScene(sandbox.scene);
    const res = this._instantiatePrefabIntoState(draft, prefabRef, options);
    if (!res) {
      sandbox.ruleError = this.lastPrefabError || '';
      return null;
    }
    const normalized = normalizeBlankScene(draft);
    if (!sandbox.positions || typeof sandbox.positions.set !== 'function') sandbox.positions = new Map();
    const live = new Set((normalized.sprites || []).map((s) => s.id));
    for (const id of [...sandbox.positions.keys()]) {
      if (!live.has(id)) sandbox.positions.delete(id);
    }
    for (const rec of normalized.sprites || []) {
      if (!sandbox.positions.has(rec.id)) sandbox.positions.set(rec.id, { x: rec.x, y: rec.y });
    }
    sandbox.scene = normalized;
    sandbox.controlledId = normalized.controlledId || sandbox.controlledId || '';
    this._testPos = sandbox.positions;
    this._syncEntities();
    const updatedScene = normalized.scenes.find((s) => s.id === res.scene.id);
    const created = findObjectById(updatedScene, res.rootId);
    return created ? { ...created } : null;
  }

  _createRuleEnv(sandbox) {
    return {
      getExtensionData: () => this.getExtensionData(),
      getSceneId: () => {
        const scene = this._activeScene(sandbox.scene);
        return scene ? scene.id : '';
      },
      getSceneObjects: () => {
        const scene = this._activeScene(sandbox.scene);
        return Array.isArray(scene?.objects) ? scene.objects : [];
      },
      getControlledId: () => {
        const scene = this._activeScene(sandbox.scene);
        return scene?.controlledId || sandbox.controlledId || '';
      },
      getPositions: () => sandbox.positions || new Map(),
      getVisibleIds: () => new Set((sandbox.scene?.sprites || []).map((s) => s.id)),
      getInput: () => sandbox.input || { x: 0, y: 0, jump: false },
      getSpawnBase: () => {
        const scene = this._activeScene(sandbox.scene);
        const ctrl = scene?.controlledId || sandbox.controlledId || '';
        const pos = ctrl && sandbox.positions ? sandbox.positions.get(ctrl) : null;
        if (pos) return { x: pos.x, y: pos.y };
        const cam = sandbox.camera || sandbox.scene?.camera || { x: 0, y: 0 };
        return { x: finite(cam.x, 0), y: finite(cam.y, 0) };
      },
      moveObject: (objectId, dx, dy) => this._moveSandboxRuleObject(sandbox, objectId, dx, dy),
      spawnPrefab: (prefabRef, options) => this._instantiatePrefabInSandbox(sandbox, prefabRef, options || {}),
      changeScene: (ref) => this._changeTestSandboxScene(sandbox, ref),
    };
  }

  _startSandboxRules(sandbox) {
    if (!sandbox) return;
    sandbox.ruleError = '';
    sandbox.ruleEnv = this._createRuleEnv(sandbox);
    const graph = normalizeRuleGraphState(this.ruleGraph || { nodes: [], edges: [], variables: {} });
    sandbox.rules = new VisualRuleRuntime(graph);
    try {
      sandbox.rules.start(sandbox.ruleEnv);
    } catch (err) {
      sandbox.ruleError = err.message || String(err);
    }
  }

  _stepSandboxRules(sandbox, dt) {
    if (!sandbox || !sandbox.rules || !(dt > 0)) return;
    if (!sandbox.ruleEnv) sandbox.ruleEnv = this._createRuleEnv(sandbox);
    try {
      sandbox.rules.step(dt, sandbox.ruleEnv);
    } catch (err) {
      sandbox.ruleError = err.message || String(err);
    }
  }

  createTestSandbox(mode = 'scene') {
    const testMode = mode === 'game' ? 'game' : 'scene';
    const draft = normalizeBlankScene(this.scene);
    if (testMode === 'game') {
      const initial = draft.scenes.find((s) => s.id === draft.initialSceneId) || draft.scenes[0];
      if (initial) draft.activeSceneId = initial.id;
    }
    const scene = normalizeBlankScene(draft);
    const active = this._activeScene(scene);
    if (!active || !resolveSceneRenderObjects(active).length) return null;
    const positions = this._sandboxPositions(scene);
    if (!positions.size) return null;
    return {
      mode: testMode,
      scene,
      positions,
      controlledId: scene.controlledId || active.controlledId || '',
      controlled2Id: scene.controlled2Id || active.controlled2Id || '',
      input: { x: 0, y: 0, jump: false },
      input2: { x: 0, y: 0, jump: false },
      time: 0,
      steps: 0,
      transitions: 0,
      paused: false,
      camera: { ...scene.camera },
      bodies: new Map(),
      jumpPrev: false,
      jumpPrev2: false,
      originSceneId: this.scene.activeSceneId,
      events: [],
      rules: null,
      ruleEnv: null,
      ruleError: '',
    };
  }

  attachTestSandbox(sandbox) {
    if (!sandbox || !sandbox.scene || this.testSandbox) return false;
    const active = this._activeScene(sandbox.scene);
    if (!active || !resolveSceneRenderObjects(active).length) return false;
    if (!sandbox.positions || typeof sandbox.positions.set !== 'function') {
      sandbox.positions = this._sandboxPositions(sandbox.scene);
    }
    if (!sandbox.positions.size) return false;
    if (!Array.isArray(sandbox.events)) sandbox.events = [];
    if (!sandbox.camera || typeof sandbox.camera !== 'object') sandbox.camera = { ...sandbox.scene.camera };
    if (!sandbox.bodies || typeof sandbox.bodies.set !== 'function') sandbox.bodies = new Map();
    if (!sandbox.input2 || typeof sandbox.input2 !== 'object') sandbox.input2 = { x: 0, y: 0, jump: false };
    sandbox.jumpPrev = false;
    sandbox.jumpPrev2 = false;
    sandbox.interactPrev = false;
    this.testSandbox = sandbox;
    this.testing = true;
    this.testReturnSceneId = this.scene.activeSceneId;
    this._testPos = sandbox.positions;
    this._interpPrev = null;
    sandbox.paused = false;
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    this._startSandboxRules(sandbox);
    // La conversación marcada como inicial arranca al jugar el juego completo
    // (no al restaurar una partida guardada ni en la prueba dentro de Studio,
    // donde el editor de diálogos tiene su propia vista previa).
    if (sandbox.mode === 'game' && !sandbox.skipDialogueStart && !this.studioMode) {
      const savedDialogue = sandbox.restoreDialogue || this._savedDialogueState || null;
      if (savedDialogue && typeof savedDialogue === 'object') {
        try { this.restoreDialogueState(savedDialogue); } catch (err) { this._savedDialogueState = null; }
        this._savedDialogueState = null;
      } else {
        const startId = initialDialogueId(this.dialogueLibrary);
        if (startId) this.startDialogue(startId);
      }
    } else if (sandbox.mode === 'game' && sandbox.restoreDialogue) {
      try { this.restoreDialogueState(sandbox.restoreDialogue); } catch (err) { /* restaurar diálogo opcional */ }
      sandbox.restoreDialogue = null;
    }
    return true;
  }

  detachTestSandbox(sandbox = this.testSandbox) {
    if (!sandbox || sandbox !== this.testSandbox) return false;
    this.testSandbox = null;
    this.testing = false;
    this.testReturnSceneId = '';
    this._testPos = new Map();
    this._interpPrev = null;
    if (sandbox.positions && typeof sandbox.positions.clear === 'function') sandbox.positions.clear();
    if (sandbox.bodies && typeof sandbox.bodies.clear === 'function') sandbox.bodies.clear();
    if (Array.isArray(sandbox.events)) sandbox.events.length = 0;
    sandbox.rules = null;
    sandbox.ruleEnv = null;
    sandbox.ruleError = '';
    sandbox.dialogueRuntime = null;
    sandbox.dialogueVars = null;
    sandbox.interactPrev = false;
    sandbox.navPrev = { neg: false, pos: false };
    sandbox.input = { x: 0, y: 0, jump: false };
    sandbox.input2 = { x: 0, y: 0, jump: false };
    sandbox.paused = false;
    sandbox.camera = null;
    sandbox.jumpPrev = false;
    sandbox.jumpPrev2 = false;
    sandbox.controlledId = '';
    sandbox.controlled2Id = '';
    this._dialogueRuntime = null;
    this._dialogueLocalVars = {};
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    return true;
  }

  _sandboxSolids(sb, active, ignoreId) {
    const out = [];
    const sprites = sb.scene.sprites || [];
    for (const rec of sprites) {
      if (rec.id === ignoreId) continue;
      const obj = findObjectById(active, rec.id);
      const col = obj?.collider;
      if (!col || !col.enabled || !col.solid) continue;
      out.push({ x: rec.x, y: rec.y, halfW: col.width / 2, halfH: col.height / 2 });
    }
    return out;
  }

  _updateSandboxCamera(sb, x, y, follow, step) {
    const sceneCam = sb.scene.camera || { x: 0, y: 0, zoom: 1.5 };
    if (!sb.camera) sb.camera = { ...sceneCam };
    if (follow.enabled) {
      const tx = x + follow.offsetX;
      const ty = y + follow.offsetY;
      const k = follow.smooth <= 0 ? 1 : 1 - Math.exp(-follow.smooth * step);
      sb.camera.x = round3(sb.camera.x + (tx - sb.camera.x) * k, sb.camera.x);
      sb.camera.y = round3(sb.camera.y + (ty - sb.camera.y) * k, sb.camera.y);
      sb.camera.zoom = sceneCam.zoom;
    } else {
      sb.camera.x = sceneCam.x;
      sb.camera.y = sceneCam.y;
      sb.camera.zoom = sceneCam.zoom;
    }
  }

  // Un paso fijo de la prueba: mueve el personaje controlado dentro de la
  // copia temporal con su movimiento, gravedad, salto, colisión y cámara.
  _readPlayerMove(move, player = 1) {
    if (move && typeof move === 'object') {
      return {
        vx: Math.max(-1, Math.min(1, Number(move.x) || 0)),
        vy: Math.max(-1, Math.min(1, Number(move.y) || 0)),
        jumpDown: !!move.jump,
      };
    }
    let vx = 0;
    let vy = 0;
    let jumpDown = false;
    const input = this.engine?.input;
    if (input) {
      if (typeof input.moveVector === 'function') {
        const mv = input.moveVector(player) || {};
        vx = Number(mv.x) || 0;
        vy = Number(mv.y) || 0;
      }
      if (typeof input.isDown === 'function') {
        try { jumpDown = !!input.isDown('jump', player); } catch (err) { jumpDown = false; }
      }
    }
    return {
      vx: Math.max(-1, Math.min(1, vx)),
      vy: Math.max(-1, Math.min(1, vy)),
      jumpDown,
    };
  }

  // Colisión con el mapa pintado: solo bloquean las casillas con capa de
  // colisión o tile base editado (el terreno procedural no pintado queda
  // invisible en los proyectos 2D vacíos y no debe chocar).
  _tileSolidAt(tx, ty) {
    const world = this.world;
    if (!world) return false;
    if (typeof world.paintedSolidAt === 'function') return world.paintedSolidAt(tx, ty);
    return false;
  }

  _tileBlocked(x, y, halfW, halfH) {
    const minTx = Math.floor(x - halfW + 1e-4);
    const maxTx = Math.floor(x + halfW - 1e-4);
    const minTy = Math.floor(y - halfH + 1e-4);
    const maxTy = Math.floor(y + halfH - 1e-4);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (this._tileSolidAt(tx, ty)) return true;
      }
    }
    return false;
  }

  // Avanza por el eje X sin entrar en tiles sólidos (paso máximo de 0.2 tile
  // para no atravesar paredes a velocidades altas).
  _resolveTileX(fromX, y, toX, halfW, halfH) {
    if (!(Number.isFinite(fromX) && Number.isFinite(toX)) || fromX === toX) return fromX;
    const dx = toX - fromX;
    const steps = Math.max(1, Math.ceil(Math.abs(dx) / 0.2));
    const step = dx / steps;
    let cur = fromX;
    for (let i = 0; i < steps; i++) {
      const next = cur + step;
      if (this._tileBlocked(next, y, halfW, halfH)) break;
      cur = next;
    }
    return cur;
  }

  _resolveTileY(x, fromY, toY, halfW, halfH) {
    if (!(Number.isFinite(fromY) && Number.isFinite(toY)) || fromY === toY) {
      return { y: fromY, hitDown: false, hitUp: false };
    }
    const dy = toY - fromY;
    const steps = Math.max(1, Math.ceil(Math.abs(dy) / 0.2));
    const step = dy / steps;
    let cur = fromY;
    for (let i = 0; i < steps; i++) {
      const next = cur + step;
      if (this._tileBlocked(x, next, halfW, halfH)) {
        return { y: cur, hitDown: dy > 0, hitUp: dy < 0 };
      }
      cur = next;
    }
    return { y: cur, hitDown: false, hitUp: false };
  }

  _stepSandboxBody(sb, active, sprite, input, prevKey, step) {
    const obj = findObjectById(active, sprite.id);
    const character = normalizeCharacter(obj?.character, DEFAULT_CHARACTER);
    const collider = normalizeCollider(obj?.collider, DEFAULT_COLLIDER);
    const pos = sb.positions.get(sprite.id) || { x: sprite.x, y: sprite.y };
    if (!sb.bodies || typeof sb.bodies.get !== 'function') sb.bodies = new Map();
    let body = sb.bodies.get(sprite.id);
    if (!body) {
      body = { vx: 0, vy: 0, grounded: false };
      sb.bodies.set(sprite.id, body);
    }
    const wantJump = input.jumpDown && !sb[prevKey];
    sb[prevKey] = input.jumpDown;
    const solids = collider.enabled ? this._sandboxSolids(sb, active, sprite.id) : [];
    const halfW = Math.max(0.05, collider.width / 2);
    const halfH = Math.max(0.05, collider.height / 2);
    let nx = pos.x;
    let ny = pos.y;
    if (character.mode === 'platformer') {
      if (input.vx !== 0) {
        const dx = input.vx * character.speed * step;
        if (collider.enabled) {
          const limited = this._resolveTileX(pos.x, pos.y, pos.x + dx, halfW, halfH);
          nx = resolveAxisX(pos.x, pos.y, limited - pos.x, halfW, halfH, solids);
        } else {
          nx = pos.x + dx;
        }
      }
      if (wantJump && body.grounded) {
        body.vy = -Math.max(0, character.jump);
        body.grounded = false;
      }
      body.vy = Math.min(60, body.vy + Math.max(0, character.gravity) * step);
      const dy = body.vy * step;
      if (collider.enabled) {
        const limited = this._resolveTileY(nx, pos.y, pos.y + dy, halfW, halfH);
        const vertical = resolveAxisY(nx, pos.y, limited.y - pos.y, halfW, halfH, solids);
        ny = vertical.y;
        if (vertical.hitDown || limited.hitDown) { body.vy = 0; body.grounded = true; }
        else if (vertical.hitUp || limited.hitUp) { body.vy = 0; body.grounded = false; }
        else body.grounded = body.vy >= 0 ? standingOnSolid(nx, ny, halfW, halfH, solids) : false;
      } else {
        ny = pos.y + dy;
        body.grounded = false;
      }
    } else if (character.mode === 'topdown') {
      let dx = input.vx;
      let dy = input.vy;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      dx *= character.speed * step;
      dy *= character.speed * step;
      if (collider.enabled) {
        if (dx !== 0) {
          const limited = this._resolveTileX(pos.x, pos.y, pos.x + dx, halfW, halfH);
          nx = resolveAxisX(pos.x, pos.y, limited - pos.x, halfW, halfH, solids);
        }
        if (dy !== 0) {
          const limited = this._resolveTileY(nx, pos.y, pos.y + dy, halfW, halfH);
          ny = resolveAxisY(nx, pos.y, limited.y - pos.y, halfW, halfH, solids).y;
        }
      } else {
        nx = pos.x + dx;
        ny = pos.y + dy;
      }
      body.vx = 0;
      body.vy = 0;
      body.grounded = false;
    }
    sb.positions.set(sprite.id, { x: round3(nx, 0), y: round3(ny, 0) });
    return sb.positions.get(sprite.id);
  }

  // Un paso fijo de la prueba: mueve al jugador controlado (y al segundo
  // jugador si el cooperativo está activo) dentro de la copia temporal con su
  // movimiento, gravedad, salto, colisión y cámara compartida.
  stepTestSandbox(dt, move = null, move2 = null) {
    const sb = this.testSandbox;
    if (!sb) return false;
    const step = Math.max(0, Number(dt) || 0);
    const input1 = this._readPlayerMove(move, 1);
    const ctrl = this._sandboxControlled(sb);
    const p2 = this.coopEnabled ? this._sandboxControlled2(sb) : null;
    const twoPlayers = !!(p2 && (!ctrl || p2.id !== ctrl.id));
    let input2 = { vx: 0, vy: 0, jumpDown: false };
    if (twoPlayers) {
      const explicit = move && typeof move === 'object';
      if (move2 && typeof move2 === 'object') input2 = this._readPlayerMove(move2, 2);
      else if (!explicit) input2 = this._readPlayerMove(null, 2);
    }
    let interactDown = false;
    const inputDev = this.engine?.input;
    if (inputDev && typeof inputDev.isDown === 'function') {
      try { interactDown = !!inputDev.isDown('interact'); } catch (err) { interactDown = false; }
    }
    const interactPressed = interactDown && !sb.interactPrev;
    sb.interactPrev = interactDown;
    const actionDown = (name) => {
      if (!inputDev || typeof inputDev.isDown !== 'function') return false;
      try { return !!inputDev.isDown(name); } catch (err) { return false; }
    };
    if (!sb.navPrev || typeof sb.navPrev !== 'object') sb.navPrev = { neg: false, pos: false };
    const navNeg = actionDown('up') || actionDown('left');
    const navPos = actionDown('down') || actionDown('right');
    const navNegPressed = navNeg && !sb.navPrev.neg;
    const navPosPressed = navPos && !sb.navPrev.pos;
    sb.navPrev.neg = navNeg;
    sb.navPrev.pos = navPos;
    const dialogue = this.testSandbox?.dialogueRuntime || null;
    let dialogueActive = !!(dialogue && dialogue.active);
    if (dialogueActive) {
      const dstate = this.getDialogueState();
      if (dstate.kind === 'line' && interactPressed) {
        dialogue.advance();
      } else if (dstate.kind === 'choice') {
        if (navNegPressed) this.moveDialogueCursor(-1);
        if (navPosPressed) this.moveDialogueCursor(1);
        if (interactPressed) this.confirmDialogue();
      }
    } else if (interactPressed && ctrl) {
      // Interactuar cerca de un objeto con conversación asignada la abre.
      const cpos = sb.positions?.get(ctrl.id) || { x: finite(ctrl.x, 0), y: finite(ctrl.y, 0) };
      const target = this._dialogueTargetNear(cpos.x, cpos.y, 2);
      if (target) {
        this.startDialogue(target.dialogue);
        dialogueActive = true;
      }
    }
    if (dialogueActive) {
      input1.vx = 0;
      input1.vy = 0;
      input1.jumpDown = false;
      input2 = { vx: 0, vy: 0, jumpDown: false };
    }
    sb.input = { x: input1.vx, y: input1.vy, jump: input1.jumpDown };
    sb.input2 = { x: input2.vx, y: input2.vy, jump: input2.jumpDown };
    sb.time = Math.max(0, (Number(sb.time) || 0) + step);
    sb.steps = Math.max(0, Math.trunc(Number(sb.steps) || 0) + 1);
    // Autoguardado periódico durante el juego completo (no en la prueba del editor).
    if (sb.mode === 'game' && !this.studioMode && step > 0) {
      this._autosaveAcc = (Number(this._autosaveAcc) || 0) + step;
      if (this._autosaveAcc >= 15) {
        this._autosaveAcc = 0;
        this.autosave();
      }
    }
    if (!ctrl || step <= 0) {
      sb.jumpPrev = input1.jumpDown;
      sb.jumpPrev2 = input2.jumpDown;
      if (step > 0) this._stepSandboxRules(sb, step);
      return true;
    }
    const active = this._activeScene(sb.scene);
    const pos1 = this._stepSandboxBody(sb, active, ctrl, input1, 'jumpPrev', step);
    let pos2 = null;
    if (twoPlayers) pos2 = this._stepSandboxBody(sb, active, p2, input2, 'jumpPrev2', step);
    else sb.jumpPrev2 = false;
    const obj = findObjectById(active, ctrl.id);
    const follow = normalizeCameraFollow(obj?.cameraFollow, DEFAULT_CAMERA_FOLLOW);
    const camX = pos2 ? (pos1.x + pos2.x) / 2 : pos1.x;
    const camY = pos2 ? (pos1.y + pos2.y) / 2 : pos1.y;
    this._updateSandboxCamera(sb, camX, camY, follow, step);
    this._stepSandboxRules(sb, step);
    return true;
  }

  startTest() {
    if (this.testing || this.testSandbox) return false;
    const sandbox = this.createTestSandbox('game');
    if (!sandbox) return false;
    return this.attachTestSandbox(sandbox);
  }

  stopTest() {
    if (!this.testSandbox) {
      this.testing = false;
      this.testReturnSceneId = '';
      return false;
    }
    return this.detachTestSandbox(this.testSandbox);
  }

  testPosition(id) {
    const pos = this._testPos.get(id);
    return pos ? { x: pos.x, y: pos.y } : null;
  }

  testScene() {
    return this.testSandbox ? normalizeBlankScene(this.testSandbox.scene) : null;
  }

  // ---------- Guardado y API compatible con las herramientas ----------
  serialize() {
    const payload = {
      mode: PROJECT_MODE_BLANK,
      scene: this.getScene(),
      coop: this.coopEnabled,
      actions2: this.getPlayer2Bindings(),
      dialogues: this.getDialogues(),
      dialogueLocale: this.dialogueLocale,
      dialogue: this.getDialogueSaveState(),
      particlePresets: this.getParticlePresets(),
    };
    const sb = this.testSandbox;
    if (sb && sb.positions && typeof sb.positions.entries === 'function') {
      const positions = {};
      for (const [id, pos] of sb.positions) {
        positions[id] = { x: round3(finite(pos?.x, 0), 0), y: round3(finite(pos?.y, 0), 0) };
      }
      if (Object.keys(positions).length) payload.positions = positions;
      if (sb.scene?.activeSceneId) payload.activeSceneId = sb.scene.activeSceneId;
    }
    return payload;
  }

  _applyLoadedSave(saved) {
    if (!saved || typeof saved !== 'object') return false;
    if (saved.scene) {
      try { this.scene = normalizeBlankScene(saved.scene); } catch (err) { this.scene = defaultBlankScene(); }
      if (this.scene && saved.positions && typeof saved.positions === 'object') {
        const scenes = Array.isArray(this.scene.scenes) ? this.scene.scenes : [];
        if (saved.activeSceneId && scenes.some((s) => s.id === saved.activeSceneId)) {
          this.scene.activeSceneId = saved.activeSceneId;
        }
        for (const scene of scenes) {
          for (const obj of scene.objects || []) {
            const pos = saved.positions[obj.id];
            if (pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y))) {
              obj.x = round3(pos.x, obj.x);
              obj.y = round3(pos.y, obj.y);
            }
          }
        }
        this.scene = normalizeBlankScene(this.scene);
      }
    }
    if (typeof saved.coop === 'boolean') this.coopEnabled = saved.coop;
    if (saved.actions2) this.actionBindings2 = normalizePlayer2Bindings(saved.actions2);
    if (saved.dialogues) {
      try { this.dialogueLibrary = normalizeDialogueLibrary(saved.dialogues); }
      catch (err) { this.dialogueLibrary = normalizeDialogueLibrary(null); }
    }
    if (saved.dialogueLocale) this.dialogueLocale = normalizeDialogueLocale(saved.dialogueLocale);
    if (saved.dialogue && typeof saved.dialogue === 'object') this._savedDialogueState = saved.dialogue;
    if (Array.isArray(saved.particlePresets)) this.particlePresets = normalizeParticlePresets(saved.particlePresets);
    this.hadSave = true;
    return true;
  }

  // Preajustes de partículas del proyecto (editor visual).
  setParticlePresets(raw) {
    this.particlePresets = normalizeParticlePresets(raw);
    return this.getParticlePresets();
  }

  getParticlePresets() {
    return this.particlePresets.map((preset) => ({ ...preset }));
  }

  emitParticlePreset(ref, x = 0, y = 0, overrides = {}) {
    const key = cleanText(ref, 60).toLowerCase();
    const preset = this.particlePresets.find((p) => p.id.toLowerCase() === key || String(p.name).toLowerCase() === key);
    const particles = this.engine?.particles;
    if (!preset || !particles || typeof particles.burst !== 'function') return false;
    particles.burst(finite(x, 0), finite(y, 0), particlePresetBurstOptions(preset, overrides));
    return true;
  }

  // Guarda en una ranura manual (1-9) de la partida.
  saveSlot(slot) {
    if (!this.saveManager || typeof this.saveManager.saveSlot !== 'function') return false;
    return this.saveManager.saveSlot(slot, this.serialize());
  }

  getSaveSlots() {
    return typeof this.saveManager?.listSlots === 'function' ? this.saveManager.listSlots() : [];
  }

  loadSlot(slot) {
    if (!this.saveManager || typeof this.saveManager.loadSlot !== 'function') return false;
    const saved = this.saveManager.loadSlot(slot);
    if (!saved || typeof saved !== 'object') return false;
    this._applyLoadedSave(saved);
    const sb = this.testSandbox;
    if (sb) {
      const draft = normalizeBlankScene(this.scene);
      sb.scene = draft;
      sb.positions = this._sandboxPositions(draft);
      this._testPos = sb.positions;
      sb.controlledId = draft.controlledId || this._activeScene(draft)?.controlledId || '';
      sb.dialogueRuntime = null;
      sb.dialogueVars = null;
      this._startSandboxRules(sb);
      this._dialogueRuntime = null;
      this._dialogueLocalVars = {};
      this._savedDialogueState = null;
      if (saved.dialogue && typeof saved.dialogue === 'object') this.restoreDialogueState(saved.dialogue);
    } else {
      this._dialogueRuntime = null;
      this._dialogueLocalVars = {};
    }
    this._applyBackground();
    this._resetCamera();
    this._syncEntities();
    return true;
  }

  // Autoguardado: escribe la partida y rota 3 copias automáticas.
  autosave() {
    if (!this.saveManager) return false;
    const data = this.serialize();
    let ok = false;
    if (typeof this.saveManager.save === 'function') {
      try { ok = !!this.saveManager.save(data); } catch (err) { ok = false; }
    }
    if (typeof this.saveManager.saveAuto === 'function') {
      try { this.saveManager.saveAuto(data); } catch (err) { /* copia automática opcional */ }
    }
    return ok;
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
      playSeconds: Math.max(0, Number(this.playSeconds) || 0),
      counters: { harvested: 0, crafted: 0, placed: 0, kills: 0, deaths: 0, chunksLoaded: 0, daysSurvived: 0 },
    };
  }

  applyTelemetryStats(stats = {}) {
    this.playSeconds = Math.max(0, Number(stats.timePlayed) || 0);
    return this.getTelemetry();
  }

  resetTelemetry() {
    this.playSeconds = 0;
    return this.getTelemetry();
  }

  _entityTile(id) {
    const sid = this._entityBySprite.get(id);
    if (sid) {
      const rec = this._sceneState().sprites.find((s) => s.id === sid);
      if (rec) {
        const pos = this.testing && this._testPos.has(sid) ? this._testPos.get(sid) : rec;
        return { tx: Math.floor(finite(pos.x, 0)), ty: Math.floor(finite(pos.y, 0)) };
      }
    }
    const cam = this.engine?.camera || this._sceneState().camera;
    return { tx: Math.floor(cam.x), ty: Math.floor(cam.y) };
  }

  _canPlaceAt() { return false; }
  _findFreeTileNear() { return null; }
  _createColonist() { return 0; }
  _spawnEnemyNearPlayer() { return 0; }
  _removeBuilding() { return false; }
  _removeResourceEntity() { return null; }
}
