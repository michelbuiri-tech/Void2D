// Guardado versionado con migraciones. No usa dependencias externas.
export const SAVE_VERSION = 3;
const memory = new Map();

function defaultStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = '__probon_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return localStorage;
    }
  } catch (err) {
    // Safari privado o almacenamiento bloqueado: se usa memoria.
  }
  return {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
}

export class SaveManager {
  constructor(key = 'probon.world.save', storage = null) {
    this.key = key;
    this.storage = storage || defaultStorage();
    this.lastSaveAt = 0;
    this.lastError = null;
  }

  migrate(data) {
    if (!data || typeof data !== 'object') return null;
    let v = data.v || 1;
    let out = { ...data };
    if (v === 1) {
      // v1 guardaba el inventario como lista [{id,count}]
      if (Array.isArray(out.inventory)) {
        const inv = {};
        for (const entry of out.inventory) {
          if (entry && entry.id) inv[entry.id] = (inv[entry.id] || 0) + (entry.count | 0);
        }
        out.inventory = inv;
      }
      out.v = 2;
      v = 2;
    }
    if (v === 2) {
      // v2 no guardaba la versión de datos del juego ni el clima persistente.
      out.dataVersion = out.dataVersion || 1;
      out.weather = out.weather || { kind: 'clear', timer: 60 };
      out.quests = out.quests || {};
      out.v = 3;
    }
    if (out.v !== SAVE_VERSION) out.v = SAVE_VERSION;
    return out;
  }

  load() {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const migrated = this.migrate(parsed);
      this.lastError = null;
      return migrated;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return null;
    }
  }

  save(state) {
    try {
      const payload = { ...state, v: SAVE_VERSION, savedAt: Date.now() };
      this.storage.setItem(this.key, JSON.stringify(payload));
      this.lastSaveAt = Date.now();
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return false;
    }
  }

  clear() {
    try { this.storage.removeItem(this.key); } catch (err) { /* ignorar */ }
  }

  exportText(state) {
    return JSON.stringify({ ...state, v: SAVE_VERSION, savedAt: Date.now() }, null, 2);
  }

  importText(text) {
    const parsed = JSON.parse(text);
    return this.migrate(parsed);
  }
}
