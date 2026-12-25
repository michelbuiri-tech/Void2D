import { generateChunkTiles } from './worldgen.js';
import { CHUNK_SIZE, TILE_COUNT, baseTileAt, isSolidTile, Tile } from './worldgen.js';
import { defaultAutotileRules, normalizeAutotileRules } from './autotile.js';
import { defaultWangRules, normalizeWangRules } from './wang.js';

const keyOf = (cx, cy) => `${cx},${cy}`;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const WORLD_LAYER_NAMES = Object.freeze(['decor', 'roof', 'collision']);
export const WORLD_LAYER_MAX = 16384;

function layerEntryLimit(options) {
  const n = Math.trunc(Number(options?.maxEntries));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 65536) : WORLD_LAYER_MAX;
}

// Limpia y ordena las capas pintables (decorado, techo y colisión). Se usa en
// el guardado del mundo, las salas multijugador y la exportación. Con
// `minValue: -1` se aceptan lápidas (-1 = casilla borrada para las salas).
export function normalizeWorldLayers(raw, options = {}) {
  const minValue = options && options.minValue === -1 ? -1 : 0;
  const maxEntries = layerEntryLimit(options);
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const layer of WORLD_LAYER_NAMES) {
    const byTile = new Map();
    const list = Array.isArray(src[layer]) ? src[layer].slice(0, maxEntries * 4) : [];
    for (const entry of list) {
      if (!Array.isArray(entry) || entry.length < 3) continue;
      const tx = Math.trunc(Number(entry[0]));
      const ty = Math.trunc(Number(entry[1]));
      const value = Math.trunc(Number(entry[2]));
      if (!Number.isFinite(tx) || !Number.isFinite(ty) || Math.abs(tx) > 99999 || Math.abs(ty) > 99999) continue;
      if (!Number.isFinite(value) || value < minValue || value > 255) continue;
      const key = `${tx},${ty}`;
      if (byTile.size >= maxEntries && !byTile.has(key)) continue;
      byTile.set(key, [tx, ty, value]);
    }
    out[layer] = [...byTile.values()].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  }
  return out;
}

export class World {
  constructor(seed = 1337) {
    this.seed = seed | 0;
    this.chunks = new Map();
    this.autotileRules = defaultAutotileRules();
    this.wangRules = defaultWangRules();
    // overrides por chunk: Map(key -> Map(index -> tile))
    this.overrides = new Map();
    // Capas pintables por casilla: decorado, techo y colisión (1 sólido, 0 libre).
    this.layers = { decor: new Map(), roof: new Map(), collision: new Map() };
    this.lastChunkMs = 0;
    this.maxChunkMs = 0;
  }

  layerKey(tx, ty) { return `${Math.trunc(Number(tx) || 0)},${Math.trunc(Number(ty) || 0)}`; }

  _layerMap(layer) {
    if (!this.layers) this.layers = { decor: new Map(), roof: new Map(), collision: new Map() };
    if (!this.layers[layer]) this.layers[layer] = new Map();
    return this.layers[layer];
  }

  setLayerTile(layer, tx, ty, value) {
    if (!['decor', 'roof', 'collision'].includes(layer)) return false;
    const map = this._layerMap(layer);
    const key = this.layerKey(tx, ty);
    if (value === null || value === undefined || value === '') {
      map.delete(key);
      return true;
    }
    const n = Math.trunc(Number(value));
    if (!Number.isFinite(n) || n < 0 || n > 255) return false;
    map.set(key, n);
    return true;
  }

  getLayerTile(layer, tx, ty) {
    const map = this.layers && this.layers[layer];
    if (!map) return -1;
    const value = map.get(this.layerKey(tx, ty));
    return value === undefined ? -1 : value;
  }

  clearLayer(layer) {
    if (!['decor', 'roof', 'collision'].includes(layer)) return 0;
    const map = this._layerMap(layer);
    const count = map.size;
    map.clear();
    return count;
  }

