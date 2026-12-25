// Guardado del proyecto de Void2D Studio: assets, grafo, galería pixel, UI,
// datos y mods. Un clic guarda; exportar/importar archivo .probon.
import { stringifyWithAssets, hydrateAssets } from '../core/asset-store.js';
export const PROJECT_KEY = 'probon.project.v1';
export const PROJECT_FORMAT = 'probon-project';
export const PROJECT_VERSION = 1;

export class ProjectStore {
  constructor(options = {}) {
    this.key = options.key || PROJECT_KEY;
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.lastError = null;
  }

  save(project) {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    try {
      const payload = { ...project, format: PROJECT_FORMAT, version: PROJECT_VERSION, savedAt: Date.now() };
      // Con IndexedDB las imágenes y sonidos se guardan aparte como binario;
      // el JSON del proyecto solo lleva referencias cortas.
      this.storage.setItem(this.key, stringifyWithAssets(payload, this.storage.assets || null));
      this.lastError = null;
      return payload;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return null;
    }
  }

  load() {
    if (!this.storage) {
      this.lastError = 'Almacenamiento no disponible.';
      return null;
    }
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data.format !== PROJECT_FORMAT) throw new Error('El archivo no es un proyecto Void2D.');
      if (this.storage.assets) hydrateAssets(data, this.storage.assets);
      this.lastError = null;
      return data;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return null;
    }
  }

  clear() {
    if (!this.storage) return;
    try { this.storage.removeItem(this.key); } catch (err) { /* ignorar */ }
  }

  download(project, filename = 'void2d-project.probon') {
    try {
      const payload = { ...project, format: PROJECT_FORMAT, version: PROJECT_VERSION, savedAt: Date.now() };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      return true;
    } catch (err) {
      this.lastError = String(err && err.message ? err.message : err);
      return false;
    }
  }

  readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || ''));
          if (data.format !== PROJECT_FORMAT) throw new Error('El archivo no es un proyecto Void2D.');
          resolve(data);
        } catch (err) { reject(err); }
      };
      reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      reader.readAsText(file);
    });
  }
}
