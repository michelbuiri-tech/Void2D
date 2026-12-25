// Servidor autoritativo de Probon: sirve la web, atiende WebSocket con salas
// (nombre, jugadores máximos y contraseña opcional) y simula cada partida a
// 60 Hz con interés espacial y protocolo versionado, sin deps.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import dgram from 'node:dgram';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { baseTileAt, isSolidTile, spawnTile } from './src/core/worldgen.js';
import { normalizeMapPhysics } from './src/core/map-defs.js';
import {
  PROTOCOL_VERSION, SNAPSHOT_MS, INTEREST_RADIUS, cleanChatText, makeSystemChat,
  cleanRoomName, cleanRoomPassword, cleanMaxPlayers, cleanVoiceData,
} from './src/net/protocol.js';
import { buildMapSim, readJointStates, jointsInInterest } from './src/net/map-sync.js';
import {
  normalizeRoomWorld, roomWorldKey, roomLayerCount, ROOM_AUTOSAVE_MS, ROOM_WORLD_LAYER_MAX,
} from './src/net/room-world.js';
import { cleanPlayerName, isPlayerBanned, nextOwnerId, makeRoster, removePlayerBan } from './src/net/room-roster.js';
import { normalizeLoadTestRequest, loadTestResultLine } from './src/net/load-test.js';
import {
  LAN_DEFAULT_PORT, LAN_BEACON_INTERVAL_MS, LAN_SCAN_TIMEOUT_MS,
  lanAddresses, lanUrls, lanBroadcastAddresses, createLanBeacon, createLanProbe,
  parseLanBeacon, lanServerFromBeacon, isLanOrLocalAddress,
} from './src/net/lan.js';
import {
  normalizePlannerOrder, PLANNER_LIMITS,
} from './src/studio/planner-bridge.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const SEED = 1337;
const PROTOCOL = PROTOCOL_VERSION;
const TICK = 1 / 60;
const START = spawnTile(SEED);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.apk': 'application/vnd.android.package-archive',
};

const clients = new Set();
let nextId = 1;
let tick = 0;
const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'snow'];

// Salas: cada una mantiene su propio mundo (tiempo, clima, jugadores y
// definiciones activas de colliders y joints). El primer cliente de la sala
// siembra sus definiciones si aún no tiene; los cambios llegan como «physics»
// y se aplican en caliente a los clientes de esa sala. La sala se cierra al
// quedar vacía.
const ROOM_LIMIT = 32;
const rooms = new Map();
let nextRoomId = 1;

const PASSWORD_ITERATIONS = 100000;

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''), 'utf8');
  const y = Buffer.from(String(b ?? ''), 'utf8');
  if (!x.length || x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(x, y); } catch (err) { return false; }
}

// Contraseñas de salas nuevas con sal (PBKDF2-SHA256); las guardadas antes
// con sha256 sin sal se siguen aceptando al entrar.
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(String(password ?? ''), salt, PASSWORD_ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2$${PASSWORD_ITERATIONS}$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const value = String(stored || '');
  if (!value) return true;
  if (value.startsWith('pbkdf2$')) {
    const parts = value.split('$');
    if (parts.length !== 4) return false;
    const iterations = Math.max(1000, Math.min(600000, parseInt(parts[1], 10) || PASSWORD_ITERATIONS));
    try {
      const got = crypto.pbkdf2Sync(String(password ?? ''), parts[2], iterations, 32, 'sha256').toString('hex');
      return safeEqual(got, parts[3]);
    } catch (err) { return false; }
  }
  const legacy = crypto.createHash('sha256').update(String(password ?? '')).digest('hex');
  return safeEqual(legacy, value);
}

// Límite de ritmo por cliente: evita spam de chat, voz, watch y cambios.
const RATE_LIMITS_MS = { chat: 250, voice: 40, watch: 180, world: 80, physics: 80, died: 800, respawn: 800, kick: 250, ban: 250, unban: 250 };
function allowRate(client, key) {
  const limit = RATE_LIMITS_MS[key] || 0;
  if (!limit) return true;
  const now = Date.now();
  if (!client.rates) client.rates = new Map();
  const last = client.rates.get(key) || 0;
  if (now - last < limit) return false;
  client.rates.set(key, now);
  return true;
}

// Contraseña de sala: cada fallo cuenta por sala y dirección. Tras 5 fallos en
// un minuto se bloquea la sala para esa dirección 15 s, el doble en cada
// bloqueo nuevo hasta 5 minutos; acertar reinicia el contador.
const ROOM_PASSWORD_MAX_FAILS = 5;
const ROOM_PASSWORD_WINDOW_MS = 60 * 1000;
const ROOM_PASSWORD_LOCK_BASE_MS = 15 * 1000;
const ROOM_PASSWORD_LOCK_MAX_MS = 5 * 60 * 1000;

function passwordAttemptKey(client) {
  return String(client?.address || 'local');
}

function prunePasswordAttempts(room, now) {
  const map = room.passwordAttempts;
  for (const [key, entry] of map) {
    if (!entry) { map.delete(key); continue; }
    if (entry.lockedUntil > now) continue;
    if (now - entry.windowStart > ROOM_PASSWORD_WINDOW_MS) map.delete(key);
  }
  if (map.size > 512) {
    const oldest = [...map.entries()].sort((a, b) => (a[1].lastAt || 0) - (b[1].lastAt || 0));
    for (let i = 0; i < oldest.length - 512; i++) map.delete(oldest[i][0]);
  }
}

function passwordAttemptState(room, client) {
  if (!room.passwordAttempts) room.passwordAttempts = new Map();
  const key = passwordAttemptKey(client);
  const now = Date.now();
  let entry = room.passwordAttempts.get(key);
  if (!entry) {
    entry = { fails: 0, windowStart: now, lockedUntil: 0, locks: 0, lastAt: now };
    room.passwordAttempts.set(key, entry);
    if (room.passwordAttempts.size > 512) prunePasswordAttempts(room, now);
  }
  if (entry.lockedUntil && now >= entry.lockedUntil) {
    entry.lockedUntil = 0;
    entry.fails = 0;
    entry.windowStart = now;
  }
  if (!entry.lockedUntil && entry.fails && now - entry.windowStart > ROOM_PASSWORD_WINDOW_MS) {
    entry.fails = 0;
    entry.windowStart = now;
  }
  return entry;
}

function passwordLockRemainingMs(room, client) {
  const entry = room.passwordAttempts?.get(passwordAttemptKey(client));
  if (!entry || !entry.lockedUntil) return 0;
  return Math.max(0, entry.lockedUntil - Date.now());
}

function recordPasswordFailure(room, client) {
  const entry = passwordAttemptState(room, client);
  const now = Date.now();
  entry.fails += 1;
  entry.lastAt = now;
  if (entry.fails >= ROOM_PASSWORD_MAX_FAILS) {
    entry.locks = Math.min((entry.locks || 0) + 1, 8);
    const wait = Math.min(ROOM_PASSWORD_LOCK_MAX_MS, ROOM_PASSWORD_LOCK_BASE_MS * (2 ** (entry.locks - 1)));
    entry.lockedUntil = now + wait;
  }
  return entry;
}

function clearPasswordFailures(room, client) {
  if (room.passwordAttempts) room.passwordAttempts.delete(passwordAttemptKey(client));
}

// Guardado en disco del mundo de cada sala: se identifica por el nombre y la
// contraseña (su hash), se autoguarda cada minuto y al cerrarse la sala, y al
// recrear una sala con el mismo nombre y la misma contraseña se restaura su
// mundo en vez de empezar de cero. Un archivo por sala en ROOM_SAVE_DIR.
const ROOM_SAVE_DIR = process.env.PROBON_SAVE_DIR || path.join(ROOT, 'saves');
const roomSaves = new Map();

function roomSaveFile(key) {
  const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
  return path.join(ROOM_SAVE_DIR, `sala-${hash}.json`);
}

const ROOM_WORLD_LAYERS = ['decor', 'roof', 'collision'];

function roomWorldPayload(room) {
  const layers = { decor: [], roof: [], collision: [] };
  for (const layer of ROOM_WORLD_LAYERS) {
    const map = room.layers && room.layers[layer];
    if (!map) continue;
    for (const [key, value] of map) {
      const [tx, ty] = key.split(',').map(Number);
      layers[layer].push([tx, ty, value]);
    }
  }
  return normalizeRoomWorld({
    removedResources: [...room.removedResources],
    buildings: [...room.buildings.values()],
    layers,
  });
}

function roomLayersFromWorld(world) {
  const layers = { decor: new Map(), roof: new Map(), collision: new Map() };
  for (const layer of ROOM_WORLD_LAYERS) {
    for (const entry of world?.layers?.[layer] || []) {
      if (!Array.isArray(entry) || entry.length < 3) continue;
      layers[layer].set(`${entry[0]},${entry[1]}`, entry[2]);
    }
  }
  return layers;
}

function roomWorldHasContent(world) {
  return !!world && (world.removedResources.length > 0 || world.buildings.length > 0 || roomLayerCount(world.layers) > 0);
}

function normalizeSavedRoom(rec, name, passwordHash) {
  const world = normalizeRoomWorld(rec);
  const physics = normalizeMapPhysics(rec?.mapPhysics);
  const timeOfDay = Number(rec?.timeOfDay);
  const weatherKind = WEATHERS.includes(rec?.weather?.kind) ? rec.weather.kind : 'clear';
  const weatherTimer = Number(rec?.weather?.timer);
  const savedAt = Number(rec?.savedAt);
  const joints = [];
  for (const j of Array.isArray(rec?.joints) ? rec.joints : []) {
    if (!j || typeof j !== 'object') continue;
    const id = j.id;
    if (id === undefined || id === null || id === '') continue;
    const x = Number(j.x), y = Number(j.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    joints.push({ id, x, y, rot: Number(j.rot) || 0 });
    if (joints.length >= 256) break;
  }
  return {
    name, passwordHash,
    savedAt: Number.isFinite(savedAt) && savedAt > 0 ? savedAt : Date.now(),
    timeOfDay: Number.isFinite(timeOfDay) ? Math.max(0, Math.min(1, timeOfDay)) : 0.34,
    weather: { kind: weatherKind, timer: Number.isFinite(weatherTimer) ? Math.max(1, Math.min(140, weatherTimer)) : 50 },
    removedResources: world.removedResources,
    buildings: world.buildings,
    layers: world.layers,
    mapPhysics: physics,
    joints,
  };
}

function loadRoomSaves() {
  roomSaves.clear();
  let files;
  try { files = fs.readdirSync(ROOM_SAVE_DIR); } catch (err) {
    if (err && err.code !== 'ENOENT') console.error(`[probon] no se pudo leer la carpeta de guardados: ${err.message}`);
    return;
  }
  for (const file of files) {
    if (!/^sala-[0-9a-f]+\.json$/.test(file)) continue;
    try {
      const full = path.join(ROOM_SAVE_DIR, file);
      const rec = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (!rec || typeof rec !== 'object') continue;
      const name = cleanRoomName(rec.name);
      if (!name) continue;
      const passwordHash = typeof rec.passwordHash === 'string' ? rec.passwordHash : '';
      // La clave del mundo se calcula con la huella estable de la contraseña
      // (sha256); los guardados antiguos no tienen passwordKey y usan su hash.
      const passwordKey = typeof rec.passwordKey === 'string' ? rec.passwordKey : passwordHash;
      const key = roomWorldKey(name, passwordKey);
      if (roomSaveFile(key) !== full) continue;
      roomSaves.set(key, normalizeSavedRoom(rec, name, passwordHash));
    } catch (err) {
      console.error(`[probon] guardado de sala inválido (${file}): ${err.message}`);
    }
  }
  if (roomSaves.size) console.log(`[probon] ${roomSaves.size} mundo(s) de sala cargados de disco`);
}

// Fusiona el mundo que manda un cliente con el de la sala: los recursos
// retirados se acumulan (nada vuelve a crecer) y las edificaciones se
// actualizan por casilla, sin perder las que ya tenía la sala. Si el mundo
// cambia, se reparte a los clientes de la sala.
function applyWorld(room, raw, { broadcast = true } = {}) {
  const incoming = normalizeRoomWorld(raw);
  for (const key of incoming.removedResources) room.removedResources.add(key);
  for (const b of incoming.buildings) room.buildings.set(`${b.tx},${b.ty}`, b);
  if (!room.layers) room.layers = { decor: new Map(), roof: new Map(), collision: new Map() };
  for (const layer of ROOM_WORLD_LAYERS) {
    if (!room.layers[layer]) room.layers[layer] = new Map();
    const map = room.layers[layer];
    for (const entry of incoming.layers[layer] || []) {
      const tx = entry[0], ty = entry[1], value = entry[2];
      if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(value)) continue;
      if (map.size >= ROOM_WORLD_LAYER_MAX && !map.has(`${tx},${ty}`)) continue;
      map.set(`${tx},${ty}`, value);
    }
  }
  const payload = roomWorldPayload(room);
  const json = JSON.stringify(payload);
  if (json === room.worldJson) return false;
  room.worldJson = json;
  if (broadcast) {
    for (const c of room.clients) {
      if (!c.player) continue;
      sendJson(c, { t: 'world', v: PROTOCOL, world: payload });
    }
  }
  return true;
}

