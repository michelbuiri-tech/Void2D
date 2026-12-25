// Biblioteca de recursos por proyecto de Probon: imágenes, sonidos, fuentes y
// scripts con carpetas, búsqueda, identificadores persistentes y referencias.
export const RESOURCE_TYPES = ['image', 'sound', 'font', 'script'];
export const RESOURCE_TYPE_LABELS = {
  image: 'Imagen',
  sound: 'Sonido',
  font: 'Fuente',
  script: 'Script',
};
export const RESOURCE_LIBRARY_VERSION = 1;
export const RESOURCE_FOLDERS_LIMIT = 64;
export const RESOURCE_ITEMS_LIMIT = 256;

const TYPE_PREFIX = { image: 'img', sound: 'snd', font: 'fnt', script: 'scr' };
const OBJECT_REF_FIELDS = {
  sound: ['sound', 'soundId', 'audio', 'audioId', 'clip'],
  font: ['font', 'fontId'],
  script: ['script', 'scriptId'],
};

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cleanId(value) {
  return cleanText(value, 60).replace(/[^a-zA-Z0-9_-]/g, '');
}

export function cleanResourceName(value, fallback = 'Recurso') {
  return cleanText(value, 60) || fallback;
}

export function cleanFolderName(value, fallback = 'Carpeta') {
  return cleanText(value, 40) || fallback;
}

function normalizeFrameNames(raw) {
  const source = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const item of source) {
    const name = cleanText(item, 120);
    if (!name || out.includes(name)) continue;
    out.push(name);
    if (out.length >= 1024) break;
  }
  return out;
}

export function extractAtlasFrameNames(record) {
  if (!record || typeof record !== 'object') return [];
  const direct = normalizeFrameNames(record.frameNames);
  if (direct.length) return direct;
  const text = typeof record.jsonText === 'string' ? record.jsonText : '';
  if (!text.trim()) return [];
  let json = null;
  try { json = JSON.parse(text); } catch (err) { return []; }
  const frames = json && json.frames;
  const out = [];
  if (Array.isArray(frames)) {
    for (const entry of frames) {
      if (!entry || typeof entry !== 'object') continue;
      const name = cleanText(entry.filename || entry.name, 120);
      if (name && !out.includes(name)) out.push(name);
    }
  } else if (frames && typeof frames === 'object') {
    for (const [key, entry] of Object.entries(frames)) {
      const name = cleanText(entry?.filename || key, 120);
      if (name && !out.includes(name)) out.push(name);
    }
  }
  return out.slice(0, 1024);
}

function atlasSizeFromRecord(record) {
  const w0 = Math.round(finite(record?.width, 0));
  const h0 = Math.round(finite(record?.height, 0));
  if (w0 > 0 && h0 > 0) return { width: w0, height: h0 };
  const text = typeof record?.jsonText === 'string' ? record.jsonText : '';
  if (!text.trim()) return { width: Math.max(0, w0), height: Math.max(0, h0) };
  try {
    const json = JSON.parse(text);
    const meta = json && typeof json.meta === 'object' ? json.meta : null;
    const w = Math.round(finite(meta?.size?.w ?? meta?.size?.width, 0));
    const h = Math.round(finite(meta?.size?.h ?? meta?.size?.height, 0));
    return { width: Math.max(0, w || w0), height: Math.max(0, h || h0) };
  } catch (err) {
    return { width: Math.max(0, w0), height: Math.max(0, h0) };
  }
}

function atlasDisplayName(record) {
  let name = cleanText(record?.name, 120);
  if (name.startsWith('grid:')) name = name.slice(5);
  name = name.replace(/\.(png|jpe?g|webp|json)$/i, '');
  return cleanResourceName(name, 'Imagen');
}

export function defaultResourceLibrary() {
  return { version: RESOURCE_LIBRARY_VERSION, serial: 0, folders: [], items: [] };
}

