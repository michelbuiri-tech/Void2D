// Prueba de carga del servidor de Probon: simula varias salas a 60 Hz con
// clientes, joints y snapshots usando el mismo paso fijo que el servidor, sin
// tocar las salas reales. El módulo es puro (sin Node) para que el hilo de
// trabajo lo ejecute en el servidor y el panel y la consola compartan su
// formato y su validación.
import { buildMapSim, readJointStates, jointsInInterest } from './map-sync.js';
import { PROTOCOL_VERSION, SNAPSHOT_MS, INTEREST_RADIUS } from './protocol.js';
import { baseTileAt, isSolidTile, spawnTile } from '../core/worldgen.js';

export const LOAD_TEST_DEFAULT_ROOMS = 32;
export const LOAD_TEST_MAX_ROOMS = 32;
export const LOAD_TEST_DEFAULT_SECONDS = 3;
export const LOAD_TEST_MIN_SECONDS = 1;
export const LOAD_TEST_MAX_SECONDS = 15;
export const LOAD_TEST_CLIENTS_PER_ROOM = 4;
export const LOAD_TEST_SEED = 1337;
export const LOAD_TEST_TICK = 1 / 60;
export const LOAD_TEST_BUDGET_MS = 1000 / 60;

const MOVE_SPEED = 2.35;
const CLIENT_DIRS = [1, 3, 2, 0, 1, 3, 2, 0];
const CLIENT_DX = [1, -1, 0, 0, 1, -1, 1, -1];
const CLIENT_DY = [0, 0, 1, -1, 1, 1, -1, -1];

function numericValue(raw) {
  if (raw === undefined || raw === null) return NaN;
  const text = String(raw).trim().replace(',', '.');
  if (!text) return NaN;
  return Number(text);
}

// Normaliza la petición HTTP o del panel: salas 1..32 y segundos 1..15, con
// los valores de la prueba completa (32 salas a 60 Hz durante 3 s) por defecto.
export function normalizeLoadTestRequest(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawRooms = numericValue(src.rooms);
  const rooms = Number.isFinite(rawRooms)
    ? Math.max(1, Math.min(LOAD_TEST_MAX_ROOMS, Math.trunc(rawRooms)))
    : LOAD_TEST_DEFAULT_ROOMS;
  const rawSeconds = numericValue(src.seconds);
  const seconds = Number.isFinite(rawSeconds)
    ? Math.max(LOAD_TEST_MIN_SECONDS, Math.min(LOAD_TEST_MAX_SECONDS, Math.round(rawSeconds * 10) / 10))
    : LOAD_TEST_DEFAULT_SECONDS;
  return {
    rooms,
    seconds,
    clientsPerRoom: LOAD_TEST_CLIENTS_PER_ROOM,
    frameMs: LOAD_TEST_BUDGET_MS,
    snapshotMs: SNAPSHOT_MS,
  };
}

// Argumentos de la consola: `loadtest [salas 1..32] [segundos 1..15]`.
export function parseLoadTestCommand(roomsRaw, secondsRaw) {
  const usage = 'Uso: loadtest [salas 1..32] [segundos 1..15]';
  let rooms = LOAD_TEST_DEFAULT_ROOMS;
  const roomsText = String(roomsRaw ?? '').trim();
  if (roomsText) {
    const n = Number(roomsText);
    if (!Number.isInteger(n) || n < 1 || n > LOAD_TEST_MAX_ROOMS) return { ok: false, error: usage };
    rooms = n;
  }
  let seconds = LOAD_TEST_DEFAULT_SECONDS;
  const secondsText = String(secondsRaw ?? '').trim();
  if (secondsText) {
    const n = Number(secondsText.replace(',', '.'));
    if (!Number.isFinite(n) || n < LOAD_TEST_MIN_SECONDS || n > LOAD_TEST_MAX_SECONDS) return { ok: false, error: usage };
    seconds = Math.round(n * 10) / 10;
  }
  return { ok: true, request: normalizeLoadTestRequest({ rooms, seconds }) };
}