function saveRoomWorld(room) {
  if (!room) return false;
  const world = roomWorldPayload(room);
  const rec = {
    version: 1,
    name: room.name,
    passwordHash: room.passwordHash || '',
    passwordKey: room.passwordKey || '',
    savedAt: Date.now(),
    timeOfDay: Math.round(room.timeOfDay * 10000) / 10000,
    weather: { kind: room.weather, timer: Math.round(room.weatherTimer * 1000) / 1000 },
    removedResources: world.removedResources,
    buildings: world.buildings,
    layers: world.layers,
    mapPhysics: room.activePhysics,
    joints: readJointStates(room.mapSim),
  };
  try {
    fs.mkdirSync(ROOM_SAVE_DIR, { recursive: true });
    const file = roomSaveFile(room.worldKey);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(rec));
    fs.renameSync(`${file}.tmp`, file);
  } catch (err) {
    console.error(`[probon] no se pudo guardar el mundo de la sala ${room.id} «${room.name}»: ${err.message}`);
    return false;
  }
  const saved = normalizeSavedRoom(rec, room.name, room.passwordHash || '');
  roomSaves.set(room.worldKey, saved);
  room.worldSavedAt = saved.savedAt;
  for (const c of room.clients) {
    if (!c.player) continue;
    sendJson(c, { t: 'roomSaved', v: PROTOCOL, savedAt: room.worldSavedAt });
  }
  console.log(`[probon] sala ${room.id} «${room.name}»: mundo guardado en disco (${world.removedResources.length} recursos retirados, ${world.buildings.length} edificaciones, ${roomLayerCount(world.layers)} casillas pintadas)`);
  return true;
}

function deleteRoomWorld(room) {
  if (!room) return false;
  roomSaves.delete(room.worldKey);
  try { fs.unlinkSync(roomSaveFile(room.worldKey)); } catch (err) {
    if (!err || err.code !== 'ENOENT') console.error(`[probon] no se pudo borrar el guardado de la sala ${room.id}: ${err.message}`);
  }
  room.worldSavedAt = 0;
  for (const c of room.clients) {
    if (!c.player) continue;
    sendJson(c, { t: 'roomSaved', v: PROTOCOL, savedAt: 0 });
  }
  console.log(`[probon] sala ${room.id} «${room.name}»: guardado borrado`);
  return true;
}

function createRoomState(name, maxPlayers, password) {
  const id = nextRoomId++;
  const passwordHash = password ? hashPassword(password) : null;
  // Huella estable de la contraseña (sin sal) solo para nombrar el guardado
  // de la sala: la misma contraseña recupera el mismo mundo; la contraseña
  // guardada usa PBKDF2 con sal y nunca se guarda en claro.
  const passwordKey = password ? crypto.createHash('sha256').update(String(password)).digest('hex') : '';
  const worldKey = roomWorldKey(name, passwordKey);
  const stored = roomSaves.get(worldKey) || null;
  const world = stored ? normalizeRoomWorld(stored) : normalizeRoomWorld(null);
  const physics = stored ? normalizeMapPhysics(stored.mapPhysics) : normalizeMapPhysics(null);
  const room = {
    id, name, maxPlayers,
    passwordHash,
    passwordKey,
    worldKey,
    restored: !!stored,
    // Creador de la sala (el primero en entrar) y bloqueados mientras viva.
    ownerId: 0,
    bannedNames: new Map(),
    bannedSessions: new Map(),
    passwordAttempts: new Map(),
    seed: SEED,
    start: { x: START.x, y: START.y },
    tick: 0,
    timeOfDay: stored ? stored.timeOfDay : 0.34,
    weather: stored ? stored.weather.kind : 'clear',
    weatherTimer: stored ? stored.weather.timer : 50,
    removedResources: new Set(world.removedResources),
    buildings: new Map(world.buildings.map((b) => [`${b.tx},${b.ty}`, b])),
    layers: roomLayersFromWorld(world),
    worldJson: JSON.stringify(world),
    worldSavedAt: stored ? stored.savedAt : 0,
    activePhysics: physics,
    activePhysicsJson: JSON.stringify(physics),
    mapSim: buildMapSim(physics),
    clients: new Set(),
    createdAt: Date.now(),
  };
  // Los joints restaurados vuelven a su última posición y giro guardados.
  if (stored && Array.isArray(stored.joints) && stored.joints.length) {
    try { room.mapSim.runtime.restoreJointStates(stored.joints); } catch (err) { /* sin estado de joints guardado */ }
  }
  rooms.set(id, room);
  return room;
}

function roomSummary(r) {
  return {
    id: r.id, name: r.name, players: r.clients.size, maxPlayers: r.maxPlayers,
    locked: !!r.passwordHash,
  };
}

function roomListPayload() {
  return [...rooms.values()]
    .sort((a, b) => a.id - b.id)
    .map(roomSummary);
}

// Lobby público del servidor: salas con creador y nombres de jugadores para
// poder elegir partida desde la LAN antes de conectar.
function roomLobbyPayload() {
  return [...rooms.values()]
    .sort((a, b) => a.id - b.id)
    .map((r) => {
      const summary = roomSummary(r);
      const playerNames = [];
      let owner = '';
      for (const c of r.clients) {
        if (!c.player) continue;
        playerNames.push(c.player.name);
        if (c.player.id === r.ownerId) owner = c.player.name;
      }
      return { ...summary, owner, playerNames, restored: !!r.restored };
    });
}

function lobbyPayload() {
  const interfaces = os.networkInterfaces();
  return {
    ok: true,
    name: 'Void2D',
    protocol: PROTOCOL,
    port: PORT,
    rooms: roomLobbyPayload(),
    lan: {
      addresses: lanAddresses(interfaces),
      urls: lanUrls(PORT, interfaces),
      discoveryPort: Number(process.env.LAN_PORT) || LAN_DEFAULT_PORT,
    },
  };
}

// Objetivos de difusión UDP: la difusión limitada y la de cada interfaz (los
// routers suelen descartar 255.255.255.255 en redes con subredes).
function lanDiscoveryBroadcasts() {
  const out = ['255.255.255.255'];
  for (const address of lanBroadcastAddresses(os.networkInterfaces())) {
    if (!out.includes(address)) out.push(address);
  }
  return out;
}

function lanBeaconBuffer(options = {}) {
  return Buffer.from(JSON.stringify(createLanBeacon(PORT, {
    name: 'Void2D',
    protocol: PROTOCOL,
    ts: Date.now(),
    addresses: lanAddresses(os.networkInterfaces()),
    probe: options.probe === true,
  })));
}

// Anuncio UDP en la red local: responde a sondas y difunde el servidor cada
// pocos segundos (a la difusión limitada y a la de cada interfaz) para que
// otros equipos lo encuentren sin escribir su IP.
let lanSocket = null;
function startLanDiscovery() {
  if (process.env.LAN_DISCOVERY === '0') return;
  try {
    const discoveryPort = Number(process.env.LAN_PORT) || LAN_DEFAULT_PORT;
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => { try { socket.close(); } catch (err) { /* ya cerrado */ } });
    socket.on('message', (buffer, rinfo) => {
      const probe = parseLanBeacon(buffer.toString('utf8'));
      if (!probe || probe.probe !== true) return;
      try { socket.send(lanBeaconBuffer(), rinfo.port, rinfo.address, () => {}); } catch (err) { /* sonda sin respuesta */ }
    });
    socket.bind(discoveryPort, () => {
      try { socket.setBroadcast(true); } catch (err) { /* sin broadcast */ }
      const announce = () => {
        if (socket.closed) return;
        const payload = lanBeaconBuffer();
        for (const target of lanDiscoveryBroadcasts()) {
          try { socket.send(payload, discoveryPort, target, () => {}); } catch (err) { /* red sin broadcast */ }
        }
      };
      const timer = setInterval(announce, LAN_BEACON_INTERVAL_MS);
      if (timer.unref) timer.unref();
      announce();
    });
    lanSocket = socket;
  } catch (err) {
    lanSocket = null;
  }
}

// Envía sondas UDP a la red local y recoge las respuestas de otros servidores
// Void2D. El navegador no puede escuchar UDP, así que esta búsqueda la hace el
// servidor que sirve la app y entrega los servidores encontrados por HTTP.
function scanLanServers(timeoutMs = LAN_SCAN_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const discoveryPort = Number(process.env.LAN_PORT) || LAN_DEFAULT_PORT;
    const targets = lanDiscoveryBroadcasts();
    const timeout = Math.max(150, Math.min(3000, Number(timeoutMs) || LAN_SCAN_TIMEOUT_MS));
    const probe = Buffer.from(JSON.stringify(createLanProbe(PROTOCOL, {
      name: 'Void2D', port: discoveryPort, addresses: lanAddresses(os.networkInterfaces()),
    })));
    let socket;
    try { socket = dgram.createSocket({ type: 'udp4', reuseAddr: true }); }
    catch (err) { resolve({ servers: [], targets, discoveryPort, timeoutMs: timeout }); return; }
    const found = new Map();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { socket.close(); } catch (err) { /* ya cerrado */ }
      const servers = [...found.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)) || (a.port - b.port) || String(a.address).localeCompare(String(b.address)));
      resolve({ servers, targets, discoveryPort, timeoutMs: timeout });
    };
    socket.on('error', finish);
    socket.on('message', (buffer, rinfo) => {
      const beacon = parseLanBeacon(buffer.toString('utf8'));
      if (!beacon || beacon.probe === true) return;
      const server = lanServerFromBeacon(beacon, rinfo.address);
      if (!server) return;
      const key = `${server.port}:${server.addresses.join(',')}`;
      if (!found.has(key)) found.set(key, { ...server, seenAt: Date.now() });
    });
    socket.bind(0, () => {
      try { socket.setBroadcast(true); } catch (err) { /* sin broadcast */ }
      for (const target of targets) {
        try { socket.send(probe, discoveryPort, target, () => {}); } catch (err) { /* objetivo sin salida */ }
      }
      const timer = setTimeout(finish, timeout);
      if (timer.unref) timer.unref();
    });
  });
}

function broadcastRoomList() {
  const list = roomListPayload();
  for (const c of clients) sendJson(c, { t: 'roomList', v: PROTOCOL, rooms: list });
}

function sendRoomError(client, code, message) {
  sendJson(client, { t: 'error', v: PROTOCOL, code, message });
  sendJson(client, { t: 'roomList', v: PROTOCOL, rooms: roomListPayload() });
}

// Lista de jugadores de la sala (con su creador y los bloqueados) y avisos a
// todos sus clientes: el creador expulsa o bloquea y el resto se entera.
function roomRoster(room) {
  const players = [];
  if (room && room.clients) {
    for (const c of room.clients) if (c.player) players.push({ id: c.player.id, name: c.player.name });
  }
  return makeRoster(players, room ? room.bannedNames : null, room ? room.ownerId : 0, room ? room.id : 0);
}

function broadcastRoster(room) {
  if (!room) return;
  const roster = roomRoster(room);
  for (const c of room.clients) {
    if (!c.player) continue;
    sendJson(c, { t: 'roster', v: PROTOCOL, ...roster });
  }
}

function sendSystemChat(room, text, except = null) {
  if (!room || !text) return;
  const out = makeSystemChat(text);
  if (!out) return;
  for (const c of room.clients) {
    if (c === except || !c.player) continue;
    sendJson(c, out);
  }
}

function sendRoomNotice(room, text, except = null) {
  if (!room || !text) return;
  const clean = String(text).slice(0, 120);
  for (const c of room.clients) {
    if (c === except || !c.player) continue;
    sendJson(c, { t: 'notice', v: PROTOCOL, text: clean });
  }
  // El mismo aviso queda en el historial del chat de todos como mensaje del
  // sistema, también para el nuevo creador que recibe un aviso propio.
  sendSystemChat(room, clean);
}

function applyPhysics(room, raw, { broadcast = true, except = null } = {}) {
  const state = normalizeMapPhysics(raw);
  const json = JSON.stringify(state);
  if (json === room.activePhysicsJson) return false;
  room.activePhysics = state;
  room.activePhysicsJson = json;
  room.mapSim = buildMapSim(state);
  console.log(`[probon] sala ${room.id}: física del mapa activa: ${state.colliders.length} colliders y ${state.joints.length} joints`);
  if (broadcast) {
    for (const c of room.clients) {
      if (c === except || !c.player) continue;
      sendJson(c, { t: 'physics', v: PROTOCOL, definitions: room.activePhysics });
    }
  }
  return true;
}

