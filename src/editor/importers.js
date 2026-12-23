// Importadores de datos para el editor de Probon. No son dependencias del
// núcleo: convierten formatos externos a la API del juego.
import { Tile } from '../core/worldgen.js';

const TILE_BY_INDEX = [Tile.Grass, Tile.Forest, Tile.Sand, Tile.Stone, Tile.Snow, Tile.Path, Tile.WoodFloor, Tile.StoneFloor, Tile.Water, Tile.DeepWater];

function decodeTiledData(data) {
  if (Array.isArray(data)) return data.map(Number);
  if (typeof data === 'string') {
    if (data.includes(',')) return data.split(',').map((x) => Number(x.trim()) || 0);
    try {
      const bin = atob(data);
      const out = [];
      for (let i = 0; i + 3 < bin.length; i += 4) {
        out.push((bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0);
      }
      return out;
    } catch (err) { return []; }
  }
  return [];
}

function mapGid(gid) {
  if (!gid) return null;
  const n = Number(gid) >>> 0;
  if (n >= 1 && n <= TILE_BY_INDEX.length) return TILE_BY_INDEX[(n - 1) % TILE_BY_INDEX.length];
  return TILE_BY_INDEX[(Math.abs(n) - 1) % TILE_BY_INDEX.length];
}

function applyGrid(game, width, height, getValue, label) {
  if (!game || !game.engine) throw new Error('El juego no está inicializado');
  const player = game._entityTile(game.playerId);
  const ox = player.tx - Math.floor(width / 2);
  const oy = player.ty - Math.floor(height / 2);
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = getValue(x, y);
      if (v === null || v === undefined) continue;
      const tile = mapGid(v);
      if (tile === null) continue;
      game.world.setTile(ox + x, oy + y, tile);
      count++;
    }
  }
  game._hudDirty = true;
  return `${label}: ${count} tiles aplicados alrededor del jugador (${ox},${oy}).`;
}

export function importTiled(json, game) {
  if (!json || !Array.isArray(json.layers)) throw new Error('Tiled: faltan layers');
  const layer = json.layers.find((l) => l.type === 'tilelayer' && (Array.isArray(l.data) || typeof l.data === 'string'));
  if (!layer) throw new Error('Tiled: no hay una capa de tiles con data');
  const w = Number(layer.width) || Number(json.width) || 0;
  const h = Number(layer.height) || Number(json.height) || 0;
  if (!w || !h) throw new Error('Tiled: capa sin width/height');
  const data = decodeTiledData(layer.data);
  return applyGrid(game, w, h, (x, y) => data[y * w + x] || 0, `Tiled "${layer.name || 'capa'}"`);
}

export function importLdtk(json, game) {
  if (!json || !Array.isArray(json.levels) || !json.levels.length) throw new Error('LDtk: faltan levels');
  const level = json.levels[0];
  const layers = level.layerInstances || [];
  for (const layer of layers) {
    let grid = null, w = 0, h = 0;
    if (Array.isArray(layer.intGridCsv) && layer.__gridSize) {
      w = layer.__cWid || layer.__gridSize;
      h = layer.__cHei || 0;
      // LDtk aporta __cWid/__cHei y la rejilla en csv cuando existe.
      if (!w || !h) {
        w = Math.round((layer.__cWid || layer.__cHei || 0));
      }
      if (Array.isArray(layer.intGrid)) {
        grid = layer.intGrid;
      } else if (layer.intGridCsv.length) {
        const size = layer.__gridSize * (layer.__cWid || layer.__cHei || 1);
        w = layer.__cWid || Math.round(Math.sqrt(layer.intGridCsv.length)) || 1;
        h = layer.__cHei || Math.max(1, Math.round(layer.intGridCsv.length / w));
      }
    }
    if (Array.isArray(layer.intGrid)) {
      grid = layer.intGrid;
      w = layer.__cWid || layer.__gridWid || 1;
      h = layer.__cHei || layer.__gridHei || 1;
    } else if (Array.isArray(layer.grid)) {
      grid = layer.grid;
      w = layer.__cWid || layer.grid[0]?.length || 1;
      h = layer.__cHei || layer.grid.length || 1;
    }
    if (Array.isArray(layer.intGridCsv)) {
      const arr = layer.intGridCsv;
      const size = Math.max(1, arr.length);
      const width = layer.__cWid || layer.__gridWid || Math.round(Math.sqrt(size)) || 1;
      const height = layer.__cHei || layer.__gridHei || Math.max(1, Math.round(size / width));
      return applyGrid(game, width, height, (x, y) => arr[y * width + x] || 0, `LDtk "${layer.__identifier || layer.__type || 'capa'}"`);
    }
    if (grid) {
      if (Array.isArray(grid) && Array.isArray(grid[0])) {
        return applyGrid(game, w || grid[0].length, h || grid.length, (x, y) => grid[y][x], `LDtk "${layer.__identifier || layer.__type || 'capa'}"`);
      }
      return applyGrid(game, w, h, (x, y) => grid[y * w + x], `LDtk "${layer.__identifier || layer.__type || 'capa'}"`);
    }
  }
  throw new Error('LDtk: no se encontró una capa de rejilla/intGrid');
}

