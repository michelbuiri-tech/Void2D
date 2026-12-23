// Protocolo versionado de Probon para el multijugador autoritativo.
export const PROTOCOL_VERSION = 6;
export const INTEREST_RADIUS = 24;
export const SNAPSHOT_MS = 66;
// Reconexión automática tras caer la conexión: espera inicial y tope (1, 2, 4… s).
export const RECONNECT_BASE_MS = 1000;
export const RECONNECT_MAX_MS = 30000;
// Chat de voz: fragmentos PCM de 16 bits (mono) cada ~100 ms, en base64.
export const VOICE_CHUNK_MS = 100;
export const VOICE_SAMPLE_RATE = 16000;
export const VOICE_MAX_BASE64 = 16384;
export const VOICE_ACTIVITY_MS = 400;
// Chat entre jugadores: largo máximo, mensajes guardados en el historial y
// tiempo que la burbuja sobre un jugador remoto permanece antes de irse.
export const CHAT_MAX_LENGTH = 160;
export const CHAT_HISTORY = 60;
export const CHAT_BUBBLE_MS = 4500;
// Salas: nombre, jugadores máximos y contraseña opcional por sala.
export const ROOM_DEFAULT_MAX = 4;
export const ROOM_MAX_PLAYERS = 16;
export const ROOM_NAME_MAX = 24;
export const ROOM_PASSWORD_MAX = 32;

// Limpia el texto del chat: quita controles, une espacios y limita el largo.
export function cleanChatText(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LENGTH);
}

// Limpia el nombre de una sala: quita controles, une espacios y limita el largo.
export function cleanRoomName(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ROOM_NAME_MAX);
}

// Limpia la contraseña de una sala: quita controles y recorta los extremos.
export function cleanRoomPassword(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, ROOM_PASSWORD_MAX);
}

// Jugadores máximos de una sala: entero entre 1 y 16; si falta, usa el de defecto.
export function cleanMaxPlayers(raw, fallback = ROOM_DEFAULT_MAX) {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.max(1, Math.min(ROOM_MAX_PLAYERS, n));
}

// Limpia un fragmento de voz: base64 válido, de largo múltiplo de 4 y limitado.
export function cleanVoiceData(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.slice(0, VOICE_MAX_BASE64);
  if (!s.length || s.length % 4 !== 0) return '';
  return /^[A-Za-z0-9+/]+={0,2}$/.test(s) ? s : '';
}