// Modo espectador: el espectador queda fuera del mundo (sin movimiento ni
// snapshots propios) hasta que reaparece y ve a los jugadores vivos cercanos.
function freeSpawn(room) {
  let best = null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const tx = room.start.x + dx, ty = room.start.y + dy;
      if (playerTileSolid(room, tx, ty)) continue;
      const d = dx * dx + dy * dy;
      if (!best || d < best.d) best = { d, x: tx + 0.5, y: ty + 0.5 };
    }
  }
  return best ? { x: best.x, y: best.y } : { x: room.start.x + 0.5, y: room.start.y + 0.5 };
}

function roomPlayer(room, id) {
  for (const c of room.clients) {
    const p = c.player;
    if (p && p.id === id) return p;
  }
  return null;
}

// Lo que puede observar un espectador: alrededor del objetivo que mira (o de su
// última posición) y sólo jugadores vivos de la sala.
function watchList(room, me) {
  let cx = me.x, cy = me.y;
  if (me.spectating && me.watchId) {
    const w = roomPlayer(room, me.watchId);
    if (w && !w.spectating) { cx = w.x; cy = w.y; }
  }
  const out = [];
  for (const c of room.clients) {
    const o = c.player;
    if (!o || o === me || o.spectating) continue;
    if (Math.hypot(o.x - cx, o.y - cy) > INTEREST_RADIUS) continue;
    out.push({ id: o.id, name: o.name });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

function broadcastWatch(room) {
  for (const c of room.clients) {
    const o = c.player;
    if (!o || !o.spectating) continue;
    sendJson(c, { t: 'watch', v: PROTOCOL, players: watchList(room, o) });
  }
}

// Avisa a la sala de quien entra o sale del modo espectador y actualiza la
// lista de jugadores observables de cada espectador.
function broadcastSpectate(room, actor) {
  if (!actor) return;
  for (const c of room.clients) {
    if (!c.player) continue;
    sendJson(c, { t: 'spectate', v: PROTOCOL, id: actor.id, name: actor.name, spectating: !!actor.spectating });
  }
  broadcastWatch(room);
}

function joinRoom(client, room, name, session) {
  const player = createPlayer(room, nextId++, name);
  player.client = client;
  client.player = player;
  client.room = room;
  client.session = String(session || '').slice(0, 64);
  client.id = player.id;
  room.clients.add(client);
  // El primero en entrar es el creador; si no hay creador válido, pasa a serlo.
  if (!room.ownerId || !roomPlayer(room, room.ownerId)) room.ownerId = player.id;
  if (room.clients.size > 1) broadcastWatch(room);
  sendJson(client, {
    t: 'welcome', v: PROTOCOL, id: player.id, seed: room.seed,
    timeOfDay: room.timeOfDay, weather: room.weather,
    room: { id: room.id, name: room.name, maxPlayers: room.maxPlayers, locked: !!room.passwordHash, players: room.clients.size, owner: room.ownerId },
    mapPhysics: room.activePhysics,
    world: roomWorldPayload(room),
    savedAt: room.worldSavedAt,
  });
  broadcastRoster(room);
  sendSystemChat(room, `${player.name} entró en la sala.`);
  console.log(`[probon] jugador ${player.id} (${player.name}) entró en la sala ${room.id} «${room.name}» (${room.clients.size}/${room.maxPlayers})`);
}

// Saca al jugador de su sala y libera su puesto; si la sala queda vacía se
// cierra. El cliente puede seguir conectado para elegir otra sala.
function leaveRoom(client, { silent = false } = {}) {
  const p = client.player;
  if (!p) return;
  const room = client.room || p.room || null;
  client.player = null;
  client.room = null;
  client.session = '';
  client.id = 0;
  if (!room) return;
  room.clients.delete(client);
  if (room.clients.size === 0) {
    // Al cerrarse la sala se guarda su mundo en disco para restaurarlo cuando
    // se vuelva a crear con el mismo nombre y la misma contraseña.
    saveRoomWorld(room);
    rooms.delete(room.id);
    console.log(`[probon] sala ${room.id} «${room.name}» cerrada al quedar vacía`);
  } else {
    // La salida queda en el historial del chat de los que se quedan; en una
    // expulsión o bloqueo se omite porque el aviso del motivo ya lo explica.
    if (!silent) sendSystemChat(room, `${p.name} salió de la sala.`);
    // Si el creador se va, el papel pasa al siguiente jugador (menor id).
    if (!roomPlayer(room, room.ownerId)) {
      const players = [];
      for (const c of room.clients) if (c.player) players.push(c.player);
      const next = roomPlayer(room, nextOwnerId(players, room.ownerId));
      room.ownerId = next ? next.id : 0;
      if (next) {
        sendRoomNotice(room, `${next.name} es ahora el creador de la sala.`, next.client);
        if (next.client) sendJson(next.client, { t: 'notice', v: PROTOCOL, text: 'Ahora eres el creador de la sala.' });
      }
    }
    broadcastWatch(room);
    broadcastRoster(room);
  }
  broadcastRoomList();
}

function chooseWeather(room) {
  const roll = (Math.sin(room.weatherTimer * 12.9898 + room.timeOfDay * 78.233 + tick * 0.001 + room.id * 0.731) * 43758.5453) % 1;
  const r = Math.abs(roll);
  let kind;
  if (r < 0.38) kind = 'clear';
  else if (r < 0.63) kind = 'cloudy';
  else if (r < 0.86) kind = 'rain';
  else if (r < 0.95) kind = 'storm';
  else kind = 'snow';
  if (kind === room.weather) kind = room.weather === 'clear' ? 'cloudy' : 'clear';
  room.weather = kind;
  room.weatherTimer = 35 + Math.abs(Math.sin(room.weatherTimer)) * 35;
}

function playerTileSolid(room, tx, ty) {
  return isSolidTile(baseTileAt(room.seed, Math.floor(tx), Math.floor(ty)));
}

// Si la misma sesión vuelve a entrar tras una caída de red mientras el
// servidor aún no había notado el corte, se libera su plaza vieja para no
// duplicar jugadores ni entidades en la sala.
function takeOverSession(room, client, session) {
  const sid = String(session || '').slice(0, 64);
  if (!sid) return null;
  for (const c of [...room.clients]) {
    if (c === client || c.session !== sid) continue;
    room.clients.delete(c);
    const old = c.player;
    c.player = null;
    c.room = null;
    c.id = 0;
    c.session = '';
    return old ? old.id : true;
  }
  return null;
}

function createPlayer(room, id, name) {
  const offset = (id % 5) - 2;
  let x = room.start.x + 0.5, y = room.start.y + 0.5;
  for (let tries = 0; tries < 16; tries++) {
    const tx = Math.round(x), ty = Math.round(y);
    if (!playerTileSolid(room, tx, ty)) break;
    x += 1.5;
    y += (tries % 2 ? 0.8 : -0.8);
  }
  return {
    id, room, name: cleanPlayerName(name) || `Colono ${id}`,
    x: x + offset * 0.1, y, dir: 0, dx: 0, dy: 0, seq: 0,
    spectating: false, watchId: 0,
    lastInput: Date.now(), joined: Date.now(), aliveSince: Date.now(), diedAt: 0,
  };
}

function sendText(socket, text) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(text);
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  try { socket.write(Buffer.concat([header, payload])); } catch (err) { /* conexión rota */ }
}

function sendJson(client, obj) {
  if (!client || !client.socket || client.socket.destroyed) return;
  sendText(client.socket, JSON.stringify(obj));
}

function handleMessage(client, text) {
  let msg;
  try { msg = JSON.parse(text); } catch (err) { return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'rooms') {
    sendJson(client, { t: 'roomList', v: PROTOCOL, rooms: roomListPayload() });
    return;
  }
  if (msg.t === 'createRoom') {
    if (client.player) return;
    if (rooms.size >= ROOM_LIMIT) {
      sendRoomError(client, 'rooms-full', 'El servidor ya tiene demasiadas salas abiertas.');
      return;
    }
    const roomName = cleanRoomName(msg.roomName);
    if (!roomName) {
      sendRoomError(client, 'room-name', 'La sala necesita un nombre.');
      return;
    }
    const room = createRoomState(roomName, cleanMaxPlayers(msg.maxPlayers), cleanRoomPassword(msg.password));
    // Si la sala se restauró de disco, su mundo guardado manda; si es nueva,
    // el primer cliente siembra su hora, clima, definiciones y mundo.
    if (!room.restored) {
      if (Number.isFinite(Number(msg.timeOfDay))) room.timeOfDay = Math.max(0, Math.min(1, Number(msg.timeOfDay)));
      if (WEATHERS.includes(msg.weather)) { room.weather = msg.weather; room.weatherTimer = 50; }
      const incoming = normalizeMapPhysics(msg.mapPhysics);
      if (incoming.colliders.length || incoming.joints.length) applyPhysics(room, incoming, { broadcast: false });
      const incomingWorld = normalizeRoomWorld(msg.world);
      if (roomWorldHasContent(incomingWorld)) applyWorld(room, msg.world, { broadcast: false });
    }
    joinRoom(client, room, msg.name, msg.session);
    broadcastRoomList();
    return;
  }
  if (msg.t === 'leave') {
    if (!client.player) return;
    const p = client.player;
    const room = client.room;
    leaveRoom(client);
    console.log(`[probon] jugador ${p.id} salió${room ? ` de la sala ${room.id}` : ''}`);
    return;
  }
  // El creador de la sala expulsa o bloquea a otro jugador: el servidor lo
  // saca con un aviso a la lista de salas, bloquea nombre y sesión mientras
  // la sala viva y avisa al resto.
  if ((msg.t === 'kick' || msg.t === 'ban') && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (room.ownerId !== p.id) {
      sendJson(client, { t: 'error', v: PROTOCOL, message: 'Solo el creador de la sala puede expulsar o bloquear.' });
      return;
    }
    const ban = msg.t === 'ban';
    if (!allowRate(client, ban ? 'ban' : 'kick')) return;
    const targetId = Number(msg.id) || 0;
    const target = targetId && targetId !== p.id ? roomPlayer(room, targetId) : null;
    if (!target || !target.client) return;
    const targetClient = target.client;
    const ownerName = p.name;
    const targetName = target.name;
    const roomName = room.name;
    const message = ban
      ? `${ownerName} bloqueó a ${targetName} en la sala «${roomName}».`
      : `${ownerName} expulsó a ${targetName} de la sala «${roomName}».`;
    sendJson(targetClient, {
      t: 'kicked', v: PROTOCOL, id: target.id, name: targetName, banned: ban, by: ownerName, room: roomName,
      message: `Te ${ban ? 'bloqueó' : 'expulsó'} ${ownerName} de la sala «${roomName}».`,
    });
    if (ban) {
      if (!room.bannedNames) room.bannedNames = new Map();
      if (!room.bannedSessions) room.bannedSessions = new Map();
      const targetKey = cleanPlayerName(targetName).toLowerCase();
      room.bannedNames.set(targetKey, targetName);
      if (targetClient.session) room.bannedSessions.set(targetClient.session, targetKey);
    }
    leaveRoom(targetClient, { silent: true });
    // leaveRoom ya manda la lista de salas y el roster; aquí se avisa del motivo.
    if (rooms.has(room.id)) sendRoomNotice(room, message);
    return;
  }
  // El creador desbloquea a un jugador por nombre: se quita su nombre y sus
  // sesiones de la lista de bloqueados de la sala y se avisa de que puede volver.
  if (msg.t === 'unblock' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (room.ownerId !== p.id) {
      sendJson(client, { t: 'error', v: PROTOCOL, message: 'Solo el creador de la sala puede desbloquear.' });
      return;
    }
    if (!allowRate(client, 'unban')) return;
    const requested = cleanPlayerName(msg.name || '');
    if (!requested) return;
    const removed = removePlayerBan(room.bannedNames, room.bannedSessions, requested);
    if (!removed) {
      sendJson(client, { t: 'error', v: PROTOCOL, message: `«${requested}» no está bloqueado en la sala.` });
      return;
    }
    broadcastRoster(room);
    sendRoomNotice(room, `${p.name} desbloqueó a ${removed} en la sala «${room.name}». Ya puede volver a entrar.`);
    console.log(`[probon] sala ${room.id}: ${p.name} desbloqueó a ${removed}`);
    return;
  }
  if (msg.t === 'hello') {
    if (client.player) return;
    const room = rooms.get(Number(msg.room) || 0);
    if (!room) {
      sendRoomError(client, 'room-missing', 'La sala ya no existe. Elige otra de la lista.');
      return;
    }
    const password = cleanRoomPassword(msg.password);
    if (room.passwordHash) {
      const waitMs = passwordLockRemainingMs(room, client);
      if (waitMs > 0) {
        const seconds = Math.ceil(waitMs / 1000);
        sendRoomError(client, 'room-password', `Demasiados intentos fallidos. Espera ${seconds} s antes de volver a probar la contraseña de la sala «${room.name}».`);
        return;
      }
      if (!verifyPassword(password, room.passwordHash)) {
        const attempt = recordPasswordFailure(room, client);
        const waitLeft = attempt.lockedUntil ? Math.ceil((attempt.lockedUntil - Date.now()) / 1000) : 0;
        const extra = waitLeft > 0 ? ` Demasiados intentos: espera ${waitLeft} s.` : '';
        sendRoomError(client, 'room-password', `Contraseña incorrecta para la sala «${room.name}».${extra}`);
        return;
      }
      clearPasswordFailures(room, client);
    }
    // El nombre o la sesión bloqueados no vuelven a entrar en esta sala.
    if (isPlayerBanned(room.bannedNames, room.bannedSessions, msg.name, msg.session)) {
      sendRoomError(client, 'room-banned', `Estás bloqueado en la sala «${room.name}».`);
      return;
    }
    // La misma sesión que vuelve libera primero su plaza vieja si seguía ahí.
    if (takeOverSession(room, client, msg.session)) {
      console.log(`[probon] sala ${room.id}: sesión reconectada, se libera el puesto viejo`);
    }
    if (room.clients.size >= room.maxPlayers) {
      sendRoomError(client, 'room-full', `La sala «${room.name}» está llena (${room.clients.size}/${room.maxPlayers}).`);
      return;
    }
    // El primer cliente de la sala siembra sus definiciones activas si aún
    // no tiene ninguna; el resto las recibe siempre en la bienvenida.
    if (!room.activePhysics.colliders.length && !room.activePhysics.joints.length) {
      const incoming = normalizeMapPhysics(msg.mapPhysics);
      if (incoming.colliders.length || incoming.joints.length) applyPhysics(room, incoming, { broadcast: true });
    }
    // El mundo de la sala (recursos retirados, edificaciones y capas pintadas)
    // también se siembra con el primer cliente que entra si aún no tiene nada.
    const roomHasLayers = ROOM_WORLD_LAYERS.some((layer) => (room.layers?.[layer]?.size || 0) > 0);
    if (!room.removedResources.size && !room.buildings.size && !roomHasLayers) {
      const incomingWorld = normalizeRoomWorld(msg.world);
      if (roomWorldHasContent(incomingWorld)) applyWorld(room, msg.world, { broadcast: true });
    }
    joinRoom(client, room, msg.name, msg.session);
    broadcastRoomList();
    return;
  }
  if (msg.t === 'physics' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    // La física del mapa es compartida: solo su creador puede cambiarla.
    if (room.ownerId !== p.id) {
      sendJson(client, { t: 'error', v: PROTOCOL, message: 'Solo el creador de la sala puede cambiar la física del mapa.' });
      return;
    }
    if (!allowRate(client, 'physics')) return;
    applyPhysics(room, msg.definitions, { broadcast: true, except: client });
    return;
  }
  if (msg.t === 'world' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (!allowRate(client, 'world')) return;
    applyWorld(room, msg.world, { broadcast: true });
    return;
  }
  if (msg.t === 'deleteSave' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (msg.room !== undefined && Number(msg.room) !== room.id) return;
    deleteRoomWorld(room);
    return;
  }
  if (msg.t === 'chat' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (!allowRate(client, 'chat')) return;
    const text = cleanChatText(msg.text);
    if (!text) return;
    // El mensaje sólo llega a los jugadores de la misma sala dentro del
    // interés espacial del remitente, con su nombre y la hora del servidor.
    const out = { t: 'chat', v: PROTOCOL, id: p.id, name: p.name, text, time: Date.now() };
    for (const c of room.clients) {
      const o = c.player;
      if (!o) continue;
      if (Math.hypot(o.x - p.x, o.y - p.y) > INTEREST_RADIUS) continue;
      sendJson(c, out);
    }
    return;
  }
  if (msg.t === 'died' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (p.spectating) return;
    // El servidor acepta la muerte pedida por el cliente solo tras un tiempo
    // vivo y como mucho una vez por segundo; reaparecer espera lo mismo.
    const diedNow = Date.now();
    if (diedNow - (p.aliveSince || 0) < 800 || !allowRate(client, 'died')) return;
    p.spectating = true;
    p.watchId = 0;
    p.diedAt = diedNow;
    p.dx = 0;
    p.dy = 0;
    for (const c of room.clients) {
      const o = c.player;
      if (o && o !== p && o.spectating && o.watchId === p.id) o.watchId = 0;
    }
    console.log(`[probon] jugador ${p.id} (${p.name}) pasa a modo espectador en la sala ${room.id}`);
    broadcastSpectate(room, p);
    return;
  }
  if (msg.t === 'watch' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room || !p.spectating) return;
    if (!allowRate(client, 'watch')) return;
    const id = Number(msg.id) || 0;
    const target = id && id !== p.id ? roomPlayer(room, id) : null;
    if (target && !target.spectating) p.watchId = id;
    sendJson(client, { t: 'watch', v: PROTOCOL, players: watchList(room, p) });
    return;
  }
  if (msg.t === 'respawn' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room || !p.spectating) return;
    const respawnNow = Date.now();
    if (respawnNow - (p.diedAt || 0) < 800 || !allowRate(client, 'respawn')) return;
    p.spectating = false;
    p.watchId = 0;
    p.aliveSince = respawnNow;
    p.diedAt = 0;
    const spot = freeSpawn(room);
    p.x = spot.x;
    p.y = spot.y;
    p.dx = 0;
    p.dy = 0;
    p.lastInput = respawnNow;
    console.log(`[probon] jugador ${p.id} (${p.name}) reaparece en la sala ${room.id}`);
    broadcastSpectate(room, p);
    return;
  }
  if (msg.t === 'voice' && client.player) {
    const p = client.player;
    const room = client.room || p.room;
    if (!room) return;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    const data = cleanVoiceData(msg.data);
    if (!data) return;
    if (!allowRate(client, 'voice')) return;
    // La voz sólo llega a los demás jugadores de la sala dentro del interés
    // espacial del que habla, con su nombre.
    const out = { t: 'voice', v: PROTOCOL, id: p.id, name: p.name, data };
    for (const c of room.clients) {
      if (c === client) continue;
      const o = c.player;
      if (!o) continue;
      if (Math.hypot(o.x - p.x, o.y - p.y) > INTEREST_RADIUS) continue;
      sendJson(c, out);
    }
    return;
  }
  if (msg.t === 'input' && client.player) {
    const p = client.player;
    p.dx = Math.max(-1, Math.min(1, Number(msg.dx) || 0));
    p.dy = Math.max(-1, Math.min(1, Number(msg.dy) || 0));
    p.dir = Math.max(0, Math.min(3, Number(msg.dir) || 0));
    p.seq = Number(msg.seq) || p.seq;
    p.lastInput = Date.now();
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    if (p.spectating) { p.dx = 0; p.dy = 0; }
  }
}