export function importAseprite(json, game) {
  const frames = json.frames && !Array.isArray(json.frames) ? Object.keys(json.frames) : Array.isArray(json.frames) ? json.frames : [];
  if (!frames.length) throw new Error('Aseprite: faltan frames');
  if (game) game.importedAseprite = { frameCount: frames.length, meta: json.meta || null };
  return `Aseprite: ${frames.length} frames leídos (metadatos para animación).`;
}

export function importTexturePacker(json, game) {
  const frames = json.frames && !Array.isArray(json.frames) ? Object.keys(json.frames) : Array.isArray(json.frames) ? json.frames : [];
  if (!frames.length) throw new Error('TexturePacker: faltan frames');
  if (game) game.importedAtlas = { frameCount: frames.length, meta: json.meta || null };
  return `TexturePacker: ${frames.length} frames de atlas leídos (metadatos).`;
}

const ATLAS_KIND_LABELS = { aseprite: 'Aseprite', texturepacker: 'TexturePacker', grid: 'Cuadrícula' };

// La vista previa, el registro y el .probon comparten los mismos rectángulos.
// Se conserva la celda completa, incluidos sus píxeles transparentes.
export function gridAtlas(image, { prefix, columns, rows, margin = 0, spacing = 0 }) {
  const width = image.naturalWidth ?? image.width;
  const height = image.naturalHeight ?? image.height;
  const name = String(prefix || '').trim();
  if (!name) throw new Error('Escribe un nombre para los frames.');
  if (![columns, rows].every((n) => Number.isSafeInteger(n) && n > 0)) {
    throw new Error('Columnas y filas deben ser enteros mayores que cero.');
  }
  if (![margin, spacing].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Margen y separación deben ser píxeles enteros no negativos.');
  }
  const w = (width - 2 * margin - (columns - 1) * spacing) / columns;
  const h = (height - 2 * margin - (rows - 1) * spacing) / rows;
  if (w < 1 || h < 1) throw new Error('No queda espacio para las celdas. Revisa el margen y la separación.');
  if (!Number.isInteger(w) || !Number.isInteger(h)) {
    throw new Error(`El PNG de ${width}×${height} no se divide en ${columns}×${rows} celdas enteras. Revisa el margen y la separación.`);
  }
  if (columns * rows > 1024) throw new Error('La vista previa admite hasta 1024 celdas por hoja.');
  const frames = Array.from({ length: columns * rows }, (_, i) => ({
    filename: `${name}_${String(i + 1).padStart(2, '0')}`,
    frame: { x: margin + (i % columns) * (w + spacing), y: margin + Math.floor(i / columns) * (h + spacing), w, h },
  }));
  return { meta: { size: { w: width, h: height }, grid: { prefix: name, columns, rows, margin, spacing } }, frames };
}