  layerEntries(layer) {
    const map = this.layers && this.layers[layer];
    if (!map) return [];
    const out = [];
    for (const [key, value] of map) {
      const [tx, ty] = key.split(',').map(Number);
      out.push([tx, ty, value]);
    }
    return out;
  }

  // Sustituye las capas por las de un mapa guardado o recibido.
  loadLayers(raw) {
    const normalized = normalizeWorldLayers(raw);
    this.layers = { decor: new Map(), roof: new Map(), collision: new Map() };
    for (const layer of WORLD_LAYER_NAMES) {
      for (const entry of normalized[layer]) {
        this.layers[layer].set(this.layerKey(entry[0], entry[1]), entry[2]);
      }
    }
    return this.layers;
  }

  // Tile de un override en casilla absoluta (-1 si esa casilla no se editó).
  getOverrideTile(tx, ty) {
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cy = Math.floor(ty / CHUNK_SIZE);
    const ov = this.overrides.get(keyOf(cx, cy));
    if (!ov) return -1;
    const idx = (ty - cy * CHUNK_SIZE) * CHUNK_SIZE + (tx - cx * CHUNK_SIZE);
    return ov.has(idx) ? ov.get(idx) : -1;
  }

  hasPaintedTiles() {
    return this.overrides.size > 0;
  }

  // Sólido considerando solo lo pintado en el mapa (capa de colisión o tile
  // base editado): así los proyectos 2D vacíos no chocan con el terreno
  // procedural invisible que no se ha pintado.
  paintedSolidAt(tx, ty) {
    const hasCollision = !!(this.layers && this.layers.collision && this.layers.collision.has(this.layerKey(tx, ty)));
    const hasBase = this.getOverrideTile(tx, ty) >= 0;
    if (!hasCollision && !hasBase) return false;
    return isSolidTile(this.tileForPhysics(tx, ty));
  }

  key(cx, cy) {
    return keyOf(cx, cy);
  }

  overrideFor(cx, cy) {
    return this.overrides.get(keyOf(cx, cy));
  }

  applyOverrides(cx, cy, tiles) {
    const ov = this.overrides.get(keyOf(cx, cy));
    if (ov) for (const [i, t] of ov) tiles[i] = t;
    return tiles;
  }

  ensureChunk(cx, cy) {
    const key = keyOf(cx, cy);
    let chunk = this.chunks.get(key);
    if (chunk) return chunk;
    const t0 = now();
    const tiles = this.applyOverrides(cx, cy, generateChunkTiles(this.seed, cx, cy));
    const dt = now() - t0;
    this.lastChunkMs = dt;
    if (dt > this.maxChunkMs) this.maxChunkMs = dt;
    chunk = { cx, cy, key, tiles, resourcesReady: false };
    this.chunks.set(key, chunk);
    return chunk;
  }

  installChunk(cx, cy, tiles) {
    const key = keyOf(cx, cy);
    this.applyOverrides(cx, cy, tiles);
    const chunk = { cx, cy, key, tiles, resourcesReady: false };
    this.chunks.set(key, chunk);
    return chunk;
  }

  getChunk(cx, cy) {
    return this.chunks.get(keyOf(cx, cy));
  }

  isChunkLoaded(cx, cy) {
    return this.chunks.has(keyOf(cx, cy));
  }

  getLoadedTiles(cx, cy) {
    return this.chunks.get(keyOf(cx, cy))?.tiles || null;
  }

  getTile(tx, ty) {
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cy = Math.floor(ty / CHUNK_SIZE);
    const chunk = this.chunks.get(keyOf(cx, cy));
    if (!chunk) return -1;
    const lx = tx - cx * CHUNK_SIZE;
    const ly = ty - cy * CHUNK_SIZE;
    return chunk.tiles[ly * CHUNK_SIZE + lx];
  }

  tileForPhysics(tx, ty) {
    const loaded = this.getTile(tx, ty);
    let base = loaded;
    if (base < 0) {
      const override = this.getOverrideTile(tx, ty);
      base = override >= 0 ? override : baseTileAt(this.seed, tx, ty);
    }
    const collision = this.layers?.collision?.get(this.layerKey(tx, ty));
    if (collision === 1) return Tile.Wall;
    if (collision === 0) return isSolidTile(base) ? Tile.Path : base;
    return base;
  }