function parseFrames(client, data) {
  client.buffer = Buffer.concat([client.buffer, data]);
  const buf = client.buffer;
  let off = 0;
  while (true) {
    if (buf.length - off < 2) break;
    const b0 = buf[off], b1 = buf[off + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let p = off + 2;
    if (len === 126) {
      if (buf.length < p + 2) break;
      len = buf.readUInt16BE(p); p += 2;
    } else if (len === 127) {
      if (buf.length < p + 8) break;
      const big = buf.readBigUInt64BE(p);
      if (big > 1048576n) { client.socket.destroy(); return; }
      len = Number(big); p += 8;
    }
    let mask = null;
    if (masked) {
      if (buf.length < p + 4) break;
      mask = buf.subarray(p, p + 4); p += 4;
    }
    if (buf.length < p + len) break;
    let payload = buf.subarray(p, p + len);
    if (masked) {
      payload = Buffer.from(payload);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    if (opcode === 0x1) {
      handleMessage(client, payload.toString('utf8'));
    } else if (opcode === 0x8) {
      try { client.socket.end(Buffer.from([0x88, 0x00])); } catch (err) { /* ignorar */ }
      break;
    } else if (opcode === 0x9) {
      // pong con el mismo payload
      const out = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]);
      try { client.socket.write(out); } catch (err) { /* ignorar */ }
    } else if (opcode === 0xa) {
      client.lastPong = Date.now();
    }
    off = p + len;
  }
  client.buffer = buf.subarray(off);
}

function removeClient(client) {
  if (!client) return;
  const p = client.player;
  clients.delete(client);
  if (p) {
    leaveRoom(client);
    console.log(`[probon] jugador ${p.id} desconectado`);
  }
  client.room = null;
}

const AI_PREFIXES = { freemilk: 'FREEMILK_AI', freebuff: 'FREEBUFF_AI', custom: 'AI' };

function aiEnv(provider) {
  const prefix = AI_PREFIXES[provider] || 'AI';
  const generic = provider === 'custom' ? prefix : 'AI';
  return {
    url: process.env[`${prefix}_URL`] || (generic === prefix ? '' : process.env[`${generic}_URL`]) || process.env.AI_URL || '',
    model: process.env[`${prefix}_MODEL`] || (generic === prefix ? '' : process.env[`${generic}_MODEL`]) || process.env.AI_MODEL || '',
    key: process.env[`${prefix}_KEY`] || (generic === prefix ? '' : process.env[`${generic}_KEY`]) || process.env.AI_KEY || '',
  };
}

function aiStatus(provider) {
  const cfg = aiEnv(provider);
  return { configured: !!(cfg.url && cfg.model), hasUrl: !!cfg.url, hasModel: !!cfg.model, hasKey: !!cfg.key };
}

function sendApi(res, status, obj, extraHeaders = null) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(extraHeaders || {}),
  });
  res.end(body);
}

// --- Límite de uso por cliente ------------------------------------------------
// /api/ai gasta la clave del servidor y /api/loadtest lanza un hilo de trabajo:
// ambos van limitados por IP con una ventana fija para que una sola persona no
// pueda agotar la cuota ni encadenar pruebas de carga.
const RATE_LIMITS = {
  ai: { windowMs: 60_000, max: 20, globalMax: 120 },
  loadtest: { windowMs: 60_000, max: 4, globalMax: 12 },
  planner: { windowMs: 60_000, max: 60, globalMax: 240 },
  plannerPoll: { windowMs: 60_000, max: 240, globalMax: 1200 },
  plannerResult: { windowMs: 60_000, max: 60, globalMax: 240 },
  plannerContext: { windowMs: 60_000, max: 120, globalMax: 480 },
  mcp: { windowMs: 60_000, max: 180, globalMax: 720 },
};

function rateLimitClientKey(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'desconocido';
}

const rateBuckets = new Map();

function bumpRateBucket(key, limit, now) {
  let entry = rateBuckets.get(key);
  if (!entry || now - entry.start >= limit.windowMs) {
    entry = { start: now, count: 0 };
    rateBuckets.set(key, entry);
  }
  entry.count++;
  if (entry.count > limit.max) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.start + limit.windowMs - now) / 1000)) };
  }
  return { ok: true };
}

function checkRateLimit(bucket, req) {
  const limit = RATE_LIMITS[bucket];
  if (!limit) return { ok: true };
  const now = Date.now();
  const byIp = bumpRateBucket(`${bucket}:${rateLimitClientKey(req)}`, limit, now);
  if (!byIp.ok) return byIp;
  // Tope global además del tope por IP: la cabecera X-Forwarded-For se puede falsear.
  return bumpRateBucket(`${bucket}:__global`, { windowMs: limit.windowMs, max: limit.globalMax }, now);
}

function rateLimited(res, result, message) {
  sendApi(res, 429, { ok: false, error: message, retryAfter: result.retryAfter }, { 'Retry-After': String(result.retryAfter) });
}

const rateSweep = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateBuckets) {
    const bucket = key.split(':')[0];
    const limit = RATE_LIMITS[bucket];
    if (!limit || now - entry.start >= limit.windowMs * 4) rateBuckets.delete(key);
  }
}, 60_000);
if (rateSweep.unref) rateSweep.unref();

// Cabeceras de seguridad para todas las respuestas (estáticas y de API).
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://*.freemilk.app",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss: https://cloudflareinsights.com https://*.freemilk.app",
    "worker-src 'self' blob:",
    "frame-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self' https://*.freemilk.app",
  ].join('; '),
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self), fullscreen=(self)',
};

function readJsonBody(req, limit = 262144) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('El cuerpo de la petición supera el límite de 256 KB.'));
        try { req.destroy(); } catch (err) { /* ignorar */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(new Error('JSON inválido en la petición.'));
      }
    });
    req.on('error', () => reject(new Error('No se pudo leer la petición.')));
  });
}

function cleanMessages(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list.slice(0, 12) : []) {
    if (!m || typeof m !== 'object') continue;
    const role = ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user';
    const content = String(m.content ?? '').slice(0, 48000);
    if (content) out.push({ role, content });
  }
  return out;
}

