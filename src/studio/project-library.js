// Biblioteca de proyectos de Void2D: guarda varios proyectos en el dispositivo,
// cada uno con su propio proyecto, partida y versiones. Antes había un solo
// proyecto en 'probon.project.v1'; la primera vez se pasa a la lista sin
// borrar el original, que se sigue usando como proyecto antiguo.
import { ProjectStore, PROJECT_KEY, PROJECT_FORMAT } from './project-store.js';
import { normalizeProjectMode, PROJECT_MODE_COLONY } from './project-mode.js';
import { isValidSessionStatsRecord } from '../core/session-stats.js';

import { collectAssetRefs } from '../core/asset-store.js';
export const PROJECTS_KEY = 'probon.projects.v1';
export const PROJECTS_FORMAT = 'probon-projects';
export const PROJECTS_VERSION = 1;
export const PROJECTS_LIMIT = 32;
export const PROJECT_BACKUP_FORMAT = 'probon-project-backup';
export const PROJECT_BACKUP_VERSION = 1;
export const AUTO_BACKUP_PREFIX = 'probon.project.autobak:';
export const AUTO_BACKUP_SLOTS = 3;
export const PROJECT_KEY_PREFIX = 'probon.project.v1:';
export const GAME_SAVE_PREFIX = 'probon.probony.save:';
export const VERSIONS_PREFIX = 'probon.project.versions:';
export const STATS_PREFIX = 'probon.project.stats:';
export const LEGACY_PROJECT_ID = 'legacy';
export const LEGACY_GAME_SAVE_KEY = 'probon.probony.save';
export const LEGACY_VERSIONS_KEY = 'probon.project.versions';
export const LEGACY_STATS_KEY = 'probon.project.stats';
export const LAUNCH_KEY = 'probon.launch';

function cleanName(value) {
  return String(value || '').trim().slice(0, 40);
}

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function storageKeysFor(entry) {
  return entry.legacy
    ? { project: PROJECT_KEY, save: LEGACY_GAME_SAVE_KEY, versions: LEGACY_VERSIONS_KEY, stats: LEGACY_STATS_KEY }
    : {
      project: PROJECT_KEY_PREFIX + entry.id,
      save: GAME_SAVE_PREFIX + entry.id,
      versions: VERSIONS_PREFIX + entry.id,
      stats: STATS_PREFIX + entry.id,
    };
}

