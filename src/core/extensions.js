// Extensiones locales de Void2D: manifiestos versionados con compatibilidad
// declarada, registro local en el dispositivo, activación por proyecto y
// puntos de extensión para componentes ECS, inspector y nodos visuales.
// Los datos de una extensión desactivada se conservan y sus referencias
// pendientes se señalan sin impedir abrir el proyecto.
import { setExtensionRuleNodes } from './visual-rules.js';

export const EXTENSION_FORMAT = 'probon-extension';
export const EXTENSION_MANIFEST_VERSION = 1;
export const EXTENSION_API_VERSION = 1;
export const EXTENSION_PROJECT_VERSION = 1;
export const EXTENSIONS_STORAGE_FORMAT = 'probon-extensions';
export const EXTENSIONS_STORAGE_VERSION = 1;
export const EXTENSION_STORAGE_KEY = 'probon.extensions.v1';
export const EXTENSION_COMPONENT_TYPES = Object.freeze(['i32', 'u32', 'i16', 'u16', 'i8', 'u8', 'f32']);

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cleanIdentifier(value, max = 40) {
  return cleanText(value, max).replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^[^a-zA-Z_]+/, '').slice(0, max);
}

function round3(value, fallback = 0) {
  const n = Number(value);
  return Math.round((Number.isFinite(n) ? n : fallback) * 1000) / 1000;
}

function cleanNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// ---------- Versiones y compatibilidad ----------

export function parseExtensionVersion(value) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!parts.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  return parts;
}

function compareTuples(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  }
  return 0;
}

export function compareExtensionVersions(a, b) {
  const pa = parseExtensionVersion(a);
  const pb = parseExtensionVersion(b);
  if (!pa || !pb) return null;
  return compareTuples(pa, pb);
}

