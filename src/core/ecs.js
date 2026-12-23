// ECS ligero orientado a Structure of Arrays. Los componentes son tablas
// tipadas preasignadas; las queries devuelven un Int32Array cacheado.
const COMPONENT_LIMIT = 32;

export class ECS {
  constructor(maxEntities = 20000) {
    this.maxEntities = maxEntities | 0;
    this.alive = new Uint8Array(this.maxEntities + 1);
    this.masks = new Uint32Array(this.maxEntities + 1);
    this.free = new Int32Array(this.maxEntities);
    this.freeCount = this.maxEntities;
    for (let i = 0; i < this.maxEntities; i++) this.free[i] = this.maxEntities - i;
    this.componentCount = 0;
    this.components = new Map();
    this.queries = new Map();
    this.version = 1;
    this.aliveCount = 0;
    // Registro de entidades tocadas: las queries se actualizan de forma
    // incremental (sólo lo que cambió) en vez de recorrer todas las entidades.
    this.changeLog = [];
  }

  defineComponent(name, fields) {
    if (this.components.has(name)) return this.components.get(name);
    if (this.componentCount >= COMPONENT_LIMIT) throw new Error(`Probon ECS: máximo ${COMPONENT_LIMIT} componentes`);
    const bit = 1 << this.componentCount++;
    const specs = Object.entries(fields).map(([field, spec]) => {
      let type = 'i32';
      let value = 0;
      if (Array.isArray(spec)) {
        type = spec[0] || 'i32';
        value = spec.length > 1 ? spec[1] : 0;
      } else if (typeof spec === 'string') {
        type = spec;
      }
      return { field, type, value };
    });
    const store = { name, bit, specs, arrays: {}, fields: {} };
    for (const spec of specs) {
      let Ctor = Int32Array;
      if (spec.type === 'u32') Ctor = Uint32Array;
      else if (spec.type === 'i16') Ctor = Int16Array;
      else if (spec.type === 'u16') Ctor = Uint16Array;
      else if (spec.type === 'i8') Ctor = Int8Array;
      else if (spec.type === 'u8') Ctor = Uint8Array;
      else if (spec.type === 'f32') Ctor = Float32Array;
      const arr = new Ctor(this.maxEntities + 1);
      if (spec.value) arr.fill(spec.value);
      store.arrays[spec.field] = arr;
      store.fields[spec.field] = arr;
      Object.defineProperty(store, spec.field, {
        get: () => arr,
        enumerable: true,
      });
    }
    this.components.set(name, store);
    return store;
  }

  component(name) {
    const c = this.components.get(name);
    if (!c) throw new Error(`Componente desconocido: ${name}`);
    return c;
  }

  hasComponent(name) {
    return this.components.has(name);
  }

  _touch(id = 0) {
    this.version++;
    this.changeLog.push(id);
    if (this.changeLog.length > 16384) this._trimLog();
  }

  _trimLog() {
    let min = Infinity;
    for (const e of this.queries.values()) if (e.log < min) min = e.log;
    if (!Number.isFinite(min) || min <= 0) return;
    this.changeLog.splice(0, min);
    for (const e of this.queries.values()) e.log -= min;
  }

  create(data = {}) {
    if (this.freeCount <= 0) throw new Error('Probon ECS: sin entidades libres');
    const id = this.free[--this.freeCount];
    this.alive[id] = 1;
    this.masks[id] = 0;
    this.aliveCount++;
    for (const [name, componentData] of Object.entries(data)) {
      if (componentData !== undefined) this._apply(id, name, componentData);
    }
    this._touch(id);
    return id;
  }

  _apply(id, name, data) {
    const comp = this.component(name);
    this.masks[id] |= comp.bit;
    if (data == null || data === true) return;
    for (const spec of comp.specs) {
      if (typeof data === 'object' && data[spec.field] !== undefined) {
        comp.arrays[spec.field][id] = data[spec.field];
      } else if (typeof data === 'number') {
        // Si se pasa un número, se aplica al primer campo (atajo para prototipos).
        comp.arrays[comp.specs[0].field][id] = data;
        break;
      }
    }
  }

  add(id, name, data) {
    if (!this.alive[id]) return false;
    this._apply(id, name, data);
    this._touch(id);
    return true;
  }