  isSolidAt(tx, ty) {
    return isSolidTile(this.tileForPhysics(tx, ty));
  }

  setTile(tx, ty, tile) {
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cy = Math.floor(ty / CHUNK_SIZE);
    const lx = tx - cx * CHUNK_SIZE;
    const ly = ty - cy * CHUNK_SIZE;
    const idx = ly * CHUNK_SIZE + lx;
    let ov = this.overrides.get(keyOf(cx, cy));
    if (!ov) {
      ov = new Map();
      this.overrides.set(keyOf(cx, cy), ov);
    }
    ov.set(idx, tile);
    const chunk = this.chunks.get(keyOf(cx, cy));
    if (chunk) chunk.tiles[idx] = tile;
    return true;
  }

  // Quita el override de una casilla y la devuelve al tile procedural base.
  resetTile(tx, ty) {
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cy = Math.floor(ty / CHUNK_SIZE);
    const key = keyOf(cx, cy);
    const idx = (ty - cy * CHUNK_SIZE) * CHUNK_SIZE + (tx - cx * CHUNK_SIZE);
    const ov = this.overrides.get(key);
    if (ov) {
      ov.delete(idx);
      if (!ov.size) this.overrides.delete(key);
    }
    const chunk = this.chunks.get(key);
    if (chunk) chunk.tiles[idx] = baseTileAt(this.seed, tx, ty);
    return true;
  }

  markDirty(cx, cy) {
    const chunk = this.chunks.get(keyOf(cx, cy));
    if (chunk) chunk.resourcesReady = false;
    return chunk;
  }

  removeChunk(cx, cy) {
    const key = keyOf(cx, cy);
    const chunk = this.chunks.get(key);
    this.chunks.delete(key);
    return chunk;
  }

  // Serializa únicamente los deltas de terreno (no el mundo base).
  serializeDeltas() {
    const out = [];
    for (const ov of this.overrides.values()) {
      for (const [idx, tile] of ov) out.push([idx, tile]);
    }
    return out;
  }

  // La clave de chunk se reconstruye con las coordenadas; se guarda por chunk.
  serialize() {
    const chunks = [];
    for (const [key, ov] of this.overrides) {
      const [cx, cy] = key.split(',').map(Number);
      const entries = [];
      for (const [i, t] of ov) entries.push(i, t);
      chunks.push([cx, cy, entries]);
    }
    return {
      seed: this.seed,
      chunks,
      autotile: JSON.parse(JSON.stringify(this.autotileRules)),
      wang: JSON.parse(JSON.stringify(this.wangRules)),
      layers: {
        decor: this.layerEntries('decor'),
        roof: this.layerEntries('roof'),
        collision: this.layerEntries('collision'),
      },
    };
  }

  load(data) {
    if (!data) return;
    if (typeof data.seed === 'number') this.seed = data.seed | 0;
    if (data.autotile) this.autotileRules = normalizeAutotileRules(data.autotile);
    if (data.wang) this.wangRules = normalizeWangRules(data.wang);
    if (data.layers && typeof data.layers === 'object') {
      this.layers = { decor: new Map(), roof: new Map(), collision: new Map() };
      for (const layer of ['decor', 'roof', 'collision']) {
        for (const entry of Array.isArray(data.layers[layer]) ? data.layers[layer] : []) {
          if (!Array.isArray(entry) || entry.length < 3) continue;
          this.setLayerTile(layer, entry[0], entry[1], entry[2]);
        }
      }
    }
    if (!Array.isArray(data.chunks)) return;
    for (const item of data.chunks) {
      if (!Array.isArray(item) || item.length < 3) continue;
      const cx = item[0] | 0, cy = item[1] | 0;
      const entries = item[2];
      const ov = new Map();
      for (let i = 0; i + 1 < entries.length; i += 2) ov.set(entries[i] | 0, entries[i + 1] & 255);
      this.overrides.set(keyOf(cx, cy), ov);
    }
  }
}