// Definiciones de mapa de cada sala simulada: colliders sólidos y joints de
// los tres tipos con objetivos válidos, como los de una sala real con puertas,
// compuertas y objetos colgantes.
export function loadTestPhysics() {
  const building = (kind, tx, ty) => ({ type: 'building', kind, tx, ty });
  const joints = [];
  const revolute = [[4, 5], [16, 17], [28, 29]];
  for (let i = 0; i < revolute.length; i++) {
    const [ax, bx] = revolute[i];
    joints.push({
      id: `lt_rev${i + 1}`, type: 'revolute',
      a: building(`post${i + 1}`, ax, 4), b: building(`door${i + 1}`, bx, 4),
      anchorX: ax + 0.5, anchorY: 4.5, minAngle: -0.8, maxAngle: 0.8,
      motorSpeed: 1.4, motorTorque: 30, damping: 2.4, enabled: true,
    });
  }
  const prismatic = [[8, 10], [20, 22], [32, 34]];
  for (let i = 0; i < prismatic.length; i++) {
    const [ax, bx] = prismatic[i];
    joints.push({
      id: `lt_pri${i + 1}`, type: 'prismatic',
      a: building(`rail${i + 1}`, ax, 4), b: building(`gate${i + 1}`, bx, 4),
      axisX: 1, axisY: 0, minDistance: 1, maxDistance: 3,
      motorSpeed: 1.1, motorForce: 45, damping: 3, enabled: true,
    });
  }
  const distance = [[12, 13], [24, 25]];
  for (let i = 0; i < distance.length; i++) {
    const [ax, bx] = distance[i];
    joints.push({
      id: `lt_dis${i + 1}`, type: 'distance',
      a: building(`hook${i + 1}`, ax, 4), b: building(`crate${i + 1}`, bx, 4),
      restLength: 1, stiffness: 28, damping: 2, impulse: 5, enabled: true,
    });
  }
  return {
    version: 1,
    colliders: [
      { id: 'lt_col_box', shape: 'box', target: building('house', 6, 6), w: 1.2, h: 1.2, use: 'solid', enabled: true },
      { id: 'lt_col_circle', shape: 'circle', target: building('well', 9, 6), radius: 0.6, use: 'solid', enabled: true },
      {
        id: 'lt_col_poly', shape: 'polygon', target: building('tower', 12, 6),
        points: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], use: 'solid', enabled: true,
      },
    ],
    joints,
  };
}

function loadTestTileSolid(seed, tx, ty) {
  return isSolidTile(baseTileAt(seed, Math.floor(tx), Math.floor(ty)));
}

function createLoadTestClient(roomIndex, clientIndex, start, seed, totalClients) {
  const offset = clientIndex - (totalClients - 1) / 2;
  let x = start.x + 0.5 + offset * 0.18;
  let y = start.y + 0.5 + (clientIndex % 2 ? 0.22 : -0.22);
  for (let tries = 0; tries < 8 && loadTestTileSolid(seed, x, y); tries++) {
    x += 1.1;
    y += tries % 2 ? 0.5 : -0.5;
  }
  return {
    id: clientIndex + 1,
    name: `Sim ${roomIndex + 1}-${clientIndex + 1}`,
    x, y, dx: 0, dy: 0, dir: 0,
  };
}

function createLoadTestRoom(index, options = {}) {
  const seed = options.seed ?? LOAD_TEST_SEED;
  const clientsPerRoom = options.clientsPerRoom ?? LOAD_TEST_CLIENTS_PER_ROOM;
  const start = options.start || spawnTile(seed);
  const clients = [];
  for (let i = 0; i < clientsPerRoom; i++) {
    clients.push(createLoadTestClient(index, i, start, seed, clientsPerRoom));
  }
  return {
    id: index + 1,
    name: `Carga ${index + 1}`,
    seed,
    start: { x: start.x, y: start.y },
    tick: 0,
    timeOfDay: 0.34,
    weather: 'clear',
    weatherTimer: 50,
    clients,
    active: true,
    mapSim: buildMapSim(options.physics || loadTestPhysics()),
    snapshots: 0,
    snapshotBytes: 0,
  };
}

export function createLoadTestSimulation(raw = {}) {
  const request = normalizeLoadTestRequest(raw);
  const physics = loadTestPhysics();
  const start = spawnTile(LOAD_TEST_SEED);
  const rooms = [];
  for (let i = 0; i < request.rooms; i++) {
    rooms.push(createLoadTestRoom(i, { physics, start, clientsPerRoom: request.clientsPerRoom, seed: LOAD_TEST_SEED }));
  }
  const clients = rooms.reduce((n, r) => n + r.clients.length, 0);
  const joints = rooms.reduce((n, r) => n + r.mapSim.joints.length, 0);
  return {
    request, rooms,
    frames: 0, frameTimes: [],
    snapshots: 0, snapshotBytes: 0,
    lastSnapshotAt: 0,
    activeRooms: rooms.length,
    clients, joints,
  };
}

