// Fuentes SDF de Probon: generan un atlas de distancias firmadas (8 bits)
// desde una tipografía (Canvas 2D) o desde un PNG de glifos en rejilla,
// miden texto, lo rasterizan nítido a cualquier tamaño y serializan el
// atlas y sus métricas al proyecto (.probon).

export class SDFFontError extends Error {
  constructor(message, info = {}) {
    super(String(message));
    this.name = 'SDFFontError';
    this.detail = String(message);
    this.info = info;
  }
}

export const DEFAULT_SDF_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

function defaultCharset() {
  let s = '';
  for (let c = 32; c <= 126; c++) s += String.fromCharCode(c);
  s += 'áéíóúüÁÉÍÓÚÜñÑ¿¡·…×—–«»';
  return s;
}

export const DEFAULT_SDF_CHARSET = defaultCharset();

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function sanitizeId(value) {
  const s = String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
  return s || 'probon';
}

export function normalizeCharset(charset, options = {}) {
  const raw = Array.isArray(charset) ? charset.map(String).join('') : String(charset ?? '');
  const out = [];
  const seen = new Set();
  for (const ch of raw) {
    if (ch === '\n' || ch === '\r' || ch === '\t') continue;
    if (!options.keepDuplicates && seen.has(ch)) continue;
    seen.add(ch);
    out.push(ch);
  }
  return out.join('');
}

function codePointHex(ch) {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

function describeGlyph(ch) {
  return `"${ch}" (${codePointHex(ch)})`;
}

function describeGlyphs(list) {
  return list.map(describeGlyph).join(', ');
}

export function missingGlyphMessage(font, missing) {
  const name = font?.name || font?.id || 'SDF';
  const list = Array.isArray(missing) ? missing : [missing];
  return `Glifos ausentes en la fuente SDF "${name}": ${describeGlyphs(list)} · agrega ese carácter al charset y regenera la fuente.`;
}

function bytesToBase64(bytes) {
  if (typeof btoa !== 'function') return '';
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(bin);
}

function base64ToBytes(text) {
  const raw = String(text || '');
  if (!raw) return new Uint8Array(0);
  if (typeof atob !== 'function') throw new SDFFontError('Atlas SDF inválido: no hay decodificador base64 disponible.');
  let bin;
  try { bin = atob(raw); } catch (err) { throw new SDFFontError('Atlas SDF inválido: el base64 no se puede decodificar.'); }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- Distancia euclídea exacta (Felzenszwalb–Huttenlocher) ----------

function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = 0;
    for (;;) {
      const r = v[k];
      s = ((f[q] + q * q) - (f[r] + r * r)) / (2 * q - 2 * r);
      if (s <= z[k]) k--;
      else break;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    d[q] = (q - r) * (q - r) + f[r];
  }
}

function edt2d(f, w, h) {
  const grid = new Float64Array(w * h);
  const maxN = Math.max(w, h);
  const fbuf = new Float64Array(maxN);
  const dbuf = new Float64Array(maxN);
  const vb = new Int32Array(maxN);
  const zb = new Float64Array(maxN + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) fbuf[y] = f[x + y * w];
    edt1d(fbuf, h, dbuf, vb, zb);
    for (let y = 0; y < h; y++) grid[x + y * w] = dbuf[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) fbuf[x] = grid[x + y * w];
    edt1d(fbuf, w, dbuf, vb, zb);
    for (let x = 0; x < w; x++) grid[x + y * w] = dbuf[x];
  }
  const out = new Float64Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(Math.max(0, grid[i]));
  return out;
}