// Streaming de chunks con cola priorizada por distancia. La generación se
// reparte en Web Workers y el hilo principal sólo instala el buffer recibido.
export class ChunkManager {
  constructor(world, options = {}) {
    this.world = world;
    this.radius = options.radius ?? 3;
    this.maxWorkers = Math.max(1, Math.min(4, options.workers ?? 2));
    this.onChunkLoaded = options.onChunkLoaded || null;
    this.onChunkUnloaded = options.onChunkUnloaded || null;
    this.workers = [];
    this.idle = [];
    this.pending = new Map();
    this.jobsByWorker = new Map();
    this.nextJob = 1;
    this.lastPump = 0;
    this.lastPumpMs = 0;
    this.queued = new Set();
    this.workerFailed = false;
    this.stats = { loaded: 0, pending: 0, workerLoads: 0, syncLoads: 0 };
    this.primary = { tx: 0, ty: 0 };
    this._workersReady = false;
  }

  _makeWorker() {
    try {
      const worker = new Worker(new URL('./chunk-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => this._onWorkerMessage(worker, event.data);
      worker.onerror = () => this._onWorkerError(worker);
      this.workers.push(worker);
      this.idle.push(worker);
      return worker;
    } catch (err) {
      this.workerFailed = true;
      return null;
    }
  }

  enableWorkers() {
    if (this._workersReady) return this.workers.length;
    this._workersReady = true;
    if (typeof Worker === 'undefined') {
      this.workerFailed = true;
      return 0;
    }
    for (let i = 0; i < this.maxWorkers; i++) this._makeWorker();
    return this.workers.length;
  }

  _onWorkerMessage(worker, data) {
    const job = this.jobsByWorker.get(worker);
    this.jobsByWorker.delete(worker);
    if (!this.idle.includes(worker)) this.idle.push(worker);
    if (!data || !job) return;
    this.pending.delete(keyOf(job.cx, job.cy));
    this.queued.delete(keyOf(job.cx, job.cy));
    if (job.cancelled) return;
    const world = this.world;
    if (world.chunks.has(keyOf(job.cx, job.cy))) return;
    const before = now();
    world.lastChunkMs = data.ms || 0;
    if (world.lastChunkMs > world.maxChunkMs) world.maxChunkMs = world.lastChunkMs;
    const chunk = world.installChunk(job.cx, job.cy, new Uint8Array(data.tiles));
    this.stats.workerLoads++;
    this.stats.loaded = world.chunks.size;
    this.stats.pending = this.pending.size;
    const applyMs = now() - before;
    if (this.onChunkLoaded) this.onChunkLoaded(chunk, applyMs);
  }

  _onWorkerError(worker) {
    const idx = this.workers.indexOf(worker);
    if (idx >= 0) this.workers.splice(idx, 1);
    const idleIdx = this.idle.indexOf(worker);
    if (idleIdx >= 0) this.idle.splice(idleIdx, 1);
    const job = this.jobsByWorker.get(worker);
    this.jobsByWorker.delete(worker);
    if (job) {
      this.pending.delete(keyOf(job.cx, job.cy));
      this.queued.delete(keyOf(job.cx, job.cy));
    }
    if (this.workers.length === 0) this.workerFailed = true;
  }

  setRadius(radius) {
    this.radius = Math.max(1, Math.min(7, radius | 0));
  }

  primeSync(tx, ty, radius = 1) {
    const cx0 = Math.floor(tx / CHUNK_SIZE);
    const cy0 = Math.floor(ty / CHUNK_SIZE);
    const loaded = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = cx0 + dx;
        const cy = cy0 + dy;
        const key = keyOf(cx, cy);
        let chunk = this.world.chunks.get(key);
        if (!chunk) {
          chunk = this.world.ensureChunk(cx, cy);
          this.stats.syncLoads++;
          if (this.onChunkLoaded) this.onChunkLoaded(chunk, this.world.lastChunkMs);
        }
        loaded.push(chunk);
      }
    }
    this.stats.loaded = this.world.chunks.size;
    return loaded;
  }

