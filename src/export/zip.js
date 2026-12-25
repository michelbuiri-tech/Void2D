// ZIP mínimo sin dependencias para exportar juegos web: entradas «store»
// (sin compresión) con nombres UTF-8 y lectura de vuelta para las pruebas.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function utf8(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(text));
  const out = [];
  const str = unescape(encodeURIComponent(String(text)));
  for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i));
  return new Uint8Array(out);
}

function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return utf8(data == null ? '' : String(data));
}

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31);
  const day = (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, date: day };
}

function cleanPath(path) {
  return String(path || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/');
}

// entries: [{ path, data }] con data como string, Uint8Array o ArrayBuffer.
export function createZip(entries, options = {}) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length > 65535) throw new Error('ZIP: demasiados archivos.');
  const { time, date } = dosDateTime(options.date);
  const chunks = [];
  const central = [];
  let offset = 0;
  const push = (part) => { chunks.push(part); offset += part.length; };
  for (const entry of list) {
    const nameBytes = utf8(cleanPath(entry?.path || 'archivo'));
    const dataBytes = toBytes(entry?.data);
    const crc = crc32(dataBytes);
    const localOffset = offset;
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    push(local);
    push(dataBytes);
    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint16(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, localOffset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
  }
  const centralOffset = offset;
  let centralSize = 0;
  for (const cd of central) {
    chunks.push(cd);
    centralSize += cd.length;
    offset += cd.length;
  }
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, list.length, true);
  ev.setUint16(10, list.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralOffset, true);
  chunks.push(eocd);
  offset += eocd.length;
  const out = new Uint8Array(offset);
  let pos = 0;
  for (const part of chunks) { out.set(part, pos); pos += part.length; }
  return out;
}

// Lee un ZIP creado con createZip (método store) y devuelve sus entradas.
export function readZipEntries(bytes) {
  const data = toBytes(bytes);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  const min = Math.max(0, data.length - 65557);
  for (let i = data.length - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP: falta el directorio central.');
  const count = dv.getUint16(eocd + 10, true);
  let cdPos = dv.getUint32(eocd + 16, true);
  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
  const decode = (slice) => {
    if (decoder) return decoder.decode(slice);
    let s = '';
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    return s;
  };
  const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(cdPos, true) !== 0x02014b50) throw new Error('ZIP: entrada del directorio central inválida.');
    const method = dv.getUint16(cdPos + 10, true);
    const size = dv.getUint32(cdPos + 24, true);
    const nameLen = dv.getUint16(cdPos + 28, true);
    const extraLen = dv.getUint16(cdPos + 30, true);
    const commentLen = dv.getUint16(cdPos + 32, true);
    const localOffset = dv.getUint32(cdPos + 42, true);
    const path = decode(data.subarray(cdPos + 46, cdPos + 46 + nameLen));
    if (dv.getUint32(localOffset, true) !== 0x04034b50) throw new Error('ZIP: cabecera local inválida.');
    if (method !== 0) throw new Error(`ZIP: método ${method} no soportado en la lectura.`);
    const localNameLen = dv.getUint16(localOffset + 26, true);
    const localExtraLen = dv.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    out.push({ path, data: data.slice(start, start + size) });
    cdPos += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
