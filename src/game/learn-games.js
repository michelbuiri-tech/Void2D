// Dos juegos completos editables para aprender a usar Probon sin código:
// «Saltos de Ámbar» (plataformas) y «Cristales de Lunaria» (puzles).
// Se construyen solo con funciones públicas de los proyectos 2D vacíos:
// BlankGame (applyScene, setRuleGraph, setActionBindings), ResourceLibrary con
// sus dos hojas de sprites y las reglas visuales del grafo (contacto, puntuación,
// movimiento y cambio de escena). Incluye la comprobación de la guía interactiva.
import { BlankGame } from './blank.js';
import { defaultProjectActions } from '../core/actions.js';
import {
  normalizeRuleGraphState, normalizeRuleConfig, isRuleNodeKind,
} from '../core/visual-rules.js';
import { ResourceLibrary } from '../studio/resource-library.js';

export const LEARN_GAME_IDS = Object.freeze(['platformer', 'puzzle']);
export const LEARN_GUIDE_STORAGE_KEY = 'probon.learnGuide.v1';

const FRAME_SIZE = 32;

function learnGuide(gameId, meta) {
  if (gameId === 'platformer') {
    return {
      rule: {
        nodeId: 'regla_puntos_moneda',
        nodeTitle: 'Puntos por moneda',
        field: 'amount',
        fieldLabel: 'Cantidad',
        initial: 1,
        expected: 2,
        instruction: 'Toca «Abrir regla en Studio»: en el grafo de la izquierda selecciona el nodo «Puntos por moneda» y, en Inspector, cambia Cantidad de 1 a 2. Las monedas darán el doble de puntos.',
        doneText: 'La regla «Puntos por moneda» ya suma 2 puntos por moneda.',
      },
      resource: {
        originalName: 'Gráficos del juego',
        replacementName: 'Gráficos alternativos',
        instruction: 'Toca «Abrir Recursos», elige la imagen «Gráficos del juego», pulsa «Borrar recurso», en «Sustituir por» elige «Gráficos alternativos» y pulsa «Sustituir y borrar».',
        doneText: 'El recurso del juego se sustituyó por los gráficos alternativos.',
      },
      export: {
        instruction: 'Toca «Exportar copia jugable» para abrir Exportar juego web desde tu copia y pulsa «Descargar juego web». El juego original no cambia.',
        doneText: 'Copia jugable exportada desde tu copia sin alterar el original.',
      },
    };
  }
  return {
    rule: {
      nodeId: 'regla_puerta_n1',
      nodeTitle: 'Abrir puerta 1',
      field: 'dy',
      fieldLabel: 'Desplazamiento Y',
      initial: -2,
      expected: -3,
      instruction: 'Toca «Abrir regla en Studio»: en el grafo de la izquierda selecciona el nodo «Abrir puerta 1» y, en Inspector, cambia Desplazamiento Y de -2 a -3. La puerta se apartará 3 casillas al tocar la palanca.',
      doneText: 'La regla «Abrir puerta 1» ya desplaza la puerta -3 en Y.',
    },
    resource: {
      originalName: 'Gráficos del juego',
      replacementName: 'Gráficos alternativos',
      instruction: 'Toca «Abrir Recursos», elige la imagen «Gráficos del juego», pulsa «Borrar recurso», en «Sustituir por» elige «Gráficos alternativos» y pulsa «Sustituir y borrar».',
      doneText: 'El recurso del juego se sustituyó por los gráficos alternativos.',
    },
    export: {
      instruction: 'Toca «Exportar copia jugable» para abrir Exportar juego web desde tu copia y pulsa «Descargar juego web». El juego original no cambia.',
      doneText: 'Copia jugable exportada desde tu copia sin alterar el original.',
    },
  };
}

const PLATFORMER_META = {
  id: 'platformer',
  label: 'Juego de plataformas',
  title: 'Saltos de Ámbar',
  defaultName: 'Saltos de Ámbar',
  blurb: 'Inicio, dos niveles de plataformas, victoria y reinicio.',
  guide: null,
};
PLATFORMER_META.guide = learnGuide('platformer', PLATFORMER_META);

const PUZZLE_META = {
  id: 'puzzle',
  label: 'Juego de puzles',
  title: 'Cristales de Lunaria',
  defaultName: 'Cristales de Lunaria',
  blurb: 'Inicio, dos niveles de puzles con palancas, victoria y reinicio.',
  guide: null,
};
PUZZLE_META.guide = learnGuide('puzzle', PUZZLE_META);

export const LEARN_GAMES = Object.freeze({
  platformer: PLATFORMER_META,
  puzzle: PUZZLE_META,
});

export const LEARN_GAME_LIST = Object.freeze([PLATFORMER_META, PUZZLE_META]);

export function normalizeLearnGameId(value) {
  const id = String(value ?? '').trim().toLowerCase();
  return LEARN_GAME_IDS.includes(id) ? id : '';
}

export function isLearnGameId(value) {
  return normalizeLearnGameId(value) !== '';
}

export function learnGameMeta(value) {
  const id = normalizeLearnGameId(value);
  return id ? LEARN_GAMES[id] : null;
}

export function learnGameGuide(value) {
  const meta = learnGameMeta(value);
  return meta ? meta.guide : null;
}

