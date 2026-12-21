// Reglas Wang de dos bordes (dos terrenos) para transiciones de biomas en 2D.
// El terreno base recibe el terreno de borde en los lados N/E/S/W donde el
// vecino es de borde; las 16 máscaras cubren lados, esquinas y transiciones.
import { Tile } from './worldgen.js';

export const WANG_MASKS = 16;

export const WANG_DIRS = [
  { key: 'N', dx: 0, dy: -1, bit: 1 },
  { key: 'E', dx: 1, dy: 0, bit: 2 },
  { key: 'S', dx: 0, dy: 1, bit: 4 },
  { key: 'W', dx: -1, dy: 0, bit: 8 },
];

// Índice = id de Tile; coincide con los tipos que sabe dibujar el atlas.
export const WANG_TILE_KINDS = [
  'deep', 'water', 'sand', 'grass', 'forest', 'stone',
  'snow', 'path', 'wood', 'flagstone', 'wall',
];

function validTile(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < WANG_TILE_KINDS.length ? n : fallback;
}

export function defaultWangRules() {
  return { enabled: false, baseTile: Tile.Grass, edgeTile: Tile.Sand };
}

export function normalizeWangRules(raw) {
  const def = defaultWangRules();
  const src = raw && typeof raw === 'object' ? raw : {};
  let baseTile = validTile(src.baseTile, def.baseTile);
  let edgeTile = validTile(src.edgeTile, def.edgeTile);
  if (baseTile === edgeTile) {
    const alt = WANG_TILE_KINDS.findIndex((_, i) => i !== baseTile);
    if (alt >= 0) edgeTile = alt;
    else edgeTile = baseTile;
  }
  return { enabled: src.enabled === true, baseTile, edgeTile };
}

export function wangFrameName(baseTile, edgeTile, mask) {
  return `wang_${Number(baseTile) | 0}_${Number(edgeTile) | 0}_${mask & 15}`;
}

export function computeWangMask(getTile, tx, ty, edgeTile) {
  let mask = 0;
  for (const d of WANG_DIRS) {
    const t = getTile(tx + d.dx, ty + d.dy);
    if (t === edgeTile) mask |= d.bit;
  }
  return mask;
}

export function wangFrameForGrid(rule, tile, grid, cols, cx, cy) {
  if (!rule || !rule.enabled) return null;
  if (!Number.isInteger(rule.baseTile) || !Number.isInteger(rule.edgeTile)) return null;
  if (rule.baseTile === rule.edgeTile) return null;
  if (tile !== rule.baseTile) return null;
  let mask = 0;
  for (const d of WANG_DIRS) {
    const nx = cx + d.dx;
    const ny = cy + d.dy;
    if (nx < 0 || ny < 0) continue;
    if (grid[ny * cols + nx] === rule.edgeTile) mask |= d.bit;
  }
  if (mask === 0) return null;
  return wangFrameName(rule.baseTile, rule.edgeTile, mask);
}
