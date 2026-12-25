// Versiones visuales del proyecto de Probon Studio. Se guardan en su propia
// clave de localStorage, separadas del guardado actual (probon.project.v1) y de
// la partida, para previsualizar y restaurar una copia sin perder nada.
import { stringifyWithAssets, hydrateAssets } from '../core/asset-store.js';
export const VERSIONS_KEY = 'probon.project.versions';
export const VERSIONS_FORMAT = 'probon-versions';
export const VERSIONS_VERSION = 1;
export const VERSIONS_LIMIT = 8;

export class VersionStore {
  constructor(options = {}) {
    this.key = options.key || VERSIONS_KEY;
    this.limit = Math.max(1, Math.round(Number(options.limit) || VERSIONS_LIMIT));
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.lastError = null;
  }

  _fail(err) {
    this.lastError = String(err && err.message ? err.message : err);
    return null;
  }

  list() {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const data = JSON.parse(raw);
      if (this.storage.assets) hydrateAssets(data, this.storage.assets);
      const versions = Array.isArray(data) ? data : data?.versions;
      if (!Array.isArray(versions)) return [];
      this.lastError = null;
      return versions
        .filter((v) => v && typeof v === 'object' && v.project && typeof v.project === 'object')
        .slice(0, this.limit);
    } catch (err) {
      this._fail(err);
      return [];
    }
  }

  save(versions) {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    try {
      const payload = {
        format: VERSIONS_FORMAT,
        version: VERSIONS_VERSION,
        savedAt: Date.now(),
        versions: (Array.isArray(versions) ? versions : []).slice(0, this.limit),
      };
      this.storage.setItem(this.key, stringifyWithAssets(payload, this.storage.assets || null));
      this.lastError = null;
      return payload;
    } catch (err) {
      return this._fail(err);
    }
  }

  clear() {
    if (!this.storage) return false;
    try {
      this.storage.removeItem(this.key);
      this.lastError = null;
      return true;
    } catch (err) {
      this._fail(err);
      return false;
    }
  }
}
