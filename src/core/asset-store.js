// Almacén de las imágenes (y demás dataURL) de los proyectos: el JSON del
// proyecto solo guarda una referencia `asset:<id>` y el contenido binario se
// guarda aparte en IndexedDB como Blob. Al cargar se vuelven a incrustar los
// dataURL para que el resto del código siga viendo las mismas cadenas.
export const ASSET_REF_PREFIX = 'asset:';
const MIN_ASSET_LENGTH = 128;

export function isAssetRef(value) {
  return typeof value === 'string' && value.startsWith(ASSET_REF_PREFIX);
}

// Serializa un proyecto cambiando sus dataURL largas por referencias del
// almacén de recursos, sin modificar el objeto original.
export function stringifyWithAssets(value, assets) {
  if (!assets) return JSON.stringify(value);
  return JSON.stringify(value, (key, item) => (
    typeof item === 'string' && item.startsWith('data:') && item.length >= MIN_ASSET_LENGTH
      ? assets.put(item)
      : item
  ));
}

function hashString(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 31) + c) >>> 0;
  }
  return `${h1.toString(36)}${h2.toString(36)}${str.length.toString(36)}`;
}

export function dataUrlToBlob(dataUrl) {
  const match = /^data:([^,]*?),(.*)$/s.exec(String(dataUrl || ''));
  if (!match) return null;
  const meta = match[1] || '';
  const body = match[2] || '';
  const mime = meta.split(';')[0] || 'application/octet-stream';
  try {
    if (/;base64/i.test(meta)) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { blob: new Blob([bytes], { type: mime }), mime };
    }
    return { blob: new Blob([decodeURIComponent(body)], { type: mime }), mime };
  } catch (err) {
    return null;
  }
}

export async function blobToDataUrl(blob) {
  if (typeof blob === 'string') return blob;
  if (!blob) return '';
  try {
    if (typeof blob.arrayBuffer === 'function') {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
      return `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
    }
    if (typeof FileReader !== 'undefined') {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('No se pudo leer el recurso.'));
        reader.readAsDataURL(blob);
      });
    }
  } catch (err) { /* recurso ilegible */ }
  return '';
}

// Crea el almacén de recursos sobre un backend asíncrono (getAll/set/del).
export function createAssetStore(backend) {
  const map = new Map();
  let chain = Promise.resolve();
  let writes = 0;
  let lastError = null;
  const enqueue = (fn) => {
    chain = chain.then(fn).catch((err) => { lastError = err; });
    return chain;
  };
  const api = {
    put(dataUrl) {
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:') || dataUrl.length < MIN_ASSET_LENGTH) return dataUrl;
      const id = ASSET_REF_PREFIX + hashString(dataUrl);
      if (map.get(id) === dataUrl) return id;
      map.set(id, dataUrl);
      writes++;
      enqueue(async () => {
        const converted = dataUrlToBlob(dataUrl);
        if (converted && converted.blob) await backend.set(id, converted.blob);
        else await backend.set(id, dataUrl);
      });
      return id;
    },
    get(ref) {
      if (!isAssetRef(ref)) return ref;
      return map.has(ref) ? map.get(ref) : null;
    },
    // Guarda un recurso con una referencia concreta (al importar copias).
    putRef(ref, dataUrl) {
      if (!isAssetRef(ref) || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
      map.set(ref, dataUrl);
      writes++;
      enqueue(async () => {
        const converted = dataUrlToBlob(dataUrl);
        if (converted && converted.blob) await backend.set(ref, converted.blob);
        else await backend.set(ref, dataUrl);
      });
      return ref;
    },
    has(ref) { return isAssetRef(ref) && map.has(ref); },
    async hydrate() {
      let entries = [];
      try { entries = (await backend.getAll()) || []; } catch (err) { lastError = err; entries = []; }
      for (const entry of entries) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const id = String(entry[0]);
        const value = await blobToDataUrl(entry[1]);
        if (value) map.set(id, value);
      }
      return api;
    },
    flush() { return chain; },
    stats() { return { assets: map.size, writes, lastError }; },
  };
  return api;
}

// Recorre el objeto y cambia cada dataURL larga por una referencia del almacén.
export function externalizeAssets(value, assets, depth = 0, seen = new WeakSet()) {
  if (!assets || value === null || value === undefined) return;
  if (typeof value === 'string') return;
  if (typeof value !== 'object') return;
  if (depth > 12 || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (typeof item === 'string' && item.startsWith('data:') && item.length >= MIN_ASSET_LENGTH) {
        value[i] = assets.put(item);
      } else if (item && typeof item === 'object') {
        externalizeAssets(item, assets, depth + 1, seen);
      }
    }
    return;
  }
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (typeof item === 'string' && item.startsWith('data:') && item.length >= MIN_ASSET_LENGTH) {
      value[key] = assets.put(item);
    } else if (item && typeof item === 'object') {
      externalizeAssets(item, assets, depth + 1, seen);
    }
  }
}

// Vuelve a incrustar los dataURL que quedaron como referencias `asset:<id>`.
export function hydrateAssets(value, assets, depth = 0, seen = new WeakSet()) {
  if (!assets || value === null || value === undefined) return;
  if (typeof value !== 'object') return;
  if (depth > 12 || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (isAssetRef(item)) {
        const resolved = assets.get(item);
        if (resolved) value[i] = resolved;
      } else if (item && typeof item === 'object') {
        hydrateAssets(item, assets, depth + 1, seen);
      }
    }
    return;
  }
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (isAssetRef(item)) {
      const resolved = assets.get(item);
      if (resolved) value[key] = resolved;
    } else if (item && typeof item === 'object') {
      hydrateAssets(item, assets, depth + 1, seen);
    }
  }
}

// Recoge las referencias `asset:` que aparecen en un objeto (para copias).
export function collectAssetRefs(value, out = new Set(), depth = 0, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || depth > 12 || seen.has(value)) return out;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isAssetRef(item)) out.add(item);
      else if (item && typeof item === 'object') collectAssetRefs(item, out, depth + 1, seen);
    }
    return out;
  }
  for (const item of Object.values(value)) {
    if (isAssetRef(item)) out.add(item);
    else if (item && typeof item === 'object') collectAssetRefs(item, out, depth + 1, seen);
  }
  return out;
}