function normalizeFolderList(raw, nextId) {
  const source = Array.isArray(raw) ? raw.slice(0, RESOURCE_FOLDERS_LIMIT) : [];
  const folders = [];
  const used = new Set();
  for (const entry of source) {
    if (!entry || typeof entry !== 'object') continue;
    let id = cleanId(entry.id);
    if (!id || used.has(id)) id = nextId('folder');
    used.add(id);
    folders.push({
      id,
      name: cleanFolderName(entry.name, 'Carpeta'),
      parentId: typeof entry.parentId === 'string' ? cleanId(entry.parentId) : '',
    });
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (const folder of folders) {
    if (!folder.parentId || folder.parentId === folder.id || !byId.has(folder.parentId)) folder.parentId = '';
  }
  for (const folder of folders) {
    const seen = new Set([folder.id]);
    let parent = folder.parentId;
    while (parent) {
      if (seen.has(parent)) { folder.parentId = ''; break; }
      seen.add(parent);
      parent = byId.get(parent)?.parentId || '';
    }
  }
  return folders;
}

function normalizeItem(raw, id, validFolders) {
  if (!raw || typeof raw !== 'object') return null;
  const type = RESOURCE_TYPES.includes(raw.type) ? raw.type : '';
  if (!type) return null;
  const item = {
    id,
    type,
    name: cleanResourceName(raw.name, RESOURCE_TYPE_LABELS[type]),
    folderId: validFolders.has(raw.folderId) ? raw.folderId : '',
    createdAt: Math.max(0, Math.round(finite(raw.createdAt, 0))),
    updatedAt: Math.max(0, Math.round(finite(raw.updatedAt, 0))),
  };
  if (type === 'image') {
    const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl : (typeof raw.imageDataURL === 'string' ? raw.imageDataURL : '');
    const jsonText = typeof raw.jsonText === 'string' ? raw.jsonText : '';
    const size = atlasSizeFromRecord(raw);
    item.kind = cleanText(raw.kind, 20) || (jsonText ? 'aseprite' : 'image');
    item.dataUrl = dataUrl;
    item.jsonText = jsonText;
    item.jsonName = cleanText(raw.jsonName, 120);
    item.atlasName = cleanText(raw.atlasName || raw.name, 120);
    item.width = size.width;
    item.height = size.height;
    item.frameNames = normalizeFrameNames(raw.frameNames);
    if (!item.frameNames.length && item.jsonText) item.frameNames = extractAtlasFrameNames({ jsonText: item.jsonText });
  } else if (type === 'sound') {
    item.dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl : '';
    item.mime = cleanText(raw.mime, 80);
    item.fileName = cleanText(raw.fileName, 120);
    item.duration = Math.max(0, Math.round(finite(raw.duration, 0) * 1000) / 1000);
    item.size = Math.max(0, Math.round(finite(raw.size, 0)));
  } else if (type === 'font') {
    item.fontId = cleanId(raw.fontId || '');
    item.glyphs = Math.max(0, Math.round(finite(raw.glyphs, 0)));
    item.atlasWidth = Math.max(0, Math.round(finite(raw.atlasWidth, 0)));
    item.atlasHeight = Math.max(0, Math.round(finite(raw.atlasHeight, 0)));
    if (raw.fontData && typeof raw.fontData === 'object') {
      try { item.fontData = JSON.parse(JSON.stringify(raw.fontData)); } catch (err) { item.fontData = null; }
    }
  } else if (type === 'script') {
    item.scriptId = cleanId(raw.scriptId || '');
    item.code = typeof raw.code === 'string' ? raw.code : '';
    item.fileName = cleanText(raw.fileName, 120);
  }
  return item;
}

export function normalizeResourceLibrary(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  let serial = Math.max(0, Math.trunc(finite(source.serial, 0)));
  const nextId = (prefix) => {
    serial++;
    return `${prefix}_${serial}`;
  };
  const folders = normalizeFolderList(source.folders, nextId);
  const validFolders = new Set(folders.map((f) => f.id));
  const items = [];
  const used = new Set();
  const rawItems = Array.isArray(source.items) ? source.items.slice(0, RESOURCE_ITEMS_LIMIT) : [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const type = RESOURCE_TYPES.includes(entry.type) ? entry.type : '';
    if (!type) continue;
    let id = cleanId(entry.id);
    if (!id || used.has(id)) id = nextId(TYPE_PREFIX[type]);
    used.add(id);
    const item = normalizeItem({ ...entry, type }, id, validFolders);
    if (item) items.push(item);
  }
  for (const id of [...folders.map((f) => f.id), ...items.map((i) => i.id)]) {
    const m = /_(\d+)$/.exec(id);
    if (m) serial = Math.max(serial, Math.trunc(Number(m[1])) || 0);
  }
  return { version: RESOURCE_LIBRARY_VERSION, serial, folders, items };
}

export class ResourceLibrary {
  constructor(raw = null) {
    this.state = normalizeResourceLibrary(raw);
  }

  toJSON() {
    return JSON.parse(JSON.stringify(this.state));
  }

  get folders() { return this.state.folders; }

  get items() { return this.state.items; }

  getFolder(id) {
    return this.state.folders.find((f) => f.id === id) || null;
  }

  getItem(id) {
    return this.state.items.find((i) => i.id === id) || null;
  }

  _nextId(prefix) {
    this.state.serial = Math.max(0, Math.trunc(Number(this.state.serial) || 0)) + 1;
    let id = `${prefix}_${this.state.serial}`;
    while (this.getFolder(id) || this.getItem(id)) {
      this.state.serial++;
      id = `${prefix}_${this.state.serial}`;
    }
    return id;
  }

  addFolder(name, parentId = '') {
    if (this.state.folders.length >= RESOURCE_FOLDERS_LIMIT) return null;
    const parent = this.getFolder(parentId);
    const folder = {
      id: this._nextId('folder'),
      name: cleanFolderName(name, 'Carpeta'),
      parentId: parent ? parent.id : '',
    };
    this.state.folders.push(folder);
    return folder;
  }

  renameFolder(id, name) {
    const folder = this.getFolder(id);
    if (!folder) return false;
    folder.name = cleanFolderName(name, folder.name);
    return true;
  }

  moveFolder(id, parentId = '') {
    const folder = this.getFolder(id);
    if (!folder) return false;
    const target = parentId ? this.getFolder(parentId) : null;
    if (parentId && !target) return false;
    if (target) {
      if (target.id === folder.id) return false;
      let cur = target;
      const seen = new Set([folder.id]);
      while (cur) {
        if (seen.has(cur.id)) return false;
        seen.add(cur.id);
        cur = cur.parentId ? this.getFolder(cur.parentId) : null;
      }
    }
    folder.parentId = target ? target.id : '';
    return true;
  }

  deleteFolder(id) {
    const folder = this.getFolder(id);
    if (!folder) return false;
    const parentId = folder.parentId && this.getFolder(folder.parentId) ? folder.parentId : '';
    for (const child of this.state.folders) {
      if (child.parentId === id) child.parentId = parentId;
    }
    for (const item of this.state.items) {
      if (item.folderId === id) item.folderId = parentId;
    }
    this.state.folders = this.state.folders.filter((f) => f.id !== id);
    return true;
  }

  folderDepth(id) {
    let depth = 0;
    let cur = this.getFolder(id);
    const seen = new Set();
    while (cur && cur.parentId && !seen.has(cur.id)) {
      seen.add(cur.id);
      depth++;
      cur = this.getFolder(cur.parentId);
    }
    return depth;
  }

  addItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const type = RESOURCE_TYPES.includes(raw.type) ? raw.type : '';
    if (!type) return null;
    if (this.state.items.length >= RESOURCE_ITEMS_LIMIT) return null;
    const validFolders = new Set(this.state.folders.map((f) => f.id));
    const now = Date.now();
    const id = this._nextId(TYPE_PREFIX[type]);
    const draft = {
      ...raw,
      id,
      type,
      name: cleanResourceName(raw.name, RESOURCE_TYPE_LABELS[type]),
      folderId: validFolders.has(raw.folderId) ? raw.folderId : '',
      createdAt: Math.max(0, Math.round(finite(raw.createdAt, now))),
      updatedAt: now,
    };
    const item = normalizeItem(draft, id, validFolders);
    if (!item) return null;
    this.state.items.push(item);
    return item;
  }

  updateItem(id, patch = {}) {
    const item = this.getItem(id);
    if (!item || !patch || typeof patch !== 'object') return null;
    const validFolders = new Set(this.state.folders.map((f) => f.id));
    const merged = { ...item, ...patch, id: item.id, type: item.type };
    if (patch.folderId !== undefined) merged.folderId = validFolders.has(patch.folderId) ? patch.folderId : '';
    if (patch.name !== undefined) merged.name = cleanResourceName(patch.name, item.name);
    merged.createdAt = item.createdAt;
    merged.updatedAt = Date.now();
    const updated = normalizeItem(merged, item.id, validFolders);
    if (!updated) return null;
    updated.createdAt = item.createdAt;
    updated.updatedAt = Date.now();
    const idx = this.state.items.indexOf(item);
    this.state.items[idx] = updated;
    return updated;
  }

  renameItem(id, name) {
    return this.updateItem(id, { name });
  }

  moveItem(id, folderId = '') {
    return this.updateItem(id, { folderId });
  }

  removeItem(id) {
    const idx = this.state.items.findIndex((i) => i.id === id);
    if (idx < 0) return false;
    this.state.items.splice(idx, 1);
    return true;
  }

  listItems(options = {}) {
    const search = cleanText(options.search, 120).toLowerCase();
    const type = options.type && options.type !== 'all' ? String(options.type) : '';
    const folderFilter = options.folderId === undefined || options.folderId === null ? 'all' : String(options.folderId);
    return this.state.items.filter((item) => {
      if (type && item.type !== type) return false;
      if (folderFilter !== 'all' && item.folderId !== folderFilter) return false;
      if (!search) return true;
      const hay = [
        item.name, item.id, item.type, RESOURCE_TYPE_LABELS[item.type] || '',
        item.fileName || '', item.atlasName || '', item.fontId || '', item.scriptId || '',
        ...(item.frameNames || []),
      ].join(' ').toLowerCase();
      return hay.includes(search);
    });
  }

  findImageByFrame(frameName) {
    const frame = cleanText(frameName, 120);
    if (!frame) return null;
    return this.state.items.find((i) => i.type === 'image' && i.frameNames.includes(frame)) || null;
  }

  findFontByFontId(fontId) {
    const id = cleanId(fontId);
    if (!id) return null;
    return this.state.items.find((i) => i.type === 'font' && i.fontId === id) || null;
  }

  findScriptByScriptId(scriptId) {
    const id = cleanId(scriptId);
    if (!id) return null;
    return this.state.items.find((i) => i.type === 'script' && i.scriptId === id) || null;
  }

  upsertImageFromAtlas(record) {
    if (!record || typeof record !== 'object') return null;
    if (typeof record.imageDataURL !== 'string' || typeof record.jsonText !== 'string') return null;
    const frames = extractAtlasFrameNames(record);
    const size = atlasSizeFromRecord(record);
    let item = null;
    if (record.resourceId) {
      const found = this.getItem(record.resourceId);
      if (found && found.type === 'image') item = found;
    }
    if (!item) {
      item = this.state.items.find((i) => i.type === 'image' && (
        (i.atlasName && i.atlasName === record.name) ||
        (i.dataUrl === record.imageDataURL && i.jsonText === record.jsonText) ||
        (frames.length > 0 && i.frameNames.length === frames.length && frames.every((f) => i.frameNames.includes(f)))
      )) || null;
    }
    if (item) {
      const next = {
        atlasName: cleanText(record.name, 120) || item.atlasName,
        kind: cleanText(record.kind, 20) || item.kind || 'aseprite',
        dataUrl: record.imageDataURL,
        jsonText: record.jsonText,
        jsonName: cleanText(record.jsonName, 120),
        width: size.width,
        height: size.height,
        frameNames: frames,
      };
      let changed = false;
      for (const [key, value] of Object.entries(next)) {
        if (key === 'frameNames') {
          if (!Array.isArray(item.frameNames) || item.frameNames.length !== value.length || item.frameNames.some((f, i) => f !== value[i])) {
            item.frameNames = value.slice();
            changed = true;
          }
        } else if (item[key] !== value) {
          item[key] = value;
          changed = true;
        }
      }
      if (changed) item.updatedAt = Date.now();
      record.resourceId = item.id;
      return item;
    }
    const created = this.addItem({
      type: 'image',
      name: atlasDisplayName(record),
      folderId: '',
      kind: cleanText(record.kind, 20) || 'aseprite',
      dataUrl: record.imageDataURL,
      jsonText: record.jsonText,
      jsonName: cleanText(record.jsonName, 120),
      atlasName: cleanText(record.name, 120),
      width: size.width,
      height: size.height,
      frameNames: frames,
    });
    if (created) record.resourceId = created.id;
    return created;
  }

  toAtlasImports() {
    return this.state.items
      .filter((i) => i.type === 'image' && i.dataUrl && i.jsonText)
      .map((i) => ({
        resourceId: i.id,
        name: i.atlasName || i.name,
        kind: i.kind === 'image' ? 'aseprite' : (i.kind || 'aseprite'),
        jsonName: i.jsonName || '',
        jsonText: i.jsonText,
        imageDataURL: i.dataUrl,
        frameNames: i.frameNames.slice(),
        width: i.width || undefined,
        height: i.height || undefined,
      }));
  }

  upsertFont(def) {
    if (!def || typeof def !== 'object') return null;
    const fontId = cleanId(def.id || def.fontId || '');
    if (!fontId) return null;
    const glyphs = def.glyphs && typeof def.glyphs === 'object' ? Object.keys(def.glyphs).length : Math.max(0, Math.trunc(finite(def.glyphs, 0)));
    const atlasWidth = Math.max(0, Math.round(finite(def.atlasWidth, 0)));
    const atlasHeight = Math.max(0, Math.round(finite(def.atlasHeight, 0)));
    let fontData = null;
    try { fontData = JSON.parse(JSON.stringify(def)); } catch (err) { fontData = null; }
    let item = this.findFontByFontId(fontId);
    if (item) {
      let changed = false;
      const sameData = (() => {
        if (!item.fontData && !fontData) return true;
        if (!item.fontData || !fontData) return false;
        try { return JSON.stringify(item.fontData) === JSON.stringify(fontData); } catch (err) { return false; }
      })();
      if (!sameData) { item.fontData = fontData; changed = true; }
      if (item.glyphs !== glyphs) { item.glyphs = glyphs; changed = true; }
      if (item.atlasWidth !== atlasWidth) { item.atlasWidth = atlasWidth; changed = true; }
      if (item.atlasHeight !== atlasHeight) { item.atlasHeight = atlasHeight; changed = true; }
      if (changed) item.updatedAt = Date.now();
      return item;
    }
    return this.addItem({
      type: 'font',
      name: cleanResourceName(def.name || fontId, fontId),
      folderId: '',
      fontId,
      glyphs,
      atlasWidth,
      atlasHeight,
      fontData,
    });
  }

  syncScript(scriptId, code, fallbackName = '') {
    const id = cleanId(scriptId);
    if (!id) return null;
    const text = typeof code === 'string' ? code : '';
    let item = this.findScriptByScriptId(id);
    if (!item) {
      if (!text) return null;
      return this.addItem({
        type: 'script',
        name: cleanResourceName(fallbackName || id, 'Script'),
        folderId: '',
        scriptId: id,
        code: text,
        fileName: '',
      });
    }
    if (item.code !== text) {
      item.code = text;
      item.updatedAt = Date.now();
    }
    return item;
  }
}

