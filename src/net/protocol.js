// Protocolo versionado de Probon para el multijugador autoritativo.
export const PROTOCOL_VERSION = 2;
export const INTEREST_RADIUS = 24;
export const SNAPSHOT_MS = 66;
// Chat entre jugadores: largo máximo, mensajes guardados en el historial y
// tiempo que la burbuja sobre un jugador remoto permanece antes de irse.
export const CHAT_MAX_LENGTH = 160;
export const CHAT_HISTORY = 60;
export const CHAT_BUBBLE_MS = 4500;

// Limpia el texto del chat: quita controles, une espacios y limita el largo.
export function cleanChatText(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LENGTH);
}