function parseRangeTokens(range) {
  const text = String(range ?? '').trim();
  if (!text) return null;
  const tokens = [];
  for (const token of text.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(>=|<=|>|<|=|\^|~)?v?(\d+)\.(\d+)\.(\d+)$/.exec(token);
    if (!m) return null;
    const target = [Number(m[2]), Number(m[3]), Number(m[4])];
    if (!target.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
    tokens.push({ op: m[1] || '=', target });
  }
  return tokens.length ? tokens : null;
}

export function extensionVersionSatisfies(version, range) {
  const current = parseExtensionVersion(version);
  const tokens = parseRangeTokens(range);
  if (!current || !tokens) return false;
  for (const token of tokens) {
    const cmp = compareTuples(current, token.target);
    let ok = false;
    if (token.op === '>=') ok = cmp >= 0;
    else if (token.op === '<=') ok = cmp <= 0;
    else if (token.op === '>') ok = cmp > 0;
    else if (token.op === '<') ok = cmp < 0;
    else if (token.op === '=') ok = cmp === 0;
    else if (token.op === '^') {
      let upper;
      if (token.target[0] > 0) upper = [token.target[0] + 1, 0, 0];
      else if (token.target[1] > 0) upper = [0, token.target[1] + 1, 0];
      else upper = [0, 0, token.target[2] + 1];
      ok = cmp >= 0 && compareTuples(current, upper) < 0;
    } else if (token.op === '~') {
      ok = cmp >= 0 && compareTuples(current, [token.target[0], token.target[1] + 1, 0]) < 0;
    }
    if (!ok) return false;
  }
  return true;
}

export function checkExtensionCompatibility(manifest, options = {}) {
  const appVersion = String(options.appVersion || '0.1.0');
  const apiVersion = Number.isFinite(Number(options.apiVersion)) ? Number(options.apiVersion) : EXTENSION_API_VERSION;
  const reasons = [];
  if (!manifest || typeof manifest !== 'object' || manifest.format !== EXTENSION_FORMAT) {
    reasons.push('El manifiesto no tiene el formato de extensión de Void2D.');
    return { compatible: false, reasons };
  }
  const api = Number(manifest.apiVersion);
  if (!Number.isInteger(api) || api < 1 || api > apiVersion) {
    reasons.push(`API ${manifest.apiVersion ?? '?'} no compatible con la API ${apiVersion}.`);
  }
  const range = manifest.compatibility?.probon;
  if (!range) reasons.push('La extensión no declara compatibilidad con Void2D.');
  else if (!parseExtensionVersion(appVersion)) reasons.push(`Versión de app no válida: ${appVersion}.`);
  else if (!extensionVersionSatisfies(appVersion, range)) reasons.push(`Requiere Void2D ${range} y la app es ${appVersion}.`);
  return { compatible: reasons.length === 0, reasons };
}

// ---------- Manifiesto ----------

function clampComponentDefault(type, value) {
  if (type === 'f32') return round3(value, 0);
  let n = Math.trunc(cleanNumber(value, 0));
  if (type === 'i32') n = Math.max(-2147483648, Math.min(2147483647, n));
  else if (type === 'u32') n = Math.max(0, Math.min(4294967295, n));
  else if (type === 'i16') n = Math.max(-32768, Math.min(32767, n));
  else if (type === 'u16') n = Math.max(0, Math.min(65535, n));
  else if (type === 'i8') n = Math.max(-128, Math.min(127, n));
  else if (type === 'u8') n = Math.max(0, Math.min(255, n));
  return n;
}

function normalizeUiField(raw, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const name = cleanIdentifier(src.name, 40) || `campo_${index + 1}`;
  const rawType = String(src.type || 'number').toLowerCase();
  const type = ['number', 'text', 'select', 'checkbox'].includes(rawType) ? rawType : 'number';
  let options = [];
  if (type === 'select') {
    for (const opt of Array.isArray(src.options) ? src.options : []) {
      if (opt && typeof opt === 'object') {
        const value = cleanText(opt.value ?? opt.id, 40);
        if (value) options.push({ value, label: cleanText(opt.label ?? opt.name ?? value, 60) || value });
      } else {
        const value = cleanText(opt, 40);
        if (value) options.push({ value, label: value });
      }
    }
    if (!options.length) options = [{ value: '0', label: '0' }];
  }
  let def = src.default;
  if (type === 'number') def = round3(def, 0);
  else if (type === 'checkbox') def = def === true || def === 1 || def === 'true';
  else if (type === 'select') {
    const wanted = cleanText(def, 40);
    def = options.some((o) => o.value === wanted) ? wanted : options[0].value;
  } else def = cleanText(def, 80);
  const field = { name, label: cleanText(src.label, 60) || name, type, default: def };
  if (type === 'number') {
    if (Number.isFinite(Number(src.min))) field.min = round3(Number(src.min), 0);
    if (Number.isFinite(Number(src.max))) field.max = round3(Number(src.max), 0);
    const step = Number(src.step);
    if (Number.isFinite(step) && step > 0) field.step = step;
  }
  if (type === 'select') field.options = options;
  if (type === 'text') field.placeholder = cleanText(src.placeholder, 60);
  return field;
}

export function parseExtensionManifest(raw) {
  const errors = [];
  let src = raw;
  if (typeof src === 'string') {
    try { src = JSON.parse(src); }
    catch (err) { return { ok: false, errors: ['El manifiesto no es JSON válido.'], manifest: null }; }
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) {
    return { ok: false, errors: ['El manifiesto debe ser un objeto JSON.'], manifest: null };
  }
  if (src.format !== EXTENSION_FORMAT) errors.push(`El manifiesto debe usar format «${EXTENSION_FORMAT}».`);
  const manifestVersion = Number(src.manifestVersion);
  if (!Number.isInteger(manifestVersion) || manifestVersion < 1) errors.push('Falta manifestVersion (entero mayor que 0).');
  else if (manifestVersion > EXTENSION_MANIFEST_VERSION) errors.push(`manifestVersion ${manifestVersion} es más nuevo que el soportado (${EXTENSION_MANIFEST_VERSION}).`);
  const apiVersion = Number(src.apiVersion);
  if (!Number.isInteger(apiVersion) || apiVersion < 1) errors.push('Falta apiVersion (entero mayor que 0).');
  else if (apiVersion > EXTENSION_API_VERSION) errors.push(`apiVersion ${apiVersion} no es compatible con la API ${EXTENSION_API_VERSION}.`);
  const id = String(src.id ?? '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(id)) errors.push('El id debe empezar por letra y usar solo letras minúsculas, números, guiones o guion bajo (máximo 40).');
  const name = cleanText(src.name, 60);
  if (!name) errors.push('Falta el nombre de la extensión.');
  const version = cleanText(src.version, 20);
  if (!parseExtensionVersion(version)) errors.push('La versión debe tener el formato x.y.z.');
  const compatRaw = src.compatibility && typeof src.compatibility === 'object' ? src.compatibility : null;
  const probonRange = compatRaw ? cleanText(compatRaw.probon, 60) : '';
  if (!compatRaw || !probonRange) errors.push('Falta compatibility.probon con el rango de versiones de Void2D compatible.');
  else if (!parseRangeTokens(probonRange)) errors.push(`El rango de compatibilidad «${probonRange}» no es válido.`);

  const components = [];
  const componentNames = new Set();
  for (const [index, rawComp] of (Array.isArray(src.components) ? src.components : []).entries()) {
    if (!rawComp || typeof rawComp !== 'object') { errors.push(`El componente ${index + 1} no es válido.`); continue; }
    const compName = cleanIdentifier(rawComp.name, 32);
    if (!compName) { errors.push(`El componente ${index + 1} necesita name.`); continue; }
    if (componentNames.has(compName)) { errors.push(`Componente duplicado: ${compName}.`); continue; }
    const fields = [];
    const fieldNames = new Set();
    for (const [fieldIndex, rawField] of (Array.isArray(rawComp.fields) ? rawComp.fields : []).entries()) {
      if (!rawField || typeof rawField !== 'object') { errors.push(`Campo ${fieldIndex + 1} inválido en el componente ${compName}.`); continue; }
      const fieldName = cleanIdentifier(rawField.name, 40);
      if (!fieldName) { errors.push(`El campo ${fieldIndex + 1} del componente ${compName} necesita name.`); continue; }
      if (fieldNames.has(fieldName)) { errors.push(`Campo duplicado ${fieldName} en el componente ${compName}.`); continue; }
      const type = String(rawField.type || 'i32');
      if (!EXTENSION_COMPONENT_TYPES.includes(type)) { errors.push(`Tipo «${type}» no soportado en el componente ${compName}.${fieldName}.`); continue; }
      fieldNames.add(fieldName);
      fields.push({ name: fieldName, type, default: clampComponentDefault(type, rawField.default) });
    }
    if (!fields.length) errors.push(`El componente ${compName} necesita al menos un campo.`);
    componentNames.add(compName);
    components.push({ name: compName, fields });
  }

  const inspector = [];
  const inspectorIds = new Set();
  for (const [index, rawSection] of (Array.isArray(src.inspector) ? src.inspector : []).entries()) {
    if (!rawSection || typeof rawSection !== 'object') { errors.push(`La sección de inspector ${index + 1} no es válida.`); continue; }
    const compName = cleanIdentifier(rawSection.component, 32);
    const title = cleanText(rawSection.title, 60) || compName;
    if (!title) { errors.push(`La sección de inspector ${index + 1} necesita title.`); continue; }
    if (compName && !componentNames.has(compName)) { errors.push(`El inspector «${title}» apunta al componente «${compName}», que no está declarado.`); continue; }
    let sectionId = cleanIdentifier(rawSection.id, 40) || `inspector_${index + 1}`;
    if (inspectorIds.has(sectionId)) sectionId = `${sectionId}_${index + 1}`;
    const fields = [];
    const seenFields = new Set();
    const component = components.find((c) => c.name === compName) || null;
    for (const [fieldIndex, rawField] of (Array.isArray(rawSection.fields) ? rawSection.fields : []).entries()) {
      const field = normalizeUiField(rawField, fieldIndex);
      if (seenFields.has(field.name)) { errors.push(`Campo duplicado ${field.name} en el inspector «${title}».`); continue; }
      if (component && !component.fields.some((f) => f.name === field.name)) {
        errors.push(`El campo «${field.name}» del inspector «${title}» no existe en el componente ${component.name}.`);
        continue;
      }
      seenFields.add(field.name);
      fields.push(field);
    }
    if (!fields.length) { errors.push(`El inspector «${title}» necesita al menos un campo.`); continue; }
    inspectorIds.add(sectionId);
    inspector.push({ id: sectionId, title, component: compName, fields });
  }

  const nodes = [];
  const nodeKinds = new Set();
  for (const [index, rawNode] of (Array.isArray(src.nodes) ? src.nodes : []).entries()) {
    if (!rawNode || typeof rawNode !== 'object') { errors.push(`El nodo visual ${index + 1} no es válido.`); continue; }
    const kind = cleanText(rawNode.kind, 60);
    if (!/^extension_[a-zA-Z0-9_]{1,50}$/.test(kind)) { errors.push(`El nodo ${index + 1} debe tener un kind que empiece por «extension_» (solo letras, números y guion bajo).`); continue; }
    if (nodeKinds.has(kind)) { errors.push(`Nodo visual duplicado: ${kind}.`); continue; }
    const category = String(rawNode.category || 'action').toLowerCase();
    if (category !== 'action') { errors.push(`El nodo «${kind}» debe ser de categoría action.`); continue; }
    const title = cleanText(rawNode.title, 60) || kind;
    const fields = [];
    const fieldNames = new Set();
    for (const [fieldIndex, rawField] of (Array.isArray(rawNode.fields) ? rawNode.fields : []).entries()) {
      const field = normalizeUiField(rawField, fieldIndex);
      if (fieldNames.has(field.name)) { errors.push(`Campo duplicado ${field.name} en el nodo ${kind}.`); continue; }
      fieldNames.add(field.name);
      fields.push(field);
    }
    const rawEffect = rawNode.effect && typeof rawNode.effect === 'object' ? rawNode.effect : null;
    let effect = null;
    if (!rawEffect) {
      errors.push(`El nodo «${kind}» necesita un effect.`);
    } else {
      const type = rawEffect.type === 'set_value' ? 'set_value' : (rawEffect.type === 'add_value' ? 'add_value' : '');
      if (!type) errors.push(`El nodo «${kind}» tiene un effect.type no soportado (usa add_value o set_value).`);
      const extRef = cleanText(rawEffect.extension, 40) || id;
      if (extRef !== id) errors.push(`El efecto de «${kind}» debe apuntar a la extensión «${id}».`);
      const field = cleanIdentifier(rawEffect.field || 'valor', 40);
      if (!field) errors.push(`El efecto de «${kind}» necesita field.`);
      const amountField = cleanIdentifier(rawEffect.amountField, 40);
      const valueField = cleanIdentifier(rawEffect.valueField, 40);
      if (amountField && !fieldNames.has(amountField)) errors.push(`El campo «${amountField}» del efecto de «${kind}» no existe en el nodo.`);
      if (valueField && !fieldNames.has(valueField)) errors.push(`El campo «${valueField}» del efecto de «${kind}» no existe en el nodo.`);
      effect = {
        type: type || 'add_value',
        extension: id,
        field: field || 'valor',
        amountField,
        valueField,
        amount: round3(rawEffect.amount, 0),
        value: round3(rawEffect.value, 0),
      };
    }
    nodeKinds.add(kind);
    nodes.push({
      kind,
      title,
      category: 'action',
      description: cleanText(rawNode.description, 240),
      summary: cleanText(rawNode.summary, 120),
      fields,
      effect,
    });
  }

  if (errors.length) return { ok: false, errors, manifest: null };
  const manifest = {
    format: EXTENSION_FORMAT,
    manifestVersion,
    apiVersion,
    id,
    name,
    version,
    description: cleanText(src.description, 240),
    compatibility: { probon: probonRange },
    components,
    inspector,
    nodes,
  };
  return { ok: true, errors: [], manifest };
}

export function extensionDataDefaults(manifest) {
  const out = {};
  if (!manifest || typeof manifest !== 'object') return out;
  for (const comp of Array.isArray(manifest.components) ? manifest.components : []) {
    for (const field of Array.isArray(comp.fields) ? comp.fields : []) {
      if (!(field.name in out)) out[field.name] = field.default;
    }
  }
  return out;
}

export function counterExtensionExample() {
  return {
    format: EXTENSION_FORMAT,
    manifestVersion: EXTENSION_MANIFEST_VERSION,
    apiVersion: EXTENSION_API_VERSION,
    id: 'contador',
    name: 'Contador',
    version: '1.0.0',
    description: 'Extensión de ejemplo: añade el componente contador, sus campos en el inspector y el nodo visual «Sumar al contador».',
    compatibility: { probon: '>=0.1.0' },
    components: [
      {
        name: 'contador',
        fields: [
          { name: 'valor', type: 'i32', default: 0 },
          { name: 'paso', type: 'i32', default: 1 },
        ],
      },
    ],
    inspector: [
      {
        id: 'contador',
        title: 'Contador',
        component: 'contador',
        fields: [
          { name: 'valor', label: 'Valor', type: 'number', min: -999999, max: 999999, step: 1 },
          { name: 'paso', label: 'Paso', type: 'number', min: -999, max: 999, step: 1 },
        ],
      },
    ],
    nodes: [
      {
        kind: 'extension_contador_sumar',
        title: 'Sumar al contador',
        category: 'action',
        description: 'Suma la cantidad indicada al contador guardado en el proyecto.',
        summary: 'Contador +{cantidad}',
        fields: [
          { name: 'cantidad', label: 'Cantidad', type: 'number', default: 1, min: -9999, max: 9999, step: 1 },
        ],
        effect: { type: 'add_value', extension: 'contador', field: 'valor', amountField: 'cantidad' },
      },
    ],
  };
}

export const COUNTER_EXTENSION_MANIFEST = counterExtensionExample();

// ---------- Archivo portable .probon-ext ----------

export const EXTENSION_FILE_FORMAT = 'probon-extension-file';
export const EXTENSION_FILE_VERSION = 1;
export const EXTENSION_FILE_EXTENSION = '.probon-ext';

// Suma de comprobación determinista (dos mezcladores de 32 bits) sobre el
// manifiesto normalizado: detecta archivos dañados o modificados a mano.
function extensionChecksumHex(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = (Math.imul(h2 ^ code, 0x85ebca6b) + 0x165667b1) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function extensionManifestChecksum(manifest) {
  const parsed = parseExtensionManifest(manifest);
  if (!parsed.ok) return '';
  return extensionChecksumHex(JSON.stringify(parsed.manifest));
}

export function extensionFileName(manifest) {
  const id = cleanIdentifier(manifest?.id, 40).toLowerCase() || 'extension';
  const version = cleanText(manifest?.version, 20) || '1.0.0';
  return `${id}-${version}${EXTENSION_FILE_EXTENSION}`;
}

export function buildExtensionFile(manifest) {
  const parsed = parseExtensionManifest(manifest);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, file: null, manifest: null };
  const clean = parsed.manifest;
  const file = {
    format: EXTENSION_FILE_FORMAT,
    fileVersion: EXTENSION_FILE_VERSION,
    id: clean.id,
    version: clean.version,
    checksum: extensionChecksumHex(JSON.stringify(clean)),
    manifest: clean,
  };
  return { ok: true, errors: [], file, manifest: clean };
}

export function extensionFileText(manifest) {
  const built = buildExtensionFile(manifest);
  if (!built.ok) return '';
  return JSON.stringify(built.file, null, 2);
}

export function parseExtensionFile(raw, options = {}) {
  const fail = (errors, extra = {}) => ({
    ok: false, errors, manifest: null, checksum: '', compatible: false, compatibilityReasons: [], ...extra,
  });
  let src = raw;
  if (typeof src === 'string') {
    try { src = JSON.parse(src); }
    catch (err) { return fail(['El archivo .probon-ext no es JSON válido.']); }
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) {
    return fail(['El archivo no contiene un objeto de extensión.']);
  }
  const errors = [];
  if (src.format !== EXTENSION_FILE_FORMAT) errors.push(`El archivo debe usar format «${EXTENSION_FILE_FORMAT}».`);
  const fileVersion = Number(src.fileVersion);
  if (!Number.isInteger(fileVersion) || fileVersion < 1) errors.push('Falta fileVersion (entero mayor que 0).');
  else if (fileVersion > EXTENSION_FILE_VERSION) errors.push(`fileVersion ${fileVersion} es más nuevo que el soportado (${EXTENSION_FILE_VERSION}).`);
  const parsed = parseExtensionManifest(src.manifest);
  if (!parsed.ok) errors.push(...parsed.errors);
  const manifest = parsed.manifest || null;
  const checksum = cleanText(src.checksum, 64).toLowerCase();
  const expected = manifest ? extensionChecksumHex(JSON.stringify(manifest)) : '';
  if (!checksum) errors.push('Falta la suma de comprobación (checksum) del archivo.');
  else if (manifest && checksum !== expected) errors.push('La suma de comprobación no coincide: el archivo está dañado o fue modificado.');
  if (manifest) {
    if (cleanText(src.id, 40).toLowerCase() !== manifest.id) errors.push('El id del archivo no coincide con el del manifiesto.');
    if (cleanText(src.version, 20) !== manifest.version) errors.push('La versión del archivo no coincide con la del manifiesto.');
  }
  const compatibility = manifest
    ? checkExtensionCompatibility(manifest, options)
    : { compatible: false, reasons: ['No hay un manifiesto válido.'] };
  if (manifest && options.requireCompatible !== false && !compatibility.compatible) {
    for (const reason of compatibility.reasons) errors.push(`No compatible: ${reason}`);
  }
  if (errors.length) {
    return {
      ok: false, errors, manifest, checksum: expected,
      compatible: compatibility.compatible, compatibilityReasons: compatibility.reasons,
    };
  }
  return {
    ok: true, errors: [], manifest, checksum: expected,
    compatible: compatibility.compatible, compatibilityReasons: compatibility.reasons,
  };
}

// Al reemplazar una extensión instalada por otra versión, el proyecto conserva
// su activación, su manifiesto actualizado y todos sus datos guardados.
export function updateProjectExtensionManifest(rawState, manifest) {
  const parsed = parseExtensionManifest(manifest);
  const next = normalizeProjectExtensions(rawState);
  if (!parsed.ok) return next;
  const man = parsed.manifest;
  if (!next.manifests[man.id] && !next.active.includes(man.id)) return next;
  next.manifests[man.id] = man;
  next.data[man.id] = { ...extensionDataDefaults(man), ...(next.data[man.id] || {}) };
  return next;
}

// ---------- Registro local de extensiones instaladas ----------

function extensionStorage(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (err) {
    return null;
  }
}

export function normalizeInstalledExtensions(raw) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.extensions) ? raw.extensions : []);
  const out = [];
  const index = new Map();
  for (const item of list) {
    const parsed = parseExtensionManifest(item);
    if (!parsed.ok) continue;
    const manifest = parsed.manifest;
    if (index.has(manifest.id)) {
      out[index.get(manifest.id)] = manifest;
    } else {
      index.set(manifest.id, out.length);
      out.push(manifest);
    }
  }
  return out;
}

