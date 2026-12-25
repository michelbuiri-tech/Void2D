// Almacén síncrono respaldado por IndexedDB para los proyectos de Void2D.
// El código existente usa la interfaz de localStorage (getItem/setItem/
// removeItem); aquí todo se lee de memoria y cada escritura se vuelca a
// IndexedDB en segundo plano, que tiene mucha más cuota que localStorage.
export const IDB_DB_NAME = 'void2d-store';
export const IDB_STORE_NAME = 'kv';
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
    try { request = indexedDB.open(dbName, 1); } catch (err) { reject(err); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    };
    request.onerror = () => reject(request.error || new Error('No se pudo abrir IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB bloqueado'));
    request.onsuccess = () => {
      const db = request.result;
      const tx = (mode) => db.transaction(storeName, mode).objectStore(storeName);
      const wrap = (req) => new Promise((res, rej) => {
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error || new Error('Error de IndexedDB'));
      });
      resolve({
        getAll: () => new Promise((res, rej) => {
          let store;
          try { store = tx('readonly'); } catch (err) { rej(err); return; }
          let keys = null, vals = null, failed = null;
          const finish = () => {
            if (failed) { rej(failed); return; }
            if (!keys || !vals) return;
            res(keys.map((k, i) => [String(k), String(vals[i])]));
          };
          const keysReq = store.getAllKeys();
          const valsReq = store.getAll();
          keysReq.onsuccess = () => { keys = keysReq.result || []; finish(); };
          valsReq.onsuccess = () => { vals = valsReq.result || []; finish(); };
          keysReq.onerror = () => { failed = keysReq.error; finish(); };
          valsReq.onerror = () => { failed = valsReq.error; finish(); };
        }),
        set: (key, value) => wrap(tx('readwrite').put(value, key)),
        del: (key) => wrap(tx('readwrite').delete(key)),
      });
    };
  });
}

// Devuelve un almacenamiento listo para ProjectLibrary/ProjectStore/VersionStore,
// o null si IndexedDB no está disponible (se sigue usando localStorage).
export async function openIdbStorage(options = {}) {
  if (typeof indexedDB === 'undefined') return null;
  if (options.dbName === undefined && options.storeName === undefined && options.backend) {
    // Inyección para pruebas.
    const storage = createMirroredStorage(options.backend, {
      prefix: options.prefix, legacy: options.legacy !== undefined ? options.legacy : null,
    });
    await storage.hydrate();
    return storage;
  }
  try {
    const backend = await openIdbBackend(options.dbName || IDB_DB_NAME, options.storeName || IDB_STORE_NAME);
    const legacy = options.legacy !== undefined
      ? options.legacy
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    const storage = createMirroredStorage(backend, { prefix: options.prefix || MIGRATE_PREFIX, legacy });
    await storage.hydrate();
    return storage;
  } catch (err) {
    return null;
  }
}