export function learnGameCopyName(originalName) {
  const base = String(originalName ?? '').trim().slice(0, 26) || 'Juego';
  return `${base} (práctica)`.slice(0, 40);
}

// ---------- Comprobaciones de la guía ----------

export function learnRuleSatisfied(gameId, graphState) {
  const meta = learnGameMeta(gameId);
  const rule = meta?.guide?.rule;
  if (!rule) return false;
  const state = normalizeRuleGraphState(graphState);
  const node = state.nodes.find((item) => item.id === rule.nodeId);
  if (!node || !isRuleNodeKind(node.kind)) return false;
  const config = normalizeRuleConfig(node.kind, node.config);
  const value = config[rule.field];
  if (typeof rule.expected === 'number') return Number.isFinite(Number(value)) && Number(value) === rule.expected;
  return value === rule.expected;
}

export function learnResourceReplaced(gameId, resourceItems, sceneState) {
  const meta = learnGameMeta(gameId);
  const spec = meta?.guide?.resource;
  if (!spec) return false;
  const items = Array.isArray(resourceItems) ? resourceItems : [];
  const findImage = (name) => items.find((item) => item && item.type === 'image' && item.name === name) || null;
  const original = findImage(spec.originalName);
  const replacement = findImage(spec.replacementName);
  if (original || !replacement) return false;
  const frames = new Set(Array.isArray(replacement.frameNames) ? replacement.frameNames : []);
  if (!frames.size) return false;
  const usedFrames = [];
  for (const scene of Array.isArray(sceneState?.scenes) ? sceneState.scenes : []) {
    for (const obj of Array.isArray(scene?.objects) ? scene.objects : []) {
      if (obj && typeof obj.frame === 'string') usedFrames.push(obj.frame);
    }
  }
  for (const prefab of Array.isArray(sceneState?.prefabs) ? sceneState.prefabs : []) {
    for (const obj of Array.isArray(prefab?.objects) ? prefab.objects : []) {
      if (obj && typeof obj.frame === 'string') usedFrames.push(obj.frame);
    }
  }
  return usedFrames.length > 0 && usedFrames.every((frame) => frames.has(frame));
}

const FINGERPRINT_IGNORE = new Set(['savedAt', 'updatedAt', 'createdAt', 'atlasImports', 'format', 'version']);

function stableFingerprintString(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableFingerprintString).join(',')}]`;
  const keys = Object.keys(value).filter((key) => !FINGERPRINT_IGNORE.has(key) && value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableFingerprintString(value[key])}`).join(',')}}`;
}

export function learnProjectFingerprint(project) {
  if (!project || typeof project !== 'object') return '';
  let json = '';
  try {
    json = stableFingerprintString(project);
  } catch (err) {
    return '';
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${json.length.toString(36)}-${hash.toString(16)}`;
}

function cleanGuideText(value, max = 160) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export function normalizeLearnGuideState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const state = {
    gameId: normalizeLearnGameId(raw.gameId),
    originalId: cleanGuideText(raw.originalId, 160),
    originalName: cleanGuideText(raw.originalName, 40),
    originalFingerprint: cleanGuideText(raw.originalFingerprint, 120),
    copyId: cleanGuideText(raw.copyId, 160),
    copyName: cleanGuideText(raw.copyName, 40),
    exported: raw.exported === true,
    pendingOpen: raw.pendingOpen === true,
  };
  if (!state.gameId && !state.originalId && !state.copyId) return null;
  return state;
}

function guideStorage(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (err) {
    return null;
  }
}

export function loadLearnGuideState(storage = null) {
  const store = guideStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(LEARN_GUIDE_STORAGE_KEY);
    if (!raw) return null;
    return normalizeLearnGuideState(JSON.parse(raw));
  } catch (err) {
    return null;
  }
}

export function saveLearnGuideState(state, storage = null) {
  const store = guideStorage(storage);
  const clean = normalizeLearnGuideState(state);
  if (!store || !clean) return clean;
  try { store.setItem(LEARN_GUIDE_STORAGE_KEY, JSON.stringify(clean)); } catch (err) { /* sin almacenamiento */ }
  return clean;
}

export function clearLearnGuideState(storage = null) {
  const store = guideStorage(storage);
  if (!store) return;
  try { store.removeItem(LEARN_GUIDE_STORAGE_KEY); } catch (err) { /* sin almacenamiento */ }
}

// ---------- PNG mínimo (sin dependencias) para las hojas de sprites ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function concatBytes(...parts) {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = new Uint8Array([
    type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3),
  ]);
  const body = concatBytes(typeBytes, data);
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(body, 4);
  dv.setUint32(8 + data.length, crc32(body) >>> 0);
  return out;
}

