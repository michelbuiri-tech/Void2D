// Líquidos por datos: una tabla configurable (agua, lodo, lava, ciénaga) y el
// estado del cuerpo en cada paso fijo: seco, mojado, nadando y sumergido.
import { Tile } from './worldgen.js';

export const LIQUID_STATES = Object.freeze({
  DRY: 'dry',
  WET: 'wet',
  SWIMMING: 'swimming',
  SUBMERGED: 'submerged',
});

export function createDefaultLiquidTable() {
  return [
    {
      id: 'water', name: 'Agua',
      tiles: [Tile.Water, Tile.DeepWater], deepTiles: [Tile.DeepWater],
      color: '#2e9198', swimSpeed: 0.62, drag: 0.55, wetTime: 4, damage: 0, deepDamage: 1.5,
    },
    {
      id: 'mud', name: 'Lodo',
      tiles: [Tile.Mud], deepTiles: [],
      color: '#5b4430', swimSpeed: 0.42, drag: 0.3, wetTime: 6, damage: 0, deepDamage: 0,
    },
    {
      id: 'lava', name: 'Lava',
      tiles: [Tile.Lava], deepTiles: [],
      color: '#e05a1c', swimSpeed: 0.4, drag: 0.5, wetTime: 0, damage: 8, deepDamage: 14,
    },
    {
      id: 'swamp', name: 'Ciénaga',
      tiles: [Tile.Swamp], deepTiles: [],
      color: '#446a4a', swimSpeed: 0.48, drag: 0.35, wetTime: 5, damage: 0.5, deepDamage: 1,
    },
  ];
}

function finiteNumber(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function tileList(raw) {
  const out = [];
  for (const value of Array.isArray(raw) ? raw : []) {
    const n = Math.trunc(Number(value));
    if (Number.isFinite(n) && n >= 0 && n <= 255 && !out.includes(n)) out.push(n);
  }
  return out;
}

export function normalizeLiquidTable(raw) {
  const source = Array.isArray(raw) ? raw : null;
  if (!source) return createDefaultLiquidTable();
  const out = [];
  const seenIds = new Set();
  const usedTiles = new Map();
  for (const entry of source.slice(0, 16)) {
    if (!entry || typeof entry !== 'object') continue;
    const id = String(entry.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 24);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    const tiles = tileList(entry.tiles).filter((t) => !usedTiles.has(t));
    for (const t of tiles) usedTiles.set(t, id);
    const deepTiles = tileList(entry.deepTiles).filter((t) => tiles.includes(t));
    out.push({
      id,
      name: String(entry.name || id).trim().slice(0, 40) || id,
      tiles,
      deepTiles,
      color: /^#[0-9a-fA-F]{6}$/.test(String(entry.color || '')) ? String(entry.color) : '#2e9198',
      swimSpeed: finiteNumber(entry.swimSpeed, 0.6, 0.05, 1.5),
      drag: finiteNumber(entry.drag, 0.5, 0, 1),
      wetTime: finiteNumber(entry.wetTime, 3, 0, 60),
      damage: finiteNumber(entry.damage, 0, 0, 100),
      deepDamage: finiteNumber(entry.deepDamage, entry.damage ?? 0, 0, 100),
    });
  }
  return out;
}

export class LiquidSystem {
  constructor(table = null) {
    this.setTable(table);
  }

  setTable(table) {
    this.table = normalizeLiquidTable(table);
    this.byTile = new Map();
    for (const liquid of this.table) {
      for (const tile of liquid.tiles) this.byTile.set(tile, liquid);
    }
    return this.table;
  }

  toJSON() {
    return this.table.map((liquid) => ({ ...liquid, tiles: liquid.tiles.slice(), deepTiles: liquid.deepTiles.slice() }));
  }

  liquidForTile(tile) {
    return this.byTile.get(tile) || null;
  }

  isLiquidTile(tile) {
    return this.byTile.has(tile);
  }

  // Estado del cuerpo tras estar sobre `tile` durante `dt` segundos.
  // `previous` es el estado devuelto en el paso anterior (guarda wetTimer).
  step(previous, tile, dt) {
    const seconds = Math.max(0, Number(dt) || 0);
    const liquid = this.liquidForTile(tile);
    if (liquid) {
      const deep = liquid.deepTiles.includes(tile);
      return {
        state: deep ? LIQUID_STATES.SUBMERGED : LIQUID_STATES.SWIMMING,
        liquidId: liquid.id,
        inLiquid: true,
        submerged: deep,
        wetTimer: liquid.wetTime,
        drag: liquid.drag,
        swimSpeed: liquid.swimSpeed,
        damage: deep ? liquid.deepDamage : liquid.damage,
        damageAcc: Number(previous?.damageAcc) || 0,
        color: liquid.color,
      };
    }
    const wetTimer = Math.max(0, (Number(previous?.wetTimer) || 0) - seconds);
    return {
      state: wetTimer > 0 ? LIQUID_STATES.WET : LIQUID_STATES.DRY,
      liquidId: wetTimer > 0 ? String(previous?.liquidId || '') : '',
      inLiquid: false,
      submerged: false,
      wetTimer,
      drag: 1,
      swimSpeed: 1,
      damage: 0,
      damageAcc: 0,
      color: '',
    };
  }

  // Multiplicador de velocidad de movimiento según el estado actual.
  speedMultiplier(state) {
    if (!state) return 1;
    if (state.inLiquid) return Math.max(0.05, Number(state.swimSpeed) || 1);
    return 1;
  }
}
