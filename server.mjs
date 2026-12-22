// Servidor autoritativo de Probon: sirve la web, atiende WebSocket y simula
// jugadores a 60 Hz con interés espacial y protocolo versionado, sin deps.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { baseTileAt, isSolidTile, spawnTile } from './src/core/worldgen.js';
import { normalizeMapPhysics } from './src/core/map-defs.js';
import { PROTOCOL_VERSION, SNAPSHOT_MS, INTEREST_RADIUS, cleanChatText } from './src/net/protocol.js';
import { buildMapSim, readJointStates, jointsInInterest } from './src/net/map-sync.js';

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
};

const clients = new Set();
let nextId = 1;
let tick = 0;
let timeOfDay = 0.34;
let weather = 'clear';
let weatherTimer = 50;
let lastWeatherRoll = 0;
const WEATHERS = ['clear', 'cloudy', 'rain', 'storm', 'snow'];

// Definiciones de colliders y joints del proyecto activo en el servidor: el
// primer cliente que se une las siembra, los cambios locales llegan como
// «physics» y se aplican en caliente a todos los clientes conectados.
let activePhysics = normalizeMapPhysics(null);
let activePhysicsJson = JSON.stringify(activePhysics);
let mapSim = buildMapSim(activePhysics);

function applyPhysics(raw, { broadcast = true, except = null } = {}) {
  const state = normalizeMapPhysics(raw);
  const json = JSON.stringify(state);
  if (json === activePhysicsJson) return false;
  activePhysics = state;
  activePhysicsJson = json;
  mapSim = buildMapSim(state);
  console.log(`[probon] física del mapa activa: ${state.colliders.length} colliders y ${state.joints.length} joints`);
  if (broadcast) {
    for (const c of clients) {
      if (c === except || !c.player) continue;
      sendJson(c, { t: 'physics', v: PROTOCOL, definitions: activePhysics });
    }
  }
  return true;
}

function chooseWeather() {
  const roll = (Math.sin(weatherTimer * 12.9898 + timeOfDay * 78.233 + tick * 0.001) * 43758.5453) % 1;
  const r = Math.abs(roll);
  let kind;
  if (r < 0.38) kind = 'clear';
  else if (r < 0.63) kind = 'cloudy';
  else if (r < 0.86) kind = 'rain';
  else if (r < 0.95) kind = 'storm';
  else kind = 'snow';
  if (kind === weather) kind = weather === 'clear' ? 'cloudy' : 'clear';
  weather = kind;
  weatherTimer = 35 + Math.abs(Math.sin(weatherTimer)) * 35;
  lastWeatherRoll = tick;
}

function playerTileSolid(tx, ty) {
  return isSolidTile(baseTileAt(SEED, Math.floor(tx), Math.floor(ty)));
}