// El puente /api/ai y el planificador solo atienden al mismo origen que sirve
// la app (o a clientes sin Origin, como scripts o una IA desde el chat): una
// web ajena no puede gastar la clave ni mandar órdenes. Detrás de un proxy el
// Host puede no coincidir con el Origin, así que también se acepta la cabecera
// que el navegador marca como same-origin (no falseable desde JavaScript).
function apiOriginAllowed(req) {
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site === 'cross-site') return false;
  if (site === 'same-origin') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const candidates = [req.headers.host, req.headers['x-forwarded-host']]
      .filter(Boolean)
      .map((value) => String(value).split(',')[0].trim().toLowerCase());
    return candidates.some((host) => host === originHost);
  } catch (err) {
    return false;
  }
}

// El planificador acepta órdenes externas, así que no se abre a cualquier web:
// con PLANNER_TOKEN definido se puede llamar con la cabecera x-planner-token o
// ?token=; sin token sólo se atiende al mismo origen, a clientes sin Origin
// (scripts) o a direcciones de la red local, y se rechaza a una web ajena que
// el navegador marca como cross-site.
function plannerTokenConfigured() {
  return !!String(process.env.PLANNER_TOKEN || '');
}

function plannerTokenOk(req, url) {
  const expected = String(process.env.PLANNER_TOKEN || '');
  if (!expected) return false;
  const header = req.headers['x-planner-token'];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  const auth = String(req.headers.authorization || '');
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(auth);
  const fromBearer = bearerMatch ? bearerMatch[1].trim() : '';
  const provided = String(fromHeader || fromBearer || url?.searchParams?.get('token') || '');
  return safeEqual(provided, expected);
}

function plannerAccessAllowed(req, url) {
  if (plannerTokenOk(req, url)) return true;
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site === 'cross-site') return false;
  if (site === 'same-origin' || site === 'same-site' || site === 'none') return true;
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const candidates = [req.headers.host, req.headers['x-forwarded-host']]
        .filter(Boolean)
        .map((value) => String(value).split(',')[0].trim().toLowerCase());
      if (candidates.some((host) => host === originHost)) return true;
    } catch (err) {
      return false;
    }
    return false;
  }
  return isLanOrLocalAddress(req.socket?.remoteAddress || '');
}

async function handleAiApi(req, res, pathname, url) {
  if (!apiOriginAllowed(req)) {
    sendApi(res, 403, { ok: false, error: 'Origen no permitido para /api/ai.' });
    return;
  }
  if (req.method === 'GET') {
    const providers = {};
    for (const id of Object.keys(AI_PREFIXES)) providers[id] = aiStatus(id);
    sendApi(res, 200, { ok: true, protocol: 'openai-chat', providers });
    return;
  }
  if (req.method !== 'POST') {
    sendApi(res, 405, { ok: false, error: 'Usa GET o POST en /api/ai.' });
    return;
  }
  const limit = checkRateLimit('ai', req);
  if (!limit.ok) {
    rateLimited(res, limit, 'Demasiadas peticiones a la IA. Espera un momento y vuelve a intentarlo.');
    return;
  }
  let body;
  try { body = await readJsonBody(req); } catch (err) {
    sendApi(res, 400, { ok: false, error: err.message });
    return;
  }
  const provider = String(body?.provider || 'custom');
  if (!AI_PREFIXES[provider]) {
    sendApi(res, 400, { ok: false, error: `Proveedor desconocido: ${provider}.` });
    return;
  }
  const cfg = aiEnv(provider);
  // La dirección y el modelo solo salen de la configuración del servidor: el
  // cuerpo de la petición no puede mandar la clave a otra URL ni cambiar el modelo.
  const endpoint = String(cfg.url || '').trim();
  const model = String(cfg.model || '').trim();
  const messages = cleanMessages(body?.messages);
  if (!endpoint || !model) {
    const prefix = AI_PREFIXES[provider];
    sendApi(res, 200, {
      ok: false,
      configured: false,
      message: `IA externa sin configurar para ${provider}. Define ${prefix}_URL y ${prefix}_MODEL (o AI_URL/AI_MODEL) y guarda ${prefix}_KEY (o AI_KEY), o usa el prompt manual.`,
    });
    return;
  }
  if (!/^https?:\/\//i.test(endpoint)) {
    sendApi(res, 400, { ok: false, error: 'El endpoint debe empezar por https:// o http://.' });
    return;
  }
  if (!messages.length) {
    sendApi(res, 400, { ok: false, error: 'Falta el mensaje para la IA.' });
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.key) headers.Authorization = `Bearer ${cfg.key}`;
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages, temperature: 0.2, stream: false }),
      signal: controller.signal,
    });
    const raw = await upstream.text();
    let data = null;
    try { data = JSON.parse(raw); } catch (err) { data = null; }
    if (!upstream.ok) {
      const detail = (data?.error?.message || data?.message || raw || '').toString().slice(0, 400);
      sendApi(res, 502, { ok: false, error: `La IA externa respondió ${upstream.status}: ${detail || 'sin detalle'}.` });
      return;
    }
    let content = data?.choices?.[0]?.message?.content;
    if (Array.isArray(content)) content = content.map((p) => typeof p === 'string' ? p : (p?.text || '')).join('');
    if (typeof content !== 'string') content = typeof data?.content === 'string' ? data.content : (typeof data?.reply === 'string' ? data.reply : '');
    if (!content) {
      sendApi(res, 502, { ok: false, error: 'La IA externa no devolvió contenido.' });
      return;
    }
    sendApi(res, 200, { ok: true, provider, model, content: content.slice(0, 120000) });
  } catch (err) {
    const message = err?.name === 'AbortError' ? 'La IA externa tardó más de 30 s.' : `No se pudo conectar con la IA externa: ${err?.message || err}.`;
    sendApi(res, 502, { ok: false, error: message });
  } finally {
    clearTimeout(timeout);
  }
}

// Planificador externo: una IA de chat (Buffy, FreeMilk, FreeBuff u otra)
// puede enviar órdenes en español, líneas de consola o comandos del puente al
// motor de la app abierta. Además de la cola simple, mantiene trabajos
// (objetivo + contexto del motor + órdenes + resultados estructurados) para
// que una app de IA externa los dirija por HTTP o MCP sin copiar y pegar.
const plannerOrders = [];
const plannerResults = [];
const plannerJobs = [];
const plannerWaiters = new Set();
const plannerApp = { lastPollAt: 0, pollCount: 0 };
const plannerContext = { project: null, consoleCatalog: [], app: null, updatedAt: 0 };
let plannerNextId = 1;
let plannerNextJobId = 1;
const PLANNER_JOBS_MAX = 40;
const PLANNER_CONTEXT_MAX_AGE_MS = 60_000;
const PLANNER_WAIT_MAX_MS = 10_000;
const PLANNER_RESULT_DATA_MAX = 2000;
const PLANNER_RESULT_CHANGED_MAX = 1000;
const PLANNER_APP_ONLINE_MS = 5000;
const MCP_PROTOCOL_VERSION = '2025-03-26';

function boundPlannerValue(value, max = 2000) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  try {
    const json = JSON.stringify(value);
    if (json.length <= max) return value;
    return { resumen: `${json.slice(0, max)}…` };
  } catch (err) {
    return String(value).slice(0, max);
  }
}

const plannerResultSummary = (raw) => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = Math.trunc(Number(src.id) || 0);
  const jobId = Math.max(0, Math.trunc(Number(src.jobId) || 0));
  const reply = String(src.reply ?? '').slice(0, 800);
  const results = [];
  for (const item of Array.isArray(src.results) ? src.results.slice(0, 24) : []) {
    if (!item || typeof item !== 'object') continue;
    const entry = {
      command: String(item.command ?? '').slice(0, 60),
      ok: item.ok !== false,
      message: String(item.message ?? '').slice(0, 400),
    };
    if (item.line) entry.line = String(item.line).slice(0, 400);
    if (item.data !== undefined && item.data !== null) entry.data = boundPlannerValue(item.data, PLANNER_RESULT_DATA_MAX);
    if (item.changed !== undefined && item.changed !== null) entry.changed = boundPlannerValue(item.changed, PLANNER_RESULT_CHANGED_MAX);
    results.push(entry);
  }
  const out = { id, jobId, ts: Date.now(), ok: src.ok !== false, reply, results };
  if (src.data !== undefined && src.data !== null) out.data = boundPlannerValue(src.data, PLANNER_RESULT_DATA_MAX);
  if (src.changed !== undefined && src.changed !== null) out.changed = boundPlannerValue(src.changed, PLANNER_RESULT_CHANGED_MAX);
  if (src.saved) out.saved = true;
  return out;
};

function plannerFindJob(id) {
  const jid = Math.trunc(Number(id) || 0);
  if (!(jid > 0)) return null;
  return plannerJobs.find((job) => job.id === jid) || null;
}

function plannerJobSummary(job) {
  if (!job) return null;
  return {
    id: job.id,
    objective: job.objective,
    provider: job.provider || '',
    status: job.status,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
    message: job.message || '',
    error: job.error || '',
    orderCount: plannerOrders.filter((order) => order.jobId === job.id).length,
    resultCount: plannerResults.filter((result) => result.jobId === job.id).length,
  };
}

function plannerJobDetail(job) {
  if (!job) return null;
  const base = plannerJobSummary(job);
  return {
    ...base,
    orders: plannerOrders.filter((order) => order.jobId === job.id).slice(-24),
    results: plannerResults.filter((result) => result.jobId === job.id).slice(-24),
  };
}

function plannerCreateJob(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const objective = String(src.objective ?? src.goal ?? src.objetivo ?? src.text ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 2000);
  if (!objective) return null;
  const provider = String(src.provider ?? src.ai ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40);
  const now = Date.now();
  const job = {
    id: plannerNextJobId++,
    objective,
    provider,
    status: 'open',
    createdAt: now,
    updatedAt: now,
    finishedAt: 0,
    message: '',
    error: '',
  };
  plannerJobs.push(job);
  while (plannerJobs.length > PLANNER_JOBS_MAX) {
    const idx = plannerJobs.findIndex((j) => j.status !== 'open');
    if (idx >= 0) plannerJobs.splice(idx, 1);
    else plannerJobs.shift();
  }
  return job;
}

function plannerFinishJob(job, raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const requested = String(src.status ?? src.estado ?? '').toLowerCase();
  const status = requested === 'error' || src.ok === false ? 'error' : 'done';
  job.status = status;
  job.finishedAt = Date.now();
  job.updatedAt = job.finishedAt;
  job.message = String(src.message ?? src.reply ?? src.result ?? '').slice(0, 800);
  job.error = status === 'error'
    ? String(src.error ?? src.message ?? 'Error indicado por la IA externa.').slice(0, 800)
    : '';
  notifyPlannerWaiters(job.id);
  return job;
}

function plannerEnqueue(raw, options = {}) {
  const order = normalizePlannerOrder(raw);
  if (!order.text && !order.commands.length && !order.line) return null;
  const jobId = Math.max(0, Math.trunc(Number(options.jobId ?? raw?.jobId) || 0));
  const entry = {
    id: plannerNextId++,
    ts: Date.now(),
    jobId,
    ...(options.jobObjective ? { jobObjective: String(options.jobObjective).slice(0, 600) } : {}),
    ...order,
  };
  plannerOrders.push(entry);
  while (plannerOrders.length > PLANNER_LIMITS.queueMax) plannerOrders.shift();
  const job = plannerFindJob(jobId);
  if (job) job.updatedAt = Date.now();
  return entry;
}

function sanitizePlannerCatalog(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name ?? '').slice(0, 60);
    if (!name) continue;
    const entry = { name, desc: String(item.desc ?? '').slice(0, 320) };
    if (Array.isArray(item.usages)) entry.usages = item.usages.slice(0, 18).map((u) => String(u).slice(0, 160));
    if (item.example) entry.example = String(item.example).slice(0, 260);
    if (Array.isArray(item.aliases)) entry.aliases = item.aliases.slice(0, 12).map((a) => String(a).slice(0, 40));
    out.push(entry);
  }
  return out;
}

function plannerAppConnected() {
  return plannerApp.lastPollAt > 0 && Date.now() - plannerApp.lastPollAt < PLANNER_APP_ONLINE_MS;
}

function plannerContextPayload(jobId = 0) {
  const jid = Math.max(0, Math.trunc(Number(jobId) || 0));
  const lastResults = plannerResults
    .filter((result) => !jid || result.jobId === jid)
    .slice(-20);
  const lastOrders = plannerOrders
    .filter((order) => !jid || order.jobId === jid)
    .slice(-20);
  return {
    ok: true,
    jobId: jid,
    pending: !plannerContext.updatedAt,
    updatedAt: plannerContext.updatedAt,
    appConnected: plannerAppConnected(),
    lastPollAt: plannerApp.lastPollAt,
    project: plannerContext.project || null,
    consoleCatalog: Array.isArray(plannerContext.consoleCatalog) ? plannerContext.consoleCatalog : [],
    app: plannerContext.app || null,
    lastResults,
    lastOrders,
  };
}