function zlibStore(raw) {
  const blocks = [];
  if (!raw.length) blocks.push(new Uint8Array([1, 0, 0, 0xff, 0xff]));
  let offset = 0;
  while (offset < raw.length) {
    const len = Math.min(65535, raw.length - offset);
    const final = offset + len >= raw.length ? 1 : 0;
    const header = new Uint8Array([final, len & 0xff, (len >> 8) & 0xff, (~len) & 0xff, ((~len) >> 8) & 0xff]);
    blocks.push(header, raw.subarray(offset, offset + len));
    offset += len;
  }
  const out = new Uint8Array(2 + blocks.reduce((n, b) => n + b.length, 0) + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let at = 2;
  for (const block of blocks) {
    out.set(block, at);
    at += block.length;
  }
  new DataView(out.buffer).setUint32(at, adler32(raw) >>> 0);
  return out;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b0 >> 2];
    out += BASE64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += has1 ? BASE64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += has2 ? BASE64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function encodePngDataUrl(width, height, pixels) {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(pixels.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = concatBytes(signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlibStore(raw)), pngChunk('IEND', new Uint8Array(0)));
  return `data:image/png;base64,${bytesToBase64(png)}`;
}

// ---------- Dibujo de los sprites (32×32 por fotograma) ----------

function drawFrame(pixels, sheetWidth, ox, kind, p) {
  const set = (x, y, color) => {
    if (x < 0 || y < 0 || x >= FRAME_SIZE || y >= FRAME_SIZE) return;
    const i = (y * sheetWidth + ox + x) * 4;
    pixels[i] = color[0];
    pixels[i + 1] = color[1];
    pixels[i + 2] = color[2];
    pixels[i + 3] = color[3] ?? 255;
  };
  const rect = (x, y, w, h, color) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, color);
  };
  const disc = (cx, cy, r, color) => {
    const r2 = r * r;
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r2) set(cx + x, cy + y, color);
  };
  if (kind === 'hero') {
    rect(10, 25, 4, 4, p.heroPants);
    rect(18, 25, 4, 4, p.heroPants);
    rect(10, 15, 12, 10, p.heroBody);
    rect(7, 16, 3, 6, p.heroSkin);
    rect(22, 16, 3, 6, p.heroSkin);
    rect(12, 18, 8, 2, p.heroScarf);
    rect(11, 7, 10, 8, p.heroSkin);
    rect(9, 4, 14, 3, p.heroHat);
    rect(12, 2, 8, 2, p.heroHat);
    rect(13, 10, 2, 2, p.heroEye);
    rect(18, 10, 2, 2, p.heroEye);
  } else if (kind === 'block') {
    rect(2, 2, 28, 28, p.blockBody);
    rect(2, 2, 28, 4, p.blockTop);
    rect(2, 26, 28, 4, p.blockDark);
    rect(2, 2, 2, 28, p.blockEdge);
    rect(28, 2, 2, 28, p.blockEdge);
    rect(8, 12, 5, 4, p.blockDark);
    rect(18, 18, 6, 4, p.blockDark);
    rect(14, 8, 3, 3, p.blockTop);
  } else if (kind === 'flag') {
    rect(8, 3, 3, 27, p.flagPole);
    rect(11, 5, 13, 9, p.flagCloth);
    rect(11, 14, 13, 2, p.flagDark);
    rect(6, 28, 8, 2, p.flagPole);
    disc(12, 9, 2, p.flagDark);
  } else if (kind === 'coin') {
    disc(16, 16, 10, p.coinDark);
    disc(16, 16, 8, p.coin);
    disc(14, 13, 2, p.coinLight);
    rect(15, 10, 2, 12, p.coinDark);
  } else if (kind === 'portal') {
    disc(16, 16, 12, p.portalOuter);
    disc(16, 16, 8, p.portalInner);
    disc(16, 16, 5, p.portalGlow);
    disc(16, 16, 3, p.portalInner);
  } else if (kind === 'tree') {
    rect(14, 18, 4, 11, p.treeTrunk);
    disc(16, 12, 9, p.treeLeafDark);
    disc(15, 11, 7, p.treeLeaf);
    disc(13, 9, 3, p.treeLeafLight);
  } else if (kind === 'wall') {
    rect(0, 0, 32, 32, p.wallBody);
    rect(0, 0, 32, 2, p.wallLight);
    rect(0, 15, 32, 2, p.wallMortar);
    rect(0, 30, 32, 2, p.wallDark);
    rect(0, 0, 2, 15, p.wallDark);
    rect(16, 2, 2, 13, p.wallDark);
    rect(8, 17, 2, 13, p.wallDark);
    rect(24, 17, 2, 13, p.wallDark);
  } else if (kind === 'crystal') {
    for (let y = -10; y <= 10; y++) {
      const w = Math.round((10 - Math.abs(y)) * 0.8);
      const color = y < -2 ? p.crystalLight : (y > 4 ? p.crystalDark : p.crystalCore);
      rect(16 - w, 16 + y, w * 2 + 1, 1, color);
    }
  } else if (kind === 'exit') {
    rect(5, 4, 22, 26, p.exitFrame);
    rect(9, 9, 14, 21, p.exitInner);
    rect(13, 15, 6, 6, p.exitGlow);
    rect(5, 27, 22, 3, p.exitFrame);
  } else if (kind === 'switch') {
    rect(5, 22, 22, 6, p.switchBase);
    rect(8, 16, 16, 6, p.switchBase);
    rect(9, 12, 14, 5, p.switchTop);
    rect(12, 13, 8, 2, p.switchLight);
  } else if (kind === 'gate') {
    rect(4, 2, 24, 28, p.gateBody);
    rect(4, 2, 4, 28, p.gateDark);
    rect(24, 2, 4, 28, p.gateDark);
    rect(8, 8, 16, 3, p.gateBand);
    rect(8, 18, 16, 3, p.gateBand);
    rect(14, 11, 4, 7, p.gateDark);
    rect(15, 13, 2, 2, p.gateBand);
  }
}