function objectMatchesResource(item, obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (item.type === 'image') {
    if (Array.isArray(item.frameNames) && item.frameNames.length && item.frameNames.includes(obj.frame)) {
      return { field: 'frame', frame: obj.frame };
    }
    for (const field of ['image', 'imageResourceId', 'imageId']) {
      if (typeof obj[field] === 'string' && (obj[field] === item.id || obj[field] === item.name)) return { field };
    }
    return null;
  }
  const fields = OBJECT_REF_FIELDS[item.type] || [];
  const candidates = new Set([item.id, item.name]);
  if (item.type === 'font' && item.fontId) candidates.add(item.fontId);
  if (item.type === 'script' && item.scriptId) candidates.add(item.scriptId);
  for (const field of fields) {
    if (typeof obj[field] === 'string' && candidates.has(obj[field])) return { field };
  }
  return null;
}

function walkJson(value, visit) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const entry of value) walkJson(entry, visit);
    return;
  }
  visit(value);
  for (const child of Object.values(value)) walkJson(child, visit);
}

export function collectResourceUsages(library, id, context = {}) {
  const item = typeof id === 'string' ? library?.getItem?.(id) : id;
  if (!item) return [];
  const out = [];
  const scene = context.scene;
  if (scene && typeof scene === 'object') {
    for (const sc of Array.isArray(scene.scenes) ? scene.scenes : []) {
      for (const obj of Array.isArray(sc.objects) ? sc.objects : []) {
        const hit = objectMatchesResource(item, obj);
        if (!hit) continue;
        out.push({
          kind: 'scene',
          sceneId: sc.id || '',
          sceneName: sc.name || '',
          objectId: obj.id || '',
          objectName: obj.name || obj.id || '',
          ...hit,
          label: `Escena «${sc.name || sc.id}» · objeto «${obj.name || obj.id}»${hit.frame ? ` (${hit.frame})` : ''}`,
        });
      }
      for (const layer of Array.isArray(sc.backgroundLayers) ? sc.backgroundLayers : []) {
        const hit = objectMatchesResource(item, { frame: layer?.image, imageResourceId: layer?.imageResourceId });
        if (!hit) continue;
        out.push({
          kind: 'scene-layer',
          sceneId: sc.id || '',
          sceneName: sc.name || '',
          objectId: layer.id || '',
          objectName: layer.id || layer.image || '',
          ...hit,
          label: `Escena «${sc.name || sc.id}» · capa de fondo «${layer.id || layer.image || ''}»${hit.frame ? ` (${hit.frame})` : ''}`,
        });
      }
    }
    for (const prefab of Array.isArray(scene.prefabs) ? scene.prefabs : []) {
      for (const obj of Array.isArray(prefab.objects) ? prefab.objects : []) {
        const hit = objectMatchesResource(item, obj);
        if (!hit) continue;
        out.push({
          kind: 'prefab',
          prefabId: prefab.id || '',
          prefabName: prefab.name || '',
          objectId: obj.id || '',
          objectName: obj.name || obj.id || '',
          ...hit,
          label: `Prefab «${prefab.name || prefab.id}» · parte «${obj.name || obj.id}»${hit.frame ? ` (${hit.frame})` : ''}`,
        });
      }
    }
  }
  if (item.type === 'font') {
    const layoutText = typeof context.uiLayoutText === 'string' ? context.uiLayoutText : '';
    if (layoutText.trim() && item.fontId) {
      try {
        const layout = JSON.parse(layoutText);
        let count = 0;
        walkJson(layout, (node) => {
          if (node && typeof node === 'object' && typeof node.font === 'string' && node.font === item.fontId) count++;
        });
        if (count > 0) out.push({ kind: 'ui', field: 'font', count, label: `Interfaz · ${count} nodo${count === 1 ? '' : 's'} de texto` });
      } catch (err) { /* layout no JSON: sin referencias de UI */ }
    }
    if (item.fontId && context.uiDefaultFont && context.uiDefaultFont === item.fontId) {
      out.push({ kind: 'ui-default', field: 'default', label: 'Fuente activa de la interfaz' });
    }
  }
  if (item.type === 'script') {
    if (item.scriptId === 'engine') out.push({ kind: 'engine', field: 'engineCode', label: 'Código del motor (VoidScript)' });
    if (item.scriptId === 'custom') out.push({ kind: 'mod', field: 'customMod', label: 'Mod personalizado del proyecto' });
  }
  return out;
}