function createPlayer(id, ws, name) {
  const offset = (id % 5) - 2;
  let x = START.x + 0.5, y = START.y + 0.5;
  for (let tries = 0; tries < 16; tries++) {
    const tx = Math.round(x), ty = Math.round(y);
    if (!playerTileSolid(tx, ty)) break;
    x += 1.5;
    y += (tries % 2 ? 0.8 : -0.8);
  }
  return {
    id, ws, name: String(name || `Colono ${id}`).slice(0, 16),
    x: x + offset * 0.1, y, dir: 0, dx: 0, dy: 0, seq: 0,
    lastInput: Date.now(), joined: Date.now(),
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
  if (msg.t === 'hello') {
    if (client.player) return;
    client.player = createPlayer(nextId++, client.socket, msg.name);
    client.player.client = client;
    client.id = client.player.id;
    // El primer cliente siembra las definiciones activas si el servidor aún
    // no tiene ninguna; el resto las recibe siempre en la bienvenida.
    if (msg.mapPhysics && !activePhysics.colliders.length && !activePhysics.joints.length) {
      const incoming = normalizeMapPhysics(msg.mapPhysics);
      if (incoming.colliders.length || incoming.joints.length) {
        applyPhysics(incoming, { broadcast: true, except: client });
      }
    }
    sendJson(client, {
      t: 'welcome', v: PROTOCOL, id: client.player.id, seed: SEED, timeOfDay, weather,
      mapPhysics: activePhysics,
    });
    console.log(`[probon] jugador ${client.player.id} conectado (${client.player.name}); clientes ${[...clients].filter((c) => c.player).length}`);
    return;
  }
  if (msg.t === 'physics' && client.player) {
    if (msg.v !== undefined && msg.v !== PROTOCOL && !client.player.warned) {
      client.player.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    applyPhysics(msg.definitions, { broadcast: true, except: client });
    return;
  }
  if (msg.t === 'chat' && client.player) {
    const p = client.player;
    if (msg.v !== undefined && msg.v !== PROTOCOL && !p.warned) {
      p.warned = true;
      sendJson(client, { t: 'error', v: PROTOCOL, message: `Protocolo del cliente ${msg.v}; servidor ${PROTOCOL}.` });
    }
    const text = cleanChatText(msg.text);
    if (!text) return;
    // El mensaje sólo llega a los jugadores dentro del interés espacial del
    // remitente, con su nombre y la hora del servidor.
    const out = { t: 'chat', v: PROTOCOL, id: p.id, name: p.name, text, time: Date.now() };
    for (const c of clients) {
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
  if (client.player) console.log(`[probon] jugador ${client.player.id} desconectado`);
  clients.delete(client);
  if (client.player) client.player = null;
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

function sendApi(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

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
        reject(new Error('JSON inválido en la petición de IA.'));
      }
    });
    req.on('error', () => reject(new Error('No se pudo leer la petición de IA.')));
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

async function handleAiApi(req, res, pathname, url) {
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
  const endpoint = String(body?.endpoint || cfg.url || '').trim();
  const model = String(body?.model || cfg.model || '').trim();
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

const server = http.createServer((req, res) => {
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
  if (pathname === '/ws') { res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('WebSocket upgrade required'); return; }
  if (pathname === '/') pathname = '/index.html';
  const candidate = path.normalize(path.join(ROOT, pathname));
  if (!candidate.startsWith(ROOT + path.sep) && candidate !== ROOT) {
    res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return;
  }
  fs.stat(candidate, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 · Probon');
      return;
    }
    const ext = path.extname(candidate).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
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
  const client = { socket, buffer: Buffer.alloc(0), player: null, id: 0 };
  clients.add(client);
  socket.on('data', (chunk) => {
    try { parseFrames(client, chunk); } catch (err) { console.error('[probon] frame:', err.message); socket.destroy(); }
  });
  socket.on('close', () => removeClient(client));
  socket.on('error', () => removeClient(client));
});

// Simulación autoritativa a 60 Hz.
setInterval(() => {
  tick++;
  timeOfDay += TICK / 200;
  if (timeOfDay >= 1) timeOfDay -= 1;
  weatherTimer -= TICK;
  if (weatherTimer <= 0) chooseWeather();
  const now = Date.now();
  for (const client of clients) {
    const p = client.player;
    if (!p) continue;
    if (now - p.lastInput > 320) { p.dx = 0; p.dy = 0; }
    if (!p.dx && !p.dy) continue;
    let dx = p.dx, dy = p.dy;
    if (dx && dy) { dx *= 0.7071; dy *= 0.7071; }
    const step = 2.35 * TICK;
    let nx = p.x + dx * step;
    let ny = p.y + dy * step;
    if (!playerTileSolid(nx, ny)) { p.x = nx; p.y = ny; }
    else if (!playerTileSolid(nx, p.y)) { p.x = nx; }
    else if (!playerTileSolid(p.x, ny)) { p.y = ny; }
  }
  // Los joints del mapa se simulan con el mismo paso fijo determinista que
  // usan los clientes (60 Hz), así ambos llegan al mismo estado.
  mapSim.runtime.frame();
}, 1000 / 60);

// Envío de snapshots a 15 Hz, con interés espacial por cliente.
setInterval(() => {
  const all = [...clients].map((c) => c.player).filter(Boolean);
  const jointStates = readJointStates(mapSim);
  for (const client of clients) {
    const me = client.player;
    if (!me) continue;
    const players = all
      .filter((p) => Math.hypot(p.x - me.x, p.y - me.y) <= INTEREST_RADIUS)
      .map((p) => ({ id: p.id, name: p.name, x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, dir: p.dir }));
    sendJson(client, {
      t: 'snapshot', v: PROTOCOL, tick,
      timeOfDay: Math.round(timeOfDay * 10000) / 10000,
      weather, players,
      joints: jointsInInterest(jointStates, me.x, me.y),
    });
  }
}, SNAPSHOT_MS);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[probon] servidor autoritativo en http://0.0.0.0:${PORT} (ws /ws, seed ${SEED})`);
});