// Valida un JSON de frames de Aseprite/TexturePacker contra el tamaño real del
// PNG y devuelve las regiones normalizadas para registrarlas en el atlas.
export function validateExternalAtlas(kind, json, image) {
  const label = ATLAS_KIND_LABELS[kind];
  if (!label) throw new Error(`Atlas externo: formato no soportado "${kind}".`);
  if (!json || typeof json !== 'object') throw new Error(`${label}: el JSON debe ser un objeto.`);
  const iw = Math.round(Number(image?.naturalWidth ?? image?.width ?? 0));
  const ih = Math.round(Number(image?.naturalHeight ?? image?.height ?? 0));
  if (!(iw > 0) || !(ih > 0)) throw new Error(`${label}: el PNG no tiene dimensiones válidas.`);
  const meta = json.meta && typeof json.meta === 'object' ? json.meta : null;
  if (kind === 'grid') {
    if (!meta?.grid) throw new Error('Faltan los ajustes de la cuadrícula.');
    const expected = gridAtlas(image, meta.grid);
    if (!Array.isArray(json.frames) || json.frames.length !== expected.frames.length ||
        expected.frames.some(({ filename, frame }, i) => {
          const cell = json.frames[i];
          return cell?.filename !== filename || ['x', 'y', 'w', 'h'].some((k) => frame[k] !== cell.frame?.[k]);
        })) throw new Error('Los frames no coinciden con la cuadrícula del PNG.');
  }
  if (meta && meta.size !== undefined) {
    const mw = Number(meta.size?.w ?? meta.size?.width);
    const mh = Number(meta.size?.h ?? meta.size?.height);
    if (!Number.isFinite(mw) || !Number.isFinite(mh) || mw <= 0 || mh <= 0) {
      throw new Error(`${label}: meta.size del JSON no tiene dimensiones válidas.`);
    }
    if (Math.round(mw) !== iw || Math.round(mh) !== ih) {
      throw new Error(`${label}: el PNG mide ${iw}×${ih}, pero el JSON declara ${Math.round(mw)}×${Math.round(mh)}; revisa tamaño y márgenes.`);
    }
  }
  const src = json.frames;
  const entries = [];
  if (Array.isArray(src)) {
    src.forEach((entry, i) => {
      if (!entry || typeof entry !== 'object') throw new Error(`${label}: frame ${i + 1} inválido.`);
      const name = entry.filename || entry.name || '';
      if (!name) throw new Error(`${label}: el frame ${i + 1} no tiene "filename".`);
      entries.push({ name: String(name), entry });
    });
  } else if (src && typeof src === 'object') {
    for (const [name, entry] of Object.entries(src)) {
      if (!entry || typeof entry !== 'object') throw new Error(`${label}: frame "${name}" inválido.`);
      entries.push({ name: String(entry.filename || name), entry });
    }
  } else {
    throw new Error(`${label}: el JSON no contiene "frames".`);
  }
  if (!entries.length) throw new Error(`${label}: el JSON no contiene frames.`);
  const frames = [];
  const seen = new Set();
  for (const { name, entry } of entries) {
    if (seen.has(name)) throw new Error(`${label}: frame duplicado "${name}".`);
    seen.add(name);
    const rect = entry.frame && typeof entry.frame === 'object' ? entry.frame : null;
    if (!rect) throw new Error(`${label}: el frame "${name}" no tiene el rectángulo "frame".`);
    const x = Number(rect.x), y = Number(rect.y), w = Number(rect.w), h = Number(rect.h);
    if (![x, y, w, h].every(Number.isFinite)) {
      throw new Error(`${label}: el frame "${name}" tiene un rectángulo frame inválido (x, y, w, h).`);
    }
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(w) || !Number.isInteger(h)) {
      throw new Error(`${label}: el frame "${name}" debe tener coordenadas enteras (${x},${y} ${w}×${h}).`);
    }
    if (w <= 0 || h <= 0) throw new Error(`${label}: el frame "${name}" tiene tamaño inválido (${w}×${h}).`);
    if (x < 0 || y < 0) throw new Error(`${label}: el frame "${name}" tiene márgenes negativos (${x}, ${y}).`);
    if (x + w > iw || y + h > ih) {
      throw new Error(`${label}: el frame "${name}" (${x},${y} ${w}×${h}) se sale del PNG ${iw}×${ih}; revisa tamaño y márgenes.`);
    }
    if (entry.rotated) {
      throw new Error(`${label}: el frame "${name}" está rotado (rotated=true); vuelve a exportar el atlas sin rotación.`);
    }
    const sss = entry.spriteSourceSize;
    const ss = entry.sourceSize;
    if (sss && typeof sss === 'object' && ss && typeof ss === 'object') {
      const ox = Number(sss.x), oy = Number(sss.y), ow = Number(sss.w), oh = Number(sss.h);
      const tw = Number(ss.w), th = Number(ss.h);
      if (![ox, oy, ow, oh, tw, th].every(Number.isFinite) || ox < 0 || oy < 0 || ow <= 0 || oh <= 0 || tw <= 0 || th <= 0) {
        throw new Error(`${label}: el frame "${name}" tiene márgenes de recorte inválidos (spriteSourceSize/sourceSize).`);
      }
      if (ox + ow > tw || oy + oh > th) {
        throw new Error(`${label}: el frame "${name}" se sale de su sourceSize ${tw}×${th}; revisa márgenes de recorte.`);
      }
    }
    frames.push({ name, x, y, w, h });
  }
  return { frames, meta, width: iw, height: ih };
}