function buildSheet(frames, prefix, palette) {
  const width = frames.length * FRAME_SIZE;
  const height = FRAME_SIZE;
  const pixels = new Uint8Array(width * height * 4);
  frames.forEach((frame, index) => drawFrame(pixels, width, index * FRAME_SIZE, frame.draw, palette));
  const frameNames = frames.map((frame) => `${prefix}${frame.name}`);
  const json = {
    frames: frames.map((frame, index) => ({
      filename: frameNames[index],
      frame: { x: index * FRAME_SIZE, y: 0, w: FRAME_SIZE, h: FRAME_SIZE },
    })),
    meta: { size: { w: width, h: height }, format: 'RGBA8888' },
  };
  return {
    dataUrl: encodePngDataUrl(width, height, pixels),
    jsonText: JSON.stringify(json),
    frameNames,
    width,
    height,
  };
}

const PLATFORMER_FRAMES = [
  { name: 'explorador', draw: 'hero' },
  { name: 'bloque', draw: 'block' },
  { name: 'meta', draw: 'flag' },
  { name: 'moneda', draw: 'coin' },
  { name: 'portal', draw: 'portal' },
  { name: 'arbol', draw: 'tree' },
];

const PLATFORMER_PALETTE = {
  heroBody: [200, 140, 66], heroHat: [45, 128, 151], heroSkin: [217, 168, 125],
  heroPants: [60, 74, 60], heroEye: [29, 24, 21], heroScarf: [226, 92, 70],
  blockTop: [95, 160, 90], blockBody: [122, 88, 54], blockDark: [84, 58, 36], blockEdge: [65, 44, 27],
  flagPole: [220, 220, 210], flagCloth: [242, 180, 88], flagDark: [184, 126, 48],
  coin: [245, 200, 70], coinDark: [190, 140, 40], coinLight: [255, 238, 160],
  portalOuter: [70, 160, 200], portalInner: [30, 80, 120], portalGlow: [180, 235, 255],
  treeTrunk: [104, 74, 46], treeLeaf: [70, 142, 82], treeLeafDark: [42, 100, 58], treeLeafLight: [120, 180, 105],
};

const PLATFORMER_ALT_PALETTE = {
  heroBody: [86, 132, 186], heroHat: [196, 86, 66], heroSkin: [210, 170, 140],
  heroPants: [54, 48, 70], heroEye: [24, 20, 28], heroScarf: [240, 214, 110],
  blockTop: [190, 150, 210], blockBody: [120, 96, 78], blockDark: [84, 66, 54], blockEdge: [64, 50, 40],
  flagPole: [210, 220, 230], flagCloth: [116, 200, 150], flagDark: [70, 140, 100],
  coin: [220, 225, 235], coinDark: [150, 160, 175], coinLight: [255, 255, 255],
  portalOuter: [214, 110, 190], portalInner: [100, 40, 100], portalGlow: [255, 200, 245],
  treeTrunk: [96, 70, 50], treeLeaf: [198, 118, 62], treeLeafDark: [142, 78, 40], treeLeafLight: [245, 186, 90],
};

const PUZZLE_FRAMES = [
  { name: 'buscador', draw: 'hero' },
  { name: 'muro', draw: 'wall' },
  { name: 'cristal', draw: 'crystal' },
  { name: 'salida', draw: 'exit' },
  { name: 'palanca', draw: 'switch' },
  { name: 'puerta', draw: 'gate' },
];

const PUZZLE_PALETTE = {
  heroBody: [128, 104, 176], heroHat: [76, 58, 120], heroSkin: [222, 182, 146],
  heroPants: [58, 52, 82], heroEye: [26, 22, 36], heroScarf: [120, 214, 210],
  wallBody: [92, 112, 128], wallDark: [60, 76, 92], wallLight: [130, 152, 168], wallMortar: [48, 60, 74],
  crystalCore: [110, 230, 224], crystalDark: [46, 150, 156], crystalLight: [220, 255, 252],
  exitFrame: [212, 176, 86], exitInner: [72, 54, 112], exitGlow: [255, 236, 168],
  switchBase: [150, 110, 70], switchTop: [236, 170, 70], switchLight: [255, 224, 140],
  gateBody: [124, 94, 62], gateDark: [78, 56, 36], gateBand: [188, 158, 98],
};

const PUZZLE_ALT_PALETTE = {
  heroBody: [88, 156, 112], heroHat: [44, 96, 70], heroSkin: [222, 188, 150],
  heroPants: [46, 60, 54], heroEye: [22, 28, 22], heroScarf: [250, 210, 120],
  wallBody: [150, 112, 104], wallDark: [102, 72, 66], wallLight: [192, 150, 140], wallMortar: [84, 58, 54],
  crystalCore: [240, 130, 220], crystalDark: [160, 66, 150], crystalLight: [255, 220, 250],
  exitFrame: [150, 210, 230], exitInner: [60, 80, 132], exitGlow: [220, 250, 255],
  switchBase: [96, 112, 142], switchTop: [90, 190, 230], switchLight: [206, 240, 255],
  gateBody: [186, 152, 74], gateDark: [122, 96, 44], gateBand: [245, 224, 150],
};

// ---------- Utilidades de escenas y reglas ----------

