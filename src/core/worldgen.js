// Generación procedural determinista de Probon.
// Sólo depende de funciones enteras: mismo seed + coordenadas => mismo chunk.
import { fbmQ15, noiseQ15, moistureQ15, hash2 } from './rng.js';

export const CHUNK_SIZE = 32;
export const TILE_COUNT = CHUNK_SIZE * CHUNK_SIZE;

export const Tile = Object.freeze({
  DeepWater: 0,
  Water: 1,
  Sand: 2,
  Grass: 3,
  Forest: 4,
  Stone: 5,
  Snow: 6,
  Path: 7,
  WoodFloor: 8,
  StoneFloor: 9,
  Wall: 10,
  Mud: 11,
  Lava: 12,
  Swamp: 13,
});

export const TILE_DEFS = [
  { id: 0, name: 'Aguas profundas', solid: true, water: true },
  { id: 1, name: 'Agua', solid: true, water: true },
  { id: 2, name: 'Arena', solid: false },
  { id: 3, name: 'Pradera', solid: false },
  { id: 4, name: 'Bosque', solid: false },
  { id: 5, name: 'Roca', solid: false },
  { id: 6, name: 'Nieve', solid: false },
  { id: 7, name: 'Sendero', solid: false },
  { id: 8, name: 'Suelo de madera', solid: false },
  { id: 9, name: 'Suelo de piedra', solid: false },
  { id: 10, name: 'Muro', solid: true, wall: true },
  { id: 11, name: 'Lodo', solid: false, liquid: 'mud' },
  { id: 12, name: 'Lava', solid: false, liquid: 'lava' },
  { id: 13, name: 'Ciénaga', solid: false, liquid: 'swamp' },
];

export function isSolidTile(tile) {
  return tile === 0 || tile === 1 || tile === 10;
}

function rawHeightQ15(seed, tx, ty) {
  // Continentes suaves a gran escala + detalle local.
  const continent = fbmQ15((seed ^ 0x13579bdf) | 0, tx, ty, 128, 3);
  const detail = fbmQ15((seed ^ 0x2468ace1) | 0, tx, ty, 32, 2);
  let h = Math.trunc((continent * 0.8 + detail * 0.2));
  // Isla inicial: garantiza una zona jugable junto al origen y se desvanece
  // suavemente; al usar coordenadas absolutas no rompe la continuidad.
  const dx = tx;
  const dy = ty;
  const dist2 = dx * dx + dy * dy;
  const R = 110;
  if (dist2 < R * R) {
    const d = Math.sqrt(dist2);
    const falloff = 1 - d / R;
    const boost = Math.trunc(falloff * falloff * 22000);
    h += boost;
  }
  return h | 0;
}

// tile base (sin deltas) en coordenadas absolutas
export function baseTileAt(seed, tx, ty) {
  const h = rawHeightQ15(seed, tx, ty);
  if (h < -6500) return Tile.DeepWater;
  if (h < 250) return Tile.Water;
  if (h < 2600) return Tile.Sand;
  if (h < 12500) {
    const m = moistureQ15((seed ^ 0x5eed1234) | 0, tx, ty);
    return m > 500 ? Tile.Forest : Tile.Grass;
  }
  if (h < 18500) return Tile.Stone;
  return Tile.Snow;
}

export function elevationAt(seed, tx, ty) {
  return rawHeightQ15(seed, tx, ty);
}

export function generateChunkTiles(seed, cx, cy) {
  const tiles = new Uint8Array(TILE_COUNT);
  const ox = cx * CHUNK_SIZE;
  const oy = cy * CHUNK_SIZE;
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      tiles[y * CHUNK_SIZE + x] = baseTileAt(seed, ox + x, oy + y);
    }
  }
  return tiles;
}

// Recursos deterministas por tile. Null si no hay recurso.
// kind: tree, pine, rock, ore, bush, fiber, flower, mushroom
export function resourceKindAt(seed, tx, ty) {
  const tile = baseTileAt(seed, tx, ty);
  if (tile < Tile.Sand || tile > Tile.Snow) return null;
  // Zona de inicio despejada para que el jugador vea y aprenda.
  if (Math.abs(tx) <= 3 && Math.abs(ty) <= 3) return null;
  const h = hash2((seed ^ 0x71c0ffee) | 0, tx, ty);
  const r = (h & 0xffff) / 65536;
  if (tile === Tile.Forest) {
    if (r < 0.07) return { kind: 'tree', hp: 4, item: 'wood', amount: 2, radius: 0.22 };
    if (r < 0.085) return { kind: 'bush', hp: 2, item: 'berry', amount: 2, radius: 0.2 };
    if (r < 0.095) return { kind: 'fiber', hp: 1, item: 'fiber', amount: 1, radius: 0.16 };
    if (r < 0.102) return { kind: 'mushroom', hp: 1, item: 'mushroom', amount: 1, radius: 0.12 };
  } else if (tile === Tile.Grass) {
    if (r < 0.018) return { kind: 'tree', hp: 3, item: 'wood', amount: 2, radius: 0.2 };
    if (r < 0.035) return { kind: 'rock', hp: 3, item: 'stone', amount: 2, radius: 0.22 };
    if (r < 0.05) return { kind: 'bush', hp: 2, item: 'berry', amount: 2, radius: 0.18 };
    if (r < 0.062) return { kind: 'fiber', hp: 1, item: 'fiber', amount: 1, radius: 0.15 };
    if (r < 0.067) return { kind: 'flower', hp: 1, item: 'fiber', amount: 1, radius: 0.12 };
  } else if (tile === Tile.Stone) {
    if (r < 0.075) return { kind: 'rock', hp: 4, item: 'stone', amount: 2, radius: 0.25 };
    if (r < 0.11) return { kind: 'ore', hp: 5, item: 'copperOre', amount: 1, radius: 0.23 };
    if (r < 0.117) return { kind: 'pine', hp: 3, item: 'wood', amount: 2, radius: 0.18 };
  } else if (tile === Tile.Snow) {
    if (r < 0.018) return { kind: 'pine', hp: 3, item: 'wood', amount: 2, radius: 0.18 };
    if (r < 0.028) return { kind: 'rock', hp: 4, item: 'stone', amount: 2, radius: 0.22 };
  } else if (tile === Tile.Sand) {
    if (r < 0.01) return { kind: 'rock', hp: 3, item: 'stone', amount: 1, radius: 0.2 };
    if (r < 0.016) return { kind: 'fiber', hp: 1, item: 'fiber', amount: 1, radius: 0.13 };
  }
  return null;
}

export function hashTile(seed, tx, ty) {
  return hash2(seed, tx, ty);
}

export function spawnTile(seed) {
  // Busca en espiral el primer tile de tierra cercano al origen.
  for (let r = 0; r <= 90; r++) {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== r) continue;
        const t = baseTileAt(seed, x, y);
        if (t !== Tile.Water && t !== Tile.DeepWater && t !== Tile.Stone && t !== Tile.Snow) {
          return { x, y };
        }
      }
    }
  }
  return { x: 0, y: 0 };
}
