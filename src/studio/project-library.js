// Biblioteca de proyectos de Probon: guarda varios proyectos en el dispositivo,
// cada uno con su propio proyecto, partida y versiones. Antes había un solo
// proyecto en 'probon.project.v1'; la primera vez se pasa a la lista sin
// borrar el original, que se sigue usando como proyecto antiguo.
import { ProjectStore, PROJECT_KEY, PROJECT_FORMAT } from './project-store.js';
import { normalizeProjectMode, PROJECT_MODE_COLONY } from './project-mode.js';

export const PROJECTS_KEY = 'probon.projects.v1';
export const PROJECTS_FORMAT = 'probon-projects';
export const PROJECTS_VERSION = 1;
export const PROJECTS_LIMIT = 32;
export const PROJECT_KEY_PREFIX = 'probon.project.v1:';
export const GAME_SAVE_PREFIX = 'probon.probony.save:';
export const VERSIONS_PREFIX = 'probon.project.versions:';
export const LEGACY_PROJECT_ID = 'legacy';
export const LEGACY_GAME_SAVE_KEY = 'probon.probony.save';
export const LEGACY_VERSIONS_KEY = 'probon.project.versions';
export const LAUNCH_KEY = 'probon.launch';

function cleanName(value) {
  return String(value || '').trim().slice(0, 40);
}

export class ProjectLibrary {
  constructor(options = {}) {
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.session = options.session || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
    this.limit = Math.max(1, Math.round(Number(options.limit) || PROJECTS_LIMIT));
    this.lastError = null;
  }

  _fail(err) {
    this.lastError = String(err && err.message ? err.message : err);
    return null;
  }

