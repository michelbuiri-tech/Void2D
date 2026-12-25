// Descubrimiento en LAN: paquete UDP que anuncia el servidor Void2D y utilidades
// para construir/leer el aviso y listar las direcciones locales del servidor.
export const LAN_MAGIC = 'void2d-lan';
export const LAN_DEFAULT_PORT = 41234;
export const LAN_BEACON_INTERVAL_MS = 3000;

function cleanText(value, max = 80) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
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
