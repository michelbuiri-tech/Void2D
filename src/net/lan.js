// Descubrimiento en LAN: paquete UDP que anuncia el servidor Void2D y utilidades
// para construir/leer el aviso y listar las direcciones locales del servidor.
export const LAN_MAGIC = 'void2d-lan';
export const LAN_DEFAULT_PORT = 41234;
export const LAN_BEACON_INTERVAL_MS = 3000;
export const LAN_SCAN_TIMEOUT_MS = 800;

function cleanText(value, max = 80) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// Convierte una IPv4 en entero sin signo (o null si no es válida).
export function ipv4ToInt(address) {
  const parts = String(address ?? '').trim().split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out = ((out << 8) | n) >>> 0;
  }
  return out >>> 0;
}

export function intToIpv4(value) {
  const n = Number(value) >>> 0;
  return [24, 16, 8, 0].map((shift) => (n >>> shift) & 255).join('.');
}

// Dirección de difusión de una interfaz IPv4 a partir de su máscara (en
// notación decimal o como prefijo /24). Devuelve '' si no se puede calcular.
export function ipv4BroadcastAddress(address, netmask) {
  const ip = ipv4ToInt(address);
  if (ip === null) return '';
  let mask = null;
  if (typeof netmask === 'number' && Number.isFinite(netmask)) {
    const prefix = Math.max(0, Math.min(32, Math.trunc(netmask)));
    mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  } else if (typeof netmask === 'string' && netmask.trim()) {
    let textMask = netmask.trim();
    if (textMask.startsWith('/')) textMask = textMask.slice(1);
    if (/^\d{1,2}$/.test(textMask)) {
      const prefix = Math.max(0, Math.min(32, Number(textMask)));
      mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    } else {
      mask = ipv4ToInt(textMask);
    }
  }
  if (mask === null || mask === 0xffffffff) return '';
  const broadcast = ((ip & mask) | (~mask >>> 0)) >>> 0;
  if (broadcast === ip) return '';
  return intToIpv4(broadcast);
}

// Difusión de cada interfaz IPv4 externa (los routers suelen descartar la
// difusión limitada 255.255.255.255, por eso se envía también a cada subred).
export function lanBroadcastAddresses(interfaces) {
  const out = [];
  const list = interfaces && typeof interfaces === 'object' ? interfaces : {};
  for (const entries of Object.values(list)) {
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!entry || entry.family !== 'IPv4' && entry.family !== 4) continue;
      if (entry.internal === true) continue;
      const broadcast = ipv4BroadcastAddress(entry.address, entry.netmask ?? entry.cidr);
      if (broadcast && !out.includes(broadcast)) out.push(broadcast);
    }
  }
  return out;
}

// Direcciones IPv4 no internas de las interfaces de red (para conectar por LAN).
export function lanAddresses(interfaces) {
  const out = [];
  const list = interfaces && typeof interfaces === 'object' ? interfaces : {};
  for (const entries of Object.values(list)) {
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!entry || entry.family !== 'IPv4' && entry.family !== 4) continue;
      const address = cleanText(entry.address, 40);
      if (!address || entry.internal === true) continue;
      if (address.startsWith('169.254.')) continue; // enlace local sin DHCP
      if (!out.includes(address)) out.push(address);
    }
  }
  return out;
}

export function lanUrls(port, interfaces) {
  const p = Number.isFinite(Number(port)) && Number(port) > 0 ? Math.trunc(Number(port)) : 8080;
  return lanAddresses(interfaces).map((ip) => `http://${ip}:${p}`);
}

// Indica si una dirección (la del socket que llama) pertenece al propio equipo
// o a la red local: loopback o rango privado IPv4/IPv6. Una dirección vacía se
// acepta (sin datos del socket, como en una conexión local de pruebas).
export function isLanOrLocalAddress(address) {
  const raw = String(address ?? '').trim().toLowerCase();
  if (!raw) return true;
  if (raw === 'localhost') return true;
  let value = raw;
  const zone = value.indexOf('%');
  if (zone >= 0) value = value.slice(0, zone);
  if (value.startsWith('::ffff:')) value = value.slice(7);
  if (value === '::1' || value === '0:0:0:0:0:0:0:1') return true;
  if (value.includes(':')) {
    if (/^f[cd][0-9a-f]{2}:/.test(value)) return true; // fc00::/7 (única local)
    if (/^fe[89ab][0-9a-f]:/.test(value)) return true; // fe80::/10 (enlace local)
    return false;
  }
  const ip = ipv4ToInt(value);
  if (ip === null) return false;
  const a = (ip >>> 24) & 255;
  const b = (ip >>> 16) & 255;
  if (a === 127) return true; // loopback
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // enlace local
  return false;
}