function validVersions(value) {
  const versions = Array.isArray(value) ? value : (isRecord(value) ? value.versions : null);
  return Array.isArray(versions) && versions.every((item) => isRecord(item) && isRecord(item.project));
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
    if (!data || data.format !== PROJECTS_FORMAT) throw new Error('El archivo no es una lista de proyectos Void2D.');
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
      name: cleanName(legacy.name) || 'Void2D',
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

  statsKey(id) {
    if (!id) return LEGACY_STATS_KEY;
    const entry = this._entry(this._ensure().projects, id);
    return entry && entry.legacy ? LEGACY_STATS_KEY : STATS_PREFIX + id;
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
    const previousRaw = this.storage.getItem(key);
    const saved = store.save({ ...(project || {}), name, mode });
    if (!saved) {
      this.lastError = store.lastError || 'No se pudo guardar el proyecto.';
      return null;
    }
    // Copia automática del guardado anterior (3 ranuras rotatorias).
    const nextRaw = this.storage.getItem(key);
    if (previousRaw && previousRaw !== nextRaw) this._rotateAutoBackup(id, previousRaw);
    entry.name = name;
    entry.mode = mode;
    entry.savedAt = Date.now();
    this._writeIndex(idx.projects, idx.activeId);
    this.lastError = null;
    return saved;
  }

  autoBackupKey(id, slot) {
    const n = Math.trunc(Number(slot) || 1);
    return `${AUTO_BACKUP_PREFIX}${id}:${Math.max(1, Math.min(AUTO_BACKUP_SLOTS, n))}`;
  }

  _rotateAutoBackup(id, previousRaw) {
    if (!this.storage || !previousRaw) return false;
    try {
      const parsed = JSON.parse(previousRaw);
      if (!isRecord(parsed) || parsed.format !== PROJECT_FORMAT) return false;
      for (let i = AUTO_BACKUP_SLOTS; i > 1; i--) {
        const prev = this.storage.getItem(this.autoBackupKey(id, i - 1));
        if (prev === null) this.storage.removeItem(this.autoBackupKey(id, i));
        else this.storage.setItem(this.autoBackupKey(id, i), prev);
      }
      this.storage.setItem(this.autoBackupKey(id, 1), previousRaw);
      return true;
    } catch (err) { return false; }
  }

  listAutoBackups(id) {
    const out = [];
    for (let slot = 1; slot <= AUTO_BACKUP_SLOTS; slot++) {
      let exists = false;
      let savedAt = 0;
      let size = 0;
      try {
        const raw = this.storage ? this.storage.getItem(this.autoBackupKey(id, slot)) : null;
        if (raw) {
          exists = true;
          size = raw.length;
          try { savedAt = Number(JSON.parse(raw).savedAt) || 0; } catch (err) { savedAt = 0; }
        }
      } catch (err) { exists = false; }
      out.push({ slot, exists, savedAt, size });
    }
    return out;
  }

  restoreAutoBackup(id, slot = 1) {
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
    const raw = this.storage.getItem(this.autoBackupKey(id, slot));
    if (!raw) {
      this.lastError = 'Esa copia automática no existe.';
      return false;
    }
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (err) { parsed = null; }
    if (!isRecord(parsed) || parsed.format !== PROJECT_FORMAT || Number(parsed.version) !== 1) {
      this.lastError = 'La copia automática está dañada.';
      return false;
    }
    const key = entry.legacy ? PROJECT_KEY : PROJECT_KEY_PREFIX + id;
    try {
      const currentRaw = this.storage.getItem(key);
      if (currentRaw && currentRaw !== raw) this._rotateAutoBackup(id, currentRaw);
      this.storage.setItem(key, raw);
      entry.name = cleanName(parsed.name) || entry.name;
      entry.savedAt = Date.now();
      this._writeIndex(idx.projects, idx.activeId);
      this.lastError = null;
      return true;
    } catch (err) {
      return !!this._fail(err);
    }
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
        this.storage.removeItem(LEGACY_STATS_KEY);
      } else {
        this.storage.removeItem(PROJECT_KEY_PREFIX + id);
        this.storage.removeItem(GAME_SAVE_PREFIX + id);
        this.storage.removeItem(VERSIONS_PREFIX + id);
        this.storage.removeItem(STATS_PREFIX + id);
      }
      for (let slot = 1; slot <= AUTO_BACKUP_SLOTS; slot++) this.storage.removeItem(this.autoBackupKey(id, slot));
    } catch (err) { /* los datos sueltos no impiden borrar de la lista */ }
    this.lastError = null;
    return true;
  }

  // Empaqueta el índice y cada dato asociado sin omitir partidas ni versiones.
  // Si encuentra una clave ausente o dañada, no produce una copia parcial.
  createBackup() {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    this.lastError = null;
    try {
      const indexRaw = this.storage.getItem(PROJECTS_KEY);
      if (indexRaw !== null) {
        const rawIndex = JSON.parse(indexRaw);
        if (!isRecord(rawIndex) || rawIndex.format !== PROJECTS_FORMAT || rawIndex.version !== PROJECTS_VERSION
          || !Array.isArray(rawIndex.projects) || typeof rawIndex.activeId !== 'string') {
          throw new Error('La lista de proyectos está incompleta o dañada.');
        }
        const seen = new Set();
        for (const rawEntry of rawIndex.projects) {
          const entry = this._sanitizeEntry(rawEntry);
          if (!entry || seen.has(entry.id)) throw new Error('La lista de proyectos contiene una entrada incompleta o duplicada.');
          seen.add(entry.id);
        }
        if (rawIndex.activeId && !seen.has(rawIndex.activeId)) throw new Error('La lista señala un proyecto activo que no existe.');
      } else {
        const legacyRaw = this.storage.getItem(PROJECT_KEY);
        if (legacyRaw !== null) {
          const legacy = JSON.parse(legacyRaw);
          if (!isRecord(legacy) || legacy.format !== PROJECT_FORMAT || Number(legacy.version) !== 1) {
            throw new Error('El proyecto antiguo está incompleto o dañado.');
          }
        }
      }
      const idx = this._ensure();
      if (this.lastError) throw new Error(this.lastError);
      const projects = idx.projects.map((entry) => {
        const keys = storageKeysFor(entry);
        const projectRaw = this.storage.getItem(keys.project);
        if (!projectRaw) throw new Error(`Falta el contenido del proyecto «${entry.name}».`);
        const project = JSON.parse(projectRaw);
        if (!isRecord(project) || project.format !== PROJECT_FORMAT || Number(project.version) !== 1) {
          throw new Error(`El contenido del proyecto «${entry.name}» está dañado.`);
        }
        const saveRaw = this.storage.getItem(keys.save);
        const gameSave = saveRaw === null ? null : JSON.parse(saveRaw);
        if (gameSave !== null && !isRecord(gameSave)) throw new Error(`La partida de «${entry.name}» está dañada.`);
        const versionsRaw = this.storage.getItem(keys.versions);
        const versions = versionsRaw === null ? null : JSON.parse(versionsRaw);
        if (versions !== null && !validVersions(versions)) throw new Error(`Las versiones de «${entry.name}» están dañadas.`);
        const statsRaw = this.storage.getItem(keys.stats);
        const stats = statsRaw === null ? null : JSON.parse(statsRaw);
        if (stats !== null && !isValidSessionStatsRecord(stats)) throw new Error(`Las estadísticas de «${entry.name}» están dañadas.`);
        return { entry: { ...entry }, project, gameSave, versions, stats };
      });
      const backup = {
        format: PROJECT_BACKUP_FORMAT,
        version: PROJECT_BACKUP_VERSION,
        savedAt: Date.now(),
        projectCount: projects.length,
        activeId: idx.activeId || '',
        projects,
      };
      // Las imágenes y sonidos de los proyectos viven aparte como referencias
      // `asset:`; la copia incluye su contenido para poder restaurarla en otro
      // dispositivo sin perder recursos.
      if (this.storage.assets) {
        const refs = new Set();
        for (const item of projects) {
          collectAssetRefs(item.project, refs);
          collectAssetRefs(item.versions, refs);
        }
        if (refs.size) {
          const assets = {};
          for (const ref of refs) {
            const value = this.storage.assets.get(ref);
            if (typeof value === 'string' && value.startsWith('data:')) assets[ref] = value;
          }
          if (Object.keys(assets).length) backup.assets = assets;
        }
      }
      return this.validateBackup(backup);
    } catch (err) {
      return this._fail(err);
    }
  }

  validateBackup(backup) {
    try {
      if (!isRecord(backup) || backup.format !== PROJECT_BACKUP_FORMAT || backup.version !== PROJECT_BACKUP_VERSION) {
        throw new Error('El archivo no es una copia de seguridad completa de Void2D.');
      }
      if (!Number.isFinite(Number(backup.savedAt)) || !Array.isArray(backup.projects)
        || !Number.isInteger(backup.projectCount) || backup.projectCount !== backup.projects.length
        || typeof backup.activeId !== 'string') {
        throw new Error('La copia de seguridad está incompleta o le faltan proyectos.');
      }
      const ids = new Set();
      const projects = [];
      for (const item of backup.projects) {
        if (!isRecord(item) || !Object.prototype.hasOwnProperty.call(item, 'entry')
          || !Object.prototype.hasOwnProperty.call(item, 'project')
          || !Object.prototype.hasOwnProperty.call(item, 'gameSave')
          || !Object.prototype.hasOwnProperty.call(item, 'versions')) {
          throw new Error('La copia de seguridad está incompleta: falta información de un proyecto.');
        }
        const rawEntry = item.entry;
        if (!isRecord(rawEntry) || typeof rawEntry.id !== 'string' || !rawEntry.id.trim()
          || rawEntry.id.length > 160 || typeof rawEntry.name !== 'string'
          || !Number.isFinite(Number(rawEntry.createdAt)) || !Number.isFinite(Number(rawEntry.savedAt))
          || typeof rawEntry.legacy !== 'boolean' || rawEntry.legacy !== (rawEntry.id === LEGACY_PROJECT_ID)
          || rawEntry.mode !== normalizeProjectMode(rawEntry.mode)) {
          throw new Error('La copia de seguridad contiene datos incompletos de un proyecto.');
        }
        if (ids.has(rawEntry.id)) throw new Error('La copia de seguridad repite un proyecto.');
        ids.add(rawEntry.id);
        const entry = this._sanitizeEntry(rawEntry);
        if (!entry || !isRecord(item.project) || item.project.format !== PROJECT_FORMAT
          || Number(item.project.version) !== 1) {
          throw new Error(`El contenido del proyecto «${rawEntry.name}» está incompleto o dañado.`);
        }
        if (item.gameSave !== null && !isRecord(item.gameSave)) {
          throw new Error(`La partida de «${rawEntry.name}» está incompleta o dañada.`);
        }
        if (item.versions !== null && !validVersions(item.versions)) {
          throw new Error(`Las versiones de «${rawEntry.name}» están incompletas o dañadas.`);
        }
        const hasStats = Object.prototype.hasOwnProperty.call(item, 'stats');
        if (hasStats && item.stats !== null && !isValidSessionStatsRecord(item.stats)) {
          throw new Error(`Las estadísticas de «${rawEntry.name}» están incompletas o dañadas.`);
        }
        projects.push({
          entry, project: item.project, gameSave: item.gameSave, versions: item.versions,
          stats: hasStats && item.stats !== null ? item.stats : null,
        });
      }
      if (backup.activeId && !ids.has(backup.activeId)) throw new Error('La copia de seguridad señala un proyecto activo que no existe.');
      const assets = {};
      if (isRecord(backup.assets)) {
        for (const [ref, value] of Object.entries(backup.assets)) {
          if (typeof ref !== 'string' || !ref.startsWith('asset:')
            || typeof value !== 'string' || !value.startsWith('data:')) {
            throw new Error('La copia de seguridad contiene un recurso dañado.');
          }
          assets[ref] = value;
        }
      }
      this.lastError = null;
      const result = {
        format: PROJECT_BACKUP_FORMAT,
        version: PROJECT_BACKUP_VERSION,
        savedAt: Number(backup.savedAt),
        projectCount: projects.length,
        activeId: backup.activeId,
        projects,
      };
      if (Object.keys(assets).length) result.assets = assets;
      return result;
    } catch (err) {
      this._fail(err);
      return null;
    }
  }

  // Aplica la copia como una transacción: primero valida todos los datos y
  // revierte las claves escritas si el almacenamiento falla a mitad del proceso.
  importBackup(backup, strategy = 'merge') {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return false;
    }
    const clean = this.validateBackup(backup);
    if (!clean) return false;
    if (strategy !== 'merge' && strategy !== 'replace') {
      this.lastError = 'Elige combinar o reemplazar los proyectos.';
      return false;
    }
    try {
      this.lastError = null;
      const current = this._ensure();
      if (this.lastError) throw new Error(this.lastError);
      const merged = new Map();
      if (strategy === 'merge') for (const entry of current.projects) merged.set(entry.id, { ...entry });
      for (const item of clean.projects) merged.set(item.entry.id, { ...item.entry });
      const next = [...merged.values()];
      if (next.length > this.limit) throw new Error(`La importación supera el límite de ${this.limit} proyectos.`);
      if (clean.assets && this.storage.assets) {
        for (const [ref, dataUrl] of Object.entries(clean.assets)) this.storage.assets.putRef(ref, dataUrl);
      }
      let activeId = strategy === 'replace' ? clean.activeId : current.activeId;
      if (!activeId || !merged.has(activeId)) activeId = clean.activeId && merged.has(clean.activeId) ? clean.activeId : (next[0]?.id || '');

      const changes = new Map();
      if (strategy === 'replace') {
        for (const entry of current.projects) {
          const keys = storageKeysFor(entry);
          changes.set(keys.project, null);
          changes.set(keys.save, null);
          changes.set(keys.versions, null);
          changes.set(keys.stats, null);
        }
        // También limpia las claves antiguas que pudieran quedar sin entrada en el índice.
        changes.set(PROJECT_KEY, null);
        changes.set(LEGACY_GAME_SAVE_KEY, null);
        changes.set(LEGACY_VERSIONS_KEY, null);
        changes.set(LEGACY_STATS_KEY, null);
      }
      for (const item of clean.projects) {
        const keys = storageKeysFor(item.entry);
        changes.set(keys.project, JSON.stringify(item.project));
        changes.set(keys.save, item.gameSave === null ? null : JSON.stringify(item.gameSave));
        changes.set(keys.versions, item.versions === null ? null : JSON.stringify(item.versions));
        if (item.stats) changes.set(keys.stats, JSON.stringify(item.stats));
        else if (strategy === 'replace') changes.set(keys.stats, null);
      }
      const index = {
        format: PROJECTS_FORMAT,
        version: PROJECTS_VERSION,
        savedAt: Date.now(),
        activeId,
        projects: next.map((entry) => ({
          id: entry.id, name: entry.name, createdAt: entry.createdAt, savedAt: entry.savedAt,
          legacy: entry.legacy === true, mode: normalizeProjectMode(entry.mode),
        })),
      };
      changes.set(PROJECTS_KEY, JSON.stringify(index));

      const originals = new Map();
      for (const key of changes.keys()) originals.set(key, this.storage.getItem(key));
      const writes = [...changes.entries()].filter(([key]) => key !== PROJECTS_KEY);
      writes.push([PROJECTS_KEY, changes.get(PROJECTS_KEY)]);
      const applied = [];
      try {
        for (const [key, value] of writes) {
          if (value === null) this.storage.removeItem(key);
          else this.storage.setItem(key, value);
          applied.push(key);
        }
      } catch (err) {
        for (const key of applied.reverse()) {
          try {
            const old = originals.get(key);
            if (old === null) this.storage.removeItem(key);
            else this.storage.setItem(key, old);
          } catch (rollbackErr) { /* se intenta restaurar el resto de claves */ }
        }
        throw err;
      }
      this.lastError = null;
      return true;
    } catch (err) {
      this._fail(err);
      return false;
    }
  }

  downloadBackup(filename = 'void2d-backup.probonbackup') {
    const backup = this.createBackup();
    if (!backup) return false;
    try {
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      this.lastError = null;
      return true;
    } catch (err) {
      this._fail(err);
      return false;
    }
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