  remove(id, name) {
    if (!this.alive[id]) return false;
    const comp = this.component(name);
    this.masks[id] &= ~comp.bit;
    for (const spec of comp.specs) comp.arrays[spec.field][id] = spec.value;
    this._touch(id);
    return true;
  }

  set(id, name, data) {
    if (!this.alive[id]) return false;
    this._apply(id, name, data);
    this._touch(id);
    return true;
  }

  get(id, name) {
    if (!this.alive[id]) return null;
    const comp = this.components.get(name);
    if (!comp || !(this.masks[id] & comp.bit)) return null;
    return comp;
  }

  has(id, name) {
    const comp = this.components.get(name);
    return !!(this.alive[id] && comp && (this.masks[id] & comp.bit));
  }

  destroy(id) {
    if (!id || !this.alive[id]) return false;
    this.alive[id] = 0;
    this.masks[id] = 0;
    for (const comp of this.components.values()) {
      for (const spec of comp.specs) comp.arrays[spec.field][id] = spec.value;
    }
    this.free[this.freeCount++] = id;
    this.aliveCount--;
    this._touch(id);
    return true;
  }

  clear() {
    this.alive.fill(0);
    this.masks.fill(0);
    this.aliveCount = 0;
    this.freeCount = this.maxEntities;
    for (let i = 0; i < this.maxEntities; i++) this.free[i] = this.maxEntities - i;
    for (const comp of this.components.values()) {
      for (const spec of comp.specs) comp.arrays[spec.field].fill(spec.value);
    }
    this._touch(-1);
  }

  _maskFor(names) {
    let mask = 0;
    for (const name of names) mask |= this.component(name).bit;
    return mask >>> 0;
  }

  _scanQuery(entry, mask) {
    const buf = entry.buf;
    const pos = entry.pos;
    let n = 0;
    for (let id = 1; id <= this.maxEntities; id++) {
      if (this.alive[id] && (this.masks[id] & mask) === mask) {
        buf[n] = id;
        pos[id] = ++n;
      } else {
        pos[id] = 0;
      }
    }
    entry.count = n;
  }

  query(names) {
    const mask = this._maskFor(names);
    let entry = this.queries.get(mask);
    if (entry && entry.version === this.version) return entry.ids;
    if (!entry) {
      const buf = new Int32Array(Math.max(1, this.maxEntities));
      const pos = new Int32Array(this.maxEntities + 1);
      entry = { version: 0, ids: buf.subarray(0, 0), buf, pos, count: 0, log: this.changeLog.length };
      this._scanQuery(entry, mask);
      entry.version = this.version;
      entry.log = this.changeLog.length;
      entry.ids = entry.buf.subarray(0, entry.count);
      this.queries.set(mask, entry);
      return entry.ids;
    }
    let rescan = false;
    for (let i = entry.log; i < this.changeLog.length; i++) {
      const id = this.changeLog[i];
      if (id === -1) { rescan = true; break; }
      const want = this.alive[id] && (this.masks[id] & mask) === mask;
      const idx = entry.pos[id];
      if (want && !idx) {
        entry.pos[id] = ++entry.count;
        entry.buf[entry.count - 1] = id;
      } else if (!want && idx) {
        const at = idx - 1;
        const last = entry.buf[entry.count - 1];
        entry.buf[at] = last;
        entry.pos[last] = idx;
        entry.pos[id] = 0;
        entry.count--;
      }
    }
    if (rescan) this._scanQuery(entry, mask);
    entry.log = this.changeLog.length;
    entry.version = this.version;
    entry.ids = entry.buf.subarray(0, entry.count);
    return entry.ids;
  }

  queryArray(names) {
    const mask = this._maskFor(names);
    const ids = this.query(names);
    return { ids, mask, count: ids.length };
  }

  forEach(names, fn) {
    const ids = this.query(names);
    for (let i = 0; i < ids.length; i++) fn(ids[i], i);
  }

  snapshot(name) {
    const comp = this.component(name);
    return { name, fields: Object.keys(comp.arrays) };
  }

  stats() {
    return { alive: this.aliveCount, free: this.freeCount, components: this.componentCount, queries: this.queries.size };
  }
}
