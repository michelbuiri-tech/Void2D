// Sesiones de prueba de Probon Studio: ejecutan la escena actual o el juego
// completo sobre una copia temporal, con entrada y estado propios, para poder
// pausar, avanzar un paso y detener sin tocar el proyecto guardado.
import { FIXED_STEP } from '../engine.js';

export const TEST_MODE_SCENE = 'scene';
export const TEST_MODE_GAME = 'game';
export const TEST_MODE_LABELS = {
  [TEST_MODE_SCENE]: 'escena actual',
  [TEST_MODE_GAME]: 'juego completo',
};

function captureInput(input) {
  if (!input) return null;
  const snapshot = { blocked: !!input.blockGameInput, down: null, touch: null, touch2: null, mouseDown: false, virtual: null, virtual2: null };
  if (input.down && typeof input.down[Symbol.iterator] === 'function') snapshot.down = new Set(input.down);
  if (input.touchMove && typeof input.touchMove === 'object') snapshot.touch = { ...input.touchMove };
  if (input.touchMove2 && typeof input.touchMove2 === 'object') snapshot.touch2 = { ...input.touchMove2 };
  if (input.mouse && typeof input.mouse === 'object') snapshot.mouseDown = !!input.mouse.down;
  if (input.virtualDown && typeof input.virtualDown[Symbol.iterator] === 'function') snapshot.virtual = new Set(input.virtualDown);
  if (input.virtualDown2 && typeof input.virtualDown2[Symbol.iterator] === 'function') snapshot.virtual2 = new Set(input.virtualDown2);
  return snapshot;
}

function clearInput(input) {
  if (!input) return;
  if (input.down && typeof input.down.clear === 'function') input.down.clear();
  if (input.mouse) input.mouse.down = false;
  for (const stick of [input.touchMove, input.touchMove2]) {
    if (!stick) continue;
    stick.active = false;
    if ('id' in stick) stick.id = -1;
    if ('dx' in stick) stick.dx = 0;
    if ('dy' in stick) stick.dy = 0;
  }
  if (input.virtualDown && typeof input.virtualDown.clear === 'function') input.virtualDown.clear();
  if (input.virtualPressed && typeof input.virtualPressed.clear === 'function') input.virtualPressed.clear();
  if (input.virtualDown2 && typeof input.virtualDown2.clear === 'function') input.virtualDown2.clear();
  if (input.virtualPressed2 && typeof input.virtualPressed2.clear === 'function') input.virtualPressed2.clear();
  if (typeof input.clearClicks === 'function') input.clearClicks();
}

function restoreInput(input, snapshot) {
  if (!input || !snapshot) return;
  clearInput(input);
  if (input.down && typeof input.down.add === 'function' && snapshot.down) {
    for (const key of snapshot.down) input.down.add(key);
  }
  if (input.touchMove && snapshot.touch) Object.assign(input.touchMove, snapshot.touch);
  if (input.touchMove2 && snapshot.touch2) Object.assign(input.touchMove2, snapshot.touch2);
  if (input.mouse) input.mouse.down = !!snapshot.mouseDown;
  if (input.virtualDown && typeof input.virtualDown.add === 'function' && snapshot.virtual) {
    for (const action of snapshot.virtual) input.virtualDown.add(action);
  }
  if (input.virtualDown2 && typeof input.virtualDown2.add === 'function' && snapshot.virtual2) {
    for (const action of snapshot.virtual2) input.virtualDown2.add(action);
  }
  input.blockGameInput = !!snapshot.blocked;
}

export class GameTestSession {
  constructor(options = {}) {
    this.engine = options.engine || null;
    this.game = options.game || null;
    this.sandbox = null;
    this.live = false;
    this.mode = TEST_MODE_SCENE;
    this.error = '';
    this._snapshot = null;
  }

  get active() { return !!this.sandbox; }

  get paused() { return !!(this.sandbox && this.sandbox.paused); }

  get steps() { return this.sandbox ? Math.max(0, Math.trunc(Number(this.sandbox.steps) || 0)) : 0; }

  get elapsed() { return this.sandbox ? Math.max(0, Number(this.sandbox.time) || 0) : 0; }

  get events() { return this.sandbox && Array.isArray(this.sandbox.events) ? this.sandbox.events : []; }

  get modeLabel() { return TEST_MODE_LABELS[this.mode] || TEST_MODE_LABELS[TEST_MODE_GAME]; }