function plannerNeedContext() {
  if (!plannerContext.updatedAt) return true;
  if (Date.now() - plannerContext.updatedAt > PLANNER_CONTEXT_MAX_AGE_MS) return true;
  return plannerJobs.some((job) => job.status === 'open' && job.createdAt > plannerContext.updatedAt);
}

function plannerTokenStatus() {
  return { configured: plannerTokenConfigured() };
}

function plannerStatusPayload() {
  return {
    ok: true,
    pending: plannerOrders.length,
    nextId: plannerNextId,
    limits: PLANNER_LIMITS,
    orders: plannerOrders.slice(-20),
    results: plannerResults.slice(-20),
    jobs: plannerJobs.slice(-20).map(plannerJobSummary),
    contextUpdatedAt: plannerContext.updatedAt,
    token: plannerTokenStatus(),
    app: { connected: plannerAppConnected(), lastPollAt: plannerApp.lastPollAt },
  };
}

function plannerWait(jobId, check, waitMs) {
  let immediate = null;
  try { immediate = check(); } catch (err) { immediate = null; }
  if (immediate) return Promise.resolve(immediate);
  const wait = Math.max(0, Math.min(PLANNER_WAIT_MAX_MS, Number(waitMs) || 0));
  if (!wait) return Promise.resolve(null);
  return new Promise((resolve) => {
    const waiter = {
      jobId: Math.max(0, Math.trunc(Number(jobId) || 0)),
      check,
      resolve,
      timer: null,
    };
    waiter.timer = setTimeout(() => {
      plannerWaiters.delete(waiter);
      let value = null;
      try { value = check(); } catch (err) { value = null; }
      resolve(value || null);
    }, wait);
    if (waiter.timer.unref) waiter.timer.unref();
    plannerWaiters.add(waiter);
  });
}

function notifyPlannerWaiters(jobId = 0) {
  const jid = Math.max(0, Math.trunc(Number(jobId) || 0));
  for (const waiter of [...plannerWaiters]) {
    if (jid > 0 && waiter.jobId > 0 && waiter.jobId !== jid) continue;
    if (jid === 0 && waiter.jobId > 0) continue;
    let value = null;
    try { value = waiter.check(); } catch (err) { value = null; }
    if (!value) continue;
    plannerWaiters.delete(waiter);
    if (waiter.timer) clearTimeout(waiter.timer);
    try { waiter.resolve(value); } catch (err) { /* ignorar */ }
  }
}

async function plannerJobResultsPayload(job, after, waitMs) {
  const since = Math.max(0, Math.trunc(Number(after) || 0));
  const collect = () => plannerResults.filter((result) => result.jobId === job.id && result.id > since);
  const check = () => {
    const results = collect();
    const jobNow = plannerFindJob(job.id) || job;
    return (results.length || jobNow.status !== 'open') ? { results, job: jobNow } : null;
  };
  const wait = Math.max(0, Math.min(PLANNER_WAIT_MAX_MS, Number(waitMs) || 0));
  if (wait > 0) await plannerWait(job.id, check, wait);
  const results = collect();
  const jobNow = plannerFindJob(job.id) || job;
  const pendingOrders = plannerOrders
    .filter((order) => order.jobId === job.id && order.id > since && !plannerResults.some((r) => r.id === order.id))
    .map((order) => order.id)
    .slice(-20);
  return {
    ok: true,
    jobId: job.id,
    job: plannerJobSummary(jobNow),
    results,
    pendingOrders,
    finished: jobNow.status !== 'open',
    message: jobNow.message || '',
    error: jobNow.error || '',
  };
}

function plannerMcpResult(payload, isError = false) {
  const textValue = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return {
    content: [{ type: 'text', text: String(textValue).slice(0, 120000) }],
    structuredContent: payload && typeof payload === 'object' ? payload : { value: payload },
    ...(isError ? { isError: true } : {}),
  };
}

function plannerMcpTools() {
  const jobIdSchema = { type: ['string', 'number'], description: 'Id del trabajo devuelto por void2d_create_job.' };
  return [
    {
      name: 'void2d_status',
      description: 'Consulta el estado del servidor Void2D: testigo configurado, trabajos, app abierta y últimas órdenes/resultados.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'void2d_create_job',
      description: 'Crea un trabajo con un objetivo para que la app abierta de Void2D lo dirija por HTTP/MCP. Devuelve el id del trabajo.',
      inputSchema: {
        type: 'object',
        properties: {
          objective: { type: 'string', description: 'Objetivo completo que debe realizar la IA sobre el motor.' },
          provider: { type: 'string', description: 'FreeMilk, FreeBuff u otra IA que dirige el trabajo.' },
        },
        required: ['objective'],
      },
    },
    {
      name: 'void2d_get_context',
      description: 'Lee el contexto del motor abierto: proyecto, catálogo de la consola (parámetros y ejemplos) y últimos resultados/órdenes.',
      inputSchema: { type: 'object', properties: { jobId: jobIdSchema } },
    },
    {
      name: 'void2d_send_order',
      description: 'Encola una orden de consola ({line}) o del puente de IA ({command, args} o {commands}) para el trabajo. Si waitMs es mayor que 0 espera el resultado estructurado.',
      inputSchema: {
        type: 'object',
        properties: {
          jobId: jobIdSchema,
          line: { type: 'string', description: 'Orden exacta de la consola del editor, por ejemplo "item add cristal Cristal stack=99".' },
          command: { type: 'string', description: 'Nombre de un comando del puente o de la consola.' },
          args: { type: 'object', description: 'Argumentos del comando.' },
          commands: { type: 'array', description: 'Lista de comandos {command,args}.' },
          text: { type: 'string', description: 'Orden en español (compatibilidad).' },
          waitMs: { type: 'number', description: 'Espera máxima en ms (0 a 10000) para devolver el resultado.' },
        },
      },
    },
    {
      name: 'void2d_wait_results',
      description: 'Espera o consulta los resultados estructurados (con data y changed) de las órdenes de un trabajo.',
      inputSchema: {
        type: 'object',
        properties: {
          jobId: jobIdSchema,
          after: { type: 'number', description: 'Último id de resultado ya leído.' },
          waitMs: { type: 'number', description: 'Espera máxima en ms (0 a 10000).' },
        },
        required: ['jobId'],
      },
    },
    {
      name: 'void2d_finish_job',
      description: 'Marca el trabajo como terminado (done) o con error (error).',
      inputSchema: {
        type: 'object',
        properties: {
          jobId: jobIdSchema,
          status: { type: 'string', enum: ['done', 'error'] },
          message: { type: 'string', description: 'Resumen del resultado para la bitácora.' },
          error: { type: 'string', description: 'Motivo si el trabajo termina con error.' },
        },
        required: ['jobId'],
      },
    },
  ];
}

async function callPlannerMcpTool(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  const jobId = Math.trunc(Number(args.jobId ?? args.job ?? args.id) || 0);
  if (name === 'void2d_status') {
    return plannerMcpResult({ ok: true, ...plannerStatusPayload(), token: plannerTokenStatus() });
  }
  if (name === 'void2d_create_job') {
    const job = plannerCreateJob(args);
    if (!job) return plannerMcpResult({ ok: false, error: 'Falta objective con el objetivo del trabajo.' }, true);
    return plannerMcpResult({ ok: true, id: job.id, job: plannerJobSummary(job) });
  }
  if (name === 'void2d_get_context') {
    const job = jobId > 0 ? plannerFindJob(jobId) : null;
    if (jobId > 0 && !job) return plannerMcpResult({ ok: false, error: `Trabajo ${jobId} no encontrado.` }, true);
    return plannerMcpResult({
      ...plannerContextPayload(job ? job.id : 0),
      ...(job ? { job: plannerJobSummary(job), objective: job.objective } : {}),
    });
  }
  if (name === 'void2d_send_order') {
    let job = null;
    if (jobId > 0) {
      job = plannerFindJob(jobId);
      if (!job) return plannerMcpResult({ ok: false, error: `Trabajo ${jobId} no encontrado.` }, true);
      if (job.status !== 'open') return plannerMcpResult({ ok: false, error: `El trabajo ${jobId} ya está terminado (${job.status}).` }, true);
    }
    const source = args.order && typeof args.order === 'object' && !Array.isArray(args.order)
      ? args.order
      : (typeof args.order === 'string' ? { text: args.order } : args);
    const order = plannerEnqueue(source, { jobId: job ? job.id : 0, jobObjective: job ? job.objective : '' });
    if (!order) return plannerMcpResult({ ok: false, error: 'Falta line (consola), commands (puente de IA) o text en la orden.' }, true);
    const waitMs = Math.max(0, Math.min(PLANNER_WAIT_MAX_MS, Number(args.waitMs ?? args.wait ?? 0) || 0));
    if (waitMs > 0) {
      const check = () => {
        const result = plannerResults.find((r) => r.id === order.id);
        if (result) return { result };
        const jobNow = order.jobId ? plannerFindJob(order.jobId) : null;
        if (jobNow && jobNow.status !== 'open') return { result: null, job: plannerJobSummary(jobNow), finished: true };
        return null;
      };
      const waited = await plannerWait(order.jobId || 0, check, waitMs);
      return plannerMcpResult({
        ok: true,
        orderId: order.id,
        jobId: order.jobId,
        status: waited && waited.result ? 'done' : waited && waited.finished ? 'finished' : 'queued',
        result: waited && waited.result ? waited.result : null,
        job: waited && waited.job ? waited.job : null,
      });
    }
    return plannerMcpResult({ ok: true, orderId: order.id, jobId: order.jobId, status: 'queued', order: { id: order.id, jobId: order.jobId } });
  }
  if (name === 'void2d_wait_results') {
    const job = plannerFindJob(jobId);
    if (!job) return plannerMcpResult({ ok: false, error: `Trabajo ${jobId} no encontrado o falta jobId.` }, true);
    const after = Math.trunc(Number(args.after ?? args.since ?? 0) || 0);
    const waitMs = Math.max(0, Math.min(PLANNER_WAIT_MAX_MS, Number(args.waitMs ?? args.wait ?? 0) || 0));
    return plannerMcpResult(await plannerJobResultsPayload(job, after, waitMs));
  }
  if (name === 'void2d_finish_job') {
    const job = plannerFindJob(jobId);
    if (!job) return plannerMcpResult({ ok: false, error: `Trabajo ${jobId} no encontrado o falta jobId.` }, true);
    plannerFinishJob(job, args);
    return plannerMcpResult({ ok: true, job: plannerJobSummary(job) });
  }
  return plannerMcpResult({ ok: false, error: `Herramienta MCP desconocida: "${name}". Usa void2d_status, void2d_create_job, void2d_get_context, void2d_send_order, void2d_wait_results o void2d_finish_job.` }, true);
}

async function handleMcpApi(req, res, pathname, url) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-planner-token, mcp-protocol-version');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      Allow: 'POST, OPTIONS',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-planner-token, mcp-protocol-version',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }
  if (!plannerAccessAllowed(req, url)) {
    sendApi(res, 403, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32001, message: 'Origen no permitido para /api/mcp. Envía x-planner-token o ?token= (o llama desde la app o la red local).' },
    });
    return;
  }
  if (req.method !== 'POST') {
    sendApi(res, 405, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Usa POST con JSON-RPC 2.0 en /api/mcp.' } });
    return;
  }
  const limit = checkRateLimit('mcp', req);
  if (!limit.ok) {
    sendApi(res, 429, {
      jsonrpc: '2.0', id: null,
      error: { code: -32000, message: 'Demasiadas peticiones MCP. Espera un momento.' },
    }, { 'Retry-After': String(limit.retryAfter) });
    return;
  }
  let body;
  try { body = await readJsonBody(req, 131072); } catch (err) {
    sendApi(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } });
    return;
  }
  const batch = Array.isArray(body);
  const messages = batch ? body : [body];
  const responses = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      if (msg && typeof msg === 'object' && Object.prototype.hasOwnProperty.call(msg, 'id')) {
        responses.push({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32600, message: 'Solicitud JSON-RPC inválida.' } });
      }
      continue;
    }
    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== null && msg.id !== undefined;
    if (!hasId) continue; // notificación (p. ej. notifications/initialized): no lleva respuesta
    const id = msg.id;
    if (msg.method === 'initialize') {
      const requested = typeof msg.params?.protocolVersion === 'string' && msg.params.protocolVersion
        ? msg.params.protocolVersion : MCP_PROTOCOL_VERSION;
      responses.push({
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: requested,
          capabilities: { tools: {} },
          serverInfo: { name: 'void2d-probon', version: '1.0.0' },
        },
      });
    } else if (msg.method === 'ping') {
      responses.push({ jsonrpc: '2.0', id, result: {} });
    } else if (msg.method === 'tools/list') {
      responses.push({ jsonrpc: '2.0', id, result: { tools: plannerMcpTools() } });
    } else if (msg.method === 'tools/call') {
      const toolName = String(msg.params?.name || '');
      try {
        const result = await callPlannerMcpTool(toolName, msg.params?.arguments || {});
        responses.push({ jsonrpc: '2.0', id, result });
      } catch (err) {
        responses.push({ jsonrpc: '2.0', id, result: plannerMcpResult({ ok: false, error: err?.message || String(err) }, true) });
      }
    } else {
      responses.push({ jsonrpc: '2.0', id, error: { code: -32601, message: `Método MCP no encontrado: ${msg.method}` } });
    }
  }
  if (!responses.length) {
    res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(batch ? responses : responses[0]));
}