function computeCellSDF(coverage, cw, ch, spread) {
  let hasInk = false;
  for (let i = 0; i < coverage.length; i++) if (coverage[i] >= 128) { hasInk = true; break; }
  if (!hasInk) return null;
  const INF = 1e12;
  const inside = new Uint8Array(cw * ch);
  const toInside = new Float64Array(cw * ch);
  const toOutside = new Float64Array(cw * ch);
  for (let i = 0; i < coverage.length; i++) {
    const ink = coverage[i] >= 128;
    inside[i] = ink ? 1 : 0;
    toInside[i] = ink ? 0 : INF;
    toOutside[i] = ink ? INF : 0;
  }
  const distIn = edt2d(toInside, cw, ch);
  const distOut = edt2d(toOutside, cw, ch);
  const out = new Uint8Array(cw * ch);
  for (let i = 0; i < out.length; i++) {
    const d = inside[i] ? (distOut[i] - 0.5) : -(distIn[i] - 0.5);
    const norm = 0.5 + d / (2 * spread);
    out[i] = Math.max(0, Math.min(255, Math.round(norm * 255)));
  }
  return out;
}

function layoutAtlas(count, cw, ch, maxDim = 1024) {
  const cols = Math.max(1, Math.min(count, Math.floor(maxDim / cw)));
  const rows = Math.ceil(count / cols);
  const width = cols * cw;
  const height = rows * ch;
  if (width > 4096 || height > 4096) {
    throw new SDFFontError(`El atlas SDF es demasiado grande (${width}×${height} px); reduce el tamaño base, la celda o el charset.`);
  }
  return { cols, rows, width, height };
}

function resolveColor(value, fallback = '#e9f5ee') {
  if (typeof document === 'undefined') return [233, 245, 238, 255];
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [233, 245, 238, 255];
  ctx.fillStyle = '#010203';
  ctx.fillStyle = String(value || fallback);
  if (ctx.fillStyle === '#010203') ctx.fillStyle = fallback;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  if (d[3] === 0) return [233, 245, 238, 255];
  return [d[0], d[1], d[2], d[3]];
}

function sampleCell(data, stride, x, y, minX, minY, maxX, maxY) {
  const fx0 = Math.floor(x);
  const fy0 = Math.floor(y);
  const fx = x - fx0;
  const fy = y - fy0;
  const x0 = Math.max(minX, Math.min(maxX, fx0));
  const x1 = Math.max(minX, Math.min(maxX, fx0 + 1));
  const y0 = Math.max(minY, Math.min(maxY, fy0));
  const y1 = Math.max(minY, Math.min(maxY, fy0 + 1));
  const v00 = data[x0 + y0 * stride];
  const v10 = data[x1 + y0 * stride];
  const v01 = data[x0 + y1 * stride];
  const v11 = data[x1 + y1 * stride];
  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return (top + (bot - top) * fy) / 255;
}

function defaultDpr() {
  if (typeof window === 'undefined') return 1;
  return clampNum(window.devicePixelRatio, 1, 4, 1);
}

export class SDFFont {
  constructor(data = {}) {
    this.id = sanitizeId(data.id || 'sdf');
    this.name = String(data.name || this.id);
    this.source = data.source === 'png' ? 'png' : 'typeface';
    this.family = String(data.family || 'monospace');
    this.weight = String(data.weight || '400');
    this.baseSize = clampNum(data.baseSize, 4, 512, 32);
    this.lineHeight = clampNum(data.lineHeight, 1, 1024, Math.round(this.baseSize * 1.25));
    this.ascent = Number.isFinite(Number(data.ascent)) ? Number(data.ascent) : Math.round(this.baseSize * 0.8);
    this.ox = Number.isFinite(Number(data.ox)) ? Number(data.ox) : 0;
    this.spread = clampNum(data.spread, 1, 64, 6);
    this.padding = clampNum(data.padding, 0, 32, 0);
    this.cellWidth = clampNum(data.cellWidth, 1, 1024, Math.round(this.baseSize));
    this.cellHeight = clampNum(data.cellHeight, 1, 1024, Math.round(this.baseSize * 1.25));
    this.cols = clampInt(data.cols, 1, 4096, 0);
    this.rows = clampInt(data.rows, 1, 4096, 0);
    this.atlasWidth = clampInt(data.atlasWidth, 1, 4096, 0);
    this.atlasHeight = clampInt(data.atlasHeight, 1, 4096, 0);
    this.atlasData = data.atlasData instanceof Uint8Array ? data.atlasData : new Uint8Array(0);
    this.glyphs = new Map();
    if (data.glyphs instanceof Map) {
      for (const [ch, g] of data.glyphs) this.glyphs.set(ch, { ...g });
    } else if (data.glyphs && typeof data.glyphs === 'object') {
      for (const [ch, g] of Object.entries(data.glyphs)) this.glyphs.set(ch, { ...g });
    }
    this.auto = !!data.auto;
    this.createdAt = Number(data.createdAt) || Date.now();
  }

