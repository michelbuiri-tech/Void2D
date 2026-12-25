// Almacén síncrono respaldado por IndexedDB para los proyectos de Void2D.
// El código existente usa la interfaz de localStorage (getItem/setItem/
// removeItem); aquí todo se lee de memoria y cada escritura se vuelca a
// IndexedDB en segundo plano, que tiene mucha más cuota que localStorage.
// Los dataURL de imágenes y sonidos se guardan aparte como Blob en el almacén
// `assets` (ver src/core/asset-store.js).
import { createAssetStore } from './asset-store.js';
export const IDB_DB_NAME = 'void2d-store';
export const IDB_STORE_NAME = 'kv';
export const IDB_ASSET_STORE = 'assets';
export const IDB_DB_VERSION = 2;
const MIGRATE_PREFIX = 'probon.';

// Envoltorio síncrono sobre un almacén asíncrono con getAll/set/del.
export function createMirroredStorage(backend, options = {}) {
  const map = new Map();
  const prefix = options.prefix || MIGRATE_PREFIX;
  const legacy = options.legacy || null;
  let chain = Promise.resolve();
  let writes = 0;
  let lastError = null;
  for (const entry of Array.isArray(options.entries) ? options.entries : []) {
    if (Array.isArray(entry) && entry.length >= 2) map.set(String(entry[0]), String(entry[1]));
  }

  const enqueue = (fn) => {
    chain = chain.then(fn).catch((err) => { lastError = err; });
    return chain;
  };

  const api = {
    getItem(key) {
      const k = String(key);
      return map.has(k) ? map.get(k) : null;
    },
    setItem(key, value) {
      const k = String(key);
      const v = String(value);
      map.set(k, v);
      writes++;
      enqueue(() => backend.set(k, v));
    },
    removeItem(key) {
      const k = String(key);
      if (map.delete(k)) writes++;
      enqueue(() => backend.del(k));
    },
    clear() {
      for (const k of [...map.keys()]) api.removeItem(k);
    },
    key(index) {
      const keys = [...map.keys()];
      return index >= 0 && index < keys.length ? keys[index] : null;
    },
    get length() { return map.size; },
    // Carga lo guardado en IndexedDB y migra lo que hubiera en localStorage.
    async hydrate() {
      let entries = [];
      try { entries = (await backend.getAll()) || []; } catch (err) { lastError = err; entries = []; }
      for (const entry of entries) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        map.set(String(entry[0]), String(entry[1]));
      }
      if (legacy) {
        try {
          const keys = [];
          for (let i = 0; i < legacy.length; i++) {
            const k = legacy.key(i);
            if (k && k.startsWith(prefix) && !map.has(k)) keys.push(k);
          }
          for (const k of keys) {
            const v = legacy.getItem(k);
            if (v === null) continue;
            map.set(k, v);
            enqueue(() => backend.set(k, v).then(() => {
              try { if (legacy.getItem(k) === v) legacy.removeItem(k); } catch (err) { /* sin espacio o bloqueado */ }
            }));
          }
        } catch (err) { lastError = err; }
      }
      return api;
    },
    flush() { return chain; },
    stats() { return { keys: map.size, writes, lastError }; },
  };
  return api;
}

function openIdbBackend(dbName = IDB_DB_NAME, storeName = IDB_STORE_NAME) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    let request;
    try { request = indexedDB.open(dbName, IDB_DB_VERSION); } catch (err) { reject(err); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) db.createObjectStore(IDB_STORE_NAME);
      if (!db.objectStoreNames.contains(IDB_ASSET_STORE)) db.createObjectStore(IDB_ASSET_STORE);
    };
    request.onerror = () => reject(request.error || new Error('No se pudo abrir IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB bloqueado'));
    request.onsuccess = () => {
      const db = request.result;
      const ensureStore = (name) => (db.objectStoreNames.contains(name) ? name : storeName);
      const tx = (name, mode) => db.transaction(ensureStore(name), mode).objectStore(ensureStore(name));
      const wrap = (req) => new Promise((res, rej) => {
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error || new Error('Error de IndexedDB'));
      });
      resolve({
        getAll: (name = storeName) => new Promise((res, rej) => {
          let store;
          try { store = tx(name, 'readonly'); } catch (err) { rej(err); return; }
          let keys = null, vals = null, failed = null;
          const finish = () => {
            if (failed) { rej(failed); return; }
            if (!keys || !vals) return;
            res(keys.map((k, i) => [String(k), vals[i]]));
          };
          const keysReq = store.getAllKeys();
          const valsReq = store.getAll();
          keysReq.onsuccess = () => { keys = keysReq.result || []; finish(); };
          valsReq.onsuccess = () => { vals = valsReq.result || []; finish(); };
          keysReq.onerror = () => { failed = keysReq.error; finish(); };
          valsReq.onerror = () => { failed = valsReq.error; finish(); };
        }),
        set: (key, value, name = storeName) => {
          try { return wrap(tx(name, 'readwrite').put(value, key)); }
          catch (err) { return Promise.reject(err); }
        },
        del: (key, name = storeName) => {
          try { return wrap(tx(name, 'readwrite').delete(key)); }
          catch (err) { return Promise.reject(err); }
        },
      });
    };
  });
}

// Devuelve un almacenamiento listo para ProjectLibrary/ProjectStore/VersionStore,
// con su almacén de recursos binarios en `storage.assets`, o null si IndexedDB
// no está disponible (se sigue usando localStorage).
export async function openIdbStorage(options = {}) {
  if (typeof indexedDB === 'undefined') return null;
  if (options.dbName === undefined && options.storeName === undefined && options.backend) {
    // Inyección para pruebas.
    const storage = createMirroredStorage(options.backend, {
      prefix: options.prefix, legacy: options.legacy !== undefined ? options.legacy : null,
    });
    if (options.assetBackend) {
      const assets = createAssetStore(options.assetBackend);
      await assets.hydrate();
      storage.assets = assets;
    }
    await storage.hydrate();
    return storage;
  }
  try {
    const raw = await openIdbBackend(options.dbName || IDB_DB_NAME, options.storeName || IDB_STORE_NAME);
    const kvBackend = {
      getAll: () => raw.getAll(IDB_STORE_NAME),
      set: (key, value) => raw.set(key, value, IDB_STORE_NAME),
      del: (key) => raw.del(key, IDB_STORE_NAME),
    };
    const assetBackend = {
      getAll: () => raw.getAll(IDB_ASSET_STORE),
      set: (key, value) => raw.set(key, value, IDB_ASSET_STORE),
      del: (key) => raw.del(key, IDB_ASSET_STORE),
    };
    const legacy = options.legacy !== undefined
      ? options.legacy
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    const assets = createAssetStore(assetBackend);
    await assets.hydrate();
    const storage = createMirroredStorage(kvBackend, { prefix: options.prefix || MIGRATE_PREFIX, legacy });
    storage.assets = assets;
    await storage.hydrate();
    return storage;
  } catch (err) {
    return null;
  }
}