async function handlePlannerApi(req, res, pathname, url) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-planner-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      Allow: 'GET, POST, OPTIONS',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-planner-token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }
  if (!plannerAccessAllowed(req, url)) {
    sendApi(res, 403, {
      ok: false,
      error: 'Origen no permitido para /api/planner. Llama desde la app, la red local o envía x-planner-token (o ?token= / Authorization: Bearer).',
    });
    return;
  }
  // Cola simple del planificador (compatibilidad con Buffy y pruebas).
  if (pathname === '/api/planner/poll') {
    if (req.method !== 'GET') { sendApi(res, 405, { ok: false, error: 'Usa GET en /api/planner/poll.' }); return; }
    const limit = checkRateLimit('plannerPoll', req);
    if (!limit.ok) { rateLimited(res, limit, 'Demasiadas consultas al planificador. Espera un momento.'); return; }
    plannerApp.lastPollAt = Date.now();
    plannerApp.pollCount++;
    const afterRaw = url.searchParams.get('after') ?? url.searchParams.get('since') ?? '0';
    const after = Math.trunc(Number(afterRaw) || 0);
    const limitRaw = Math.trunc(Number(url.searchParams.get('limit')) || PLANNER_LIMITS.queueMax);
    const limitCount = Math.max(1, Math.min(PLANNER_LIMITS.queueMax, Number.isFinite(limitRaw) ? limitRaw : PLANNER_LIMITS.queueMax));
    const orders = plannerOrders.filter((order) => order.id > after).slice(0, limitCount);
    sendApi(res, 200, {
      ok: true,
      orders,
      nextId: plannerNextId,
      jobs: plannerJobs.slice(-20).map(plannerJobSummary),
      needContext: plannerNeedContext(),
      contextUpdatedAt: plannerContext.updatedAt,
    });
    return;
  }
  if (pathname === '/api/planner/result') {
    if (req.method !== 'POST') { sendApi(res, 405, { ok: false, error: 'Usa POST en /api/planner/result.' }); return; }
    const limit = checkRateLimit('plannerResult', req);
    if (!limit.ok) { rateLimited(res, limit, 'Demasiados resultados al planificador. Espera un momento.'); return; }
    let body;
    try { body = await readJsonBody(req, 65536); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
    const result = plannerResultSummary(body);
    if (!(result.id > 0)) { sendApi(res, 400, { ok: false, error: 'Falta el id de la orden.' }); return; }
    if (!result.jobId) {
      const sourceOrder = plannerOrders.find((order) => order.id === result.id);
      if (sourceOrder?.jobId) result.jobId = sourceOrder.jobId;
    }
    plannerResults.push(result);
    while (plannerResults.length > PLANNER_LIMITS.resultMax) plannerResults.shift();
    const job = plannerFindJob(result.jobId);
    if (job) job.updatedAt = Date.now();
    notifyPlannerWaiters(result.jobId || 0);
    sendApi(res, 200, { ok: true, result });
    return;
  }
  // Contexto del motor enviado por la app abierta (proyecto, catálogo y app).
  if (pathname === '/api/planner/context') {
    if (req.method === 'GET') {
      const limit = checkRateLimit('plannerPoll', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas consultas al planificador. Espera un momento.'); return; }
      const jobId = Math.trunc(Number(url.searchParams.get('job') ?? url.searchParams.get('jobId') ?? 0) || 0);
      const job = jobId > 0 ? plannerFindJob(jobId) : null;
      if (jobId > 0 && !job) { sendApi(res, 404, { ok: false, error: `Trabajo ${jobId} no encontrado.` }); return; }
      sendApi(res, 200, { ...plannerContextPayload(job ? job.id : 0), ...(job ? { job: plannerJobSummary(job), objective: job.objective } : {}) });
      return;
    }
    if (req.method !== 'POST') { sendApi(res, 405, { ok: false, error: 'Usa GET o POST en /api/planner/context.' }); return; }
    const limit = checkRateLimit('plannerContext', req);
    if (!limit.ok) { rateLimited(res, limit, 'Demasiadas actualizaciones de contexto. Espera un momento.'); return; }
    let body;
    try { body = await readJsonBody(req, 524288); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
    const src = body && typeof body === 'object' && body.context && typeof body.context === 'object' ? body.context : (body || {});
    plannerContext.project = boundPlannerValue(src.project ?? null, 60000);
    plannerContext.consoleCatalog = sanitizePlannerCatalog(src.consoleCatalog);
    plannerContext.app = boundPlannerValue(src.app ?? null, 3000);
    plannerContext.updatedAt = Date.now();
    sendApi(res, 200, { ok: true, updatedAt: plannerContext.updatedAt, catalog: plannerContext.consoleCatalog.length });
    return;
  }
  // Trabajos: crear con objetivo, listar y consultar.
  if (pathname === '/api/planner/jobs') {
    if (req.method === 'GET') {
      const limit = checkRateLimit('plannerPoll', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas consultas al planificador. Espera un momento.'); return; }
      sendApi(res, 200, { ok: true, jobs: plannerJobs.slice(-20).map(plannerJobSummary), contextUpdatedAt: plannerContext.updatedAt, appConnected: plannerAppConnected() });
      return;
    }
    if (req.method !== 'POST') { sendApi(res, 405, { ok: false, error: 'Usa GET o POST en /api/planner/jobs.' }); return; }
    const limit = checkRateLimit('planner', req);
    if (!limit.ok) { rateLimited(res, limit, 'Demasiados trabajos al planificador. Espera un momento.'); return; }
    let body;
    try { body = await readJsonBody(req, 32768); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
    const job = plannerCreateJob(body);
    if (!job) { sendApi(res, 400, { ok: false, error: 'Falta objective (objetivo del trabajo).' }); return; }
    sendApi(res, 200, { ok: true, id: job.id, job: plannerJobSummary(job), jobDetail: plannerJobDetail(job) });
    return;
  }
  const jobMatch = /^\/api\/planner\/jobs\/(\d+)(?:\/(context|orders|results|finish))?$/.exec(pathname);
  if (jobMatch) {
    const jobId = Math.trunc(Number(jobMatch[1]) || 0);
    const action = jobMatch[2] || '';
    const job = plannerFindJob(jobId);
    if (!job) { sendApi(res, 404, { ok: false, error: `Trabajo ${jobId} no encontrado.` }); return; }
    if (!action) {
      if (req.method !== 'GET') { sendApi(res, 405, { ok: false, error: 'Usa GET en /api/planner/jobs/:id.' }); return; }
      const limit = checkRateLimit('plannerPoll', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas consultas al planificador. Espera un momento.'); return; }
      sendApi(res, 200, { ok: true, job: plannerJobDetail(job) });
      return;
    }
    if (action === 'context') {
      if (req.method !== 'GET') { sendApi(res, 405, { ok: false, error: 'Usa GET en /api/planner/jobs/:id/context.' }); return; }
      const limit = checkRateLimit('plannerPoll', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas consultas al planificador. Espera un momento.'); return; }
      sendApi(res, 200, { ...plannerContextPayload(job.id), job: plannerJobSummary(job), objective: job.objective });
      return;
    }
    if (action === 'orders') {
      if (req.method !== 'POST') { sendApi(res, 405, { ok: false, error: 'Usa POST en /api/planner/jobs/:id/orders.' }); return; }
      const limit = checkRateLimit('planner', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas órdenes al planificador. Espera un momento.'); return; }
      if (job.status !== 'open') { sendApi(res, 409, { ok: false, error: `El trabajo ${job.id} ya está terminado (${job.status}).` }); return; }
      let body;
      try { body = await readJsonBody(req, 65536); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
      const entry = plannerEnqueue(body, { jobId: job.id, jobObjective: job.objective });
      if (!entry) { sendApi(res, 400, { ok: false, error: 'Falta line (consola), commands/command (puente de IA) o text en la orden.' }); return; }
      sendApi(res, 200, { ok: true, id: entry.id, jobId: job.id, order: entry });
      return;
    }
    if (action === 'results') {
      if (req.method !== 'GET') { sendApi(res, 405, { ok: false, error: 'Usa GET en /api/planner/jobs/:id/results.' }); return; }
      const limit = checkRateLimit('plannerPoll', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas consultas al planificador. Espera un momento.'); return; }
      const after = Math.trunc(Number(url.searchParams.get('after') ?? url.searchParams.get('since') ?? '0') || 0);
      const waitMs = Math.max(0, Math.min(PLANNER_WAIT_MAX_MS, Number(url.searchParams.get('wait') ?? url.searchParams.get('waitMs') ?? 0) || 0));
      const payload = await plannerJobResultsPayload(job, after, waitMs);
      sendApi(res, 200, payload);
      return;
    }
    if (action === 'finish') {
      if (req.method !== 'POST') { sendApi(res, 405, { ok: false, error: 'Usa POST en /api/planner/jobs/:id/finish.' }); return; }
      const limit = checkRateLimit('planner', req);
      if (!limit.ok) { rateLimited(res, limit, 'Demasiadas órdenes al planificador. Espera un momento.'); return; }
      let body;
      try { body = await readJsonBody(req, 16384); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
      plannerFinishJob(job, body);
      sendApi(res, 200, { ok: true, job: plannerJobSummary(job) });
      return;
    }
  }
  if (pathname === '/api/planner/send' && req.method === 'GET') {
    const limit = checkRateLimit('planner', req);
    if (!limit.ok) { rateLimited(res, limit, 'Demasiadas órdenes al planificador. Espera un momento.'); return; }
    let commands;
    const rawCommands = url.searchParams.get('commands');
    if (rawCommands) {
      try { commands = JSON.parse(rawCommands); } catch (err) { commands = null; }
      if (commands === null) { sendApi(res, 400, { ok: false, error: 'commands debe ser JSON válido.' }); return; }
    }
    const entry = plannerEnqueue({
      text: url.searchParams.get('text') || url.searchParams.get('order') || '',
      line: url.searchParams.get('line') || '',
      role: url.searchParams.get('role') || '',
      commands,
    });
    if (!entry) { sendApi(res, 400, { ok: false, error: 'Falta text, line (consola) o commands (lista de comandos).' }); return; }
    sendApi(res, 200, { ok: true, id: entry.id, order: entry });
    return;
  }
  if (pathname === '/api/planner' || pathname === '/api/planner/status') {
    if (req.method === 'GET') { sendApi(res, 200, plannerStatusPayload()); return; }
    if (pathname === '/api/planner/status') { sendApi(res, 405, { ok: false, error: 'Usa GET en /api/planner/status.' }); return; }
    if (req.method !== 'POST') { sendApi(res, 405, { ok: false, error: 'Usa GET, POST o /api/planner/send en /api/planner.' }); return; }
    const limit = checkRateLimit('planner', req);
    if (!limit.ok) { rateLimited(res, limit, 'Demasiadas órdenes al planificador. Espera un momento.'); return; }
    let body;
    try { body = await readJsonBody(req); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
    const entry = plannerEnqueue(body);
    if (!entry) { sendApi(res, 400, { ok: false, error: 'Falta un texto de orden, una línea de consola o una lista de comandos.' }); return; }
    sendApi(res, 200, { ok: true, id: entry.id, order: entry });
    return;
  }
  sendApi(res, 404, { ok: false, error: 'Ruta del planificador desconocida.' });
}

// Prueba de carga: simula salas a 60 Hz en un hilo de trabajo aparte para no
// bloquear el bucle principal ni tocar las salas reales. Se lanza por HTTP y
// se consulta su estado o su último resultado; sólo hay un trabajo a la vez.
const loadTest = {
  running: false, request: null, result: null, error: '',
  startedAt: 0, finishedAt: 0, worker: null, watchdog: null,
};

function loadTestStatePayload() {
  const now = Date.now();
  const running = loadTest.running;
  const state = running ? 'running' : loadTest.error ? 'error' : loadTest.result ? 'done' : 'idle';
  return {
    ok: true,
    state, running,
    request: loadTest.request,
    result: loadTest.result,
    error: loadTest.error,
    startedAt: loadTest.startedAt,
    finishedAt: loadTest.finishedAt,
    elapsedMs: running ? Math.max(0, now - loadTest.startedAt) : (loadTest.finishedAt ? Math.max(0, loadTest.finishedAt - loadTest.startedAt) : 0),
  };
}

function startLoadTestJob(raw) {
  if (loadTest.running) return { ok: false, status: 409, error: 'Ya hay una prueba de carga en marcha.' };
  const request = normalizeLoadTestRequest(raw);
  const startedAt = Date.now();
  loadTest.running = true;
  loadTest.request = { rooms: request.rooms, seconds: request.seconds };
  loadTest.result = null;
  loadTest.error = '';
  loadTest.startedAt = startedAt;
  loadTest.finishedAt = 0;
  let worker;
  try {
    worker = new Worker(new URL('./loadtest-worker.mjs', import.meta.url), {
      workerData: { rooms: request.rooms, seconds: request.seconds },
    });
  } catch (err) {
    loadTest.running = false;
    loadTest.finishedAt = Date.now();
    loadTest.error = `No se pudo iniciar el hilo de la prueba de carga: ${err?.message || err}.`;
    return { ok: false, status: 500, error: loadTest.error };
  }
  loadTest.worker = worker;
  let settled = false;
  const finish = (patch) => {
    if (settled) return;
    settled = true;
    if (loadTest.watchdog) { clearTimeout(loadTest.watchdog); loadTest.watchdog = null; }
    loadTest.running = false;
    loadTest.worker = null;
    loadTest.finishedAt = Date.now();
    if (patch.result) {
      const result = { ...patch.result, startedAt, finishedAt: loadTest.finishedAt };
      loadTest.result = result;
      loadTest.error = '';
      console.log(`[probon] ${loadTestResultLine(result)}`);
    } else {
      loadTest.result = null;
      loadTest.error = String(patch.error || 'La prueba de carga falló.');
      console.error(`[probon] ${loadTest.error}`);
    }
    try { worker.terminate(); } catch (err) { /* ya terminado */ }
  };
  worker.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'done' && msg.result) finish({ result: msg.result });
    else if (msg.t === 'error') finish({ error: msg.error || 'La prueba de carga falló en el hilo de trabajo.' });
  });
  worker.on('error', (err) => finish({ error: `La prueba de carga falló: ${err?.message || err}.` }));
  worker.on('exit', (code) => {
    if (!settled) finish({ error: `La prueba de carga terminó sin resultado (código ${code}).` });
  });
  loadTest.watchdog = setTimeout(() => {
    if (!settled) finish({ error: 'La prueba de carga superó el tiempo límite.' });
  }, Math.max(15000, (request.seconds + 10) * 1000));
  if (loadTest.watchdog.unref) loadTest.watchdog.unref();
  return { ok: true, status: 202, state: loadTestStatePayload() };
}

async function handleLoadTestApi(req, res, pathname, url) {
  if (!apiOriginAllowed(req)) {
    sendApi(res, 403, { ok: false, error: 'Origen no permitido para /api/loadtest.' });
    return;
  }
  if (req.method === 'GET') {
    const run = String(url?.searchParams?.get('run') || '').toLowerCase();
    if (run && run !== '0' && run !== 'false' && run !== 'off') {
      const limit = checkRateLimit('loadtest', req);
      if (!limit.ok) {
        rateLimited(res, limit, 'Demasiadas pruebas de carga seguidas. Espera un momento.');
        return;
      }
      const params = {
        rooms: url.searchParams.get('rooms') ?? undefined,
        seconds: url.searchParams.get('seconds') ?? undefined,
      };
      const started = startLoadTestJob(params);
      if (!started.ok) {
        sendApi(res, started.status, { ...loadTestStatePayload(), ok: false, error: started.error });
        return;
      }
      sendApi(res, 202, started.state);
      return;
    }
    sendApi(res, 200, loadTestStatePayload());
    return;
  }
  if (req.method !== 'POST') {
    sendApi(res, 405, { ok: false, error: 'Usa GET o POST en /api/loadtest.' });
    return;
  }
  const limit = checkRateLimit('loadtest', req);
  if (!limit.ok) {
    rateLimited(res, limit, 'Demasiadas pruebas de carga seguidas. Espera un momento.');
    return;
  }
  let body;
  try { body = await readJsonBody(req); } catch (err) { sendApi(res, 400, { ok: false, error: err.message }); return; }
  const started = startLoadTestJob(body || {});
  if (!started.ok) {
    sendApi(res, started.status, { ...loadTestStatePayload(), ok: false, error: started.error });
    return;
  }
  sendApi(res, 202, started.state);
}

// La APK de Android se guarda en base64 dentro de downloads/probon-android-apk.json
// (FreeMilk no publica archivos .apk) y se entrega como descarga .apk.
function serveApkDownload(req, res) {
  fs.readFile(path.join(ROOT, 'downloads', 'probon-android-apk.json'), 'utf8', (err, text) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 · Void2D');
      return;
    }
    let data = null;
    try { data = JSON.parse(text); } catch (readErr) { data = null; }
    const b64 = data && typeof data === 'object' ? String(data.data || '') : '';
    let buffer = null;
    try { buffer = b64 ? Buffer.from(b64, 'base64') : null; } catch (decodeErr) { buffer = null; }
    if (!buffer || !buffer.length) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 · Void2D');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': String(buffer.length),
      'Content-Disposition': 'attachment; filename="probon-android.apk"',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    res.end(buffer);
  });
}

const server = http.createServer((req, res) => {
  // Toda respuesta sale con las cabeceras de seguridad.
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, headers) => {
    if (Array.isArray(headers)) return writeHead(status, headers);
    return writeHead(status, { ...SECURITY_HEADERS, ...(headers || {}) });
  };
  let pathname;
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, 'http://probon.local');
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch (err) {
    res.writeHead(400); res.end('Bad request'); return;
  }
  if (pathname === '/api/ai') {
    handleAiApi(req, res, pathname, parsedUrl).catch((err) => {
      try { sendApi(res, 500, { ok: false, error: err?.message || 'Error interno del puente IA.' }); } catch (e) { /* ignorar */ }
    });
    return;
  }
  if (pathname === '/api/mcp' || pathname === '/mcp') {
    handleMcpApi(req, res, pathname, parsedUrl).catch((err) => {
      try { sendApi(res, 500, { jsonrpc: '2.0', id: null, error: { code: -32603, message: err?.message || 'Error interno del servidor MCP.' } }); } catch (e) { /* ignorar */ }
    });
    return;
  }
  if (pathname === '/api/planner' || pathname.startsWith('/api/planner/')) {
    handlePlannerApi(req, res, pathname, parsedUrl).catch((err) => {
      try { sendApi(res, 500, { ok: false, error: err?.message || 'Error interno del planificador.' }); } catch (e) { /* ignorar */ }
    });
    return;
  }
  if (pathname === '/api/lan/scan') {
    if (req.method !== 'GET') { sendApi(res, 405, { ok: false, error: 'Usa GET en /api/lan/scan.' }); return; }
    scanLanServers(Number(parsedUrl.searchParams.get('timeout')) || LAN_SCAN_TIMEOUT_MS).then((result) => {
      sendApi(res, 200, {
        ok: true,
        servers: result.servers,
        targets: result.targets,
        discoveryPort: result.discoveryPort,
        timeoutMs: result.timeoutMs,
        own: lobbyPayload().lan,
      });
    }).catch((err) => {
      sendApi(res, 500, { ok: false, error: err?.message || 'No se pudo buscar en la LAN.', servers: [] });
    });
    return;
  }
  if (pathname === '/api/loadtest') {
    handleLoadTestApi(req, res, pathname, parsedUrl).catch((err) => {
      try { sendApi(res, 500, { ok: false, error: err?.message || 'Error interno de la prueba de carga.' }); } catch (e) { /* ignorar */ }
    });
    return;
  }
  if (pathname === '/api/lobby' || pathname === '/api/lan') {
    sendApi(res, 200, lobbyPayload());
    return;
  }
  if (pathname === '/ws') { res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('WebSocket upgrade required'); return; }
  if (pathname === '/downloads/probon-android.apk') {
    serveApkDownload(req, res);
    return;
  }
  // Los guardados de sala no se sirven por HTTP: sólo los lee el servidor.
  if (pathname === '/saves' || pathname.startsWith('/saves/')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 · Void2D');
    return;
  }
  // Los archivos y carpetas ocultos (.git, .gitignore, .env…) no se sirven por HTTP.
  if (pathname.split('/').some((segment) => segment.startsWith('.'))) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 · Void2D');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const candidate = path.normalize(path.join(ROOT, pathname));
  if (!candidate.startsWith(ROOT + path.sep) && candidate !== ROOT) {
    res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return;
  }
  fs.stat(candidate, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 · Void2D');
      return;
    }
    const ext = path.extname(candidate).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.apk') headers['Content-Disposition'] = `attachment; filename="${path.basename(candidate).replace(/"/g, '')}"`;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(candidate).on('error', () => { try { res.destroy(); } catch (e) { /* ignorar */ } }).pipe(res);
  });
});

server.on('upgrade', (req, socket) => {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch (err) { socket.destroy(); return; }
  if (pathname !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'); socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);
  const client = { socket, buffer: Buffer.alloc(0), player: null, id: 0, room: null, session: '', address: socket.remoteAddress || '' };
  clients.add(client);
  socket.on('data', (chunk) => {
    try { parseFrames(client, chunk); } catch (err) { console.error('[probon] frame:', err.message); socket.destroy(); }
  });
  socket.on('close', () => removeClient(client));
  socket.on('error', () => removeClient(client));
});

// Simulación autoritativa a 60 Hz: cada sala avanza su propio mundo, su tiempo,
// su clima, el movimiento de sus jugadores y los joints de su mapa.
setInterval(() => {
  tick++;
  const now = Date.now();
  for (const room of rooms.values()) {
    room.tick++;
    room.timeOfDay += TICK / 200;
    if (room.timeOfDay >= 1) room.timeOfDay -= 1;
    room.weatherTimer -= TICK;
    if (room.weatherTimer <= 0) chooseWeather(room);
    for (const client of room.clients) {
      const p = client.player;
      if (!p) continue;
      if (p.spectating) continue;
      if (now - p.lastInput > 320) { p.dx = 0; p.dy = 0; }
      if (!p.dx && !p.dy) continue;
      let dx = p.dx, dy = p.dy;
      if (dx && dy) { dx *= 0.7071; dy *= 0.7071; }
      const step = 2.35 * TICK;
      let nx = p.x + dx * step;
      let ny = p.y + dy * step;
      if (!playerTileSolid(room, nx, ny)) { p.x = nx; p.y = ny; }
      else if (!playerTileSolid(room, nx, p.y)) { p.x = nx; }
      else if (!playerTileSolid(room, p.x, ny)) { p.y = ny; }
    }
    // Los joints del mapa se simulan con el mismo paso fijo determinista que
    // usan los clientes (60 Hz), así ambos llegan al mismo estado.
    room.mapSim.runtime.frame();
  }
}, 1000 / 60);

// Envío de snapshots a 15 Hz, con interés espacial por jugador y sala.
setInterval(() => {
  for (const room of rooms.values()) {
    // Los espectadores quedan fuera del mundo: no aparecen en los snapshots.
    const all = [...room.clients].map((c) => c.player).filter((p) => p && !p.spectating);
    const jointStates = readJointStates(room.mapSim);
    for (const client of room.clients) {
      const me = client.player;
      if (!me) continue;
      let cx = me.x, cy = me.y;
      if (me.spectating && me.watchId) {
        const w = roomPlayer(room, me.watchId);
        if (w && !w.spectating) { cx = w.x; cy = w.y; }
      }
      const players = all
        .filter((p) => Math.hypot(p.x - cx, p.y - cy) <= INTEREST_RADIUS)
        .map((p) => ({ id: p.id, name: p.name, x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, dir: p.dir }));
      // Todos los jugadores de la sala (también los que quedan fuera del
      // interés espacial) para el minimapa; los sprites del mundo siguen
      // usando sólo los cercanos de «players».
      const roomPlayers = all.map((p) => ({ id: p.id, name: p.name, x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 }));
      sendJson(client, {
        t: 'snapshot', v: PROTOCOL, tick,
        timeOfDay: Math.round(room.timeOfDay * 10000) / 10000,
        weather: room.weather, players, roomPlayers,
        joints: jointsInInterest(jointStates, cx, cy),
      });
    }
  }
}, SNAPSHOT_MS);

// Autoguardado del mundo de cada sala abierta cada minuto en disco; al
// cerrarse la sala también se guarda (ver leaveRoom).
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.clients.size > 0) saveRoomWorld(room);
  }
}, ROOM_AUTOSAVE_MS);

loadRoomSaves();
startLanDiscovery();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[probon] servidor autoritativo en http://0.0.0.0:${PORT} (ws /ws, salas, seed ${SEED}; guardados en ${ROOM_SAVE_DIR})`);
});
