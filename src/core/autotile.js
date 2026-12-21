// Autotiling 2D de Probon: reglas por grupo de terreno y máscara canónica de
// 8 vecinos (47 variantes blob: lados + esquinas interiores).
import { Tile } from './worldgen.js';

export const AUTOTILE_GROUPS = ['grass', 'forest', 'path', 'water', 'wall'];

export const AUTOTILE_NAMES = {
  grass: 'Pradera',
  forest: 'Bosque',
  path: 'Sendero',
  water: 'Agua',
  wall: 'Muro',
};

// Orden de bits: N=1, E=2, S=4, W=8, NE=16, SE=32, SW=64, NW=128.
export const NEIGHBOR_OFFSETS = [
  [0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8],
  [1, -1, 16], [1, 1, 32], [-1, 1, 64], [-1, -1, 128],
];

export function defaultAutotileRules() {
  return {
    grass: {
      id: 'grass', name: AUTOTILE_NAMES.grass, tile: Tile.Grass, enabled: true,
      connects: [Tile.Grass],
    },
    forest: {
      id: 'forest', name: AUTOTILE_NAMES.forest, tile: Tile.Forest, enabled: true,
      connects: [Tile.Forest],
    },
    path: {
      id: 'path', name: AUTOTILE_NAMES.path, tile: Tile.Path, enabled: true,
      connects: [Tile.Path],
    },
    water: {
      id: 'water', name: AUTOTILE_NAMES.water, tile: Tile.Water, enabled: true,
      connects: [Tile.Water, Tile.DeepWater],
    },
    wall: {
      id: 'wall', name: AUTOTILE_NAMES.wall, tile: Tile.Wall, enabled: true,
      connects: [Tile.Wall],
    },
  };
}

export function normalizeAutotileRules(rules) {
  const defaults = defaultAutotileRules();
  const out = {};
  for (const id of AUTOTILE_GROUPS) {
    const src = rules && rules[id] ? rules[id] : defaults[id];
    const def = defaults[id];
    const hasConnects = Array.isArray(src.connects);
    const connects = hasConnects ? src.connects : def.connects;
    const clean = [];
    for (const v of connects) {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 0 && n <= 10 && !clean.includes(n)) clean.push(n);
    }
    out[id] = {
      id,
      name: src.name || def.name,
      tile: Number.isInteger(Number(src.tile)) && Number(src.tile) >= 0 && Number(src.tile) <= 10
        ? Number(src.tile) : def.tile,
      enabled: src.enabled !== false,
      connects: hasConnects ? clean : def.connects.slice(),
    };
  }
  return out;
}

// Una esquina sólo cuenta si sus dos lados adyacentes están conectados.
// Esto reduce las 256 combinaciones de 8 bits a las 47 variantes blob.
export function canonicalAutotileMask(mask) {
  mask &= 0xff;
  if (!(mask & 1) || !(mask & 2)) mask &= ~16;   // NE necesita N y E
  if (!(mask & 4) || !(mask & 2)) mask &= ~32;   // SE necesita S y E
  if (!(mask & 4) || !(mask & 8)) mask &= ~64;   // SW necesita S y W
  if (!(mask & 1) || !(mask & 8)) mask &= ~128;  // NW necesita N y W
  return mask;
}

let _canonicalMasksCache = null;
export function canonicalAutotileMasks() {
  if (_canonicalMasksCache) return _canonicalMasksCache;
  const masks = [];
  for (let m = 0; m < 256; m++) if (canonicalAutotileMask(m) === m) masks.push(m);
  _canonicalMasksCache = masks;
  return masks;
}

export function autotileFrameName(groupId, mask) {
  return `auto_${groupId}_${canonicalAutotileMask(mask)}`;
}

export function ruleForTile(rules, tile) {
  if (!rules) return null;
  for (const id of AUTOTILE_GROUPS) {
    const r = rules[id];
    if (r && r.enabled && r.tile === tile) return r;
  }
  return null;
}

export function computeAutotileMask(getTile, tx, ty, connects) {
  let mask = 0;
  for (const [dx, dy, bit] of NEIGHBOR_OFFSETS) {
    const t = getTile(tx + dx, ty + dy);
    if (t !== undefined && t !== null && connects.has(t)) mask |= bit;
  }
  return canonicalAutotileMask(mask);
}

export function autotileFrameFor(rules, getTile, tx, ty, tile) {
  const rule = ruleForTile(rules, tile);
  if (!rule) return null;
  const connects = new Set(rule.connects);
  if (!connects.has(tile)) return null;
  return autotileFrameName(rule.id, computeAutotileMask(getTile, tx, ty, connects));
}

// Variante eficiente: usa la rejilla con borde ya muestreada por el render.
export function autotileFrameForGrid(rules, tile, grid, cols, cx, cy) {
  const rule = ruleForTile(rules, tile);
  if (!rule) return null;
  const connects = rule.connects;
  if (!connects.includes(tile)) return null;
  let mask = 0;
  for (const [dx, dy, bit] of NEIGHBOR_OFFSETS) {
    const nx = cx + dx, ny = cy + dy;
    const t = grid[ny * cols + nx];
    if (t !== undefined && connects.includes(t)) mask |= bit;
  }
  return autotileFrameName(rule.id, canonicalAutotileMask(mask));
}

export function parseConnectsText(text) {
  const out = [];
  for (const part of String(text || '').split(/[^0-9]+/)) {
    if (part === '') continue;
    const n = Number(part);
    if (Number.isInteger(n) && n >= 0 && n <= 10 && !out.includes(n)) out.push(n);
  }
  return out;
}