  get glyphList() { return [...this.glyphs.keys()]; }
  get charset() { return this.glyphList.join(''); }

  hasGlyph(ch) { return this.glyphs.has(ch); }

  _normalize(text) {
    return String(text ?? '').replace(/\r/g, '').replace(/\t/g, '    ');
  }

  missingGlyphs(text) {
    const out = [];
    const seen = new Set();
    for (const ch of this._normalize(text)) {
      if (ch === '\n') continue;
      if (this.glyphs.has(ch) || seen.has(ch)) continue;
      seen.add(ch);
      out.push(ch);
    }
    return out;
  }

  validateText(text) {
    const missing = this.missingGlyphs(text);
    if (missing.length) throw new SDFFontError(missingGlyphMessage(this, missing), { missing });
    return true;
  }

  measureText(text, size = 14) {
    const norm = this._normalize(text);
    const missing = this.missingGlyphs(norm);
    const scale = clampNum(size, 1, 2000, 14) / this.baseSize;
    const lines = norm.split('\n');
    const fallback = this.glyphs.get(' ') || this.glyphs.get('?') || null;
    let width = 0;
    for (const line of lines) {
      let w = 0;
      for (const ch of line) {
        const g = this.glyphs.get(ch) || fallback;
        w += g ? g.advance : this.baseSize * 0.5;
      }
      width = Math.max(width, w);
    }
    return {
      width: width * scale,
      height: lines.length * this.lineHeight * scale,
      lineHeight: this.lineHeight * scale,
      missing,
      lines: lines.length,
    };
  }

