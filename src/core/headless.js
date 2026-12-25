// Modo headless: ejecuta un juego 2D (paquete exportado o proyecto .probon)
// sin navegador ni WebGL, con entradas paso a paso, hash determinista de la
// simulación y reproducción exacta (replay) para herramientas y CI.
import { ECS } from './ecs.js';
import { normalizeExportedGameData, createExportedGame } from '../export/standalone-blank.js';

export const HEADLESS_FORMAT = 'void2d-headless';
export const HEADLESS_REPLAY_FORMAT = 'void2d-replay';
export const HEADLESS_REPLAY_VERSION = 1;
export const HEADLESS_ACTIONS = Object.freeze(['left', 'right', 'up', 'down', 'jump', 'interact']);

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// Hash de 64 bits (dos FNV-1a con recorridos distintos) en hexadecimal.
export function hashSimulation(text) {
  const first = fnv1a(String(text ?? ''));
  const reverse = fnv1a(Array.from(String(text ?? '')).reverse().join('') + first);
  return `${first}${reverse}`;
}

function round4(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
}

// Motor mínimo sin DOM con la misma API que usa BlankGame en las pruebas.
export function createHeadlessEngine(options = {}) {
  const ecs = new ECS(Math.max(16, Math.trunc(Number(options.maxEntities) || 256)));
  ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
  ecs.defineComponent('sprite', { frame: ['u16', 1] });
  const frames = { missing: { id: 1, w: 32, h: 32 } };
  const registered = [];
  let nextFrameId = 2;
  const atlas = {
    frames,
    frameId: (name) => (frames[name] ? frames[name].id : frames.missing.id),
    registerExternalFrames(image, specs) {
      for (const spec of specs || []) {
        registered.push(spec.name);
        if (!frames[spec.name]) frames[spec.name] = { id: nextFrameId++, w: spec.w || 32, h: spec.h || 32 };
      }
      return { added: specs.length, updated: 0, names: specs.map((s) => s.name), pages: 1 };
    },
    stats: () => ({ pages: 1, occupiedPages: 1, memoryMB: 0 }),
  };
  const down = new Set();
  const input = {
    down,
    blockGameInput: false,
    touchMove: { active: false, id: -1, dx: 0, dy: 0 },
    mouse: { x: 0, y: 0, down: false, inside: false, button: 0 },
    setActionBindings() {},
    setActionBindings2() {},
    setCoop() {},
    isDown(action) { return down.has(action); },
    pressed() { return false; },
    moveVector() {
      return {
        x: (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0),
        y: (down.has('down') ? 1 : 0) - (down.has('up') ? 1 : 0),
      };
    },
    clearClicks() {},
    consumeClick() { return null; },
  };
  const engine = {
    world: {},
    ecs,
    atlas,
    input,
    stream: { primeSync() {}, enableWorkers() {}, pump() {}, stats: { loaded: 0 } },
    particles: { setWind() {}, update() {}, emitWeather() {}, emit() {} },
    camera: { x: 0, y: 0, zoom: 1.5, shakeX: 0, shakeY: 0 },
    renderer: {
      cssWidth: 640, cssHeight: 360,
      setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {}, refreshAtlas() {},
    },
    paused: false,
    simTime: 0,
    game: null,
    setGame(game) { this.game = game; if (game && typeof game.setup === 'function') game.setup(this); },
    addSystem() { return this; },
    addFrameListener() {},
    setPaused(value) { this.paused = !!value; },
    stop() {},
    spawnSprite(spawnOptions = {}) {
      const data = {
        transform: {
          x: Math.round((Number(spawnOptions.x) || 0) * 65536),
          y: Math.round((Number(spawnOptions.y) || 0) * 65536),
          rot: Number(spawnOptions.rot) || 0,
        },
        sprite: { frame: atlas.frameId(spawnOptions.frame || 'missing') },
      };
      if (spawnOptions.components && typeof spawnOptions.components === 'object') {
        for (const [name, values] of Object.entries(spawnOptions.components)) data[name] = values;
      }
      return ecs.create(data);
    },
  };
  engine.registeredFrames = registered;
  return engine;
}

// Acepta un game.json exportado o un proyecto .probon (con blankScene).
export function normalizeHeadlessProject(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('El archivo no contiene un proyecto o juego válido.');
  if (raw.format === 'probon-web-game') return normalizeExportedGameData(raw);
  const scene = raw.blankScene || raw.scene;
  if (!scene) throw new Error('El proyecto no tiene una escena 2D (blankScene).');
  return normalizeExportedGameData({
    format: 'probon-web-game',
    name: raw.name || 'Proyecto',
    seed: raw.seed ?? 1337,
    scene,
    blankScene: scene,
    rules: raw.rules || raw.graph || { nodes: [], edges: [], variables: {} },
    graph: raw.graph || raw.rules || { nodes: [], edges: [], variables: {} },
    actions: raw.actions,
    actions2: raw.actions2,
    coop: raw.coop,
    dialogues: raw.dialogues,
    dialogueLocale: raw.dialogueLocale,
    animationMachines: raw.animationMachines,
    persist: false,
  });
}

function canonicalInput(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const action of HEADLESS_ACTIONS) if (src[action]) out[action] = 1;
  return out;
}