export function loadInstalledExtensions(storage = null) {
  const store = extensionStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(EXTENSION_STORAGE_KEY);
    if (!raw) return [];
    return normalizeInstalledExtensions(JSON.parse(raw));
  } catch (err) {
    return [];
  }
}

export function saveInstalledExtensions(list, storage = null) {
  const store = extensionStorage(storage);
  const clean = normalizeInstalledExtensions(list);
  if (store) {
    try {
      store.setItem(EXTENSION_STORAGE_KEY, JSON.stringify({
        format: EXTENSIONS_STORAGE_FORMAT,
        version: EXTENSIONS_STORAGE_VERSION,
        extensions: clean,
      }));
    } catch (err) { /* sin almacenamiento */ }
  }
  return clean;
}

export function installLocalExtension(raw, storage = null) {
  const parsed = parseExtensionManifest(raw);
  if (!parsed.ok) {
    return { ok: false, errors: parsed.errors, manifest: null, installed: loadInstalledExtensions(storage) };
  }
  const manifest = parsed.manifest;
  const list = loadInstalledExtensions(storage).filter((item) => item.id !== manifest.id);
  list.push(manifest);
  const installed = saveInstalledExtensions(list, storage);
  return { ok: true, errors: [], manifest, installed };
}

export function uninstallLocalExtension(id, storage = null) {
  const clean = cleanText(id, 60);
  const list = loadInstalledExtensions(storage);
  const next = list.filter((item) => item.id !== clean);
  const removed = next.length !== list.length;
  const installed = removed ? saveInstalledExtensions(next, storage) : list;
  return { ok: removed, installed };
}

