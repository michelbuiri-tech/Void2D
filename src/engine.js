// Núcleo de Void2D: orquesta ECS, mundo por chunks, render y sistemas de juego.
// La simulación corre a 60 Hz fijos; la presentación se actualiza por frame.
import { FP } from './core/fixed.js';
import { ECS } from './core/ecs.js';
import { World, ChunkManager } from './core/chunks.js';
import { Input } from './core/input.js';
import { Profiler } from './core/profiler.js';
import { createAtlas } from './render/atlas.js';
import { Renderer, TILE_PX } from './render/renderer.js';
import { ParticleSystem } from './render/particles.js';

export const FIXED_STEP = 1 / 60;

export class Engine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = options;
    this.seed = options.seed ?? 1337;
    this.atlas = createAtlas();
    this.renderer = new Renderer(canvas, this.atlas);
    this.ecs = new ECS(options.maxEntities ?? 22000);
    this.input = new Input(canvas, this.renderer);
    this.particles = new ParticleSystem(this.seed ^ 0x0b0b);
    this.world = new World(this.seed);
    this.stream = new ChunkManager(this.world, {
      radius: options.radius ?? 3,
      workers: options.workers ?? 2,
    });
    this.profiler = new Profiler();
    this.systems = [];
    this.frameListeners = [];
    this.chunkLoadedListeners = [];
    this.chunkUnloadedListeners = [];
    this.game = null;
    this.running = false;
    this.paused = false;
    this.accumulator = 0;
    this.tick = 0;
    this.simTime = 0;
    this.lastTime = 0;
    this.fps = 60;
    this.frameMs = 16.7;
    this.animationFrame = 0;
    this.lastError = null;
    this.errorCount = 0;
    this.streamFocus = null;
    this.skipRender = false;
    this.camera = { x: 0, y: 0, zoom: 1.5, shakeX: 0, shakeY: 0 };
    this._bindStreamCallbacks();
    this._defineCoreComponents();
    this._boundFrame = (t) => this._frame(t);
    this._boundResize = () => this.resize();
  }

  _defineCoreComponents() {
    const ecs = this.ecs;
    ecs.defineComponent('transform', {
      x: ['i32', 0],
      y: ['i32', 0],
      rot: ['u16', 0],
      sx: ['i32', FP],
      sy: ['i32', FP],
    });
    ecs.defineComponent('sprite', {
      frame: ['u16', this.atlas.frameId('missing')],
      layer: ['i16', 1],
      sort: ['i32', 0],
      tint: ['u32', 0xffffffff],
      alpha: ['u8', 255],
      flash: ['u8', 0],
      dissolve: ['u8', 0],
      sway: ['u8', 0],
      squash: ['i16', 0],
      outline: ['u8', 0],
      glow: ['u8', 0],
      unlit: ['u8', 0],
      shadow: ['u8', 0],
    });
    ecs.defineComponent('light', {
      color: ['u32', 0xffffffff],
      intensity: ['u16', 0],
      radius: ['i32', 0],
      flicker: ['u8', 0],
    });
    ecs.defineComponent('collider', {
      type: ['u8', 0], // 0 círculo, 1 caja
      w: ['i32', 0],
      h: ['i32', 0],
      r: ['i32', FP * 0.3],
      solid: ['u8', 0],
    });
  }

  _bindStreamCallbacks() {
    this.stream.onChunkLoaded = (chunk, ms) => {
      for (const fn of this.chunkLoadedListeners) fn(chunk, ms);
    };
    this.stream.onChunkUnloaded = (chunk) => {
      for (const fn of this.chunkUnloadedListeners) fn(chunk);
    };
  }

  onChunkLoaded(fn) {
    this.chunkLoadedListeners.push(fn);
  }

  onChunkUnloaded(fn) {
    this.chunkUnloadedListeners.push(fn);
  }

  addSystem(name, fn) {
    this.systems.push({ name, fn });
    return this;
  }

  addFrameListener(fn) {
    if (typeof fn === 'function') this.frameListeners.push(fn);
    return this;
  }

  setGame(game) {
    this.game = game;
    if (game && typeof game.setup === 'function') game.setup(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = this.profiler.now();
    this.animationFrame = requestAnimationFrame(this._boundFrame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animationFrame);
  }

  togglePause() {
    this.paused = !this.paused;
    this.accumulator = 0;
    return this.paused;
  }

  setPaused(paused) {
    this.paused = !!paused;
    this.accumulator = 0;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    // Tamaño de caja sin transformar (si la interfaz está girada 90° en un
    // teléfono vertical, el rectángulo visible tiene ancho y alto cambiados).
    const cw = Number(this.canvas.clientWidth);
    const ch = Number(this.canvas.clientHeight);
    const width = Math.max(1, cw > 0 ? cw : (rect.width || window.innerWidth));
    const height = Math.max(1, ch > 0 ? ch : (rect.height || window.innerHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.resize(width, height, dpr);
  }

  _frame(now) {
    if (!this.running) return;
    const rawDt = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(0.25, rawDt);
    this.frameMs = rawDt * 1000;
    this.fps = this.fps * 0.92 + (rawDt > 0 ? (1 / rawDt) * 0.08 : 60 * 0.08);
    this.profiler.pushFrame(this.frameMs);
    if ((this.tick & 60) === 0) this.profiler.pushMemory();
    this.input.update();
    if (this.input.pressed('pause') && !this.input.blockGameInput) {
      this.togglePause();
    }

    if (!this.paused) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= FIXED_STEP && steps < 5) {
        const t0 = this.profiler.now();
        this.fixedUpdate(FIXED_STEP);
        const used = this.profiler.now() - t0;
        this.profiler.pushSystem('simulación', used);
        this.accumulator -= FIXED_STEP;
        steps++;
      }
      if (steps === 5) this.accumulator = 0;
    } else {
      this.accumulator = 0;
    }

    if (this.game && typeof this.game.frame === 'function' && !this.skipRender) {
      const t0 = this.profiler.now();
      try {
        this.game.frame(this, dt, this.accumulator / FIXED_STEP);
      } catch (err) {
        this._fail(err);
      }
      this.profiler.pushSystem('presentación', this.profiler.now() - t0);
    }

    for (const fn of this.frameListeners) {
      try { fn(this, dt, this.accumulator / FIXED_STEP); }
      catch (err) { this._fail(err); }
    }

    this.input.endTick();
    this.animationFrame = requestAnimationFrame(this._boundFrame);
  }

  _fail(err) {
    this.lastError = String(err && err.stack ? err.stack : err);
    this.errorCount++;
    console.error('Void2D:', err);
    if (this.errorCount <= 2) {
      // El error se expone a la interfaz; no se oculta el fallo.
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('probon-error', { detail: this.lastError }));
      }
    }
  }

  fixedUpdate(dt) {
    this.tick++;
    this.simTime += dt;
    for (const sys of this.systems) {
      const t0 = this.profiler.now();
      try {
        sys.fn(this, dt);
      } catch (err) {
        this._fail(err);
        break;
      }
      this.profiler.pushSystem(sys.name, this.profiler.now() - t0);
    }
  }

  // ---- API de presentación / entidades ----
  fixedFromTiles(x, y) {
    return { x: Math.round(x * FP), y: Math.round(y * FP) };
  }

  spawnSprite(options = {}) {
    const ecs = this.ecs;
    const x = options.x ?? 0;
    const y = options.y ?? 0;
    const fixedX = options.fixed ? x : Math.round(x * FP);
    const fixedY = options.fixed ? y : Math.round(y * FP);
    const frameId = typeof options.frame === 'number'
      ? options.frame
      : this.atlas.frameId(options.frame || 'missing');
    const transform = {
      x: fixedX,
      y: fixedY,
      rot: options.rot ?? 0,
    };
    const sprite = {
      frame: frameId,
      layer: options.layer ?? 1,
      sort: options.sort ?? 0,
      tint: options.tint ?? 0xffffffff,
      alpha: options.alpha ?? 255,
      flash: options.flash ?? 0,
      dissolve: options.dissolve ?? 0,
      sway: options.sway ?? 0,
      squash: options.squash ?? 0,
      outline: options.outline ?? 0,
      glow: options.glow ?? 0,
      unlit: options.unlit ?? 0,
      shadow: options.shadow ?? 0,
    };
    return ecs.create({ transform, sprite, ...(options.components || {}) });
  }

  setSpriteFrame(id, frame) {
    const sid = typeof frame === 'number' ? frame : this.atlas.frameId(frame);
    return this.ecs.set(id, 'sprite', { frame: sid });
  }

  destroyEntity(id) {
    return this.ecs.destroy(id);
  }
}
