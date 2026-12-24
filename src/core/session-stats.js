// Estadísticas de sesión del juego guardadas por proyecto. El récord se
// conserva entre partidas; cada partida nueva empieza su sesión a cero.
export const SESSION_STATS_FORMAT = 'probon-session-stats';
export const SESSION_STATS_VERSION = 1;
export const SESSION_STAT_FIELDS = [
  'daysSurvived',
  'enemiesDefeated',
  'itemsCrafted',
  'resourcesCollected',
  'timePlayed',
];

const memory = new Map();

function defaultStorage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = '__probon_stats_probe__';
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

export function emptySessionStats() {
  return { daysSurvived: 0, enemiesDefeated: 0, itemsCrafted: 0, resourcesCollected: 0, timePlayed: 0 };
}

export function normalizeSessionStats(raw) {
  const out = emptySessionStats();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const field of SESSION_STAT_FIELDS) {
    const n = Number(raw[field]);
    if (!Number.isFinite(n) || n <= 0) continue;
    out[field] = field === 'timePlayed' ? Math.round(n * 100) / 100 : Math.floor(n);
  }
  return out;
}

export function hasStatsValues(stats) {
  const clean = normalizeSessionStats(stats);
  return SESSION_STAT_FIELDS.some((field) => clean[field] > 0);
}

export function isValidSessionStatsRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.format !== SESSION_STATS_FORMAT || value.version !== SESSION_STATS_VERSION) return false;
  if (!value.session || typeof value.session !== 'object' || Array.isArray(value.session)) return false;
  if (!value.record || typeof value.record !== 'object' || Array.isArray(value.record)) return false;
  for (const field of SESSION_STAT_FIELDS) {
    if (!Number.isFinite(Number(value.session[field])) || !Number.isFinite(Number(value.record[field]))) return false;
  }
  return true;
}

export function formatPlayTime(value) {
  const total = Math.max(0, Math.floor(Number(value) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}

export function formatStatValue(field, value) {
  if (field === 'timePlayed') return formatPlayTime(value);
  return String(Math.max(0, Math.floor(Number(value) || 0)));
}

// Lee la telemetría del juego en marcha y la convierte a las cinco
// estadísticas que se guardan por proyecto.
export function sessionStatsFromGame(game) {
  const out = emptySessionStats();
  if (!game || typeof game.getTelemetry !== 'function') return out;
  let tel = null;
  try { tel = game.getTelemetry(); } catch (err) { return out; }
  const counters = tel && tel.counters && typeof tel.counters === 'object' ? tel.counters : {};
  out.daysSurvived = Math.max(0, Math.trunc(Number(counters.daysSurvived) || 0));
  out.enemiesDefeated = Math.max(0, Math.trunc(Number(counters.kills) || 0));
  out.itemsCrafted = Math.max(0, Math.trunc(Number(counters.crafted) || 0));
  out.resourcesCollected = Math.max(0, Math.trunc(Number(counters.harvested) || 0));
  out.timePlayed = Math.max(0, Number(tel && tel.playSeconds) || 0);
  return normalizeSessionStats(out);
}

export class SessionStatsStore {
  constructor(options = {}) {
    this.key = String(options.key || 'probon.project.stats');
    this.storage = options.storage || defaultStorage();
    this.session = emptySessionStats();
    this.record = emptySessionStats();
    this.lastError = null;
    this._load();
  }

  _load() {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!isValidSessionStatsRecord(data)) {
        this.lastError = 'Las estadísticas guardadas están dañadas.';
        return;
      }
      this.session = normalizeSessionStats(data.session);
      this.record = normalizeSessionStats(data.record);
      for (const field of SESSION_STAT_FIELDS) {
        if (this.record[field] < this.session[field]) this.record[field] = this.session[field];
      }
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
    }
  }

  _persist() {
    try {
      this.storage.setItem(this.key, JSON.stringify({
        format: SESSION_STATS_FORMAT,
        version: SESSION_STATS_VERSION,
        savedAt: Date.now(),
        session: this.session,
        record: this.record,
      }));
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return false;
    }
  }

  snapshot() {
    return { session: { ...this.session }, record: { ...this.record } };
  }

  update(values = {}) {
    const clean = normalizeSessionStats(values);
    let changed = false;
    for (const field of SESSION_STAT_FIELDS) {
      if (this.session[field] !== clean[field]) {
        this.session[field] = clean[field];
        changed = true;
      }
      if (clean[field] > this.record[field]) {
        this.record[field] = clean[field];
        changed = true;
      }
    }
    if (changed) this._persist();
    return this.snapshot();
  }

  syncFromGame(game) {
    return this.update(sessionStatsFromGame(game));
  }

  // Cada partida nueva arranca la sesión a cero, pero conserva el récord.
  startNewSession() {
    this.session = emptySessionStats();
    this._persist();
    return this.snapshot();
  }

  // Pone a cero las estadísticas del proyecto (sesión y récord).
  reset() {
    this.session = emptySessionStats();
    this.record = emptySessionStats();
    this._persist();
    return this.snapshot();
  }
}
