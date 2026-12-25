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

  // --- Slots y autoguardado -------------------------------------------------
  // Hasta 9 ranuras manuales y 3 automáticas ( rotación: 1 es la más reciente ).
  slotKey(slot) {
    const n = Math.trunc(Number(slot));
    if (!(n >= 1 && n <= 9)) return '';
    return `${this.key}:slot:${n}`;
  }

  autoKey(index) {
    return `${this.key}:auto:${Math.max(1, Math.trunc(Number(index) || 1))}`;
  }

  _readKey(key) {
    if (!key) return null;
    try {
      const raw = this.storage.getItem(key);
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

  _writeKey(key, state) {
    if (!key) return false;
    try {
      const payload = { ...state, v: SAVE_VERSION, savedAt: Date.now() };
      this.storage.setItem(key, JSON.stringify(payload));
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return false;
    }
  }

  saveSlot(slot, state) {
    const key = this.slotKey(slot);
    if (!key) {
      this.lastError = 'El slot debe estar entre 1 y 9.';
      return false;
    }
    const ok = this._writeKey(key, state);
    if (ok) this.lastSaveAt = Date.now();
    return ok;
  }

  loadSlot(slot) { return this._readKey(this.slotKey(slot)); }

  listSlots() {
    const out = [];
    for (let slot = 1; slot <= 9; slot++) {
      const key = this.slotKey(slot);
      let exists = false;
      let savedAt = 0;
      try {
        const raw = this.storage.getItem(key);
        if (raw) {
          exists = true;
          try { savedAt = Number(JSON.parse(raw).savedAt) || 0; } catch (err) { savedAt = 0; }
        }
      } catch (err) { exists = false; }
      out.push({ slot, exists, savedAt });
    }
    return out;
  }

  deleteSlot(slot) {
    const key = this.slotKey(slot);
    if (!key) return false;
    try { this.storage.removeItem(key); return true; } catch (err) { return false; }
  }

  saveAuto(state, max = 3) {
    const count = Math.max(1, Math.min(9, Math.trunc(Number(max) || 3)));
    try {
      for (let i = count; i > 1; i--) {
        const prev = this.storage.getItem(this.autoKey(i - 1));
        if (prev === null) this.storage.removeItem(this.autoKey(i));
        else this.storage.setItem(this.autoKey(i), prev);
      }
      const payload = { ...state, v: SAVE_VERSION, savedAt: Date.now() };
      this.storage.setItem(this.autoKey(1), JSON.stringify(payload));
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return false;
    }
  }

  loadAuto(index = 1) { return this._readKey(this.autoKey(index)); }

  listAuto(max = 3) {
    const count = Math.max(1, Math.min(9, Math.trunc(Number(max) || 3)));
    const out = [];
    for (let i = 1; i <= count; i++) {
      let exists = false;
      let savedAt = 0;
      try {
        const raw = this.storage.getItem(this.autoKey(i));
        if (raw) {
          exists = true;
          try { savedAt = Number(JSON.parse(raw).savedAt) || 0; } catch (err) { savedAt = 0; }
        }
      } catch (err) { exists = false; }
      out.push({ index: i, exists, savedAt });
    }
    return out;
  }

  exportText(state) {
    return JSON.stringify({ ...state, v: SAVE_VERSION, savedAt: Date.now() }, null, 2);
  }

  importText(text) {
    const parsed = JSON.parse(text);
    return this.migrate(parsed);
  }
}