function sceneObject(id, name, frame, x, y, options = {}) {
  return {
    id,
    name,
    frame,
    parentId: '',
    visible: true,
    x,
    y,
    rotation: 0,
    character: options.character || { mode: 'none', speed: 4.5, gravity: 24, jump: 8.5 },
    collider: options.collider || { enabled: true, solid: false, width: 1, height: 1 },
    cameraFollow: options.cameraFollow || { enabled: false, smooth: 8, offsetX: 0, offsetY: 0 },
  };
}

const SOLID = { enabled: true, solid: true, width: 1, height: 1 };
const SENSOR = { enabled: true, solid: false, width: 0.9, height: 0.9 };

function buildScene(id, name, background, camera, controlledId, objects) {
  return { id, name, background, camera, controlledId, objects };
}

function ruleNode(id, title, kind, config) {
  return { id, title, kind, x: 20, y: 20, config: config || {} };
}

function layoutRuleGraph(nodes, edges) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const incoming = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of edges) {
    if (byId.has(edge.a) && byId.has(edge.b)) incoming.get(edge.b).push(edge.a);
  }
  const rankCache = new Map();
  const visiting = new Set();
  const rankOf = (id) => {
    if (rankCache.has(id)) return rankCache.get(id);
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const prev = incoming.get(id) || [];
    let rank = 0;
    for (const from of prev) rank = Math.max(rank, rankOf(from) + 1);
    visiting.delete(id);
    rankCache.set(id, rank);
    return rank;
  };
  const columns = new Map();
  for (const node of nodes) {
    const rank = rankOf(node.id);
    if (!columns.has(rank)) columns.set(rank, []);
    columns.get(rank).push(node);
  }
  for (const [rank, list] of columns) {
    list.forEach((node, index) => {
      node.x = 30 + rank * 230;
      node.y = 30 + index * 110;
    });
  }
  return nodes;
}