  _queueForFocus(tx, ty) {
    const cx0 = Math.floor(tx / CHUNK_SIZE);
    const cy0 = Math.floor(ty / CHUNK_SIZE);
    const R = this.radius;
    const missing = [];
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > R * R + R) continue;
        const cx = cx0 + dx;
        const cy = cy0 + dy;
        const key = keyOf(cx, cy);
        if (this.world.chunks.has(key) || this.pending.has(key)) continue;
        missing.push({ cx, cy, key, d2 });
      }
    }
    missing.sort((a, b) => a.d2 - b.d2);
    return missing;
  }

  _loadSyncMissing(focusTx, focusTy, budgetMs) {
    const t0 = now();
    const missing = this._queueForFocus(focusTx, focusTy);
    for (const item of missing) {
      if (now() - t0 > budgetMs) break;
      const chunk = this.world.ensureChunk(item.cx, item.cy);
      this.stats.syncLoads++;
      this.stats.loaded = this.world.chunks.size;
      if (this.onChunkLoaded) this.onChunkLoaded(chunk, this.world.lastChunkMs);
    }
  }

  pump(focusTx, focusTy, budgetMs = 8) {
    this.primary.tx = focusTx;
    this.primary.ty = focusTy;
    const t0 = now();
    // La cola se recalcula con foco actual: los chunks cercanos primero.
    const missing = this._queueForFocus(focusTx, focusTy);
    if (this.workers.length === 0) {
      for (const item of missing) {
        if (now() - t0 > budgetMs) break;
        const chunk = this.world.ensureChunk(item.cx, item.cy);
        this.stats.syncLoads++;
        this.stats.loaded = this.world.chunks.size;
        if (this.onChunkLoaded) this.onChunkLoaded(chunk, this.world.lastChunkMs);
      }
    } else {
      let mi = 0;
      while (this.idle.length > 0 && mi < missing.length) {
        const worker = this.idle.pop();
        const item = missing[mi++];
        const key = item.key;
        if (this.world.chunks.has(key) || this.pending.has(key)) {
          this.idle.push(worker);
          continue;
        }
        const job = { id: this.nextJob++, cx: item.cx, cy: item.cy, key, cancelled: false };
        this.pending.set(key, job);
        this.jobsByWorker.set(worker, job);
        worker.postMessage({ id: job.id, seed: this.world.seed, cx: item.cx, cy: item.cy });
      }
    }
    // descarga con histéresis: fuera de radio+1
    const cx0 = Math.floor(focusTx / CHUNK_SIZE);
    const cy0 = Math.floor(focusTy / CHUNK_SIZE);
    const unloadRadius = this.radius + 1;
    for (const [key, chunk] of [...this.world.chunks]) {
      const dx = chunk.cx - cx0;
      const dy = chunk.cy - cy0;
      if (Math.max(Math.abs(dx), Math.abs(dy)) > unloadRadius) {
        this.world.chunks.delete(key);
        if (this.onChunkUnloaded) this.onChunkUnloaded(chunk);
      }
    }
    this.stats.loaded = this.world.chunks.size;
    this.stats.pending = this.pending.size;
    this.lastPumpMs = now() - t0;
    this.lastPump = now();
  }

  // Carga un chunk fuera del foco (por ejemplo el editor o un teleport).
  ensureLoaded(cx, cy) {
    const key = keyOf(cx, cy);
    const existing = this.world.chunks.get(key);
    if (existing) return existing;
    const chunk = this.world.ensureChunk(cx, cy);
    this.stats.syncLoads++;
    this.stats.loaded = this.world.chunks.size;
    if (this.onChunkLoaded) this.onChunkLoaded(chunk, this.world.lastChunkMs);
    return chunk;
  }
}

export { TILE_COUNT, isSolidTile };
export { keyOf };
