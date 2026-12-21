// Perfilador ligero por sistema y de memoria, con buffer circular.
const WINDOW = 120;

class Ring {
  constructor(size = WINDOW) {
    this.size = size;
    this.values = new Float32Array(size);
    this.index = 0;
    this.count = 0;
    this.total = 0;
    this.max = 0;
  }
  push(v) {
    if (!Number.isFinite(v)) return;
    if (this.count === this.size) this.total -= this.values[this.index];
    this.values[this.index] = v;
    this.total += v;
    this.count = Math.min(this.size, this.count + 1);
    if (this.count === 1) this.max = v;
    else if (v > this.max) this.max = v;
    this.index = (this.index + 1) % this.size;
  }
  avg() {
    return this.count ? this.total / this.count : 0;
  }
  p95() {
    if (!this.count) return 0;
    const arr = Array.from(this.values.subarray(0, this.count)).sort((a, b) => a - b);
    return arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))];
  }
  last() {
    if (!this.count) return 0;
    const i = (this.index - 1 + this.size) % this.size;
    return this.values[i];
  }
}

export class Profiler {
  constructor() {
    this.systems = new Map();
    this.frame = new Ring(WINDOW);
    this.memorySamples = new Ring(30);
    this.lastReport = 0;
  }

  now() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  pushSystem(name, ms) {
    let ring = this.systems.get(name);
    if (!ring) {
      ring = new Ring(WINDOW);
      this.systems.set(name, ring);
    }
    ring.push(ms);
  }

  pushFrame(ms) {
    this.frame.push(ms);
  }

  pushMemory() {
    const m = typeof performance !== 'undefined' && performance.memory ? performance.memory.usedJSHeapSize : 0;
    this.memorySamples.push(m);
  }

  reset() {
    this.frame = new Ring(WINDOW);
    this.memorySamples = new Ring(30);
    this.systems.clear();
  }

  report(extra = {}) {
    const systems = [];
    for (const [name, ring] of this.systems) {
      systems.push({
        name,
        last: ring.last(),
        avg: ring.avg(),
        p95: ring.p95(),
        max: ring.max,
        samples: ring.count,
      });
    }
    systems.sort((a, b) => b.avg - a.avg);
    const mem = this.memorySamples.last();
    return {
      frameMs: this.frame.last(),
      frameAvg: this.frame.avg(),
      frameP95: this.frame.p95(),
      frameMax: this.frame.max,
      memoryMB: mem ? mem / (1024 * 1024) : 0,
      systems,
      ...extra,
    };
  }
}
