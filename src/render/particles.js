// Partículas de presentación con colisiones, viento y atractores.
// No forman parte del ECS de simulación: son VFX del renderizador.
import { Rng } from '../core/rng.js';

const DEFAULT_LIFE = 1.2;

export class ParticleSystem {
  constructor(seed = 0x51f7) {
    this.particles = [];
    this.count = 0;
    this.maxParticles = 1200;
    this.rng = new Rng(seed);
    this.wind = { x: 0, y: 0 };
    this.attractors = [];
    this.time = 0;
  }

  clear() {
    this.particles.length = 0;
    this.count = 0;
  }

  setWind(x, y) {
    this.wind.x = x;
    this.wind.y = y;
  }

  setAttractors(list) {
    this.attractors = list || [];
  }

  emit(options) {
    if (this.particles.length >= this.maxParticles) return null;
    const p = {
      x: options.x,
      y: options.y,
      vx: options.vx || 0,
      vy: options.vy || 0,
      life: options.life || DEFAULT_LIFE,
      maxLife: options.life || DEFAULT_LIFE,
      size: options.size || 6,
      frame: options.frame || 'fx_dot',
      color: options.color || [1, 1, 1, 1],
      alpha: options.alpha ?? 1,
      gravity: options.gravity ?? 0,
      drag: options.drag ?? 0,
      windFactor: options.windFactor ?? 0,
      collisions: options.collisions ?? false,
      attract: options.attract ?? 0,
      glow: options.glow ?? 1,
      rotation: options.rotation || 0,
      spin: options.spin || 0,
      bounce: options.bounce ?? 0,
      floorY: options.floorY ?? null,
    };
    this.particles.push(p);
    this.count = this.particles.length;
    return p;
  }

  burst(x, y, options = {}) {
    const n = options.count ?? 12;
    const color = options.color || [1, 1, 1, 1];
    const speed = options.speed ?? 2.2;
    const spread = Number(options.spread);
    for (let i = 0; i < n; i++) {
      const a = Number.isFinite(spread) && spread > 0
        ? -Math.PI / 2 + (this.rng.next() - 0.5) * (Math.min(360, spread) * Math.PI / 180)
        : this.rng.next() * Math.PI * 2;
      const sp = speed * (0.35 + this.rng.next() * 0.8);
      this.emit({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: (options.life ?? 0.55) * (0.65 + this.rng.next() * 0.6),
        size: (options.size ?? 8) * (0.6 + this.rng.next() * 0.7),
        frame: options.frame || 'fx_spark',
        color,
        gravity: options.gravity ?? 1.8,
        drag: options.drag ?? 2.2,
        glow: options.glow ?? 1.4,
        collisions: options.collisions ?? false,
      });
    }
  }

  _isSolid(world, x, y) {
    return world.isSolidAt(Math.floor(x), Math.floor(y));
  }

  update(dt, world) {
    this.time += dt;
    const arr = this.particles;
    const wind = this.wind;
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i];
      p.life -= dt;
      if (p.life <= 0) {
        arr[i] = arr[arr.length - 1];
        arr.pop();
        i--;
        continue;
      }
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.vx += wind.x * p.windFactor * dt;
      p.vy += wind.y * p.windFactor * dt;
      p.vy += p.gravity * dt;
      if (p.attract && this.attractors.length) {
        for (const at of this.attractors) {
          const dx = at.x - p.x;
          const dy = at.y - p.y;
          const d2 = dx * dx + dy * dy;
          const r2 = at.radius * at.radius;
          if (d2 > 0.0001 && d2 < r2) {
            const d = Math.sqrt(d2);
            const f = (1 - d / at.radius) * at.strength * p.attract;
            p.vx += (dx / d) * f * dt;
            p.vy += (dy / d) * f * dt;
          }
        }
      }
      const nx = p.x + p.vx * dt;
      const ny = p.y + p.vy * dt;
      if (p.collisions && world) {
        if (this._isSolid(world, nx, p.y)) {
          p.vx = -p.vx * p.bounce;
          if (Math.abs(p.vx) < 0.05) p.vx = 0;
        } else {
          p.x = nx;
        }
        if (this._isSolid(world, p.x, ny)) {
          p.vy = -p.vy * p.bounce;
          if (p.bounce < 0.2 || Math.abs(p.vy) < 0.05) {
            p.life = Math.min(p.life, 0.05);
          }
        } else {
          p.y = ny;
        }
        if (p.floorY !== null && p.y > p.floorY) {
          p.y = p.floorY;
          p.vy = -Math.abs(p.vy) * p.bounce;
          p.vx *= 0.7;
        }
      } else {
        p.x = nx;
        p.y = ny;
      }
      p.rotation += p.spin * dt;
    }
    this.count = arr.length;
  }

  // Emisión de lluvia/nieve alrededor de la cámara para el clima dinámico.
  emitWeather(kind, camera, viewW, viewH, strength = 1, wind = { x: 0, y: 0 }) {
    const count = Math.round((kind === 'rain' ? 26 : 10) * strength);
    for (let i = 0; i < count; i++) {
      const x = camera.x + (this.rng.next() - 0.5) * viewW;
      const y = camera.y - viewH * 0.55 + this.rng.next() * viewH * 0.24;
      if (kind === 'rain') {
        this.emit({
          x, y,
          vx: wind.x * 0.35 + 1.6,
          vy: 11 + this.rng.next() * 4,
          life: 0.9,
          size: 9 + this.rng.next() * 4,
          frame: 'fx_rain',
          color: [0.6, 0.82, 1, 0.6],
          gravity: 7,
          drag: 0,
          collisions: true,
          glow: 0.2,
          alpha: 0.8,
        });
      } else {
        this.emit({
          x, y,
          vx: wind.x * 0.4 + (this.rng.next() - 0.5) * 1.4,
          vy: 2.2 + this.rng.next() * 1.3,
          life: 3.8,
          size: 4 + this.rng.next() * 3,
          frame: 'fx_snow',
          color: [0.86, 0.97, 1, 0.85],
          gravity: 0.15,
          drag: 0.6,
          windFactor: 1,
          collisions: true,
          glow: 0.3,
          alpha: 0.9,
        });
      }
    }
    this.count = this.particles.length;
  }

  // Hoja o chispa ambiental; el viento y la gravedad del sistema hacen el resto.
  ambientLeaf(x, y, color = [0.55, 0.78, 0.44, 0.8]) {
    this.emit({
      x, y,
      vx: 0.8 + this.rng.next() * 1.2,
      vy: 0.15 + this.rng.next() * 0.4,
      life: 2.7 + this.rng.next() * 2.4,
      size: 5 + this.rng.next() * 4,
      frame: 'fx_leaf',
      color,
      gravity: 0.45,
      drag: 0.9,
      windFactor: 1.4,
      collisions: true,
      glow: 0.15,
      spin: (this.rng.next() - 0.5) * 5,
    });
  }

  ambientFirefly(x, y) {
    this.emit({
      x, y,
      vx: (this.rng.next() - 0.5) * 0.8,
      vy: (this.rng.next() - 0.5) * 0.8,
      life: 4.5 + this.rng.next() * 3.0,
      size: 7 + this.rng.next() * 3,
      frame: 'fx_dot',
      color: [0.8, 1.0, 0.45, 0.9],
      gravity: -0.08,
      drag: 0.6,
      windFactor: 0.4,
      glow: 2.0,
    });
  }
}