// Reimporta un PNG + JSON de Aseprite/TexturePacker en el atlas del motor y
// refresca textura/normales en el renderer. Devuelve un resumen con nombres.
export function importAtlasSheet(kind, jsonOrText, image, engine, game) {
  const label = ATLAS_KIND_LABELS[kind];
  if (!label) throw new Error(`Atlas externo: formato no soportado "${kind}".`);
  if (!engine || !engine.atlas || typeof engine.atlas.registerExternalFrames !== 'function') {
    throw new Error('Atlas externo: el motor no tiene un atlas inicializado.');
  }
  let json = jsonOrText;
  if (typeof jsonOrText === 'string') {
    try { json = JSON.parse(jsonOrText); } catch (err) { throw new Error(`JSON inválido: ${err.message}`); }
  }
  const parsed = validateExternalAtlas(kind, json, image);
  const result = engine.atlas.registerExternalFrames(image, parsed.frames);
  if (engine.renderer && typeof engine.renderer.refreshAtlas === 'function') engine.renderer.refreshAtlas();
  const info = {
    frameCount: parsed.frames.length,
    meta: parsed.meta || null,
    names: parsed.frames.map((f) => f.name),
    size: { w: parsed.width, h: parsed.height },
  };
  if (game) {
    if (kind === 'aseprite') game.importedAseprite = info;
    else game.importedAtlas = info;
    game._hudDirty = true;
  }
  return {
    ...result,
    kind,
    label,
    names: info.names,
    frameCount: info.frameCount,
    width: parsed.width,
    height: parsed.height,
    meta: info.meta,
    message: `${label}: ${info.frameCount} frames en el atlas (${result.added} nuevos, ${result.updated} reimportados); textura y mapa de normales regenerados.`,
  };
}

export function importJsonByKind(kind, text, game) {
  let json;
  try { json = JSON.parse(text); } catch (err) { throw new Error(`JSON inválido: ${err.message}`); }
  if (kind === 'tiled') return importTiled(json, game);
  if (kind === 'ldtk') return importLdtk(json, game);
  if (kind === 'aseprite') return importAseprite(json, game);
  if (kind === 'texturepacker') return importTexturePacker(json, game);
  throw new Error(`Formato no soportado por los importadores de datos: ${kind}`);
}