// ---------- Estado de extensiones del proyecto ----------

export function defaultProjectExtensions() {
  return { version: EXTENSION_PROJECT_VERSION, active: [], manifests: {}, data: {} };
}

export function normalizeProjectExtensions(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const manifests = {};
  const rawManifests = src.manifests && typeof src.manifests === 'object' && !Array.isArray(src.manifests) ? src.manifests : {};
  for (const item of Object.values(rawManifests)) {
    const parsed = parseExtensionManifest(item);
    if (!parsed.ok) continue;
    manifests[parsed.manifest.id] = parsed.manifest;
  }
  const active = [];
  for (const rawId of Array.isArray(src.active) ? src.active : []) {
    const id = String(rawId ?? '').trim().toLowerCase();
    if (id && manifests[id] && !active.includes(id)) active.push(id);
  }
  const data = {};
  const rawData = src.data && typeof src.data === 'object' && !Array.isArray(src.data) ? src.data : {};
  for (const [key, values] of Object.entries(rawData)) {
    const extId = String(key ?? '').trim().toLowerCase().slice(0, 40);
    if (!extId || !values || typeof values !== 'object' || Array.isArray(values)) continue;
    const out = {};
    for (const [field, value] of Object.entries(values)) {
      const fieldName = cleanIdentifier(field, 40);
      if (!fieldName) continue;
      if (typeof value === 'number' && Number.isFinite(value)) out[fieldName] = round3(value, 0);
      else if (typeof value === 'boolean') out[fieldName] = value;
      else if (typeof value === 'string') out[fieldName] = value.slice(0, 120);
    }
    data[extId] = out;
  }
  for (const id of active) {
    const defaults = extensionDataDefaults(manifests[id]);
    data[id] = { ...defaults, ...(data[id] || {}) };
  }
  return { version: EXTENSION_PROJECT_VERSION, active, manifests, data };
}