function chooseLoadTestWeather(room) {
  const roll = (Math.sin(room.weatherTimer * 12.9898 + room.timeOfDay * 78.233 + room.tick * 0.001 + room.id * 0.731) * 43758.5453) % 1;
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

// Un paso fijo de 60 Hz de una sala simulada: mundo, clima, movimiento de sus
// clientes con colisión por tiles y joints del mapa con el runtime del motor.
export function stepLoadTestRoom(room) {
  if (!room || room.active === false) return;
  const nowTick = room.tick + 1;
  room.tick = nowTick;
  room.timeOfDay += LOAD_TEST_TICK / 200;
  if (room.timeOfDay >= 1) room.timeOfDay -= 1;
  room.weatherTimer -= LOAD_TEST_TICK;
  if (room.weatherTimer <= 0) chooseLoadTestWeather(room);
  const period = 42;
  for (let i = 0; i < room.clients.length; i++) {
    const p = room.clients[i];
    if ((nowTick + i * 9) % period === 0) {
      const k = (room.id * 5 + i * 3 + Math.floor(nowTick / period)) % 8;
      p.dx = CLIENT_DX[k];
      p.dy = CLIENT_DY[k];
      p.dir = CLIENT_DIRS[k];
    }
    if (!p.dx && !p.dy) continue;
    let dx = p.dx, dy = p.dy;
    if (dx && dy) { dx *= 0.7071; dy *= 0.7071; }
    const step = MOVE_SPEED * LOAD_TEST_TICK;
    const nx = p.x + dx * step, ny = p.y + dy * step;
    if (!loadTestTileSolid(room.seed, nx, ny)) { p.x = nx; p.y = ny; }
    else if (!loadTestTileSolid(room.seed, nx, p.y)) { p.x = nx; }
    else if (!loadTestTileSolid(room.seed, p.x, ny)) { p.y = ny; }
  }
  room.mapSim.runtime.frame();
}

// Snapshots de la sala a 15 Hz con interés espacial por cliente, serializados
// a JSON como los manda el servidor real.
export function snapshotLoadTestRoom(room) {
  if (!room || room.active === false) return { count: 0, bytes: 0 };
  const clients = room.clients;
  const jointStates = readJointStates(room.mapSim);
  const roomPlayers = clients.map((p) => ({
    id: p.id, name: p.name,
    x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000,
  }));
  let count = 0;
  let bytes = 0;
  for (const c of clients) {
    const cx = c.x, cy = c.y;
    const players = clients
      .filter((p) => Math.hypot(p.x - cx, p.y - cy) <= INTEREST_RADIUS)
      .map((p) => ({
        id: p.id, name: p.name,
        x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, dir: p.dir,
      }));
    const payload = JSON.stringify({
      t: 'snapshot', v: PROTOCOL_VERSION, tick: room.tick,
      timeOfDay: Math.round(room.timeOfDay * 10000) / 10000,
      weather: room.weather, players, roomPlayers,
      joints: jointsInInterest(jointStates, cx, cy),
    });
    count += 1;
    bytes += payload.length;
  }
  return { count, bytes };
}

// Avanza un frame de la prueba (todas las salas) y genera los snapshots que
// toquen según el tiempo transcurrido. Devuelve los snapshots creados.
export function stepLoadTestSimulation(sim, elapsedMs = 0) {
  if (!sim || !Array.isArray(sim.rooms)) return 0;
  for (const room of sim.rooms) stepLoadTestRoom(room);
  const now = Number.isFinite(Number(elapsedMs)) ? Number(elapsedMs) : 0;
  if (now - sim.lastSnapshotAt < SNAPSHOT_MS) return 0;
  sim.lastSnapshotAt = now;
  let created = 0;
  for (const room of sim.rooms) {
    const res = snapshotLoadTestRoom(room);
    room.snapshots += res.count;
    room.snapshotBytes += res.bytes;
    sim.snapshots += res.count;
    sim.snapshotBytes += res.bytes;
    created += res.count;
  }
  return created;
}

export function recordLoadTestFrame(sim, frameMs) {
  if (!sim) return;
  const ms = Number(frameMs);
  sim.frames = (sim.frames || 0) + 1;
  if (Number.isFinite(ms) && ms >= 0) sim.frameTimes.push(ms);
}

function round3(v) { return Math.round(v * 1000) / 1000; }
function round1(v) { return Math.round(v * 10) / 10; }

// Resume la prueba: frame medio, p95 y máximo, memoria, salas activas,
// clientes, joints y snapshots. «Dentro del presupuesto» exige que el p95 y el
// medio de cada frame quepan en los 16.67 ms de un tick a 60 Hz y que todas
// las salas pedidas sigan activas.
export function summarizeLoadTest(sim, extra = {}) {
  const times = (Array.isArray(sim?.frameTimes) ? sim.frameTimes : [])
    .filter((v) => Number.isFinite(v) && v >= 0);
  const sorted = times.slice().sort((a, b) => a - b);
  const sum = times.reduce((a, b) => a + b, 0);
  const frameAvg = times.length ? sum / times.length : 0;
  const frameP95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  const frameMax = sorted.length ? sorted[sorted.length - 1] : 0;
  const rooms = Number(sim?.request?.rooms) || (Array.isArray(sim?.rooms) ? sim.rooms.length : 0);
  const roomList = Array.isArray(sim?.rooms) ? sim.rooms : [];
  const activeRooms = roomList.filter((r) => r && r.active !== false).length;
  const clients = Number.isFinite(Number(sim?.clients))
    ? Number(sim.clients)
    : roomList.reduce((n, r) => n + (r.clients ? r.clients.length : 0), 0);
  const joints = Number.isFinite(Number(sim?.joints))
    ? Number(sim.joints)
    : roomList.reduce((n, r) => n + (r.mapSim?.joints ? r.mapSim.joints.length : 0), 0);
  const frames = Number(sim?.frames) || times.length;
  const elapsedSeconds = Number(extra.elapsedSeconds) > 0
    ? Number(extra.elapsedSeconds)
    : (Number(extra.elapsedMs) > 0 ? Number(extra.elapsedMs) / 1000 : Number(sim?.request?.seconds) || 0);
  const hz = elapsedSeconds > 0 ? frames / elapsedSeconds : 0;
  const memoryMB = Number.isFinite(Number(extra.memoryMB)) ? round1(Number(extra.memoryMB)) : 0;
  const budgetMs = LOAD_TEST_BUDGET_MS;
  const withinBudget = frames > 0 && rooms > 0 && activeRooms >= rooms && frameAvg <= budgetMs && frameP95 <= budgetMs;
  return {
    rooms,
    activeRooms,
    clients,
    joints,
    seconds: round3(elapsedSeconds),
    frames,
    snapshots: Number(sim?.snapshots) || 0,
    snapshotBytes: Number(sim?.snapshotBytes) || 0,
    frameAvg: round3(frameAvg),
    frameP95: round3(frameP95),
    frameMax: round3(frameMax),
    memoryMB,
    budgetMs,
    hz: round1(hz),
    withinBudget,
  };
}

// Texto del resultado para la consola y el registro del servidor.
export function loadTestResultLine(result) {
  if (!result) return '';
  const r = result;
  const budget = Number(r.budgetMs) > 0 ? Number(r.budgetMs) : LOAD_TEST_BUDGET_MS;
  const budgetText = r.withinBudget ? 'dentro del presupuesto de 60 Hz' : 'supera el presupuesto de 60 Hz';
  return `Prueba de carga: ${Number(r.activeRooms) || 0}/${Number(r.rooms) || 0} salas activas · ${Number(r.clients) || 0} clientes · ${Number(r.joints) || 0} joints · ${Number(r.snapshots) || 0} snapshots · frame medio ${Number(r.frameAvg || 0).toFixed(2)} ms · p95 ${Number(r.frameP95 || 0).toFixed(2)} ms · memoria ${Number(r.memoryMB || 0).toFixed(1)} MB · ${Number(r.hz || 0).toFixed(1)} Hz · ${budgetText} (${budget.toFixed(2)} ms).`;
}

// Líneas del resultado para el panel Multijugador.
export function loadTestPanelLines(result) {
  if (!result) return [];
  const r = result;
  const budget = Number(r.budgetMs) > 0 ? Number(r.budgetMs) : LOAD_TEST_BUDGET_MS;
  return [
    `Frame medio: ${Number(r.frameAvg || 0).toFixed(2)} ms · p95 ${Number(r.frameP95 || 0).toFixed(2)} ms`,
    `Memoria: ${Number(r.memoryMB || 0).toFixed(1)} MB`,
    `Salas activas: ${Number(r.activeRooms) || 0}/${Number(r.rooms) || 0}`,
    `Clientes: ${Number(r.clients) || 0} · joints: ${Number(r.joints) || 0} · snapshots: ${Number(r.snapshots) || 0}`,
    `${r.withinBudget ? 'Dentro' : 'Fuera'} del presupuesto de 60 Hz (${budget.toFixed(2)} ms) · ${Number(r.hz || 0).toFixed(1)} Hz`,
  ];
}