function buildPlatformerSpec(main, alt) {
  const block = (id, x, y) => sceneObject(id, 'Bloque', main.bloque, x, y, { collider: SOLID });
  const topdownPlayer = (id, x, y) => sceneObject(id, 'Explorador', main.explorador, x, y, {
    character: { mode: 'topdown', speed: 4.5, gravity: 24, jump: 8.5 },
    collider: { enabled: true, solid: false, width: 0.8, height: 0.8 },
    cameraFollow: { enabled: true, smooth: 7, offsetX: 0, offsetY: 0 },
  });

  const scenes = [];
  const inicioPlayer = topdownPlayer('inicio_jugador', 4, 5);
  scenes.push(buildScene('inicio', 'Inicio', '#122b3f', { x: 6, y: 5, zoom: 1.5 }, inicioPlayer.id, [
    inicioPlayer,
    sceneObject('inicio_portal', 'Portal de inicio', main.portal, 8, 5, { collider: SENSOR }),
    sceneObject('inicio_arbol', 'Árbol', main.arbol, 2, 7, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
    sceneObject('inicio_moneda', 'Moneda decorativa', main.moneda, 6, 3.5, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
  ]));

  const levelLayouts = [
    {
      level: 1,
      background: '#0e3247',
      start: [2, 7],
      platforms: [[4, 6], [5, 6], [6, 6], [10, 6], [11, 6], [12, 6]],
      coins: [[5, 4.4], [11, 4.4], [8, 7]],
      goal: [15, 7],
    },
    {
      level: 2,
      background: '#2a1d3d',
      start: [2, 7],
      platforms: [[3, 6], [4, 6], [5, 6], [8, 6], [9, 6], [10, 6], [12, 6], [13, 6], [14, 6]],
      coins: [[4, 4.4], [9, 4.4], [13, 4.4]],
      goal: [15, 7],
    },
  ];

  for (const layout of levelLayouts) {
    const l = layout.level;
    const objects = [];
    for (let x = 0; x <= 16; x++) objects.push(block(`l${l}_suelo_${x}`, x, 8));
    for (let y = 4; y <= 7; y++) {
      objects.push(block(`l${l}_muro_izq_${y}`, 0, y));
      objects.push(block(`l${l}_muro_der_${y}`, 16, y));
    }
    for (const [px, py] of layout.platforms) objects.push(block(`l${l}_plataforma_${px}_${py}`, px, py));
    const player = sceneObject(`l${l}_jugador`, 'Explorador', main.explorador, layout.start[0], layout.start[1], {
      character: { mode: 'platformer', speed: 5.2, gravity: 24, jump: 12 },
      collider: { enabled: true, solid: false, width: 0.8, height: 1 },
      cameraFollow: { enabled: true, smooth: 8, offsetX: 0, offsetY: -0.6 },
    });
    objects.push(player);
    layout.coins.forEach(([cx, cy], index) => {
      objects.push(sceneObject(`l${l}_moneda_${index + 1}`, `Moneda ${index + 1}`, main.moneda, cx, cy, {
        collider: { enabled: true, solid: false, width: 0.8, height: 0.8 },
      }));
    });
    objects.push(sceneObject(`l${l}_meta`, `Meta del nivel ${l}`, main.meta, layout.goal[0], layout.goal[1], {
      collider: { enabled: true, solid: false, width: 0.9, height: 1 },
    }));
    scenes.push(buildScene(`nivel_${l}`, `Nivel ${l}`, layout.background, {
      x: layout.start[0] + 2, y: layout.start[1] - 0.5, zoom: 1.25,
    }, player.id, objects));
  }

  const victoriaPlayer = topdownPlayer('victoria_jugador', 4, 5);
  scenes.push(buildScene('victoria', 'Victoria', '#1d4d32', { x: 6, y: 5, zoom: 1.5 }, victoriaPlayer.id, [
    victoriaPlayer,
    sceneObject('victoria_portal', 'Portal de reinicio', main.portal, 8, 5, { collider: SENSOR }),
    sceneObject('victoria_meta', 'Bandera de victoria', main.meta, 2, 5, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
    sceneObject('victoria_arbol', 'Árbol', main.arbol, 10, 7, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
  ]));

  const nodes = [];
  const edges = [];
  const add = (node, ...targets) => {
    nodes.push(node);
    for (const target of targets) edges.push({ a: node.id, b: target });
    return node.id;
  };

  add(ruleNode('regla_puntos_moneda', 'Puntos por moneda', 'action_score', { variable: 'puntos', amount: 1 }));
  for (let l = 1; l <= 2; l++) {
    for (let i = 1; i <= 3; i++) {
      add(
        ruleNode(`regla_moneda_${l}_${i}`, `Tocar moneda ${i} (nivel ${l})`, 'event_contact', { target: `l${l}_moneda_${i}` }),
        'regla_puntos_moneda',
      );
    }
  }
  add(ruleNode('regla_inicio', 'Portal de inicio', 'event_contact', { target: 'inicio_portal' }), 'regla_ir_n1');
  add(ruleNode('regla_ir_n1', 'Ir al nivel 1', 'action_change_scene', { scene: 'nivel_1' }));
  add(ruleNode('regla_meta_n1', 'Meta del nivel 1', 'event_contact', { target: 'l1_meta' }), 'regla_ir_n2');
  add(ruleNode('regla_ir_n2', 'Ir al nivel 2', 'action_change_scene', { scene: 'nivel_2' }));
  add(ruleNode('regla_meta_n2', 'Meta del nivel 2', 'event_contact', { target: 'l2_meta' }), 'regla_ir_victoria');
  add(ruleNode('regla_ir_victoria', 'Ir a la victoria', 'action_change_scene', { scene: 'victoria' }));
  add(ruleNode('regla_reinicio', 'Portal de reinicio', 'event_contact', { target: 'victoria_portal' }), 'regla_volver_inicio');
  add(ruleNode('regla_volver_inicio', 'Volver al inicio', 'action_change_scene', { scene: 'inicio' }));
  layoutRuleGraph(nodes, edges);

  return {
    blankScene: { initialSceneId: 'inicio', activeSceneId: 'inicio', scenes },
    graph: { nodes, edges, variables: { puntos: 0 } },
  };
}

function buildPuzzleSpec(main, alt) {
  const wall = (id, x, y) => sceneObject(id, 'Muro', main.muro, x, y, { collider: SOLID });
  const topdownPlayer = (id, x, y) => sceneObject(id, 'Buscador', main.buscador, x, y, {
    character: { mode: 'topdown', speed: 4.5, gravity: 24, jump: 8.5 },
    collider: { enabled: true, solid: false, width: 0.7, height: 0.7 },
    cameraFollow: { enabled: true, smooth: 7, offsetX: 0, offsetY: 0 },
  });
  const crystal = (id, x, y) => sceneObject(id, 'Cristal', main.cristal, x, y, {
    collider: { enabled: true, solid: false, width: 0.8, height: 0.8 },
  });
  const switchObj = (id, x, y) => sceneObject(id, 'Palanca', main.palanca, x, y, {
    collider: { enabled: true, solid: false, width: 0.8, height: 0.8 },
  });
  const gate = (id, x, y) => sceneObject(id, 'Puerta', main.puerta, x, y, { collider: SOLID });
  const exitObj = (id, x, y) => sceneObject(id, 'Salida', main.salida, x, y, {
    collider: { enabled: true, solid: false, width: 0.9, height: 0.9 },
  });

  const outerWalls = (prefix, xMax = 14, yMax = 10) => {
    const list = [];
    for (let x = 0; x <= xMax; x++) {
      list.push(wall(`${prefix}_muro_sup_${x}`, x, 0));
      list.push(wall(`${prefix}_muro_inf_${x}`, x, yMax));
    }
    for (let y = 1; y < yMax; y++) {
      list.push(wall(`${prefix}_muro_izq_${y}`, 0, y));
      list.push(wall(`${prefix}_muro_der_${y}`, xMax, y));
    }
    return list;
  };

  const scenes = [];
  const inicioPlayer = topdownPlayer('inicio_jugador', 4, 5);
  scenes.push(buildScene('inicio', 'Inicio', '#1b1430', { x: 6, y: 5, zoom: 1.5 }, inicioPlayer.id, [
    inicioPlayer,
    exitObj('inicio_portal', 8, 5),
    sceneObject('inicio_palanca', 'Palanca decorativa', main.palanca, 2, 7, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
    sceneObject('inicio_cristal', 'Cristal decorativo', main.cristal, 10, 3, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
  ]));

  // Nivel 1: tres cristales en la sala izquierda, palanca que aparta la
  // puerta de la columna central y salida al otro lado.
  {
    const objects = outerWalls('n1');
    for (let y = 1; y <= 9; y++) if (y !== 4) objects.push(wall(`n1_divisor_${y}`, 7, y));
    objects.push(gate('n1_puerta', 7, 4));
    const player = topdownPlayer('n1_jugador', 2, 5);
    objects.push(player);
    objects.push(crystal('n1_cristal_1', 2, 2));
    objects.push(crystal('n1_cristal_2', 5, 2));
    objects.push(crystal('n1_cristal_3', 5, 7));
    objects.push(switchObj('n1_palanca', 2, 7));
    objects.push(exitObj('n1_salida', 11, 5));
    scenes.push(buildScene('nivel_1', 'Nivel 1', '#17243d', { x: 7, y: 5, zoom: 1.25 }, player.id, objects));
  }

  // Nivel 2: dos columnas divisorias con sus puertas y palancas.
  {
    const objects = outerWalls('n2');
    for (let y = 1; y <= 9; y++) if (y !== 7) objects.push(wall(`n2_divisor_a_${y}`, 5, y));
    for (let y = 1; y <= 9; y++) if (y !== 3) objects.push(wall(`n2_divisor_b_${y}`, 10, y));
    objects.push(gate('n2_puerta_1', 5, 7));
    objects.push(gate('n2_puerta_2', 10, 3));
    const player = topdownPlayer('n2_jugador', 2, 6);
    objects.push(player);
    objects.push(crystal('n2_cristal_1', 2, 2));
    objects.push(crystal('n2_cristal_2', 3, 5));
    objects.push(crystal('n2_cristal_3', 8, 2));
    objects.push(switchObj('n2_palanca_1', 2, 8));
    objects.push(switchObj('n2_palanca_2', 8, 7));
    objects.push(exitObj('n2_salida', 12, 5));
    scenes.push(buildScene('nivel_2', 'Nivel 2', '#231b3a', { x: 7, y: 5, zoom: 1.25 }, player.id, objects));
  }

  const victoriaPlayer = topdownPlayer('victoria_jugador', 4, 5);
  scenes.push(buildScene('victoria', 'Victoria', '#153a35', { x: 6, y: 5, zoom: 1.5 }, victoriaPlayer.id, [
    victoriaPlayer,
    exitObj('victoria_portal', 8, 5),
    sceneObject('victoria_cristal_1', 'Cristal de victoria', main.cristal, 2, 4, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
    sceneObject('victoria_cristal_2', 'Cristal de victoria', main.cristal, 3, 4, { collider: { enabled: false, solid: false, width: 1, height: 1 } }),
  ]));

  const nodes = [];
  const edges = [];
  const add = (node, ...targets) => {
    nodes.push(node);
    for (const target of targets) edges.push({ a: node.id, b: target });
    return node.id;
  };

  const crystalVars = [];
  for (let l = 1; l <= 2; l++) {
    for (let i = 1; i <= 3; i++) {
      const variable = `n${l}_c${i}`;
      crystalVars.push(variable);
      add(
        ruleNode(`regla_cristal_${l}_${i}`, `Tocar cristal ${i} (nivel ${l})`, 'event_contact', { target: `n${l}_cristal_${i}` }),
        `regla_puntos_${l}_${i}`,
      );
      add(ruleNode(`regla_puntos_${l}_${i}`, `Cristal ${i} del nivel ${l}`, 'action_score', { variable, amount: 1 }));
    }
  }
  add(ruleNode('regla_palanca_n1', 'Tocar palanca 1', 'event_contact', { target: 'n1_palanca' }), 'regla_puerta_n1');
  add(ruleNode('regla_puerta_n1', 'Abrir puerta 1', 'action_move', { target: 'n1_puerta', dx: 0, dy: -2 }));
  add(ruleNode('regla_palanca_n2_a', 'Tocar palanca 2A', 'event_contact', { target: 'n2_palanca_1' }), 'regla_puerta_n2_a');
  add(ruleNode('regla_puerta_n2_a', 'Abrir puerta 2A', 'action_move', { target: 'n2_puerta_1', dx: 0, dy: -2 }));
  add(ruleNode('regla_palanca_n2_b', 'Tocar palanca 2B', 'event_contact', { target: 'n2_palanca_2' }), 'regla_puerta_n2_b');
  add(ruleNode('regla_puerta_n2_b', 'Abrir puerta 2B', 'action_move', { target: 'n2_puerta_2', dx: 0, dy: -2 }));

  add(ruleNode('regla_salida_n1', 'Salida del nivel 1', 'event_contact', { target: 'n1_salida' }), 'regla_paso_n1_c1');
  add(ruleNode('regla_paso_n1_c1', '¿Cristal 1 del nivel 1?', 'condition_variable', { variable: 'n1_c1', op: '>=', value: 1 }), 'regla_paso_n1_c2');
  add(ruleNode('regla_paso_n1_c2', '¿Cristal 2 del nivel 1?', 'condition_variable', { variable: 'n1_c2', op: '>=', value: 1 }), 'regla_paso_n1_c3');
  add(ruleNode('regla_paso_n1_c3', '¿Cristal 3 del nivel 1?', 'condition_variable', { variable: 'n1_c3', op: '>=', value: 1 }), 'regla_ir_n2');
  add(ruleNode('regla_ir_n2', 'Ir al nivel 2', 'action_change_scene', { scene: 'nivel_2' }));

  add(ruleNode('regla_salida_n2', 'Salida del nivel 2', 'event_contact', { target: 'n2_salida' }), 'regla_paso_n2_c1');
  add(ruleNode('regla_paso_n2_c1', '¿Cristal 1 del nivel 2?', 'condition_variable', { variable: 'n2_c1', op: '>=', value: 1 }), 'regla_paso_n2_c2');
  add(ruleNode('regla_paso_n2_c2', '¿Cristal 2 del nivel 2?', 'condition_variable', { variable: 'n2_c2', op: '>=', value: 1 }), 'regla_paso_n2_c3');
  add(ruleNode('regla_paso_n2_c3', '¿Cristal 3 del nivel 2?', 'condition_variable', { variable: 'n2_c3', op: '>=', value: 1 }), 'regla_ir_victoria');
  add(ruleNode('regla_ir_victoria', 'Ir a la victoria', 'action_change_scene', { scene: 'victoria' }));

  add(ruleNode('regla_inicio', 'Portal de inicio', 'event_contact', { target: 'inicio_portal' }), 'regla_ir_n1');
  add(ruleNode('regla_ir_n1', 'Ir al nivel 1', 'action_change_scene', { scene: 'nivel_1' }));

  add(ruleNode('regla_reinicio', 'Portal de reinicio', 'event_contact', { target: 'victoria_portal' }), 'regla_reset_1');
  crystalVars.forEach((variable, index) => {
    const next = index < crystalVars.length - 1 ? `regla_reset_${index + 2}` : 'regla_volver_inicio';
    add(ruleNode(`regla_reset_${index + 1}`, `Reiniciar ${variable}`, 'action_score', { variable, amount: -1 }), next);
  });
  add(ruleNode('regla_volver_inicio', 'Volver al inicio', 'action_change_scene', { scene: 'inicio' }));
  layoutRuleGraph(nodes, edges);

  return {
    blankScene: { initialSceneId: 'inicio', activeSceneId: 'inicio', scenes },
    graph: {
      nodes,
      edges,
      variables: Object.fromEntries(crystalVars.map((variable) => [variable, 0])),
    },
  };
}

function frameMap(sheet) {
  const names = sheet.frameNames;
  return {
    explorador: names[0],
    bloque: names[1],
    meta: names[2],
    moneda: names[3],
    portal: names[4],
    arbol: names[5],
    buscador: names[0],
    muro: names[1],
    cristal: names[2],
    salida: names[3],
    palanca: names[4],
    puerta: names[5],
  };
}

// Construye el contenido de proyecto .probon de uno de los dos juegos usando
// las funciones públicas del proyecto 2D vacío (BlankGame y ResourceLibrary).
export function buildLearnGameContent(gameId, baseContent = {}) {
  const meta = learnGameMeta(gameId);
  if (!meta) throw new Error('Juego para aprender desconocido.');
  const frames = meta.id === 'platformer' ? PLATFORMER_FRAMES : PUZZLE_FRAMES;
  const prefix = meta.id === 'platformer' ? 'amber_' : 'lun_';
  const mainSheet = buildSheet(frames, prefix, meta.id === 'platformer' ? PLATFORMER_PALETTE : PUZZLE_PALETTE);
  const altSheet = buildSheet(frames, `alt_${prefix}`, meta.id === 'platformer' ? PLATFORMER_ALT_PALETTE : PUZZLE_ALT_PALETTE);
  const library = new ResourceLibrary();
  library.addItem({
    type: 'image',
    name: 'Gráficos del juego',
    kind: 'aseprite',
    dataUrl: mainSheet.dataUrl,
    jsonText: mainSheet.jsonText,
    jsonName: 'graficos.json',
    atlasName: 'graficos-juego',
    width: mainSheet.width,
    height: mainSheet.height,
    frameNames: mainSheet.frameNames,
  });
  library.addItem({
    type: 'image',
    name: 'Gráficos alternativos',
    kind: 'aseprite',
    dataUrl: altSheet.dataUrl,
    jsonText: altSheet.jsonText,
    jsonName: 'graficos-alternativos.json',
    atlasName: 'graficos-alternativos',
    width: altSheet.width,
    height: altSheet.height,
    frameNames: altSheet.frameNames,
  });
  const main = frameMap(mainSheet);
  const altNames = altSheet.frameNames;
  const alt = {
    explorador: altNames[0], bloque: altNames[1], meta: altNames[2], moneda: altNames[3], portal: altNames[4], arbol: altNames[5],
    buscador: altNames[0], muro: altNames[1], cristal: altNames[2], salida: altNames[3], palanca: altNames[4], puerta: altNames[5],
  };
  const built = meta.id === 'platformer' ? buildPlatformerSpec(main, alt) : buildPuzzleSpec(main, alt);

  // Normaliza y valida escenas, reglas y acciones con la API pública del 2D vacío.
  const game = new BlankGame({});
  game.applyScene(built.blankScene);
  game.setRuleGraph(built.graph);
  game.setActionBindings(defaultProjectActions());
  const blankScene = game.getScene();
  const graph = game.getRuleGraph();
  const actions = game.getActionBindings();

  return {
    ...baseContent,
    name: cleanGuideText(baseContent.name, 40) || meta.defaultName,
    mode: 'blank',
    learnGame: meta.id,
    blankScene,
    graph,
    actions,
    resources: library.toJSON(),
    atlasImports: [],
    customMod: '',
    engineCode: '',
  };
}