export function createHeadlessSession(project, options = {}) {
  const data = normalizeHeadlessProject(project);
  const engine = options.engine || createHeadlessEngine(options);
  const controller = createExportedGame({ data, engine, storage: null, persist: false, audio: null });
  if (!controller || !controller.started) throw new Error('El juego no tiene una escena inicial jugable.');
  const game = controller.game;
  const dt = Number(options.dt) > 0 ? Number(options.dt) : 1 / 60;
  let steps = 0;

  const setInput = (input) => {
    engine.input.down.clear();
    const flags = input && typeof input === 'object' ? input : {};
    for (const action of HEADLESS_ACTIONS) if (flags[action]) engine.input.down.add(action);
  };

  const captureState = () => {
    const sb = game.testSandbox;
    const positions = {};
    if (sb?.positions && typeof sb.positions.keys === 'function') {
      for (const id of [...sb.positions.keys()].sort()) {
        const pos = sb.positions.get(id) || {};
        positions[id] = { x: round4(pos.x), y: round4(pos.y) };
      }
    }
    const dlg = game.getDialogueState();
    const save = typeof game.getDialogueSaveState === 'function' ? game.getDialogueSaveState() : { vars: {} };
    const vars = {};
    for (const name of Object.keys(save.vars || {}).sort()) vars[name] = save.vars[name];
    return {
      steps,
      time: round4(sb?.time || 0),
      sceneId: sb?.scene?.activeSceneId || '',
      positions,
      dialogue: {
        active: !!dlg.active,
        dialogueId: dlg.dialogueId || '',
        nodeId: dlg.nodeId || '',
        kind: dlg.kind || '',
        step: dlg.step ?? 0,
        text: dlg.text || '',
        options: (dlg.options || []).map((opt) => opt.label),
        cursor: dlg.cursor || 0,
      },
      vars,
    };
  };

  const snapshot = () => {
    const state = captureState();
    const hash = hashSimulation(JSON.stringify(state));
    return { ...state, hash };
  };

  const session = {
    data,
    game,
    engine,
    dt,
    get steps() { return steps; },
    setInput,
    snapshot,
    step(input = {}, stepDt = null) {
      setInput(input);
      const flags = canonicalInput(input);
      const move = {
        x: (flags.right ? 1 : 0) - (flags.left ? 1 : 0),
        y: (flags.down ? 1 : 0) - (flags.up ? 1 : 0),
        jump: !!flags.jump,
      };
      const delta = Number(stepDt) > 0 ? Number(stepDt) : dt;
      game.stepTestSandbox(delta, move);
      steps++;
      return snapshot();
    },
    run(inputs = [], runOptions = {}) {
      const list = Array.isArray(inputs) ? inputs : [];
      const stepDt = Number(runOptions.dt) > 0 ? Number(runOptions.dt) : dt;
      for (const input of list) session.step(input, stepDt);
      return snapshot();
    },
    close() {
      try { controller.stop(); } catch (err) { /* ignorar */ }
    },
  };
  return session;
}

// Graba una partida headless con sus entradas y el hash final.
export function recordHeadlessReplay(project, inputs = [], options = {}) {
  const session = createHeadlessSession(project, options);
  try {
    const list = (Array.isArray(inputs) ? inputs : []).map(canonicalInput);
    const snap = session.run(list, { dt: session.dt });
    return {
      format: HEADLESS_REPLAY_FORMAT,
      version: HEADLESS_REPLAY_VERSION,
      name: session.data.name || 'Juego',
      dt: session.dt,
      steps: list.length,
      inputs: list,
      hash: snap.hash,
      result: snap,
    };
  } finally {
    session.close();
  }
}

// Reproduce una grabación y comprueba que el hash final coincide.
export function runHeadlessReplay(record, options = {}) {
  if (!record || typeof record !== 'object' || record.format !== HEADLESS_REPLAY_FORMAT) {
    throw new Error('El archivo no es un replay de Void2D.');
  }
  if (Number(record.version) !== HEADLESS_REPLAY_VERSION) {
    throw new Error(`Versión de replay no soportada: ${record.version}.`);
  }
  const inputs = Array.isArray(record.inputs) ? record.inputs : [];
  const session = createHeadlessSession(record.project || options.project || record.data || options.data, {
    ...options,
    dt: Number(record.dt) > 0 ? Number(record.dt) : options.dt,
  });
  try {
    const snap = session.run(inputs, { dt: Number(record.dt) > 0 ? Number(record.dt) : session.dt });
    const expected = String(record.hash || '');
    return {
      ok: !expected || snap.hash === expected,
      hash: snap.hash,
      expectedHash: expected,
      steps: inputs.length,
      dt: session.dt,
      result: snap,
    };
  } finally {
    session.close();
  }
}

// Ejecuta N pasos manteniendo pulsadas las acciones indicadas.
export function runHeadlessProject(project, options = {}) {
  const steps = Math.max(0, Math.trunc(Number(options.steps) || 0));
  const hold = canonicalInput(options.hold || {});
  const inputs = Array.isArray(options.inputs) && options.inputs.length
    ? options.inputs.slice(0, steps > 0 ? steps : undefined)
    : Array.from({ length: steps }, () => ({ ...hold }));
  const session = createHeadlessSession(project, options);
  try {
    const snapshot = session.run(inputs, { dt: options.dt });
    return {
      format: HEADLESS_FORMAT,
      steps: inputs.length,
      dt: session.dt,
      hash: snapshot.hash,
      state: snapshot,
    };
  } finally {
    session.close();
  }
}
