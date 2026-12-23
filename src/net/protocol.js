// Protocolo versionado de Probon para el multijugador autoritativo.
export const PROTOCOL_VERSION = 8;
export const INTEREST_RADIUS = 24;
export const SNAPSHOT_MS = 66;
// Reconexión automática tras caer la conexión: espera inicial, tope e intentos (1, 2, 4… s).
export const RECONNECT_BASE_MS = 1000;
export const RECONNECT_MAX_MS = 30000;
export const RECONNECT_MAX_ATTEMPTS = 8;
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

// Aviso del sistema para el historial del chat (entrada, salida, expulsión,
// bloqueo o cambio de creador): sin jugador ni burbuja sobre ningún sprite.
export const SYSTEM_CHAT_NAME = 'Sistema';
export function makeSystemChat(raw, time = Date.now()) {
  const text = cleanChatText(raw);
  if (!text) return null;
  const ts = Number.isFinite(time) ? time : Date.now();
  return { t: 'chat', v: PROTOCOL_VERSION, system: true, id: 0, name: SYSTEM_CHAT_NAME, text, time: ts };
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

// Red simulada para probar a mano desde la consola: netlag retrasa los
// mensajes del WebSocket (ms) y netloss descarta un porcentaje (0..100).
export const NET_SIM_MAX_LAG_MS = 5000;
export const NET_SIM_MAX_LOSS = 100;

// Convierte el valor de netlag: número de ms (o «250ms»), 0/off para quitarla;
// null si no es un valor válido.
export function parseNetLag(raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/ms$/, '').trim();
  if (!s) return null;
  if (s === 'off' || s === 'no' || s === 'ninguna' || s === 'quitar' || s === 'clear') return 0;
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  if (n <= 0) return 0;
  return Math.max(1, Math.min(NET_SIM_MAX_LAG_MS, Math.round(n)));
}

// Convierte el valor de netloss: porcentaje (con o sin «%»), 0/off para
// quitarla; null si no es un valor válido.
export function parseNetLoss(raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/%$/, '').trim();
  if (!s) return null;
  if (s === 'off' || s === 'no' || s === 'ninguna' || s === 'quitar' || s === 'clear') return 0;
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  if (n <= 0) return 0;
  return Math.max(1, Math.min(NET_SIM_MAX_LOSS, Math.round(n)));
}

// Texto que muestra el panel Multijugador mientras la red simulada está
// activa; devuelve '' si no hay latencia ni pérdida simuladas.
export function netSimText(lagMs, loss) {
  const lag = Number(lagMs) || 0;
  const pct = Number(loss) || 0;
  const parts = [];
  if (lag > 0) parts.push(`${Math.round(lag)} ms de latencia`);
  if (pct > 0) parts.push(`${Math.round(pct)} % de pérdida`);
  return parts.length ? `Red simulada: ${parts.join(' · ')}.` : '';
}
