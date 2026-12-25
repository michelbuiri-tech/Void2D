// Mundo de la sala que el servidor guarda en disco y reparte a sus clientes:
// recursos retirados, edificaciones y capas pintadas (decorado, techo y
// colisión). El tiempo, el clima y las definiciones activas de colliders y
// joints viven en el estado de la sala del servidor.
import { BUILDING_ORDER } from '../game/data.js';
import { cleanRoomName } from './protocol.js';
import { normalizeWorldLayers } from '../core/chunks.js';

export const ROOM_WORLD_REMOVED_MAX = 8192;
export const ROOM_WORLD_BUILDINGS_MAX = 512;
export const ROOM_WORLD_LAYER_MAX = 8192;
export const ROOM_AUTOSAVE_MS = 60_000;

const TILE_LIMIT = 99999;

function tileInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.trunc(n);
  if (Math.abs(i) > TILE_LIMIT) return null;
  return i;
}

// Casillas «tx,ty» retiradas: únicas, dentro de los límites y ordenadas por
// casilla para que dos mundos iguales se comparen igual.
export function cleanRemovedResources(raw) {
  const keys = new Map();
  const list = Array.isArray(raw) ? raw.slice(0, ROOM_WORLD_REMOVED_MAX * 4) : [];
  for (const item of list) {
    let tx, ty;
    if (typeof item === 'string') {
      const m = /^(-?\d+),(-?\d+)$/.exec(item.trim());
      if (!m) continue;
      tx = tileInt(m[1]);
      ty = tileInt(m[2]);
    } else if (item && typeof item === 'object') {
      tx = tileInt(item.tx);
      ty = tileInt(item.ty);
    } else continue;
    if (tx === null || ty === null) continue;
    const key = `${tx},${ty}`;
    if (keys.size >= ROOM_WORLD_REMOVED_MAX && !keys.has(key)) continue;
    keys.set(key, { tx, ty });
  }
  return [...keys.values()]
    .sort((a, b) => (a.tx - b.tx) || (a.ty - b.ty))
    .map((p) => `${p.tx},${p.ty}`);
}

// Edificaciones de la sala: tipo válido, casilla entera y puerta abierta o
// cerrada; una por casilla, ordenadas para comparar dos mundos iguales.
export function cleanRoomBuildings(raw, kinds = BUILDING_ORDER) {
  const allowed = new Set(Array.isArray(kinds) ? kinds : BUILDING_ORDER);
  const byTile = new Map();
  const list = Array.isArray(raw) ? raw.slice(0, ROOM_WORLD_BUILDINGS_MAX * 4) : [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const kind = String(item.kind ?? '');
    if (!allowed.has(kind)) continue;
    const tx = tileInt(item.tx);
    const ty = tileInt(item.ty);
    if (tx === null || ty === null) continue;
    const key = `${tx},${ty}`;
    if (byTile.size >= ROOM_WORLD_BUILDINGS_MAX && !byTile.has(key)) continue;
    byTile.set(key, { kind, tx, ty, opened: item.opened ? 1 : 0 });
  }
  return [...byTile.values()].sort((a, b) => (a.tx - b.tx) || (a.ty - b.ty));
}

// Capas pintadas de la sala: decorado, techo y colisión. Se admiten lápidas
// (-1) para propagar borrados sin perder los cambios de otros clientes.
export function cleanRoomLayers(raw) {
  return normalizeWorldLayers(raw, { minValue: -1, maxEntries: ROOM_WORLD_LAYER_MAX });
}

// Número total de casillas pintadas repartidas entre las tres capas.
export function roomLayerCount(layers) {
  const src = layers && typeof layers === 'object' ? layers : {};
  let total = 0;
  for (const layer of ['decor', 'roof', 'collision']) total += Array.isArray(src[layer]) ? src[layer].length : 0;
  return total;
}

// Normaliza el mundo de la sala (recursos retirados, edificaciones y capas).
export function normalizeRoomWorld(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    removedResources: cleanRemovedResources(src.removedResources),
    buildings: cleanRoomBuildings(src.buildings),
    layers: cleanRoomLayers(src.layers),
  };
}

// Clave del guardado de una sala: el mismo nombre y la misma contraseña (su
// hash) dan la misma clave. La contraseña en claro nunca se guarda.
export function roomWorldKey(name, passwordHash) {
  return JSON.stringify([cleanRoomName(name), String(passwordHash ?? '')]);
}
