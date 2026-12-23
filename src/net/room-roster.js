// Lista de jugadores de la sala, creador y bloqueados: funciones compartidas
// por el servidor y las pruebas. Las sesiones bloqueadas se guardan solo en el
// servidor (Map sesión → clave de nombre); a los clientes les llega el nombre
// de cada bloqueado.
export const ROOM_PLAYER_NAME_MAX = 16;
export const ROOM_BLOCKED_MAX = 64;

export function cleanPlayerName(name) {
  return String(name ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ROOM_PLAYER_NAME_MAX);
}

export function playerNameKey(name) {
  return cleanPlayerName(name).toLowerCase();
}

// ¿Está bloqueado ese nombre o esa sesión en la sala?
export function isPlayerBanned(bannedNames, bannedSessions, name, session) {
  const sid = String(session ?? '').slice(0, 64);
  if (sid && bannedSessions && typeof bannedSessions.has === 'function' && bannedSessions.has(sid)) return true;
  const key = playerNameKey(name);
  if (key && bannedNames && typeof bannedNames.has === 'function' && bannedNames.has(key)) return true;
  return false;
}

// Quita el bloqueo de un nombre en la sala y sus sesiones bloqueadas asociadas.
// Devuelve el nombre tal como estaba guardado, o '' si no estaba bloqueado.
export function removePlayerBan(bannedNames, bannedSessions, name) {
  const key = playerNameKey(name);
  if (!key) return '';
  let removed = '';
  if (bannedNames && typeof bannedNames.get === 'function' && typeof bannedNames.delete === 'function') {
    const stored = bannedNames.get(key);
    if (stored !== undefined && stored !== null) {
      removed = cleanPlayerName(stored) || key;
      bannedNames.delete(key);
    }
  }
  if (!removed) return '';
  if (bannedSessions && typeof bannedSessions.forEach === 'function'
    && typeof bannedSessions.delete === 'function' && typeof bannedSessions.get === 'function') {
    for (const [sid, value] of [...bannedSessions.entries()]) {
      const valueKey = typeof value === 'string' ? value : playerNameKey(value?.name || value?.key || '');
      if (valueKey === key) bannedSessions.delete(sid);
    }
  } else if (bannedSessions && typeof bannedSessions.delete === 'function' && bannedSessions.size === 1) {
    // Compatibilidad con un Set antiguo de una sola sesión bloqueada.
    for (const sid of [...bannedSessions]) bannedSessions.delete(sid);
  }
  return removed;
}

// Siguiente creador si el actual se va: el primer jugador que entró (menor id).
export function nextOwnerId(players, currentId = 0) {
  const cur = Number(currentId) || 0;
  let next = 0;
  for (const p of Array.isArray(players) ? players : []) {
    const id = Number(p && p.id) || 0;
    if (!id || id === cur) continue;
    if (!next || id < next) next = id;
  }
  return next;
}

// Lista que reciben los clientes: jugadores actuales con su marca de creador y
// los nombres bloqueados (sin sesiones).
export function makeRoster(players, blockedNames, ownerId = 0, roomId = 0) {
  const owner = Number(ownerId) || 0;
  const list = (Array.isArray(players) ? players : [])
    .filter((p) => p && Number(p.id) > 0)
    .map((p) => {
      const id = Number(p.id) || 0;
      return {
        id,
        name: cleanPlayerName(p.name) || `Jugador ${id}`,
        owner: id === owner,
      };
    })
    .sort((a, b) => a.id - b.id);
  const blocked = [];
  if (blockedNames && typeof blockedNames.values === 'function') {
    for (const raw of blockedNames.values()) {
      const name = cleanPlayerName(raw);
      if (!name) continue;
      if (!blocked.some((b) => b.name === name)) blocked.push({ name });
      if (blocked.length >= ROOM_BLOCKED_MAX) break;
    }
  }
  return { room: Number(roomId) || 0, owner, players: list, blocked };
}
