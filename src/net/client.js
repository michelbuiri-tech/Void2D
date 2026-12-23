// Cliente multijugador de Probon: WebSocket autoritativo, interés espacial,
// protocolo versionado y predicción/reconciliación del jugador local.
import { FP, TURNS, normTurn, lerpTurn } from '../core/fixed.js';
import {
  PROTOCOL_VERSION, CHAT_HISTORY, CHAT_BUBBLE_MS, cleanChatText,
  cleanRoomName, cleanRoomPassword, cleanMaxPlayers,
  RECONNECT_BASE_MS, RECONNECT_MAX_MS, RECONNECT_MAX_ATTEMPTS,
  INTEREST_RADIUS, VOICE_CHUNK_MS, VOICE_SAMPLE_RATE, VOICE_ACTIVITY_MS, VOICE_MAX_BASE64,
  cleanVoiceData, NET_SIM_MAX_LAG_MS, NET_SIM_MAX_LOSS, parseNetLag, parseNetLoss,
} from './protocol.js';
import { reconcileJointSnapshot } from './map-sync.js';
import { normalizeRoomWorld } from './room-world.js';
import { cleanPlayerName, playerNameKey } from './room-roster.js';
import { createTrail, addTrailPoint, pruneTrail, trailAlpha } from '../ui/trail.js';

export { PROTOCOL_VERSION };

// Atenuación del audio por distancia: 1 encima del jugador y 0 en el borde del
// interés espacial (o más allá).
export function voiceGainFor(distance, radius = INTEREST_RADIUS) {
  if (!Number.isFinite(distance) || !(radius > 0)) return 0;
  return Math.max(0, Math.min(1, 1 - distance / radius));
}

// PCM de 16 bits (mono) a base64 y de vuelta para mandarlo por el WebSocket.
export function encodeVoiceChunk(samples) {
  const pcm = samples instanceof Int16Array ? samples : Int16Array.from(samples || []);
  let bin = '';
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    bin += String.fromCharCode(v & 0xff, (v >> 8) & 0xff);
  }
  return btoa(bin);
}

export function decodeVoiceChunk(base64) {
  const data = cleanVoiceData(base64);
  if (!data) return null;
  let bin;
  try { bin = atob(data); } catch (err) { return null; }
  const n = bin.length >> 1;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (bin.charCodeAt(i * 2 + 1) << 8) | bin.charCodeAt(i * 2);
  }
  return out;
}

// Comandos de consola para probar la red: netlag retrasa los mensajes del
// WebSocket, netloss descarta un porcentaje y netclear quita los dos.
export function runNetSimCommand(client, command, argument = '') {
  const cmd = String(command || '').toLowerCase();
  if (cmd !== 'netlag' && cmd !== 'netloss' && cmd !== 'netclear') {
    return { handled: false, ok: false, text: '' };
  }
  if (!client || typeof client.setSimLag !== 'function') {
    return { handled: true, ok: false, text: 'No hay cliente multijugador: abre el panel Multijugador.' };
  }
  if (cmd === 'netlag') {
    const ms = parseNetLag(argument);
    if (ms === null) return { handled: true, ok: false, text: 'Uso: netlag <ms> | netlag off' };
    client.setSimLag(ms);
    return { handled: true, ok: true, text: ms > 0 ? `Latencia simulada: ${ms} ms.` : 'Latencia simulada quitada.' };
  }
  if (cmd === 'netloss') {
    const pct = parseNetLoss(argument);
    if (pct === null) return { handled: true, ok: false, text: 'Uso: netloss <porcentaje 1..100> | netloss off' };
    client.setSimLoss(pct);
    return { handled: true, ok: true, text: pct > 0 ? `Pérdida simulada: ${pct} %.` : 'Pérdida simulada quitada.' };
  }
  client.clearNetSim();
  return { handled: true, ok: true, text: 'Latencia y pérdida simuladas quitadas.' };
}

const DIR_NAMES = ['down', 'left', 'right', 'up'];
// Jugadores remotos: búfer de snapshots, retraso de ~100 ms e interpolación a
// 60 FPS; la dirección va por el camino corto y un salto grande se corrige en
// seco (sin interpolar el error). Si el snapshot siguiente falta (retrasado o
// perdido), la posición se extrapola hasta REMOTE_EXTRAP_MS con la velocidad
// del último tramo conocido.
const REMOTE_INTERP_MS = 100;
const REMOTE_SNAP_TILES = 2;
const REMOTE_BUFFER = 6;
export const REMOTE_EXTRAP_MS = 150;
const DIR_TURNS = [TURNS / 4, TURNS / 2, 0, (TURNS * 3) / 4];
const TURN_DIRS = [2, 0, 1, 3];

// Muestrea el búfer de snapshots de un jugador remoto en el instante de
// render (ya sin el retraso): interpola entre los dos snapshots que lo rodean
// y, si el siguiente todavía no llegó, extrapola la posición con la velocidad
// del último tramo hasta maxExtrapMs; pasado el tope se queda quieta. Sin dos
// snapshots no hay velocidad que aplicar y se queda en el último.
function sampleRemote(buf, renderTime, maxExtrapMs = REMOTE_EXTRAP_MS) {
  let a = buf[0];
  let b = null;
  if (renderTime > a.t) {
    for (let i = 1; i < buf.length; i++) {
      if (buf[i].t >= renderTime) { b = buf[i]; break; }
      a = buf[i];
    }
  }
  if (b && b !== a && b.t > a.t) {
    const f = Math.max(0, Math.min(1, (renderTime - a.t) / (b.t - a.t)));
    const sample = {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
    };
    // La dirección se interpola por el camino corto.
    if (Number.isFinite(a.turn) && Number.isFinite(b.turn)) sample.turn = lerpTurn(a.turn, b.turn, f);
    return sample;
  }
  const last = b || a;
  const sample = { x: last.x, y: last.y };
  if (Number.isFinite(last.turn)) sample.turn = last.turn;
  if (renderTime > last.t && buf.length >= 2) {
    const prev = buf[buf.length - 2];
    const dt = last.t - prev.t;
    const elapsed = Math.min(renderTime - last.t, Math.max(0, maxExtrapMs));
    if (dt > 0 && elapsed > 0) {
      sample.x = last.x + ((last.x - prev.x) / dt) * elapsed;
      sample.y = last.y + ((last.y - prev.y) / dt) * elapsed;
    }
  }
  return sample;
}

