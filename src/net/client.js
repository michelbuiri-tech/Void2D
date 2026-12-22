// Cliente multijugador de Probon: WebSocket autoritativo, interés espacial,
// protocolo versionado y predicción/reconciliación del jugador local.
import { FP } from '../core/fixed.js';
import {
  PROTOCOL_VERSION, CHAT_HISTORY, CHAT_BUBBLE_MS, cleanChatText,
  cleanRoomName, cleanRoomPassword, cleanMaxPlayers,
} from './protocol.js';
import { reconcileJointSnapshot } from './map-sync.js';

export { PROTOCOL_VERSION };
const DIR_NAMES = ['down', 'left', 'right', 'up'];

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
    this.chatLog = [];
    this.bubbles = new Map();
    this.rooms = [];
    this.room = null;
    this.seed = 0;
  }

  // Abre el WebSocket y pide la lista de salas; para entrar o crear una sala
  // se usa joinRoom o createRoom con la conexión ya abierta.
  connect(url) {
    this.disconnect();
    if (!url) { this.onStatus('URL inválida', 'err'); return; }
    this.url = url;
    try {
      this.ws = new WebSocket(url);
    } catch (err) {
      this.onStatus(`No se pudo abrir WebSocket: ${err.message}`, 'err');
      return;
    }
    this.onStatus('Conectando…', 'warn');
    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.onStatus('Conectado · pide o crea una sala', 'warn');
      this.requestRooms();
      this.timer = setInterval(() => this._sendInput(), 50);
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch (err) { return; }
      this._onMessage(msg);
    });
    this.ws.addEventListener('error', () => {
      this.onStatus('Error de conexión. ¿Está el servidor Probon activo?', 'err');
    });
    this.ws.addEventListener('close', () => {
      this.connected = false;
      clearInterval(this.timer);
      this.timer = null;
      this.id = 0;
      this.room = null;
      this.rooms = [];
      this._clearRemote();
      this.onStatus('Desconectado del servidor.', 'warn');
      this.onRoom(null);
      this.onRooms([]);
    });
  }

  disconnect() {
    if (this.ws) {
      try { this.ws.close(); } catch (err) { /* ignorar */ }
      this.ws = null;
    }
    clearInterval(this.timer);
    this.timer = null;
    this.connected = false;
    this.id = 0;
    this.room = null;
    this.rooms = [];
    this._clearRemote();
    this.onStatus('Sin conexión', 'warn');
    this.onRoom(null);
    this.onRooms([]);
  }

  requestRooms() {
    if (!this.connected) return false;
    this._send({ t: 'rooms', v: PROTOCOL_VERSION });
    return true;
  }

  // Crea una sala con nombre, jugadores máximos y contraseña opcional, y entra
  // en ella como su primer jugador.
  createRoom(options = {}) {
    if (!this.connected) return false;
    const roomName = cleanRoomName(options.roomName);
    if (!roomName) return false;
    this._send({
      t: 'createRoom', v: PROTOCOL_VERSION,
      name: options.name || this.name,
      roomName,
      maxPlayers: cleanMaxPlayers(options.maxPlayers),
      password: cleanRoomPassword(options.password),
      mapPhysics: this._localDefs(),
    });
    return true;
  }

  // Entra en una sala de la lista; la contraseña es opcional si la sala no tiene.
  joinRoom(roomId, password = '') {
    if (!this.connected) return false;
    const id = Number(roomId) || 0;
    if (!id) return false;
    this._send({
      t: 'hello', v: PROTOCOL_VERSION,
      name: this.name,
      room: id,
      password: cleanRoomPassword(password),
      mapPhysics: this._localDefs(),
    });
    return true;
  }

  // Sale de la sala sin cerrar el WebSocket: libera el puesto, limpia los
  // jugadores remotos y vuelve a pedir la lista de salas.
  leaveRoom() {
    if (!this.connected) return false;
    if (!this.room && !this.id) return false;
    this._send({ t: 'leave', v: PROTOCOL_VERSION });
    this.id = 0;
    this.room = null;
    this.physics = null;
    this._clearRemote();
    this.onStatus('Has salido de la sala.', 'warn');
    this.onRoom(null);
    this.requestRooms();
    return true;
  }

  _localDefs() {
    try { return this.game?.mapPhysics?.getState?.() || null; } catch (err) { return null; }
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
    const id = Number(msg.id) || 0;
    const name = String(msg.name || `Jugador ${id}`).slice(0, 16);
    const time = Number.isFinite(msg.time) ? msg.time : Date.now();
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

  _send(obj) {
    if (!this.ws || this.ws.readyState !== 1) return;
    try { this.ws.send(JSON.stringify(obj)); } catch (err) { /* se pierde un mensaje */ }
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
      const info = msg.room && typeof msg.room === 'object' ? msg.room : null;
      this.room = info ? {
        id: Number(info.id) || 0,
        name: String(info.name || 'Sala').slice(0, 24),
        maxPlayers: Number(info.maxPlayers) || 0,
        players: Number(info.players) || 0,
        locked: !!info.locked,
        seed: Number.isFinite(msg.seed) ? msg.seed : 0,
      } : null;
      this.seed = Number.isFinite(msg.seed) ? msg.seed : 0;
      this.onStatus(
        this.room
          ? `Conectado como jugador ${this.id} · sala «${this.room.name}» · seed ${msg.seed} · protocolo v${msg.v}`
          : `Conectado como jugador ${this.id} · seed ${msg.seed} · protocolo v${msg.v}`,
        'ok'
      );
      if (this.game && Number.isFinite(msg.timeOfDay)) this.game.timeOfDay = msg.timeOfDay;
      if (this.game && msg.weather) this.game.weather.kind = msg.weather;
      // El servidor siempre manda las definiciones activas del proyecto.
      if (msg.mapPhysics) this._applyPhysics(msg.mapPhysics, 'recibido del servidor');
      this.onRoom(this.room);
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
    if (msg.t === 'chat') {
      this._onChat(msg);
      return;
    }
    if (msg.t === 'snapshot') {
      this._onSnapshot(msg);
      return;
    }
    if (msg.t === 'error') {
      this.onStatus(String(msg.message || 'Error del servidor'), 'err');
    }
  }

  _onSnapshot(msg) {
    if (!this.game || !this.engine) return;
    this.lastSnapshot = performance.now();
    if (Array.isArray(msg.joints)) reconcileJointSnapshot(this.game.mapPhysics, msg.joints);
    const players = Array.isArray(msg.players) ? msg.players : [];
    if (Number.isFinite(msg.timeOfDay)) this.game.timeOfDay = msg.timeOfDay;
    if (msg.weather && typeof msg.weather === 'string') {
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
      this._upsertRemote(p);
    }
    for (const id of [...this.remote.keys()]) {
      if (!seen.has(id)) {
        const ent = this.remote.get(id);
        if (ent && this.game.ecs.alive[ent]) this.game.ecs.destroy(ent);
        this.remote.delete(id);
      }
    }
    const list = players.filter((p) => p.id !== this.id).map((p) => ({
      id: p.id, x: p.x, y: p.y, name: p.name || `Jugador ${p.id}`,
    }));
    this.lastPeers = list;
    this.onPeers(list);
  }

  _upsertRemote(p) {
    const game = this.game;
    if (!game || !game.engine) return;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    let ent = this.remote.get(p.id);
    const dir = Math.max(0, Math.min(3, p.dir | 0));
    const frame = `player_${DIR_NAMES[dir]}0`;
    if (!ent || !game.ecs.alive[ent]) {
      ent = game.engine.spawnSprite({
        x: p.x, y: p.y, frame, layer: 1, shadow: 55, outline: 1,
        tint: 0xbfe6ffff, alpha: 255, unlit: 0,
      });
      if (ent) this.remote.set(p.id, ent);
    } else {
      const t = game.ecs.component('transform');
      t.x[ent] = Math.round(p.x * FP);
      t.y[ent] = Math.round(p.y * FP);
      const s = game.ecs.component('sprite');
      if (s) s.frame[ent] = game.engine.atlas.frameId(frame);
    }
  }

  _clearRemote() {
    if (!this.game) return;
    for (const ent of this.remote.values()) {
      if (this.game.ecs.alive[ent]) this.game.ecs.destroy(ent);
    }
    this.remote.clear();
    this.bubbles.clear();
    this.lastPeers = [];
    this.onPeers([]);
  }
}