export function remapImageFrame(oldItem, newItem, frame) {
  if (!oldItem || oldItem.type !== 'image' || !newItem || newItem.type !== 'image') return frame;
  if (newItem.frameNames.includes(frame)) return frame;
  if (!newItem.frameNames.length) return frame;
  const index = oldItem.frameNames.indexOf(frame);
  const pick = index >= 0 ? Math.min(index, newItem.frameNames.length - 1) : 0;
  return newItem.frameNames[pick];
}

export function replaceSceneResourceReferences(scene, oldItem, newItem) {
  if (!scene || typeof scene !== 'object' || !oldItem) return 0;
  let changed = 0;
  const lists = [];
  for (const sc of Array.isArray(scene.scenes) ? scene.scenes : []) if (Array.isArray(sc.objects)) lists.push(sc.objects);
  for (const prefab of Array.isArray(scene.prefabs) ? scene.prefabs : []) if (Array.isArray(prefab.objects)) lists.push(prefab.objects);
  const candidates = new Set([oldItem.id, oldItem.name]);
  if (oldItem.type === 'font' && oldItem.fontId) candidates.add(oldItem.fontId);
  if (oldItem.type === 'script' && oldItem.scriptId) candidates.add(oldItem.scriptId);
  const replacement = newItem
    ? (newItem.type === 'font' ? (newItem.fontId || newItem.id)
      : newItem.type === 'script' ? (newItem.scriptId || newItem.id) : newItem.id)
    : '';
  if (oldItem.type === 'image') {
    for (const sc of Array.isArray(scene.scenes) ? scene.scenes : []) {
      for (const layer of Array.isArray(sc.backgroundLayers) ? sc.backgroundLayers : []) {
        if (!layer || typeof layer !== 'object') continue;
        if (Array.isArray(oldItem.frameNames) && oldItem.frameNames.includes(layer.image)) {
          const nextFrame = newItem && newItem.type === 'image' ? remapImageFrame(oldItem, newItem, layer.image) : layer.image;
          if (newItem && nextFrame && nextFrame !== layer.image) { layer.image = nextFrame; changed++; }
        }
        if (typeof layer.imageResourceId === 'string' && candidates.has(layer.imageResourceId)) {
          if (newItem && newItem.type === 'image') layer.imageResourceId = newItem.id;
          else delete layer.imageResourceId;
          changed++;
        }
      }
    }
  }
  for (const objects of lists) {
    for (const obj of objects) {
      if (!obj || typeof obj !== 'object') continue;
      if (oldItem.type === 'image') {
        if (Array.isArray(oldItem.frameNames) && oldItem.frameNames.includes(obj.frame)) {
          const nextFrame = newItem && newItem.type === 'image' ? remapImageFrame(oldItem, newItem, obj.frame) : obj.frame;
          if (newItem && nextFrame && nextFrame !== obj.frame) { obj.frame = nextFrame; changed++; }
        }
        for (const field of ['image', 'imageResourceId', 'imageId']) {
          if (typeof obj[field] === 'string' && candidates.has(obj[field])) {
            if (newItem && newItem.type === 'image') obj[field] = newItem.id;
            else delete obj[field];
            changed++;
          }
        }
        continue;
      }
      const fields = OBJECT_REF_FIELDS[oldItem.type] || [];
      for (const field of fields) {
        if (typeof obj[field] === 'string' && candidates.has(obj[field])) {
          if (newItem && newItem.type === oldItem.type) obj[field] = replacement;
          else delete obj[field];
          changed++;
        }
      }
    }
  }
  return changed;
}