export function lanWsUrls(port, interfaces, wsPath = '/ws') {
  const p = Number.isFinite(Number(port)) && Number(port) > 0 ? Math.trunc(Number(port)) : 8080;
  const ws = cleanText(wsPath, 40) || '/ws';
  return lanAddresses(interfaces).map((ip) => `ws://${ip}:${p}${ws}`);
}

// Sonda que envía un servidor (o un cliente a través de su servidor) para
// descubrir otros servidores Void2D en la misma red local.
export function createLanProbe(protocol = 1, options = {}) {
  return createLanBeacon(options.port || LAN_DEFAULT_PORT, { ...options, probe: true, protocol });
}

// Respuesta de descubrimiento convertida en datos del servidor encontrado:
// direcciones, URLs HTTP y URLs WebSocket listas para conectar desde la app.
export function lanServerFromBeacon(beacon, address = '') {
  const data = beacon && typeof beacon === 'object' ? beacon : parseLanBeacon(beacon);
  if (!data) return null;
  const port = Math.trunc(Number(data.port) || 0);
  if (!(port > 0 && port <= 65535)) return null;
  const addresses = [];
  for (const ip of [data.address || address, ...(data.addresses || [])]) {
    const clean = cleanText(ip, 40);
    if (clean && !addresses.includes(clean)) addresses.push(clean);
  }
  const wsPath = cleanText(data.ws || '/ws', 40) || '/ws';
  return {
    name: cleanText(data.name || 'Void2D', 60),
    protocol: Math.trunc(Number(data.protocol) || 1),
    port,
    address: addresses[0] || '',
    addresses,
    urls: addresses.map((ip) => `http://${ip}:${port}`),
    wsUrls: addresses.map((ip) => `ws://${ip}:${port}${wsPath}`),
    lobby: cleanText(data.lobby || '/api/lobby', 40) || '/api/lobby',
    ts: Math.trunc(Number(data.ts) || 0),
  };
}

export function createLanBeacon(port, options = {}) {
  const p = Number.isFinite(Number(port)) && Number(port) > 0 ? Math.trunc(Number(port)) : 8080;
  const payload = {
    magic: LAN_MAGIC,
    name: cleanText(options.name || 'Void2D', 60),
    protocol: Math.trunc(Number(options.protocol) || 1),
    port: p,
    ws: '/ws',
    lobby: '/api/lobby',
    probe: options.probe === true,
    ts: Math.trunc(Number(options.ts) || 0),
  };
  if (options.addresses) payload.addresses = lanAddresses({ eth: options.addresses.map((address) => ({ family: 'IPv4', address })) });
  return payload;
}

export function parseLanBeacon(input) {
  let data = null;
  try { data = typeof input === 'string' ? JSON.parse(input) : input; } catch (err) { return null; }
  if (!data || typeof data !== 'object' || data.magic !== LAN_MAGIC) return null;
  const port = Math.trunc(Number(data.port) || 0);
  if (!(port > 0 && port <= 65535)) return null;
  return {
    magic: LAN_MAGIC,
    name: cleanText(data.name || 'Void2D', 60),
    protocol: Math.trunc(Number(data.protocol) || 1),
    port,
    ws: cleanText(data.ws || '/ws', 40) || '/ws',
    lobby: cleanText(data.lobby || '/api/lobby', 40) || '/api/lobby',
    probe: data.probe === true,
    addresses: Array.isArray(data.addresses) ? data.addresses.map((a) => cleanText(a, 40)).filter(Boolean) : [],
    ts: Math.trunc(Number(data.ts) || 0),
  };
}
