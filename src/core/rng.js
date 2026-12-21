// Aleatoriedad determinista de Probon. No usa Math.random.
// El mismo seed + coordenadas generan siempre el mismo resultado.

export function hash2(seed, x, y) {
  let h = (seed | 0) ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hash3(seed, x, y, z) {
  return hash2(hash2(seed, x, y), z | 0, 0x9e3779b9);
}

export function hashUnit(seed, x, y) {
  return hash2(seed, x, y) / 4294967296;
}

export class Rng {
  constructor(seed = 1337) {
    this.state = (seed | 0) || 1;
  }
  nextU32() {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x | 0;
    return x >>> 0;
  }
  next() {
    return this.nextU32() / 4294967296;
  }
  int(min, max) {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }
  chance(p) {
    return this.next() < p;
  }
  pick(list) {
    if (!list.length) return undefined;
    return list[Math.floor(this.next() * list.length)];
  }
  fork(salt) {
    return new Rng(hash2(this.state, salt | 0, 0x51f15e) | 0);
  }
}

export function chunkSeed(seed, cx, cy) {
  return hash2(seed, cx, cy) | 0;
}

export function rngForChunk(seed, cx, cy) {
  return new Rng(chunkSeed(seed, cx, cy));
}

// Ruido de valor Q15 (rango -32768..32767) con interpolación entera.
const NOISE_SCALE = 32768;

function smooth(t) {
  // t en 0..65536
  const a = Math.trunc((t * t) / 65536);
  const b = 3 * 65536 - 2 * t;
  return Math.trunc((a * b) / 65536);
}

export function noiseQ15(seed, x, y, scale) {
  scale = Math.max(1, scale | 0);
  const ix = Math.floor(x / scale);
  const iy = Math.floor(y / scale);
  const fx = Math.trunc(((x - ix * scale) * 65536) / scale);
  const fy = Math.trunc(((y - iy * scale) * 65536) / scale);

  const c00 = ((hash2(seed, ix, iy) >>> 16) - 32768) | 0;
  const c10 = ((hash2(seed, ix + 1, iy) >>> 16) - 32768) | 0;
  const c01 = ((hash2(seed, ix, iy + 1) >>> 16) - 32768) | 0;
  const c11 = ((hash2(seed, ix + 1, iy + 1) >>> 16) - 32768) | 0;

  const sx = smooth(fx);
  const sy = smooth(fy);
  const a = c00 + Math.trunc(((c10 - c00) * sx) / 65536);
  const b = c01 + Math.trunc(((c11 - c01) * sx) / 65536);
  return (a + Math.trunc(((b - a) * sy) / 65536)) | 0;
}

export function fbmQ15(seed, x, y, scale, octaves = 3) {
  let total = 0;
  let amp = 1;
  let norm = 0;
  let s = Math.max(1, scale | 0);
  for (let o = 0; o < octaves; o++) {
    total += noiseQ15((seed + Math.imul(o + 1, 0x1f123bb5)) | 0, x, y, s) * amp;
    norm += amp;
    amp = amp * 0.5;
    s = Math.max(1, s >> 1);
  }
  return Math.trunc(total / norm);
}

// Aproximación de ruido para humedad/biomas, en Q15.
export function moistureQ15(seed, x, y) {
  return fbmQ15((seed ^ 0x68bc21eb) | 0, x, y, 72, 2);
}

// Ruido de viento global (presentación): entero ±1000.
export function windAt(seed, tick) {
  const a = noiseQ15(seed ^ 0x77aa11bb, tick >> 2, 17, 180);
  const b = noiseQ15(seed ^ 0x1234abcd, tick >> 2, 91, 240);
  return { x: Math.trunc((a * 1000) / 32768), y: Math.trunc((b * 1000) / 32768) };
}