export function activeExtensionManifests(rawState) {
  const state = normalizeProjectExtensions(rawState);
  return state.active.map((id) => state.manifests[id]).filter(Boolean);
}

export function enableProjectExtension(rawState, manifest) {
  const parsed = parseExtensionManifest(manifest);
  const next = normalizeProjectExtensions(rawState);
  if (!parsed.ok) return next;
  const man = parsed.manifest;
  next.manifests[man.id] = man;
  if (!next.active.includes(man.id)) next.active.push(man.id);
  next.data[man.id] = { ...extensionDataDefaults(man), ...(next.data[man.id] || {}) };
  return next;
}

export function disableProjectExtension(rawState, id) {
  const next = normalizeProjectExtensions(rawState);
  const extId = cleanText(id, 40).toLowerCase();
  next.active = next.active.filter((item) => item !== extId);
  return next;
}

export function setProjectExtensionData(rawState, id, field, value) {
  const next = normalizeProjectExtensions(rawState);
  const extId = cleanText(id, 40).toLowerCase();
  const fieldName = cleanIdentifier(field, 40);
  if (!extId || !fieldName) return next;
  if (!next.data[extId] || typeof next.data[extId] !== 'object') next.data[extId] = {};
  if (typeof value === 'number' && Number.isFinite(value)) next.data[extId][fieldName] = round3(value, 0);
  else if (typeof value === 'boolean') next.data[extId][fieldName] = value;
  else next.data[extId][fieldName] = String(value ?? '').slice(0, 120);
  return next;
}