  // Rasteriza el texto a `size` px CSS (por `dpr`) muestreando el campo de
  // distancias: el borde se reconstruye a la resolución de salida, sin pixelarse.
  renderText(text, options = {}) {
    const norm = this._normalize(text);
    let missing = this.missingGlyphs(norm);
    let work = norm;
    if (missing.length) {
      if (options.fallback !== true) throw new SDFFontError(missingGlyphMessage(this, missing), { missing });
      const repl = this.glyphs.has('?') ? '?' : (this.glyphs.has(' ') ? ' ' : '');
      for (const ch of missing) {
        if (ch === ' ') continue; // un espacio ausente avanza en blanco, sin sustituirse por "?"
        work = work.split(ch).join(repl);
      }
    } else {
      missing = [];
    }
    const size = clampNum(options.size ?? 14, 4, 400, 14);
    const dpr = clampNum(options.dpr ?? defaultDpr(), 1, 4, 1);
    const scale = (size * dpr) / this.baseSize;
    const bold = !!options.bold;
    const color = resolveColor(options.color ?? '#e9f5ee');
    const lines = work.split('\n');
    const cw = this.cellWidth;
    const ch = this.cellHeight;
    const lineHeight = this.lineHeight;
    const ox = this.ox;
    let rightBase = 0;
    for (const line of lines) {
      let pen = ox;
      for (const ch2 of line) {
        const g = this.glyphs.get(ch2);
        if (!g) {
          if (ch2 === ' ') pen += this.baseSize * 0.33;
          continue;
        }
        rightBase = Math.max(rightBase, pen - ox + cw, pen + g.advance);
        pen += g.advance;
      }
      if (!line.length) rightBase = Math.max(rightBase, ox + this.baseSize * 0.25);
    }
    const W = Math.max(1, Math.ceil(rightBase * scale));
    const H = Math.max(1, Math.ceil((((lines.length - 1) * lineHeight) + ch) * scale));
    if (W > 4096 || H > 4096 || W * H > 6000000) {
      throw new SDFFontError(`El texto SDF es demasiado grande (${W}×${H} px); reduce el tamaño o la escala.`);
    }
    const cov = new Float32Array(W * H);
    const boldShift = bold ? Math.max(1, Math.round(scale * 0.9)) : 0;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      let pen = ox;
      const destY = li * lineHeight * scale;
      const destH = ch * scale;
      const y0 = Math.max(0, Math.floor(destY));
      const y1 = Math.min(H - 1, Math.ceil(destY + destH) - 1);
      for (const ch2 of line) {
        const g = this.glyphs.get(ch2);
        if (!g) {
          if (ch2 === ' ') pen += this.baseSize * 0.33;
          continue;
        }
        if (!g.space) {
          const destX = (pen - ox) * scale;
          const destW = cw * scale;
          const x0 = Math.max(0, Math.floor(destX));
          const x1 = Math.min(W - 1, Math.ceil(destX + destW) - 1);
          const gx = g.x;
          const gy = g.y;
          const minX = gx;
          const maxX = gx + cw - 1;
          const minY = gy;
          const maxY = gy + ch - 1;
          for (let py = y0; py <= y1; py++) {
            const sy = Math.max(0, Math.min(ch - 1, (py + 0.5 - destY) / scale - 0.5));
            const row = py * W;
            for (let px = x0; px <= x1; px++) {
              const sx = Math.max(0, Math.min(cw - 1, (px + 0.5 - destX) / scale - 0.5));
              const d = sampleCell(this.atlasData, this.atlasWidth, gx + sx, gy + sy, minX, minY, maxX, maxY);
              const signedPx = (d - 0.5) * 2 * this.spread * scale;
              let c = signedPx + 0.5;
              if (c <= 0) continue;
              if (c > 1) c = 1;
              const idx = px + row;
              if (c > cov[idx]) cov[idx] = c;
              if (boldShift) {
                const bx = px + boldShift;
                if (bx < W && c > cov[bx + row]) cov[bx + row] = c;
              }
            }
          }
        }
        pen += g.advance;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new SDFFontError('No se pudo crear el canvas del texto SDF.');
    const img = ctx.createImageData(W, H);
    const data = img.data;
    for (let i = 0; i < cov.length; i++) {
      const c = cov[i];
      if (c <= 0) continue;
      const o = i * 4;
      data[o] = color[0];
      data[o + 1] = color[1];
      data[o + 2] = color[2];
      data[o + 3] = Math.round(c * color[3]);
    }
    ctx.putImageData(img, 0, 0);
    const cssWidth = W / dpr;
    const cssHeight = H / dpr;
    return {
      canvas,
      width: cssWidth,
      height: cssHeight,
      cssWidth,
      cssHeight,
      pixelWidth: W,
      pixelHeight: H,
      size,
      dpr,
      missing,
      font: this.id,
    };
  }

  atlasCanvas(invert = false) {
    if (typeof document === 'undefined' || !this.atlasWidth || !this.atlasHeight) return null;
    const c = document.createElement('canvas');
    c.width = this.atlasWidth;
    c.height = this.atlasHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(this.atlasWidth, this.atlasHeight);
    const data = img.data;
    for (let i = 0; i < this.atlasData.length; i++) {
      const v = invert ? 255 - this.atlasData[i] : this.atlasData[i];
      const o = i * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  toJSON() {
    const glyphs = {};
    for (const [ch, g] of this.glyphs) {
      glyphs[ch] = {
        x: g.x, y: g.y, w: g.w, h: g.h,
        advance: Math.round(Number(g.advance) * 1000) / 1000,
        space: g.space ? 1 : 0,
      };
    }
    return {
      format: 'probon-sdf-font',
      version: 1,
      id: this.id,
      name: this.name,
      source: this.source,
      family: this.family,
      weight: this.weight,
      baseSize: this.baseSize,
      lineHeight: this.lineHeight,
      ascent: this.ascent,
      ox: this.ox,
      spread: this.spread,
      padding: this.padding,
      cellWidth: this.cellWidth,
      cellHeight: this.cellHeight,
      cols: this.cols,
      rows: this.rows,
      atlasWidth: this.atlasWidth,
      atlasHeight: this.atlasHeight,
      glyphs,
      atlas: bytesToBase64(this.atlasData),
      createdAt: this.createdAt,
    };
  }

  static fromJSON(data) {
    if (!data || typeof data !== 'object') throw new SDFFontError('Datos de fuente SDF inválidos: se esperaba un objeto JSON.');
    if (data.format !== 'probon-sdf-font') {
      throw new SDFFontError(`Formato de fuente SDF desconocido: "${String(data.format ?? '')}" (se esperaba "probon-sdf-font").`);
    }
    const atlasWidth = clampInt(data.atlasWidth, 1, 4096, 0);
    const atlasHeight = clampInt(data.atlasHeight, 1, 4096, 0);
    if (!atlasWidth || !atlasHeight) throw new SDFFontError('Métricas SDF inválidas: faltan atlasWidth o atlasHeight.');
    const atlasData = base64ToBytes(data.atlas);
    const expected = atlasWidth * atlasHeight;
    if (atlasData.length !== expected) {
      throw new SDFFontError(`Atlas SDF inválido: hay ${atlasData.length} bytes para un atlas de ${atlasWidth}×${atlasHeight} (${expected} bytes).`);
    }
    const glyphMap = new Map();
    const rawGlyphs = data.glyphs && typeof data.glyphs === 'object' ? data.glyphs : {};
    const keys = Object.keys(rawGlyphs);
    if (!keys.length) throw new SDFFontError('Fuente SDF inválida: el atlas no tiene glifos ni métricas.');
    for (const ch of keys) {
      const g = rawGlyphs[ch];
      if (!g || typeof g !== 'object') throw new SDFFontError(`Métrica SDF inválida para el glifo ${describeGlyph(ch)}.`);
      const x = Number(g.x), y = Number(g.y), w = Number(g.w), h = Number(g.h);
      const advance = Number(g.advance);
      if (![x, y, w, h, advance].every(Number.isFinite)) throw new SDFFontError(`Métrica SDF incompleta para el glifo ${describeGlyph(ch)}.`);
      if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > atlasWidth || y + h > atlasHeight) {
        throw new SDFFontError(`El glifo ${describeGlyph(ch)} cae fuera del atlas SDF ${atlasWidth}×${atlasHeight}.`);
      }
      if (advance < 0) throw new SDFFontError(`El avance del glifo ${describeGlyph(ch)} es negativo.`);
      glyphMap.set(ch, { x, y, w, h, advance, space: !!g.space });
    }
    const baseSize = Number(data.baseSize);
    if (!(baseSize > 0)) throw new SDFFontError('Métrica SDF inválida: baseSize debe ser mayor que 0.');
    return new SDFFont({
      id: data.id,
      name: data.name,
      source: data.source,
      family: data.family,
      weight: data.weight,
      baseSize,
      lineHeight: data.lineHeight,
      ascent: data.ascent,
      ox: data.ox,
      spread: data.spread,
      padding: data.padding,
      cellWidth: data.cellWidth,
      cellHeight: data.cellHeight,
      cols: data.cols,
      rows: data.rows,
      atlasWidth,
      atlasHeight,
      atlasData,
      glyphs: glyphMap,
      createdAt: data.createdAt,
    });
  }

  // Genera la fuente SDF dibujando los glifos con el motor de fuentes del navegador.
  static fromTypeface(options = {}) {
    if (typeof document === 'undefined') throw new SDFFontError('No hay Canvas 2D disponible para generar la fuente SDF desde tipografía.');
    const id = sanitizeId(options.id || 'probon');
    const name = String(options.name || id);
    const family = String(options.family || DEFAULT_SDF_FAMILY).trim() || DEFAULT_SDF_FAMILY;
    const boldWeight = !!options.bold || options.weight === 'bold' || Number(options.weight) >= 600;
    const weight = boldWeight ? '700' : String(options.weight || '400');
    const baseSize = clampInt(options.baseSize ?? 32, 12, 96, 32);
    const padding = clampInt(options.padding ?? 3, 1, 8, 3);
    const spread = clampInt(options.spread ?? Math.max(3, Math.round(baseSize * 0.2)), 2, 16, 6);
    const lineHeight = clampInt(options.lineHeight ?? Math.round(baseSize * 1.25), Math.round(baseSize * 0.6), Math.round(baseSize * 2.5), Math.round(baseSize * 1.25));
    const chars = [...normalizeCharset(options.charset ?? DEFAULT_SDF_CHARSET)];
    if (!chars.length) throw new SDFFontError('La fuente SDF necesita al menos un glifo en el charset.');
    if (chars.length > 384) throw new SDFFontError(`El charset tiene ${chars.length} glifos; el máximo de una fuente SDF es 384.`);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new SDFFontError('No se pudo crear el contexto Canvas 2D para la fuente SDF.');
    const fontSpec = `${weight} ${baseSize}px ${family}`;
    ctx.font = fontSpec;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const metrics = new Map();
    let inkMinX = Infinity;
    let inkMaxX = -Infinity;
    let maxAsc = 0;
    let maxDesc = 0;
    for (const ch of chars) {
      const m = ctx.measureText(ch);
      const advance = Number.isFinite(m.width) && m.width > 0 ? m.width : baseSize * 0.6;
      if (ch === ' ' || ch === '\u00A0') {
        metrics.set(ch, { advance, space: true });
        continue;
      }
      const left = Number.isFinite(m.actualBoundingBoxLeft) ? m.actualBoundingBoxLeft : 0;
      const right = Number.isFinite(m.actualBoundingBoxRight) ? m.actualBoundingBoxRight : Math.max(advance, baseSize * 0.4);
      const asc = Number.isFinite(m.actualBoundingBoxAscent) ? m.actualBoundingBoxAscent : baseSize * 0.8;
      const desc = Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : baseSize * 0.25;
      metrics.set(ch, { advance, left, right, asc, desc, space: false });
      inkMinX = Math.min(inkMinX, left);
      inkMaxX = Math.max(inkMaxX, right);
      maxAsc = Math.max(maxAsc, asc);
      maxDesc = Math.max(maxDesc, desc);
    }
    if (!Number.isFinite(inkMinX) || !Number.isFinite(inkMaxX)) {
      inkMinX = 0;
      inkMaxX = Math.max(1, baseSize * 0.3);
      maxAsc = baseSize * 0.8;
      maxDesc = baseSize * 0.2;
    }
    const ox = Math.ceil(padding - inkMinX);
    const ascent = Math.ceil(padding + maxAsc);
    const cw = Math.ceil(padding * 2 + (inkMaxX - inkMinX)) + 2;
    const ch = Math.ceil(padding * 2 + maxAsc + maxDesc) + 2;
    const layout = layoutAtlas(chars.length, cw, ch, 1024);
    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = layout.width;
    atlasCanvas.height = layout.height;
    const actx = atlasCanvas.getContext('2d', { willReadFrequently: true });
    if (!actx) throw new SDFFontError('No se pudo crear el canvas del atlas SDF.');
    actx.clearRect(0, 0, layout.width, layout.height);
    actx.font = fontSpec;
    actx.textBaseline = 'alphabetic';
    actx.textAlign = 'left';
    actx.fillStyle = '#ffffff';
    const placed = [];
    chars.forEach((ch2, i) => {
      const m = metrics.get(ch2);
      const cx = (i % layout.cols) * cw;
      const cy = Math.floor(i / layout.cols) * ch;
      if (!m.space) actx.fillText(ch2, cx + ox, cy + ascent);
      placed.push({ char: ch2, cx, cy, m });
    });
    const img = actx.getImageData(0, 0, layout.width, layout.height);
    const alpha = new Uint8Array(layout.width * layout.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
    const atlasData = new Uint8Array(layout.width * layout.height);
    const glyphs = new Map();
    const missing = [];
    for (const p of placed) {
      if (p.m.space) {
        glyphs.set(p.char, { x: p.cx, y: p.cy, w: cw, h: ch, advance: p.m.advance, space: true });
        continue;
      }
      const cell = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) cell[x + y * cw] = alpha[(p.cx + x) + (p.cy + y) * layout.width];
      }
      const sdf = computeCellSDF(cell, cw, ch, spread);
      if (!sdf) { missing.push(p.char); continue; }
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) atlasData[(p.cx + x) + (p.cy + y) * layout.width] = sdf[x + y * cw];
      }
      glyphs.set(p.char, { x: p.cx, y: p.cy, w: cw, h: ch, advance: p.m.advance, space: false });
    }
    if (missing.length) {
      throw new SDFFontError(
        `Glifos ausentes en la tipografía "${family}": ${describeGlyphs(missing)} · la fuente no dibuja esos caracteres; quítalos del charset o usa otra tipografía.`,
        { missing },
      );
    }
    return new SDFFont({
      id, name, source: 'typeface', family, weight, baseSize, lineHeight, ascent, ox, spread, padding,
      cellWidth: cw, cellHeight: ch, cols: layout.cols, rows: layout.rows,
      atlasWidth: layout.width, atlasHeight: layout.height, atlasData, glyphs,
    });
  }

  // Genera la fuente SDF desde un PNG de glifos en rejilla (columnas × filas).
  static fromGlyphPNG(image, options = {}) {
    if (typeof document === 'undefined') throw new SDFFontError('No hay Canvas 2D disponible para leer el PNG de glifos.');
    const srcW = Math.floor(Number(image?.naturalWidth || image?.width || 0));
    const srcH = Math.floor(Number(image?.naturalHeight || image?.height || 0));
    if (!(srcW > 0) || !(srcH > 0)) throw new SDFFontError('El PNG de glifos no es una imagen válida o aún no ha cargado.');
    const cols = clampInt(options.columns ?? options.cols, 1, 64, 0);
    const rows = clampInt(options.rows, 1, 64, 0);
    if (!cols || !rows) throw new SDFFontError('Indica columnas y filas del PNG de glifos (por ejemplo 8 columnas × 4 filas).');
    const cellW = options.cellWidth !== undefined ? clampInt(options.cellWidth, 4, 512, 0) : Math.floor(srcW / cols);
    const cellH = options.cellHeight !== undefined ? clampInt(options.cellHeight, 4, 512, 0) : Math.floor(srcH / rows);
    if (!cellW || !cellH) throw new SDFFontError('Las celdas del PNG de glifos son demasiado pequeñas.');
    if (cols * cellW > srcW || rows * cellH > srcH) {
      throw new SDFFontError(`La rejilla ${cols}×${rows} de celdas ${cellW}×${cellH} no cabe en el PNG ${srcW}×${srcH}.`);
    }
    const chars = [...normalizeCharset(options.charset, { keepDuplicates: true })];
    if (!chars.length) throw new SDFFontError('El PNG de glifos necesita un charset (un carácter por celda, en orden).');
    const seen = new Set();
    const dups = [];
    for (const ch of chars) {
      if (seen.has(ch)) dups.push(ch);
      seen.add(ch);
    }
    if (dups.length) throw new SDFFontError(`Glifo duplicado en el charset del PNG: ${describeGlyphs(dups)}.`);
    const total = cols * rows;
    if (chars.length > total) {
      throw new SDFFontError(`El charset tiene ${chars.length} glifos pero el PNG solo tiene ${total} celdas (${cols} columnas × ${rows} filas).`);
    }
    const id = sanitizeId(options.id || 'probon');
    const name = String(options.name || id);
    const padding = clampInt(options.padding ?? 1, 0, 8, 1);
    const spread = clampInt(options.spread ?? Math.max(3, Math.round(Math.min(cellW, cellH) * 0.22)), 2, 16, 4);
    const canvas = document.createElement('canvas');
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new SDFFontError('No se pudo crear el Canvas 2D para leer el PNG de glifos.');
    ctx.drawImage(image, 0, 0, srcW, srcH);
    let pixels;
    try { pixels = ctx.getImageData(0, 0, srcW, srcH).data; } catch (err) {
      throw new SDFFontError(`No se pudo leer el PNG de glifos: ${err && err.message ? err.message : err}`);
    }
    let usesAlpha = false;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 250) { usesAlpha = true; break; }
    }
    const coverageAt = (x, y) => {
      const o = (x + y * srcW) * 4;
      if (usesAlpha) return pixels[o + 3];
      return Math.round(pixels[o] * 0.299 + pixels[o + 1] * 0.587 + pixels[o + 2] * 0.114);
    };
    const cw = cellW + padding * 2;
    const ch = cellH + padding * 2;
    const layout = layoutAtlas(chars.length, cw, ch, 1024);
    const atlasData = new Uint8Array(layout.width * layout.height);
    const glyphs = new Map();
    const missing = [];
    const advanceOpt = options.advance ?? options.advances;
    const advanceFor = (ch2) => {
      let advance = cellW;
      if (typeof advanceOpt === 'number' && Number.isFinite(advanceOpt)) advance = advanceOpt;
      else if (advanceOpt && typeof advanceOpt === 'object' && Number.isFinite(Number(advanceOpt[ch2]))) advance = Number(advanceOpt[ch2]);
      return Math.max(1, advance);
    };
    for (let i = 0; i < chars.length; i++) {
      const ch2 = chars[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cell = new Uint8Array(cw * ch);
      let ink = 0;
      for (let y = 0; y < cellH; y++) {
        for (let x = 0; x < cellW; x++) {
          const c = coverageAt(col * cellW + x, row * cellH + y);
          cell[(x + padding) + (y + padding) * cw] = c;
          if (c >= 128) ink++;
        }
      }
      const ax = (i % layout.cols) * cw;
      const ay = Math.floor(i / layout.cols) * ch;
      if (!ink) {
        if (ch2 === ' ') {
          glyphs.set(ch2, { x: ax, y: ay, w: cw, h: ch, advance: advanceFor(ch2), space: true });
          continue;
        }
        missing.push({ char: ch2, index: i });
        continue;
      }
      const sdf = computeCellSDF(cell, cw, ch, spread);
      if (!sdf) { missing.push({ char: ch2, index: i }); continue; }
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) atlasData[(ax + x) + (ay + y) * layout.width] = sdf[x + y * cw];
      }
      glyphs.set(ch2, { x: ax, y: ay, w: cw, h: ch, advance: advanceFor(ch2), space: false });
    }
    if (missing.length) {
      const desc = missing.map((m) => `${describeGlyph(m.char)} en la celda ${m.index}`).join(', ');
      const list = missing.map((m) => m.char);
      throw new SDFFontError(
        `Glifos ausentes en el PNG de glifos: ${desc} · la celda está vacía; revisa el charset, las columnas/filas y el orden de la rejilla.`,
        { missing: list },
      );
    }
    const baseSize = clampInt(options.baseSize ?? cellH, 4, 512, cellH);
    const lineHeight = clampInt(options.lineHeight ?? ch, Math.round(ch * 0.5), Math.round(ch * 2.5), ch);
    const ascentDefault = padding + cellH;
    const rawAscent = options.ascent ?? options.baseline;
    const ascent = rawAscent !== undefined && rawAscent !== null && Number.isFinite(Number(rawAscent)) ? Number(rawAscent) : ascentDefault;
    return new SDFFont({
      id, name, source: 'png', family: 'png', weight: '400',
      baseSize, lineHeight, ascent, ox: padding, spread, padding,
      cellWidth: cw, cellHeight: ch, cols: layout.cols, rows: layout.rows,
      atlasWidth: layout.width, atlasHeight: layout.height, atlasData, glyphs,
    });
  }
}