// Identificador de sesión del cliente: el servidor lo usa para liberar la
// plaza vieja cuando la misma sesión vuelve tras una caída de red.
function makeSession() {
  try {
    const g = globalThis.crypto;
    if (g && typeof g.getRandomValues === 'function') {
      const a = new Uint8Array(12);
      g.getRandomValues(a);
      let s = '';
      for (const b of a) s += b.toString(16).padStart(2, '0');
      return s;
    }
  } catch (err) { /* sigue abajo */ }
  return `s${Date.now().toString(36)}${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

export class NetClient {
  constructor(options = {}) {
    this.game = options.game;
    this.engine = options.engine;
    this.onStatus = options.onStatus || (() => {});
    this.onPeers = options.onPeers || (() => {});
    this.onLog = options.onLog || (() => {});
    this.onPhysics = options.onPhysics || (() => {});
    this.onChat = options.onChat || (() => {});
    this.onRooms = options.onRooms || (() => {});
    this.onRoom = options.onRoom || (() => {});
    this.onRoster = options.onRoster || (() => {});
    this.onNotice = options.onNotice || (() => {});
    this.onReconnect = options.onReconnect || (() => {});
    this.onVoice = options.onVoice || (() => {});
    this.onSpectate = options.onSpectate || (() => {});
    this.onWatch = options.onWatch || (() => {});
    this.onWorld = options.onWorld || (() => {});
    this.onSaved = options.onSaved || (() => {});
    this.onNetSim = options.onNetSim || (() => {});
    this.ws = null;
    this.url = '';
    this.name = 'Explorador';
    this.id = 0;
    this.connected = false;
    this.seq = 0;
    this.timer = null;
    this.remote = new Map();
    this.lastSnapshot = 0;
    this.lastPeers = [];
    this.serverTime = 0;
    this.physics = null;
    this.applyingRemote = false;
    this.world = null;
    this.roomSavedAt = 0;
    this.applyingWorld = false;
    this.chatLog = [];
    this.bubbles = new Map();
    this.rooms = [];
    this.room = null;
    // Lista de jugadores de la sala: creador, jugadores actuales y bloqueados.
    this.roster = null;
    this.seed = 0;
    this.session = makeSession();
    this.reconnecting = false;
    this.reconnectTimer = null;
    this.reconnectAttempt = 0;
    this.reconnectDelay = 0;
    this.rejoin = null;
    this.everOpened = false;
    this.intentionalClose = false;
    this.interp = new Map();
    this.roomInterp = new Map();
    // Rastro de las últimas posiciones interpoladas de cada jugador remoto
    // (unos 3 segundos) para dibujarlo detrás de su sprite y en el minimapa.
    this.trails = new Map();
    this.voiceMuted = new Set();
    this.voiceSpeaking = new Map();
    this.voiceAvailable = null;
    this.talking = false;
    this.voiceCtx = null;
    this.voiceStream = null;
    this.voiceSrc = null;
    this.voiceProc = null;
    this.voicePending = [];
    this.voiceFlush = 0;
    this.playCtx = null;
    this.spectating = false;
    this.watch = [];
    // Red simulada desde la consola (netlag y netloss): latencia en ms,
    // pérdida en %, contadores de descarte y mensajes retrasados en espera.
    this.simLagMs = 0;
    this.simLoss = 0;
    this.simOutAcc = 0;
    this.simInAcc = 0;
    this.simPending = [];
  }

  // Abre el WebSocket y pide la lista de salas; para entrar o crear una sala
  // se usa joinRoom o createRoom con la conexión ya abierta. Si la conexión
  // se cae, se reintenta con espera creciente conservando URL y nombre.
  connect(url) {
    this.disconnect();
    if (!url) { this.onStatus('URL inválida', 'err'); return; }
    this.url = url;
    this.everOpened = false;
    this.intentionalClose = false;
    this.onStatus('Conectando…', 'warn');
    if (!this._openSocket()) this.onStatus('No se pudo abrir el WebSocket.', 'err');
  }

  _openSocket() {
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      this.onStatus(`No se pudo abrir WebSocket: ${err.message}`, 'err');
      return false;
    }
    this.ws = ws;
    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this._onOpen();
    });
    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch (err) { return; }
      this._receiveMessage(ws, msg);
    });
    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      // En una reconexión el cierre del socket programa el siguiente intento.
      if (this.reconnecting) return;
      this.onStatus('Error de conexión. ¿Está el servidor Probon activo?', 'err');
    });
    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this._onClose();
    });
    return true;
  }

  _onOpen() {
    this.connected = true;
    this.everOpened = true;
    clearInterval(this.timer);
    this.timer = setInterval(() => this._sendInput(), 50);
    if (this.reconnecting) {
      this.onStatus('Conexión recuperada · volviendo a la sala…', 'warn');
      if (!this._sendRejoin()) {
        this._stopReconnect();
        this.room = null;
        this.roster = null;
        this.onRoom(null);
        this.requestRooms();
      }
      return;
    }
    this.onStatus('Conectado · pide o crea una sala', 'warn');
    this.requestRooms();
  }

  // Cierre inesperado del WebSocket: limpia los jugadores remotos viejos y
  // reintenta la conexión con espera creciente si ya había conexión.
  _onClose() {
    this.ws = null;
    this.connected = false;
    clearInterval(this.timer);
    this.timer = null;
    this.id = 0;
    this._clearSimPending();
    this._clearRemote();
    if (!this.everOpened || this.intentionalClose || !this.url) {
      this.room = null;
      this.roster = null;
      this.world = null;
      this.roomSavedAt = 0;
      this.onStatus('Desconectado del servidor.', 'warn');
      this.onReconnect(false);
      this.onRoom(null);
      this.onRooms([]);
      return;
    }
    if (!this.reconnecting) {
      this.reconnecting = true;
      this.reconnectAttempt = 0;
    }
    this._scheduleReconnect();
  }

  // Espera creciente: 1, 2, 4… segundos hasta el tope.
  reconnectDelayFor(attempt) {
    return Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * (2 ** Math.max(0, Math.trunc(Number(attempt) || 0))));
  }

  _scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    if (this.reconnectAttempt >= RECONNECT_MAX_ATTEMPTS) {
      // Tope de intentos: deja de reintentar y pide al usuario que pulse Conectar.
      this._stopReconnect();
      this.onStatus(`No se pudo reconectar tras ${RECONNECT_MAX_ATTEMPTS} intentos. Pulsa Conectar para volver a intentarlo.`, 'err');
      return;
    }
    const delay = this.reconnectDelayFor(this.reconnectAttempt);
    this.reconnectAttempt++;
    this.reconnectDelay = delay;
    const secs = Math.max(1, Math.round(delay / 1000));
    this.onStatus(`Conexión perdida · reintentando en ${secs} s…`, 'warn');
    this.onReconnect(true);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.reconnecting || this.intentionalClose) return;
      if (!this._openSocket()) this._scheduleReconnect();
    }, delay);
  }

  _stopReconnect() {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const was = this.reconnecting;
    this.reconnecting = false;
    this.reconnectAttempt = 0;
    this.reconnectDelay = 0;
    if (was) this.onReconnect(false);
  }

  // Cancela la reconexión desde el panel: conserva URL y nombre.
  cancelReconnect() {
    const was = this.reconnecting || !!this.room;
    this.intentionalClose = true;
    const ws = this.ws;
    this.ws = null;
    if (ws) { try { ws.close(); } catch (err) { /* ignorar */ } }
    clearInterval(this.timer);
    this.timer = null;
    this._stopReconnect();
    this.connected = false;
    this.id = 0;
    this.room = null;
    this.roster = null;
    this.rejoin = null;
    this.world = null;
    this.roomSavedAt = 0;
    this._clearSimPending();
    this._clearRemote();
    this.onStatus('Reconexión cancelada.', 'warn');
    this.onRoom(null);
    this.onRooms([]);
    return was;
  }

  disconnect() {
    this._releaseVoice();
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnecting = false;
    this.reconnectAttempt = 0;
    this.reconnectDelay = 0;
    this.rejoin = null;
    this.everOpened = false;
    this.intentionalClose = true;
    const ws = this.ws;
    this.ws = null;
    if (ws) { try { ws.close(); } catch (err) { /* ignorar */ } }
    clearInterval(this.timer);
    this.timer = null;
    this.connected = false;
    this.id = 0;
    this.room = null;
    this.roster = null;
    this.rooms = [];
    this.world = null;
    this.roomSavedAt = 0;
    this._clearSimPending();
    this._clearRemote();
    this.onStatus('Sin conexión', 'warn');
    this.onReconnect(false);
    this.onRoom(null);
    this.onRooms([]);
  }

  // Al volver la conexión se repite la bienvenida en la misma sala con su
  // contraseña; si la sala se cerró, se vuelve a crear con lo guardado.
  _sendRejoin() {
    const r = this.rejoin;
    if (!r) return false;
    if (r.room) {
      this._send({
        t: 'hello', v: PROTOCOL_VERSION, name: r.name || this.name,
        room: r.room, password: r.password || '', session: this.session,
        mapPhysics: this._localDefs(), world: this._localWorld(),
      });
      return true;
    }
    return this._sendCreate(r);
  }

  _sendCreate(r) {
    if (!r || !r.roomName) return false;
    const game = this.game;
    const timeOfDay = game && Number.isFinite(game.timeOfDay) ? game.timeOfDay : undefined;
    const weather = game && game.weather && typeof game.weather.kind === 'string' ? game.weather.kind : undefined;
    this._send({
      t: 'createRoom', v: PROTOCOL_VERSION, name: r.name || this.name,
      roomName: r.roomName, maxPlayers: r.maxPlayers, password: r.password || '',
      session: this.session, mapPhysics: this._localDefs(), world: this._localWorld(),
      timeOfDay, weather,
    });
    return true;
  }

  _failReconnect(message) {
    this._stopReconnect();
    this.room = null;
    this.roster = null;
    this.rejoin = null;
    this.world = null;
    this.roomSavedAt = 0;
    this.onStatus(message, 'err');
    this.onRoom(null);
    this.requestRooms();
  }

  requestRooms() {
    if (!this.connected) return false;
    this._send({ t: 'rooms', v: PROTOCOL_VERSION });
    return true;
  }

  // Crea una sala con nombre, jugadores máximos y contraseña opcional, y entra
  // en ella como su primer jugador. Guarda lo necesario para reconectar.
  createRoom(options = {}) {
    if (!this.connected) return false;
    const roomName = cleanRoomName(options.roomName);
    if (!roomName) return false;
    const r = {
      mode: 'create', name: options.name || this.name, room: 0, roomName,
      maxPlayers: cleanMaxPlayers(options.maxPlayers),
      password: cleanRoomPassword(options.password),
    };
    this.rejoin = r;
    return this._sendCreate(r);
  }

  // Entra en una sala de la lista; la contraseña es opcional si la sala no tiene.
  joinRoom(roomId, password = '') {
    if (!this.connected) return false;
    const id = Number(roomId) || 0;
    if (!id) return false;
    const pass = cleanRoomPassword(password);
    this.rejoin = { mode: 'join', name: this.name, room: id, roomName: '', maxPlayers: 0, password: pass };
    this._send({
      t: 'hello', v: PROTOCOL_VERSION,
      name: this.name,
      room: id,
      password: pass,
      session: this.session,
      mapPhysics: this._localDefs(),
      world: this._localWorld(),
    });
    return true;
  }

  // Sale de la sala sin cerrar el WebSocket: libera el puesto, limpia los
  // jugadores remotos y vuelve a pedir la lista de salas.
  leaveRoom() {
    if (!this.connected) return false;
    if (!this.room && !this.id) return false;
    this._send({ t: 'leave', v: PROTOCOL_VERSION });
    this.stopTalking();
    this.id = 0;
    this.room = null;
    this.roster = null;
    this.rejoin = null;
    this.physics = null;
    this.world = null;
    this.roomSavedAt = 0;
    this._clearRemote();
    this.onStatus('Has salido de la sala.', 'warn');
    this.onRoom(null);
    this.requestRooms();
    return true;
  }

  isRoomOwner() {
    if (!this.connected || !this.room || !this.id) return false;
    if (this.roster && this.roster.ownerId) return this.roster.ownerId === this.id;
    return (this.room.ownerId || 0) === this.id;
  }

  // El creador de la sala expulsa o bloquea a otro jugador: el servidor
  // decide y avisa al resto; aquí solo se manda la orden.
  _orderPlayer(kind, id) {
    if (!this.connected || !this.room || !this.id) return false;
    if (!this.isRoomOwner()) return false;
    const target = Number(id) || 0;
    if (!target || target === this.id) return false;
    this._send({ t: kind, v: PROTOCOL_VERSION, id: target });
    return true;
  }

  kickPlayer(id) {
    return this._orderPlayer('kick', id);
  }

  banPlayer(id) {
    return this._orderPlayer('ban', id);
  }

  // El creador desbloquea por nombre a un jugador bloqueado de la sala: el
  // servidor quita su nombre y sus sesiones y actualiza la lista para todos.
  unblockPlayer(name) {
    if (!this.connected || !this.room || !this.id) return false;
    if (!this.isRoomOwner()) return false;
    const clean = cleanPlayerName(name);
    if (!clean) return false;
    const blocked = this.roster && Array.isArray(this.roster.blocked) ? this.roster.blocked : [];
    const key = playerNameKey(clean);
    if (blocked.length && !blocked.some((n) => playerNameKey(n) === key)) return false;
    this._send({ t: 'unblock', v: PROTOCOL_VERSION, name: clean });
    return true;
  }

  // Chat de voz: manda un fragmento PCM (base64) al servidor para que lo
  // reenvíe a los jugadores dentro del interés espacial.
  sendVoice(data) {
    if (!this.connected || !this.room) return false;
    const clean = cleanVoiceData(data);
    if (!clean) return false;
    this._send({ t: 'voice', v: PROTOCOL_VERSION, data: clean });
    return true;
  }

  toggleMute(id) {
    const n = Number(id) || 0;
    if (!n) return false;
    if (this.voiceMuted.has(n)) this.voiceMuted.delete(n);
    else this.voiceMuted.add(n);
    this.onVoice();
    return this.voiceMuted.has(n);
  }

  isMuted(id) {
    return this.voiceMuted.has(Number(id) || 0);
  }

  // Pulsar para hablar: captura el micrófono con WebAudio y manda fragmentos
  // mientras se mantiene pulsado.
  async startTalking() {
    if (!this.connected || !this.room) return false;
    if (this.talking) return true;
    try {
      if (!this.voiceCtx) {
        const md = navigator.mediaDevices;
        if (!md || typeof md.getUserMedia !== 'function') throw new Error('sin micrófono');
        const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Ctx) throw new Error('sin WebAudio');
        const stream = await md.getUserMedia({ audio: { channelCount: 1 } });
        this.voiceCtx = new Ctx({ sampleRate: VOICE_SAMPLE_RATE });
        this.voiceStream = stream;
        this.voiceSrc = this.voiceCtx.createMediaStreamSource(stream);
        this.voiceProc = this.voiceCtx.createScriptProcessor(1024, 1, 1);
        this.voiceProc.onaudioprocess = (ev) => this._captureVoice(ev);
        this.voiceSrc.connect(this.voiceProc);
        this.voiceProc.connect(this.voiceCtx.destination);
      }
      if (this.voiceCtx.state === 'suspended') await this.voiceCtx.resume();
      this.voiceAvailable = true;
      this.talking = true;
      this.voicePending = [];
      this.voiceFlush = performance.now();
      this.onVoice();
      return true;
    } catch (err) {
      this.voiceAvailable = false;
      this.talking = false;
      this.onVoice();
      return false;
    }
  }

  _captureVoice(ev) {
    if (!this.talking) return;
    const input = ev.inputBuffer.getChannelData(0);
    for (let i = 0; i < input.length; i++) {
      const v = Math.max(-1, Math.min(1, input[i]));
      this.voicePending.push(v < 0 ? v * 32768 : v * 32767);
    }
    const now = performance.now();
    if (now - this.voiceFlush < VOICE_CHUNK_MS) return;
    this.voiceFlush = now;
    if (!this.voicePending.length) return;
    const chunk = Int16Array.from(this.voicePending);
    this.voicePending = [];
    this.sendVoice(encodeVoiceChunk(chunk));
  }

  stopTalking() {
    if (!this.talking) return false;
    this.talking = false;
    if (this.voicePending.length) {
      const chunk = Int16Array.from(this.voicePending);
      this.voicePending = [];
      this.sendVoice(encodeVoiceChunk(chunk));
    }
    this.onVoice();
    return true;
  }

  _releaseVoice() {
    this.talking = false;
    this.voicePending = [];
    if (this.voiceProc) { try { this.voiceProc.disconnect(); } catch (err) { /* ignorar */ } this.voiceProc = null; }
    if (this.voiceSrc) { try { this.voiceSrc.disconnect(); } catch (err) { /* ignorar */ } this.voiceSrc = null; }
    if (this.voiceStream) { try { for (const tr of this.voiceStream.getTracks()) tr.stop(); } catch (err) { /* ignorar */ } this.voiceStream = null; }
    if (this.voiceCtx) { try { this.voiceCtx.close(); } catch (err) { /* ignorar */ } this.voiceCtx = null; }
  }

  _onVoice(msg) {
    const id = Number(msg.id) || 0;
    if (!id) return;
    const data = cleanVoiceData(msg.data);
    if (!data) return;
    const name = String(msg.name || `Jugador ${id}`).slice(0, 16);
    this.voiceSpeaking.set(id, { name, until: performance.now() + VOICE_ACTIVITY_MS });
    this.onVoice();
    if (this.voiceMuted.has(id)) return;
    const samples = decodeVoiceChunk(data);
    if (!samples || !samples.length) return;
    this._playVoice(samples, this._voiceGain(id));
  }

  // Modo espectador: avisa de la muerte propia, del objetivo que se observa y
  // del regreso al cuerpo al reaparecer.
  sendDied() {
    if (!this.connected || !this.room) return false;
    this._send({ t: 'died', v: PROTOCOL_VERSION });
    return true;
  }

  sendRespawn() {
    if (!this.connected || !this.room) return false;
    this._send({ t: 'respawn', v: PROTOCOL_VERSION });
    return true;
  }

  watchTarget(id) {
    if (!this.connected || !this.room || !this.spectating) return false;
    const n = Number(id) || 0;
    if (!n) return false;
    this._send({ t: 'watch', v: PROTOCOL_VERSION, id: n });
    return true;
  }

  // Ganancia por distancia entre el jugador local y el que habla.
  _voiceGain(id) {
    const g = this.game;
    const ecs = g?.ecs;
    if (!ecs || !g.playerId || !ecs.alive[g.playerId] || !ecs.has(g.playerId, 'transform')) return 1;
    const pos = this.interp.get(id) || (this.lastPeers || []).find((p) => p.id === id);
    if (!pos) return 1;
    const t = ecs.component('transform');
    const d = Math.hypot(pos.x - t.x[g.playerId] / FP, pos.y - t.y[g.playerId] / FP);
    return voiceGainFor(d);
  }

  _playVoice(samples, gain) {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx || !(gain > 0)) return;
    try {
      if (!this.playCtx) this.playCtx = new Ctx({ sampleRate: VOICE_SAMPLE_RATE });
      const ctx = this.playCtx;
      if (ctx.state === 'suspended') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      const buf = ctx.createBuffer(1, samples.length, VOICE_SAMPLE_RATE);
      const data = buf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) data[i] = samples[i] / 32768;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(ctx.destination);
      src.start();
    } catch (err) { /* sin audio */ }
  }

  getSpeaking(now = performance.now()) {
    const out = [];
    for (const [id, s] of [...this.voiceSpeaking]) {
      if (s.until <= now) { this.voiceSpeaking.delete(id); continue; }
      out.push({ id, name: s.name });
    }
    return out;
  }

  _localDefs() {
    try { return this.game?.mapPhysics?.getState?.() || null; } catch (err) { return null; }
  }

  _localWorld() {
    try { return this.game?.getRoomWorld?.() || null; } catch (err) { return null; }
  }

  // Aplica definiciones de colliders y joints que llegan del servidor (al unirse
  // o en caliente) sin reenviarlas de vuelta para no hacer eco.
  _applyPhysics(raw, reason) {
    if (!this.game || !raw) return false;
    this.applyingRemote = true;
    try {
      this.game.setMapPhysics(raw, { remote: true });
    } catch (err) {
      return false;
    } finally {
      this.applyingRemote = false;
    }
    let defs = null;
    try { defs = this.game.mapPhysics?.getState?.() || null; } catch (err) { defs = null; }
    if (!defs) defs = raw;
    this.physics = defs;
    const colliders = Array.isArray(defs?.colliders) ? defs.colliders.length : 0;
    const joints = Array.isArray(defs?.joints) ? defs.joints.length : 0;
    this.onLog(`Mapa del proyecto ${reason}: ${colliders} colliders y ${joints} joints.`);
    this.onPhysics(defs);
    return true;
  }

  // Envía las definiciones activas del proyecto al servidor para que las
  // aplique en caliente a todos los clientes conectados.
  sendMapPhysics(defs = null) {
    if (!this.connected || this.applyingRemote) return false;
    const definitions = defs || this._localDefs();
    if (!definitions) return false;
    this._send({ t: 'physics', v: PROTOCOL_VERSION, definitions });
    return true;
  }

  // Envía al servidor los recursos retirados y las edificaciones de la sala
  // para que los guarde en disco y los reparta a los demás clientes.
  sendWorld(world = null) {
    if (!this.connected || !this.room || this.applyingWorld) return false;
    const raw = world || this._localWorld();
    if (!raw) return false;
    this._send({ t: 'world', v: PROTOCOL_VERSION, world: normalizeRoomWorld(raw) });
    return true;
  }

  // Aplica el mundo de la sala que llega del servidor (al entrar o en
  // caliente) sin reenviarlo de vuelta para no hacer eco. Si el juego local
  // ya coincide no se toca.
  _applyWorld(raw) {
    if (!this.game || !raw) return false;
    const state = normalizeRoomWorld(raw);
    const json = JSON.stringify(state);
    let local = null;
    try { local = this.game.getRoomWorld?.() || null; } catch (err) { local = null; }
    const localJson = local ? JSON.stringify(normalizeRoomWorld(local)) : '';
    if (localJson !== json) {
      if (typeof this.game.setRoomWorld !== 'function') return false;
      this.applyingWorld = true;
      try {
        this.game.setRoomWorld(state, { remote: true });
      } catch (err) {
        return false;
      } finally {
        this.applyingWorld = false;
      }
    }
    this.world = state;
    this.onWorld(state);
    return true;
  }

  // Pide al servidor borrar el guardado de la sala en la que está.
  deleteRoomSave() {
    if (!this.connected || !this.room) return false;
    this._send({ t: 'deleteSave', v: PROTOCOL_VERSION, room: this.room.id });
    return true;
  }

  // Envía un mensaje de chat al servidor; el servidor lo reparte sólo a los
  // jugadores dentro del interés espacial (el remitente recibe su eco con hora).
  sendChat(text) {
    if (!this.connected) return false;
    const clean = cleanChatText(text);
    if (!clean) return false;
    this._send({ t: 'chat', v: PROTOCOL_VERSION, text: clean });
    return true;
  }

  _onChat(msg) {
    const text = cleanChatText(msg.text);
    if (!text) return;
    const time = Number.isFinite(msg.time) ? msg.time : Date.now();
    if (msg.system) {
      // Aviso de la sala: va al historial con su hora y estilo propio, sin
      // crear burbuja sobre ningún sprite ni contar como mensaje propio.
      const entry = { id: 0, name: 'Sistema', text, time, own: false, system: true };
      this.chatLog.push(entry);
      if (this.chatLog.length > CHAT_HISTORY) this.chatLog.shift();
      this.onChat(entry);
      return;
    }
    const id = Number(msg.id) || 0;
    const name = String(msg.name || `Jugador ${id}`).slice(0, 16);
    const entry = { id, name, text, time, own: id > 0 && id === this.id };
    this.chatLog.push(entry);
    if (this.chatLog.length > CHAT_HISTORY) this.chatLog.shift();
    // La burbuja sobre el sprite es sólo para jugadores remotos.
    if (!entry.own && id > 0) {
      this.bubbles.set(id, { id, name, text, until: performance.now() + CHAT_BUBBLE_MS });
      if (this.bubbles.size > CHAT_HISTORY) this.bubbles.delete(this.bubbles.keys().next().value);
    }
    this.onChat(entry);
  }

  // Burbujas activas con su último mensaje; se desvanecen al final de su vida.
  getBubbles(now = performance.now()) {
    const out = [];
    for (const [id, b] of [...this.bubbles]) {
      const left = b.until - now;
      if (left <= 0) { this.bubbles.delete(id); continue; }
      out.push({ id, name: b.name, text: b.text, alpha: Math.min(1, left / 900) });
    }
    return out;
  }

  // ---------- red simulada (consola: netlag, netloss, netclear) ----------
  netSimState() {
    return { lagMs: this.simLagMs, loss: this.simLoss, active: this.simLagMs > 0 || this.simLoss > 0 };
  }

  // netlag: retrasa los mensajes del WebSocket (ida y vuelta) los milisegundos
  // indicados; 0 los quita y entrega ya los que estaban en espera.
  setSimLag(ms) {
    const n = Number(ms);
    this.simLagMs = Number.isFinite(n) ? Math.max(0, Math.min(NET_SIM_MAX_LAG_MS, Math.round(n))) : 0;
    if (!(this.simLagMs > 0)) this._flushSimPending();
    this.onNetSim(this.netSimState());
    return this.simLagMs;
  }

  // netloss: descarta ese porcentaje de mensajes del WebSocket en cada
  // sentido; 0 lo quita.
  setSimLoss(percent) {
    const n = Number(percent);
    this.simLoss = Number.isFinite(n) ? Math.max(0, Math.min(NET_SIM_MAX_LOSS, Math.round(n))) : 0;
    this.simOutAcc = 0;
    this.simInAcc = 0;
    this.onNetSim(this.netSimState());
    return this.simLoss;
  }

  // netclear: quita la latencia y la pérdida simuladas y entrega lo pendiente.
  clearNetSim() {
    this.simLagMs = 0;
    this.simLoss = 0;
    this.simOutAcc = 0;
    this.simInAcc = 0;
    this._flushSimPending();
    const state = this.netSimState();
    this.onNetSim(state);
    return state;
  }

  // Descarte por porcentaje: cada 100/loss mensajes se va uno, con contadores
  // separados para lo que sale y lo que entra.
  _simDrop(direction) {
    if (!(this.simLoss > 0)) return false;
    if (direction === 'in') {
      this.simInAcc += this.simLoss;
      if (this.simInAcc >= 100) { this.simInAcc -= 100; return true; }
      return false;
    }
    this.simOutAcc += this.simLoss;
    if (this.simOutAcc >= 100) { this.simOutAcc -= 100; return true; }
    return false;
  }

  _simLater(fn) {
    const ms = this.simLagMs;
    if (!(ms > 0)) { fn(); return; }
    const entry = { timer: 0, fn };
    entry.timer = setTimeout(() => {
      const i = this.simPending.indexOf(entry);
      if (i < 0) return;
      this.simPending.splice(i, 1);
      fn();
    }, ms);
    this.simPending.push(entry);
  }

  _flushSimPending() {
    if (!this.simPending.length) return;
    const pending = this.simPending;
    this.simPending = [];
    for (const entry of pending) {
      clearTimeout(entry.timer);
      entry.fn();
    }
  }

  _clearSimPending() {
    for (const entry of this.simPending) clearTimeout(entry.timer);
    this.simPending = [];
  }

  _send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return;
    if (this._simDrop('out')) return;
    if (this.simLagMs > 0) {
      const ws = this.ws;
      this._simLater(() => {
        if (this.ws !== ws || !ws || ws.readyState !== 1) return;
        try { ws.send(JSON.stringify(obj)); } catch (err) { /* se pierde un mensaje */ }
      });
      return;
    }
    try { this.ws.send(JSON.stringify(obj)); } catch (err) { /* se pierde un mensaje */ }
  }

  // Entrega un mensaje recibido del WebSocket con la pérdida y la latencia
  // simuladas si están activas; si el socket cambia, el mensaje viejo se cae.
  _receiveMessage(ws, msg) {
    if (this._simDrop('in')) return;
    if (this.simLagMs > 0) {
      this._simLater(() => {
        if (this.ws !== ws) return;
        this._onMessage(msg);
      });
      return;
    }
    this._onMessage(msg);
  }

  _sendInput() {
    if (!this.connected || !this.ws || !this.room || !this.game || !this.engine) return;
    const mv = this.engine.input.moveVector();
    const t = this.game.ecs.component('transform');
    const pid = this.game.playerId;
    const a = this.game.ecs.component('actor');
    this.seq++;
    this._send({
      t: 'input', v: PROTOCOL_VERSION, seq: this.seq,
      dx: mv.x, dy: mv.y,
      dir: a ? a.dir[pid] : 0,
    });
  }

  _onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.v !== undefined && msg.v !== PROTOCOL_VERSION) {
      this.onStatus(`Versión de protocolo incompatible: servidor ${msg.v}, cliente ${PROTOCOL_VERSION}`, 'err');
      return;
    }
    if (msg.t === 'welcome') {
      this.id = msg.id;
      this.roster = null;
      const info = msg.room && typeof msg.room === 'object' ? msg.room : null;
      this.room = info ? {
        id: Number(info.id) || 0,
        name: String(info.name || 'Sala').slice(0, 24),
        maxPlayers: Number(info.maxPlayers) || 0,
        players: Number(info.players) || 0,
        locked: !!info.locked,
        ownerId: Number(info.owner) || 0,
        seed: Number.isFinite(msg.seed) ? msg.seed : 0,
      } : null;
      this.seed = Number.isFinite(msg.seed) ? msg.seed : 0;
      if (!this.reconnecting) {
        this.spectating = false;
        this.watch = [];
      }
      // La vuelta conserva la sala para reconectar si vuelve a caer.
      if (this.rejoin && this.room) {
        this.rejoin.room = this.room.id;
        this.rejoin.roomName = this.room.name;
        this.rejoin.maxPlayers = this.room.maxPlayers;
      }
      this._stopReconnect();
      this.onStatus(
        this.room
          ? `Conectado como jugador ${this.id} · sala «${this.room.name}» · seed ${msg.seed} · protocolo v${msg.v}`
          : `Conectado como jugador ${this.id} · seed ${msg.seed} · protocolo v${msg.v}`,
        'ok'
      );
      if (this.game && Number.isFinite(msg.timeOfDay)) this.game.timeOfDay = msg.timeOfDay;
      if (this.game && msg.weather) {
        if (this.game.weather && typeof this.game.weather === 'object') this.game.weather.kind = msg.weather;
        else this.game.weather = { kind: msg.weather, timer: 50 };
      }
      // El servidor siempre manda las definiciones activas del proyecto y el
      // mundo de la sala (recursos retirados y edificaciones), más la hora de
      // su último guardado en disco.
      if (msg.mapPhysics) this._applyPhysics(msg.mapPhysics, 'recibido del servidor');
      this.roomSavedAt = Number.isFinite(msg.savedAt) && msg.savedAt > 0 ? msg.savedAt : 0;
      if (msg.world) this._applyWorld(msg.world);
      this.onRoom(this.room);
      this.onSaved(this.roomSavedAt);
      return;
    }
    if (msg.t === 'roomList') {
      this.rooms = (Array.isArray(msg.rooms) ? msg.rooms : [])
        .filter((r) => r && typeof r === 'object')
        .map((r) => ({
          id: Number(r.id) || 0,
          name: String(r.name || 'Sala').slice(0, 24),
          players: Math.max(0, Number(r.players) || 0),
          maxPlayers: Math.max(0, Number(r.maxPlayers) || 0),
          locked: !!r.locked,
        }))
        .filter((r) => r.id > 0);
      this.onRooms(this.rooms);
      return;
    }
    if (msg.t === 'physics') {
      this._applyPhysics(msg.definitions, 'actualizado en caliente');
      return;
    }
    if (msg.t === 'world') {
      this._applyWorld(msg.world);
      return;
    }
    if (msg.t === 'roomSaved') {
      this.roomSavedAt = Number.isFinite(msg.savedAt) && msg.savedAt > 0 ? msg.savedAt : 0;
      this.onSaved(this.roomSavedAt);
      return;
    }
    if (msg.t === 'roster') {
      const players = (Array.isArray(msg.players) ? msg.players : [])
        .filter((p) => p && typeof p === 'object')
        .map((p) => ({
          id: Number(p.id) || 0,
          name: String(p.name || 'Jugador').slice(0, 16),
          owner: !!p.owner,
        }))
        .filter((p) => p.id > 0);
      const blocked = (Array.isArray(msg.blocked) ? msg.blocked : [])
        .map((b) => (typeof b === 'string' ? b : b && b.name))
        .filter((n) => typeof n === 'string' && n.trim())
        .map((n) => n.trim().slice(0, 16));
      const ownerId = Number(msg.owner) || 0;
      const roomId = Number(msg.room) || (this.room ? this.room.id : 0);
      this.roster = { room: roomId, ownerId, players, blocked };
      if (this.room && roomId === this.room.id) {
        this.room.ownerId = ownerId;
        this.room.players = players.length;
      }
      this.onRoster(this.roster);
      return;
    }
    if (msg.t === 'notice') {
      const text = String(msg.text || '').slice(0, 160);
      if (text) this.onNotice(text);
      return;
    }
    if (msg.t === 'kicked') {
      const message = String(msg.message || 'Te sacaron de la sala.').slice(0, 160);
      this.stopTalking();
      this.id = 0;
      this.room = null;
      this.roster = null;
      this.rejoin = null;
      this.physics = null;
      this.world = null;
      this.roomSavedAt = 0;
      this.spectating = false;
      this.watch = [];
      this._clearSimPending();
      this._clearRemote();
      this.onRoom(null);
      this.onStatus(message, 'warn');
      this.onNotice(message);
      this.requestRooms();
      return;
    }
    if (msg.t === 'chat') {
      this._onChat(msg);
      return;
    }
    if (msg.t === 'voice') {
      this._onVoice(msg);
      return;
    }
    if (msg.t === 'spectate') {
      const id = Number(msg.id) || 0;
      const entry = {
        id,
        name: String(msg.name || `Jugador ${id}`).slice(0, 16),
        spectating: !!msg.spectating,
        self: id > 0 && id === this.id,
      };
      if (entry.self) {
        this.spectating = entry.spectating;
        if (!entry.spectating) this.watch = [];
      }
      this.onSpectate(entry);
      return;
    }
    if (msg.t === 'watch') {
      this.watch = (Array.isArray(msg.players) ? msg.players : [])
        .filter((p) => p && typeof p === 'object')
        .map((p) => ({ id: Number(p.id) || 0, name: String(p.name || 'Jugador').slice(0, 16) }))
        .filter((p) => p.id > 0);
      this.onWatch(this.watch);
      return;
    }
    if (msg.t === 'snapshot') {
      this._onSnapshot(msg);
      return;
    }
    if (msg.t === 'error') {
      const message = String(msg.message || 'Error del servidor');
      const code = String(msg.code || '');
      if (this.reconnecting && this.rejoin) {
        // Si la sala se cerró al quedar vacía, se vuelve a crear con lo guardado.
        if (code === 'room-missing' && this.rejoin.room && this.rejoin.roomName) {
          this.rejoin.room = 0;
          this.onStatus(`La sala se cerró; volviendo a crear «${this.rejoin.roomName}»…`, 'warn');
          if (!this._sendCreate(this.rejoin)) this._failReconnect(message);
          return;
        }
        this._failReconnect(message);
        return;
      }
      this.onStatus(message, 'err');
    }
  }

  _onSnapshot(msg, now = performance.now()) {
    if (!this.game || !this.engine) return;
    this.lastSnapshot = performance.now();
    if (Array.isArray(msg.joints)) reconcileJointSnapshot(this.game.mapPhysics, msg.joints);
    const players = Array.isArray(msg.players) ? msg.players : [];
    if (Number.isFinite(msg.timeOfDay)) this.game.timeOfDay = msg.timeOfDay;
    if (msg.weather && typeof msg.weather === 'string') {
      if (!this.game.weather || typeof this.game.weather !== 'object') this.game.weather = { kind: 'clear', timer: 50 };
      if (this.game.weather.kind !== msg.weather) {
        this.game.weather.kind = msg.weather;
        this.game.weather.timer = 40;
      }
    }
    const me = players.find((p) => p.id === this.id);
    const playerId = this.game.playerId;
    if (me && playerId && this.game.ecs.alive[playerId]) {
      const t = this.game.ecs.component('transform');
      const erx = me.x * FP - t.x[playerId];
      const ery = me.y * FP - t.y[playerId];
      const err = Math.hypot(erx, ery);
      // Predicción local + reconciliación con el servidor autoritativo.
      if (err > 1.15 * FP) {
        t.x[playerId] = Math.round(me.x * FP);
        t.y[playerId] = Math.round(me.y * FP);
      } else if (err > 0.12 * FP) {
        t.x[playerId] += Math.round(erx * 0.12);
        t.y[playerId] += Math.round(ery * 0.12);
      }
    }
    const seen = new Set();
    for (const p of players) {
      if (p.id === this.id) continue;
      seen.add(p.id);
      this._bufferRemote(p, now);
    }
    for (const id of [...this.remote.keys()]) {
      if (seen.has(id)) continue;
      const ent = this.remote.get(id);
      if (ent && this.game.ecs.alive[ent]) this.game.ecs.destroy(ent);
      this.remote.delete(id);
    }
    for (const id of [...this.interp.keys()]) {
      if (!seen.has(id)) { this.interp.delete(id); this.trails.delete(id); }
    }
    // Jugadores de la sala para el minimapa: incluye a los que quedan fuera del
    // interés espacial; su posición se interpola entre snapshots.
    if (Array.isArray(msg.roomPlayers)) {
      const seenRoom = new Set();
      for (const p of msg.roomPlayers) {
        if (!p || typeof p !== 'object') continue;
        const id = Number(p.id) || 0;
        if (!id) continue;
        seenRoom.add(id);
        this._bufferRoomPlayer(p, now);
      }
      for (const id of [...this.roomInterp.keys()]) {
        if (!seenRoom.has(id)) this.roomInterp.delete(id);
      }
    }
    const list = [];
    for (const id of seen) {
      const rec = this.interp.get(id);
      if (rec) list.push({ id, x: rec.x, y: rec.y, name: rec.name });
    }
    this.lastPeers = list;
    this.onPeers(list);
  }

  // Guarda el snapshot del jugador remoto en su búfer. Si el salto respecto a
  // lo dibujado es grande, se corrige en seco y se descarta el búfer viejo.
  _bufferRemote(p, now = performance.now()) {
    const game = this.game;
    if (!game || !game.engine) return;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const dir = Math.max(0, Math.min(3, p.dir | 0));
    const name = String(p.name || `Jugador ${p.id}`).slice(0, 16);
    const turn = DIR_TURNS[dir];
    let rec = this.interp.get(p.id);
    if (!rec) {
      rec = { id: p.id, name, buffer: [], x: p.x, y: p.y, turn, dir };
      this.interp.set(p.id, rec);
      this._ensureRemoteEntity(rec);
      rec.buffer.push({ t: now, x: p.x, y: p.y, turn });
      return;
    }
    rec.name = name;
    if (Math.hypot(p.x - rec.x, p.y - rec.y) > REMOTE_SNAP_TILES) {
      rec.buffer.length = 0;
      rec.x = p.x;
      rec.y = p.y;
      rec.turn = turn;
      rec.dir = dir;
      rec.buffer.push({ t: now, x: p.x, y: p.y, turn });
      // Un salto grande (reaparición) no une el rastro viejo con el nuevo.
      this.trails.delete(p.id);
      return;
    }
    rec.buffer.push({ t: now, x: p.x, y: p.y, turn });
    if (rec.buffer.length > REMOTE_BUFFER) rec.buffer.shift();
  }

  // Búfer de posición de cada jugador de la sala para el minimapa; recibe a
  // todos (también a los que quedan fuera del interés espacial). Si el salto
  // respecto a lo dibujado es grande, se corrige en seco.
  _bufferRoomPlayer(p, now = performance.now()) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const id = Number(p.id) || 0;
    if (!id) return;
    const name = String(p.name || `Jugador ${id}`).slice(0, 16);
    let rec = this.roomInterp.get(id);
    if (!rec) {
      rec = { id, name, x: p.x, y: p.y, buffer: [] };
      this.roomInterp.set(id, rec);
    }
    rec.name = name;
    if (Math.hypot(p.x - rec.x, p.y - rec.y) > REMOTE_SNAP_TILES) {
      rec.buffer.length = 0;
      rec.x = p.x;
      rec.y = p.y;
      rec.buffer.push({ t: now, x: p.x, y: p.y });
      // Un salto grande también corta el rastro de ese jugador.
      this.trails.delete(id);
      return;
    }
    rec.buffer.push({ t: now, x: p.x, y: p.y });
    if (rec.buffer.length > REMOTE_BUFFER) rec.buffer.shift();
  }

  _ensureRemoteEntity(rec) {
    const game = this.game;
    if (!game || !game.engine) return 0;
    let ent = this.remote.get(rec.id);
    if (ent && game.ecs.alive[ent]) return ent;
    ent = game.engine.spawnSprite({
      x: rec.x, y: rec.y, frame: `player_${DIR_NAMES[rec.dir]}0`, layer: 1, shadow: 55, outline: 1,
      tint: 0xbfe6ffff, alpha: 255, unlit: 0,
    });
    if (ent) this.remote.set(rec.id, ent);
    return ent || 0;
  }

  // Dibuja cada jugador remoto en el instante actual menos el retraso (~100 ms),
  // interpolando entre los dos snapshots que lo rodean y extrapolando hasta
  // REMOTE_EXTRAP_MS con la velocidad del último tramo si falta el siguiente.
  interpolateRemotes(now = performance.now(), delay = REMOTE_INTERP_MS) {
    const renderTime = now - delay;
    const views = [];
    for (const rec of this.interp.values()) {
      const buf = rec.buffer;
      if (!buf.length) continue;
      const s = sampleRemote(buf, renderTime);
      const turn = Number.isFinite(s.turn) ? s.turn : rec.turn;
      rec.x = s.x;
      rec.y = s.y;
      rec.turn = turn;
      rec.dir = TURN_DIRS[Math.round(normTurn(turn) / (TURNS / 4)) % 4];
      this._recordTrail(rec.id, rec.name, s.x, s.y, renderTime);
      while (buf.length > 2 && buf[1].t <= renderTime) buf.shift();
      views.push({ id: rec.id, name: rec.name, x: s.x, y: s.y, dir: rec.dir, turn });
    }
    return views;
  }

  // Guarda en el rastro del jugador su posición interpolada de este cuadro:
  // como mucho un punto cada TRAIL_STEP_MS y con TRAIL_MS de vida.
  _recordTrail(id, name, x, y, t) {
    let trail = this.trails.get(id);
    if (!trail) { trail = createTrail(id, name); this.trails.set(id, trail); }
    if (trail.name !== name) trail.name = name;
    addTrailPoint(trail, x, y, t);
  }

  // Rastros para dibujar en este cuadro: por jugador, sus puntos recientes
  // con la opacidad ya calculada (1 el más nuevo y 0 al cumplir su vida) y
  // su posición actual interpolada; no devuelve rastros vacíos.
  getTrails(now = performance.now()) {
    const renderTime = now - REMOTE_INTERP_MS;
    const out = [];
    for (const [id, trail] of this.trails) {
      pruneTrail(trail, renderTime);
      if (!trail.points.length) { this.trails.delete(id); continue; }
      const points = [];
      for (const p of trail.points) {
        const alpha = trailAlpha(renderTime - p.t);
        if (alpha > 0) points.push({ x: p.x, y: p.y, alpha });
      }
      if (!points.length) continue;
      const rec = this.interp.get(id);
      const last = trail.points[trail.points.length - 1];
      out.push({
        id, name: trail.name,
        x: rec ? rec.x : last.x,
        y: rec ? rec.y : last.y,
        points,
      });
    }
    return out;
  }

  // Posiciones interpoladas (o extrapoladas si falta el snapshot siguiente) de
  // todos los jugadores de la sala para el minimapa: mismo retraso (~100 ms) y
  // suavizado que los sprites remotos, para que los puntos no salten entre
  // snapshots.
  interpolateRoomPlayers(now = performance.now(), delay = REMOTE_INTERP_MS) {
    const renderTime = now - delay;
    const views = [];
    for (const rec of this.roomInterp.values()) {
      const buf = rec.buffer;
      if (!buf.length) continue;
      const s = sampleRemote(buf, renderTime);
      rec.x = s.x;
      rec.y = s.y;
      while (buf.length > 2 && buf[1].t <= renderTime) buf.shift();
      views.push({ id: rec.id, name: rec.name, x: s.x, y: s.y });
    }
    return views;
  }

  // Un paso de render (60 FPS): mueve el sprite de cada jugador remoto a su
  // pose interpolada y deja sus datos para burbujas y etiquetas.
  updateRemotes(now = performance.now()) {
    const views = this.interpolateRemotes(now);
    const game = this.game;
    if (!game || !game.engine) return views;
    const t = game.ecs.component('transform');
    const s = game.ecs.component('sprite');
    const list = [];
    for (const v of views) {
      const ent = this.remote.get(v.id);
      if (!ent || !game.ecs.alive[ent]) continue;
      t.x[ent] = Math.round(v.x * FP);
      t.y[ent] = Math.round(v.y * FP);
      if (s) s.frame[ent] = game.engine.atlas.frameId(`player_${DIR_NAMES[v.dir]}0`);
      list.push({ id: v.id, name: v.name, x: v.x, y: v.y, dir: v.dir });
    }
    this.lastPeers = list;
    return views;
  }

  _clearRemote() {
    if (this.game) {
      for (const ent of this.remote.values()) {
        if (this.game.ecs.alive[ent]) this.game.ecs.destroy(ent);
      }
    }
    this.remote.clear();
    this.interp.clear();
    this.roomInterp.clear();
    this.trails.clear();
    this.bubbles.clear();
    this.voiceSpeaking.clear();
    this.voiceMuted.clear();
    const hadSpectate = this.spectating || this.watch.length > 0;
    this.spectating = false;
    this.watch = [];
    this.lastPeers = [];
    this.onPeers([]);
    if (hadSpectate) {
      this.onWatch([]);
      this.onSpectate(null);
    }
  }
}