function manifestComponentOwner(manifests, componentName) {
  for (const manifest of manifests) {
    if ((manifest.components || []).some((comp) => comp.name === componentName)) return manifest;
  }
  return null;
}

// Referencias del proyecto a extensiones que no están activas (nodos del
// grafo y componentes guardados en objetos) y datos conservados de ellas.
export function extensionDiagnostics(rawState, project = {}) {
  const state = normalizeProjectExtensions(rawState);
  const active = new Set(state.active);
  const manifests = Object.values(state.manifests);
  const kindOwners = new Map();
  for (const manifest of manifests) {
    for (const nodeDef of manifest.nodes || []) kindOwners.set(nodeDef.kind, manifest);
  }
  const pendingReferences = [];
  const graph = project && project.graph && typeof project.graph === 'object' ? project.graph : null;
  for (const node of Array.isArray(graph?.nodes) ? graph.nodes : []) {
    if (!node || typeof node !== 'object') continue;
    const kind = typeof node.kind === 'string' ? node.kind : '';
    if (!kind) continue;
    const owner = kindOwners.get(kind) || null;
    if (!owner && !kind.startsWith('extension_')) continue;
    if (owner && active.has(owner.id)) continue;
    const extName = owner ? owner.name : 'extensión desconocida';
    pendingReferences.push({
      type: 'node',
      extensionId: owner ? owner.id : '',
      extensionName: extName,
      nodeId: String(node.id || ''),
      message: `La regla «${String(node.title || node.id || kind)}» usa la extensión «${extName}»${owner ? ' (desactivada)' : ' (no instalada en el proyecto)'}.`,
    });
  }
  const scene = project?.blankScene && typeof project.blankScene === 'object'
    ? project.blankScene
    : (project?.scene && typeof project.scene === 'object' ? project.scene : null);
  const scanObjects = (list, where) => {
    for (const obj of Array.isArray(list) ? list : []) {
      if (!obj || !obj.ext || typeof obj.ext !== 'object') continue;
      for (const compName of Object.keys(obj.ext)) {
        const owner = manifestComponentOwner(manifests, compName);
        if (owner && active.has(owner.id)) continue;
        const extName = owner ? owner.name : compName;
        pendingReferences.push({
          type: 'component',
          extensionId: owner ? owner.id : '',
          extensionName: extName,
          objectId: String(obj.id || ''),
          message: `El objeto «${String(obj.name || obj.id || '?')}»${where ? ` (${where})` : ''} guarda datos del componente «${compName}» de «${extName}»${owner ? ' (extensión desactivada)' : ' (extensión no instalada)'}.`,
        });
      }
    }
  };
  for (const sceneDef of Array.isArray(scene?.scenes) ? scene.scenes : []) {
    scanObjects(sceneDef?.objects, `escena «${sceneDef?.name || sceneDef?.id || ''}»`);
  }
  for (const prefab of Array.isArray(scene?.prefabs) ? scene.prefabs : []) {
    scanObjects(prefab?.objects, `prefab «${prefab?.name || prefab?.id || ''}»`);
  }
  const preservedData = [];
  for (const [extId, values] of Object.entries(state.data || {})) {
    if (active.has(extId)) continue;
    const manifest = state.manifests[extId] || null;
    if (!manifest && (!values || !Object.keys(values).length)) continue;
    preservedData.push({
      extensionId: extId,
      name: manifest?.name || extId,
      fields: Object.keys(values || {}),
      values: { ...(values || {}) },
    });
  }
  return { pendingReferences, preservedData };
}