  start(mode = TEST_MODE_SCENE) {
    if (this.sandbox) return false;
    this.error = '';
    const game = this.game;
    const engine = this.engine;
    if (!game) { this.error = 'No hay juego que probar.'; return false; }
    const testMode = mode === TEST_MODE_SCENE ? TEST_MODE_SCENE : TEST_MODE_GAME;
    if (typeof game.canTest === 'function' && !game.canTest(testMode)) {
      this.error = testMode === TEST_MODE_SCENE
        ? 'No hay objetos visibles en la escena actual.'
        : 'No hay objetos visibles en la escena inicial.';
      return false;
    }
    const input = engine?.input || null;
    const snapshot = {
      input: captureInput(input),
      paused: !!engine?.paused,
      save: null,
      gameTesting: !!game.testing,
      live: false,
    };
    let sandbox = null;
    let live = false;
    if (typeof game.createTestSandbox === 'function' && typeof game.attachTestSandbox === 'function') {
      sandbox = game.createTestSandbox(testMode);
      if (!sandbox) { this.error = 'No se pudo crear la copia temporal de la prueba.'; return false; }
      if (input) input.blockGameInput = false;
      clearInput(input);
      if (!game.attachTestSandbox(sandbox)) {
        if (sandbox.positions && typeof sandbox.positions.clear === 'function') sandbox.positions.clear();
        if (Array.isArray(sandbox.events)) sandbox.events.length = 0;
        restoreInput(input, snapshot.input);
        this.error = 'No se pudo iniciar la prueba.';
        return false;
      }
    } else {
      // Juegos sin copia temporal (colonia): entrada aislada y sin guardar.
      live = true;
      snapshot.live = true;
      if (game.saveManager && typeof game.saveManager.save === 'function') {
        snapshot.save = { target: game.saveManager, fn: game.saveManager.save };
        game.saveManager.save = () => true;
      }
      if (input) input.blockGameInput = false;
      clearInput(input);
      game.testing = true;
      sandbox = {
        mode: TEST_MODE_GAME, live: true, paused: false, time: 0, steps: 0,
        input: { x: 0, y: 0 }, positions: new Map(), events: [], scene: null,
      };
    }
    this.sandbox = sandbox;
    this.live = live;
    this.mode = sandbox.mode === TEST_MODE_SCENE ? TEST_MODE_SCENE : TEST_MODE_GAME;
    this._snapshot = snapshot;
    this._setEnginePaused(false);
    return true;
  }

  pause() {
    const sb = this.sandbox;
    if (!sb || sb.paused) return false;
    sb.paused = true;
    this._setEnginePaused(true);
    return true;
  }

  resume() {
    const sb = this.sandbox;
    if (!sb || !sb.paused) return false;
    sb.paused = false;
    this._setEnginePaused(false);
    return true;
  }

  // Alterna pausa; al reanudar la simulación vuelve a correr a 60 Hz.
  togglePause() {
    return this.paused ? this.resume() : this.pause();
  }

  // Avanza exactamente un paso fijo con la entrada actual y deja la prueba en
  // pausa para poder revisar el resultado sin que siga corriendo sola.
  step(dt = FIXED_STEP) {
    const sb = this.sandbox;
    if (!sb) return false;
    const delta = Number.isFinite(Number(dt)) && Number(dt) > 0 ? Number(dt) : FIXED_STEP;
    const coop = !!(this.game && (typeof this.game.isCoopEnabled === 'function' ? this.game.isCoopEnabled() : this.game.coopEnabled));
    const move = this._readInput(1);
    const move2 = coop ? this._readInput(2) : null;
    if (this.live) {
      if (typeof this.engine?.fixedUpdate === 'function') this.engine.fixedUpdate(delta);
      sb.steps = Math.max(0, Math.trunc(Number(sb.steps) || 0) + 1);
      sb.time = Math.max(0, (Number(sb.time) || 0) + delta);
    } else if (typeof this.game?.stepTestSandbox === 'function') {
      this.game.stepTestSandbox(delta, move, move2);
    } else {
      return false;
    }
    sb.paused = true;
    this._setEnginePaused(true);
    return true;
  }

  stop() {
    const sb = this.sandbox;
    if (!sb) return false;
    this.sandbox = null;
    const game = this.game;
    const engine = this.engine;
    const snapshot = this._snapshot;
    this._snapshot = null;
    if (this.live) {
      if (snapshot?.save?.target) snapshot.save.target.save = snapshot.save.fn;
      if (game) game.testing = !!snapshot?.gameTesting;
    } else if (game && typeof game.detachTestSandbox === 'function') {
      try { game.detachTestSandbox(sb); } catch (err) { /* soltar la sesión no debe fallar */ }
    }
    // Libera la copia temporal, sus posiciones y sus eventos.
    if (sb.positions && typeof sb.positions.clear === 'function') sb.positions.clear();
    if (sb.bodies && typeof sb.bodies.clear === 'function') sb.bodies.clear();
    if (Array.isArray(sb.events)) sb.events.length = 0;
    sb.input = { x: 0, y: 0, jump: false };
    sb.input2 = { x: 0, y: 0, jump: false };
    sb.paused = false;
    sb.camera = null;
    sb.jumpPrev = false;
    sb.jumpPrev2 = false;
    sb.scene = null;
    sb.controlledId = '';
    sb.controlled2Id = '';
    if (snapshot) {
      restoreInput(engine?.input || null, snapshot.input);
      this._setEnginePaused(snapshot.paused);
    }
    this.live = false;
    return true;
  }

  _readInput(player = 1) {
    const p2 = Number(player) === 2;
    const input = this.engine?.input;
    if (!input) {
      const empty = { x: 0, y: 0, jump: false };
      if (this.sandbox) {
        if (p2) this.sandbox.input2 = empty;
        else this.sandbox.input = empty;
      }
      return empty;
    }
    let raw = null;
    if (typeof input.moveVector === 'function') {
      try { raw = input.moveVector(player) || {}; } catch (err) { raw = {}; }
    }
    const x = Number(raw?.x) || 0;
    const y = Number(raw?.y) || 0;
    let jump = false;
    if (typeof input.isDown === 'function') {
      try { jump = !!input.isDown('jump', player); } catch (err) { jump = false; }
    }
    const state = { x, y, jump };
    if (this.sandbox) {
      if (p2) this.sandbox.input2 = state;
      else this.sandbox.input = state;
    }
    return state;
  }

  _setEnginePaused(paused) {
    const engine = this.engine;
    if (!engine) return;
    if (typeof engine.setPaused === 'function') engine.setPaused(!!paused);
    else engine.paused = !!paused;
  }
}