  _newId() {
    let id = '';
    do {
      id = `proj_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
    } while (id === LEGACY_PROJECT_ID || this._entry(this._ensure().projects, id));
    return id;
  }

  _entry(projects, id) {
    return (projects || []).find((p) => p.id === id) || null;
  }

  _sanitizeEntry(p) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id) return null;
    const createdAt = Number(p.createdAt) || 0;
    const savedAt = Number(p.savedAt) || createdAt;
    return {
      id: p.id,
      name: cleanName(p.name) || 'Proyecto',
      createdAt,
      savedAt,
      legacy: p.legacy === true,
      // Los proyectos anteriores a este campo son la colonia de ejemplo.
      mode: normalizeProjectMode(p.mode),
    };
  }

  _parseIndex(raw) {
    let data = null;
    try { data = JSON.parse(raw); } catch (err) { throw new Error('La lista de proyectos está dañada.'); }
    if (!data || data.format !== PROJECTS_FORMAT) throw new Error('El archivo no es una lista de proyectos Probon.');
    const seen = new Set();
    const projects = [];
    for (const item of Array.isArray(data.projects) ? data.projects : []) {
      const entry = this._sanitizeEntry(item);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      projects.push(entry);
    }
    const activeId = projects.some((p) => p.id === data.activeId) ? String(data.activeId) : '';
    return { projects, activeId };
  }

  _writeIndex(projects, activeId) {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    try {
      const payload = {
        format: PROJECTS_FORMAT,
        version: PROJECTS_VERSION,
        savedAt: Date.now(),
        activeId: activeId || '',
        projects: (projects || []).map((p) => ({
          id: p.id, name: p.name, createdAt: p.createdAt, savedAt: p.savedAt,
          legacy: p.legacy === true, mode: normalizeProjectMode(p.mode),
        })),
      };
      this.storage.setItem(PROJECTS_KEY, JSON.stringify(payload));
      this.lastError = null;
      return payload;
    } catch (err) {
      return this._fail(err);
    }
  }

  _legacyPayload() {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(PROJECT_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.format !== PROJECT_FORMAT) return null;
      return data;
    } catch (err) {
      return null;
    }
  }

  // Lee la lista; si es la primera vez y existe el proyecto único del formato
  // anterior, lo convierte en una entrada más (sin tocar sus claves antiguas).
  _ensure() {
    if (!this.storage) return { projects: [], activeId: '' };
    try {
      const raw = this.storage.getItem(PROJECTS_KEY);
      if (raw) return this._parseIndex(raw);
    } catch (err) {
      this._fail(err);
      return { projects: [], activeId: '' };
    }
    const legacy = this._legacyPayload();
    if (!legacy) return { projects: [], activeId: '' };
    const savedAt = Number(legacy.savedAt) || Date.now();
    const entry = {
      id: LEGACY_PROJECT_ID,
      name: cleanName(legacy.name) || 'Probon',
      createdAt: savedAt,
      savedAt,
      legacy: true,
      mode: normalizeProjectMode(legacy.mode),
    };
    this._writeIndex([entry], entry.id);
    return { projects: [entry], activeId: entry.id };
  }

  list() {
    const idx = this._ensure();
    return idx.projects
      .slice()
      .sort((a, b) => (b.savedAt - a.savedAt) || (b.createdAt - a.createdAt))
      .map((p) => ({ ...p, active: p.id === idx.activeId }));
  }

  activeId() {
    return this._ensure().activeId || '';
  }

  get(id) {
    if (!id) return null;
    const idx = this._ensure();
    const entry = this._entry(idx.projects, id);
    return entry ? { ...entry, active: entry.id === idx.activeId } : null;
  }

  has(id) {
    return !!this.get(id);
  }

  // Clave del proyecto (.probon): los proyectos nuevos tienen la suya y el
  // proyecto antiguo conserva la de siempre para no perder lo guardado.
  projectKey(id) {
    const entry = id ? this._entry(this._ensure().projects, id) : null;
    if (!id) return PROJECT_KEY;
    return entry && entry.legacy ? PROJECT_KEY : PROJECT_KEY_PREFIX + id;
  }

  saveKey(id) {
    if (!id) return LEGACY_GAME_SAVE_KEY;
    const entry = this._entry(this._ensure().projects, id);
    return entry && entry.legacy ? LEGACY_GAME_SAVE_KEY : GAME_SAVE_PREFIX + id;
  }

  versionsKey(id) {
    if (!id) return LEGACY_VERSIONS_KEY;
    const entry = this._entry(this._ensure().projects, id);
    return entry && entry.legacy ? LEGACY_VERSIONS_KEY : VERSIONS_PREFIX + id;
  }

  setActive(id) {
    const idx = this._ensure();
    if (id && !this._entry(idx.projects, id)) {
      this.lastError = 'Ese proyecto ya no está guardado.';
      return false;
    }
    if (!this._writeIndex(idx.projects, id || '')) return false;
    return true;
  }

  create(project, options = {}) {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    const idx = this._ensure();
    if (idx.projects.length >= this.limit) {
      this.lastError = `Has alcanzado el límite de ${this.limit} proyectos. Borra uno para crear otro.`;
      return null;
    }
    const name = cleanName(options.name) || cleanName(project && project.name) || 'Proyecto';
    const mode = normalizeProjectMode(options.mode ?? (project && project.mode));
    const id = this._newId();
    const key = PROJECT_KEY_PREFIX + id;
    const store = new ProjectStore({ key, storage: this.storage });
    const saved = store.save({ ...(project || {}), name, mode });
    if (!saved) {
      this.lastError = store.lastError || 'No se pudo guardar el proyecto.';
      return null;
    }
    const now = Date.now();
    const entry = { id, name, createdAt: now, savedAt: now, legacy: false, mode };
    const next = [...idx.projects, entry];
    const active = options.active === false ? idx.activeId : id;
    if (!this._writeIndex(next, active)) {
      try { this.storage.removeItem(key); } catch (err) { /* el guardado suelto no impide seguir */ }
      return null;
    }
    this.lastError = null;
    return { ...entry, active: active === id };
  }

  save(id, project) {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    const idx = this._ensure();
    const entry = this._entry(idx.projects, id);
    if (!entry) {
      this.lastError = 'Ese proyecto ya no está guardado.';
      return null;
    }
    const name = cleanName(project && project.name) || entry.name;
    const mode = project && project.mode !== undefined
      ? normalizeProjectMode(project.mode)
      : normalizeProjectMode(entry.mode);
    const key = entry.legacy ? PROJECT_KEY : PROJECT_KEY_PREFIX + id;
    const store = new ProjectStore({ key, storage: this.storage });
    const saved = store.save({ ...(project || {}), name, mode });
    if (!saved) {
      this.lastError = store.lastError || 'No se pudo guardar el proyecto.';
      return null;
    }
    entry.name = name;
    entry.mode = mode;
    entry.savedAt = Date.now();
    this._writeIndex(idx.projects, idx.activeId);
    this.lastError = null;
    return saved;
  }

  load(id) {
    const idx = this._ensure();
    const entry = this._entry(idx.projects, id);
    if (!entry) {
      this.lastError = 'Ese proyecto ya no está guardado.';
      return null;
    }
    const key = entry.legacy ? PROJECT_KEY : PROJECT_KEY_PREFIX + id;
    const store = new ProjectStore({ key, storage: this.storage });
    const project = store.load();
    if (!project) {
      this.lastError = store.lastError || 'No se pudo cargar el proyecto.';
      return null;
    }
    if (project.mode === undefined) project.mode = normalizeProjectMode(entry.mode ?? PROJECT_MODE_COLONY);
    this.lastError = null;
    return project;
  }

  // Borra el proyecto y sus datos: guardado .probon, partida y versiones.
  remove(id) {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return false;
    }
    const idx = this._ensure();
    const entry = this._entry(idx.projects, id);
    if (!entry) {
      this.lastError = 'Ese proyecto ya no está guardado.';
      return false;
    }
    const next = idx.projects.filter((p) => p.id !== id);
    let active = idx.activeId;
    if (active === id) {
      const rest = next.slice().sort((a, b) => (b.savedAt - a.savedAt) || (b.createdAt - a.createdAt));
      active = rest[0] ? rest[0].id : '';
    }
    if (!this._writeIndex(next, active)) return false;
    try {
      if (entry.legacy) {
        this.storage.removeItem(PROJECT_KEY);
        this.storage.removeItem(LEGACY_GAME_SAVE_KEY);
        this.storage.removeItem(LEGACY_VERSIONS_KEY);
      } else {
        this.storage.removeItem(PROJECT_KEY_PREFIX + id);
        this.storage.removeItem(GAME_SAVE_PREFIX + id);
        this.storage.removeItem(VERSIONS_PREFIX + id);
      }
    } catch (err) { /* los datos sueltos no impiden borrar de la lista */ }
    this.lastError = null;
    return true;
  }

  migrateLegacy() {
    return this._ensure().projects.find((p) => p.legacy) || null;
  }

  // Aviso de una sola vez para saber, tras recargar la página, si hay que
  // abrir el Studio del proyecto elegido o volver a la lista de proyectos.
  setLaunch(mode) {
    const value = mode === 'studio' || mode === 'chooser' ? mode : '';
    try {
      if (!this.session) return false;
      if (value) this.session.setItem(LAUNCH_KEY, value);
      else this.session.removeItem(LAUNCH_KEY);
      return true;
    } catch (err) {
      this._fail(err);
      return false;
    }
  }

  takeLaunch() {
    try {
      if (!this.session) return '';
      const mode = String(this.session.getItem(LAUNCH_KEY) || '');
      this.session.removeItem(LAUNCH_KEY);
      return mode === 'studio' || mode === 'chooser' ? mode : '';
    } catch (err) {
      return '';
    }
  }
}