export function replaceFontInUiLayout(layoutText, oldFontId, newFontId) {
  if (typeof layoutText !== 'string' || !layoutText.trim() || !oldFontId) return layoutText;
  let layout = null;
  try { layout = JSON.parse(layoutText); } catch (err) { return layoutText; }
  let changed = 0;
  walkJson(layout, (node) => {
    if (node && typeof node === 'object' && typeof node.font === 'string' && node.font === oldFontId) {
      node.font = newFontId || 'default';
      changed++;
    }
  });
  if (!changed) return layoutText;
  try { return JSON.stringify(layout, null, 2); } catch (err) { return layoutText; }
}

export function renameObjectResourceRefs(scene, item, oldName, newName) {
  if (!scene || typeof scene !== 'object' || !item || item.type === 'image') return 0;
  if (oldName === newName) return 0;
  const fields = OBJECT_REF_FIELDS[item.type] || [];
  let changed = 0;
  const walk = (objects) => {
    for (const obj of Array.isArray(objects) ? objects : []) {
      if (!obj || typeof obj !== 'object') continue;
      for (const field of fields) {
        if (obj[field] === oldName) { obj[field] = newName; changed++; }
      }
    }
  };
  for (const sc of Array.isArray(scene.scenes) ? scene.scenes : []) walk(sc.objects);
  for (const prefab of Array.isArray(scene.prefabs) ? scene.prefabs : []) walk(prefab.objects);
  return changed;
}