// Solo las extensiones activas que el proyecto utiliza de verdad: nodos de
// sus manifiestos en el grafo o componentes suyos en objetos de escena/prefab.
export function usedExtensionsForExport(rawState, project = {}) {
  const state = normalizeProjectExtensions(rawState);
  const used = [];
  const graph = project && project.graph && typeof project.graph === 'object' ? project.graph : null;
  const nodeKinds = new Set((Array.isArray(graph?.nodes) ? graph.nodes : []).map((node) => node?.kind).filter(Boolean));
  const scene = project?.blankScene && typeof project.blankScene === 'object'
    ? project.blankScene
    : (project?.scene && typeof project.scene === 'object' ? project.scene : null);
  const objectComponents = new Set();
  const scan = (list) => {
    for (const obj of Array.isArray(list) ? list : []) {
      if (!obj || !obj.ext || typeof obj.ext !== 'object') continue;
      for (const compName of Object.keys(obj.ext)) objectComponents.add(compName);
    }
  };
  for (const sceneDef of Array.isArray(scene?.scenes) ? scene.scenes : []) scan(sceneDef?.objects);
  for (const prefab of Array.isArray(scene?.prefabs) ? scene.prefabs : []) scan(prefab?.objects);
  for (const id of state.active) {
    const manifest = state.manifests[id];
    if (!manifest) continue;
    const nodeUsed = (manifest.nodes || []).some((nodeDef) => nodeKinds.has(nodeDef.kind));
    const componentUsed = (manifest.components || []).some((comp) => objectComponents.has(comp.name));
    if (nodeUsed || componentUsed) used.push(id);
  }
  return {
    version: EXTENSION_PROJECT_VERSION,
    active: used,
    manifests: Object.fromEntries(used.map((id) => [id, state.manifests[id]])),
    data: Object.fromEntries(used.map((id) => [id, { ...(state.data?.[id] || extensionDataDefaults(state.manifests[id])) }])),
  };
}

// Aplica al runtime las extensiones activas de un proyecto o de un juego
// exportado: nodos visuales, componentes ECS y datos de extensión.
export function applyExtensionRuntime(options = {}) {
  const state = normalizeProjectExtensions(options.extState);
  const manifests = activeExtensionManifests(state);
  const kinds = setExtensionRuleNodes(manifests);
  const components = [];
  const ecs = options.engine?.ecs || null;
  if (ecs && typeof ecs.hasComponent === 'function' && typeof ecs.defineComponent === 'function') {
    for (const manifest of manifests) {
      for (const comp of manifest.components || []) {
        if (ecs.hasComponent(comp.name)) continue;
        try {
          const fields = {};
          for (const field of comp.fields || []) fields[field.name] = [field.type, field.default];
          ecs.defineComponent(comp.name, fields);
          components.push(comp.name);
        } catch (err) { /* sin espacio para más componentes ECS */ }
      }
    }
  }
  const game = options.game || null;
  if (game && typeof game.setExtensionState === 'function') {
    try { game.setExtensionState(state); } catch (err) { /* datos de extensión no críticos */ }
  }
  return { state, active: state.active.slice(), components, kinds };
}
