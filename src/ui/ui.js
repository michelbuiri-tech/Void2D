// UI declarativa del motor: layouts, temas, anclajes con desplazamiento,
// nodos de imagen con 9-slice, fuentes SDF, accesibilidad y foco.
import {
  SDFFont, SDFFontError, DEFAULT_SDF_CHARSET, DEFAULT_SDF_FAMILY, missingGlyphMessage,
} from './sdf-font.js';
import { localCenter } from './orientation.js';

export const THEMES = {
  void: { forest: '#ffffff', deep: '#404040', panel: '#111111', ink: '#fafafa' },
  bosque: { forest: '#43c08f', deep: '#0f6047', panel: '#081813', ink: '#e9f5ee' },
  ambar: { forest: '#f0b758', deep: '#8b5d22', panel: '#1b1307', ink: '#fff1d6' },
  oceano: { forest: '#67b7ff', deep: '#245e99', panel: '#07121f', ink: '#e7f3ff' },
  contraste: { forest: '#ffffff', deep: '#c9c9c9', panel: '#000000', ink: '#ffffff' },
};

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export class UISystem {
  constructor() {
    this.theme = 'void';
    this.mounted = new Map();
    this.nineCache = new Map();
    this.sdfFonts = new Map();
    this.sdfDefault = '';
    this.sdfRevision = 0;
    this.sdfTexts = new Map();
    this.fontErrors = [];
    this.onFontError = null;
    this._fontAutoTried = false;
    this._lastFontErrorText = '';
    this._lastFontErrorAt = 0;
  }

  // ---------- Fuentes SDF ----------
  getDpr() {
    if (typeof window === 'undefined') return 1;
    const n = Number(window.devicePixelRatio);
    return Number.isFinite(n) ? Math.max(1, Math.min(4, n)) : 1;
  }

  _fontError(err) {
    const message = err && err.message ? err.message : String(err);
    const now = Date.now();
    const duplicate = message === this._lastFontErrorText && now - this._lastFontErrorAt < 1500;
    this._lastFontErrorText = message;
    this._lastFontErrorAt = now;
    if (duplicate) return message;
    this.fontErrors.push({ time: now, message });
    if (this.fontErrors.length > 30) this.fontErrors.shift();
    if (typeof console !== 'undefined') console.warn('Fuente SDF:', message);
    if (this.onFontError) {
      try { this.onFontError(message); } catch (e) { /* ignorar */ }
    }
    return message;
  }

  _ensureAutoFont() {
    if (this.sdfFonts.has('probon') || this._fontAutoTried) return;
    this._fontAutoTried = true;
    try {
      const font = SDFFont.fromTypeface({
        id: 'probon', name: 'Void2D SDF', family: DEFAULT_SDF_FAMILY,
        baseSize: 32, spread: 6, charset: DEFAULT_SDF_CHARSET,
      });
      font.auto = true;
      this.sdfFonts.set('probon', font);
      if (!this.sdfDefault) this.sdfDefault = 'probon';
      this.sdfRevision++;
    } catch (err) {
      this._fontError(err);
    }
  }

  ensureDefaultSdfFont() {
    this._ensureAutoFont();
    return this.getSDFFont();
  }

  registerSDFFont(id, font, options = {}) {
    if (!font || typeof font.renderText !== 'function') return null;
    const key = String(id || font.id || 'probon') || 'probon';
    font.id = key;
    font.name = String(font.name || key);
    font.auto = !!options.auto;
    this.sdfFonts.set(key, font);
    if (!this.sdfDefault || !this.sdfFonts.has(this.sdfDefault)) this.sdfDefault = key;
    this.sdfRevision++;
    this.refreshSdfText();
    return font;
  }

  getSDFFont(id = null) {
    const explicit = id !== null && id !== undefined && id !== true && id !== '' && id !== 'default';
    if (explicit) {
      const key = String(id);
      if (!this.sdfFonts.has(key) && key === 'probon') this._ensureAutoFont();
      return this.sdfFonts.get(key) || null;
    }
    if (!this.sdfDefault || (this.sdfDefault === 'probon' && !this.sdfFonts.has('probon'))) this._ensureAutoFont();
    return this.sdfFonts.get(this.sdfDefault) || null;
  }

  setDefaultSDFFont(id) {
    const key = String(id ?? '');
    if (!this.sdfFonts.has(key)) return false;
    this.sdfDefault = key;
    this.sdfRevision++;
    this.refreshSdfText();
    return true;
  }

  removeSDFFont(id) {
    const key = String(id ?? '');
    if (!this.sdfFonts.has(key)) return false;
    this.sdfFonts.delete(key);
    if (this.sdfDefault === key) this.sdfDefault = this.sdfFonts.keys().next().value || '';
    this.sdfRevision++;
    this.refreshSdfText();
    return true;
  }

  listSDFFonts() {
    return [...this.sdfFonts.entries()].map(([id, f]) => ({
      id, name: f.name || id, source: f.source, glyphs: f.glyphs.size,
      atlasWidth: f.atlasWidth, atlasHeight: f.atlasHeight, baseSize: f.baseSize,
      active: id === this.sdfDefault,
    }));
  }

  getFontsState() {
    const fonts = [];
    for (const [id, font] of this.sdfFonts) {
      if (font.auto) continue;
      try {
        const state = font.toJSON();
        state.id = id;
        state.name = font.name || id;
        fonts.push(state);
      } catch (err) { this._fontError(err); }
    }
    return { version: 1, default: this.sdfDefault, fonts };
  }

  restoreFontsState(state) {
    this.sdfFonts.clear();
    this.sdfDefault = '';
    this._fontAutoTried = false;
    this.sdfRevision++;
    const errors = [];
    if (state && typeof state === 'object') {
      const list = Array.isArray(state.fonts) ? state.fonts : [];
      for (const item of list) {
        try {
          const font = SDFFont.fromJSON(item);
          const id = String(item.id || font.id);
          font.id = id;
          font.auto = false;
          this.sdfFonts.set(id, font);
        } catch (err) {
          errors.push(this._fontError(err));
        }
      }
      const def = String(state.default || '');
      if (def && this.sdfFonts.has(def)) this.sdfDefault = def;
      else if (def === 'probon' && !this.sdfFonts.has('probon')) {
        this.sdfDefault = '';
        this._fontAutoTried = false;
        this._ensureAutoFont();
      } else this.sdfDefault = this.sdfFonts.keys().next().value || '';
    }
    this.sdfRevision++;
    this.refreshSdfText();
    return { ok: errors.length === 0, fonts: this.sdfFonts.size, default: this.sdfDefault, errors };
  }

  resolveUiColor(value, fallback = '#e9f5ee') {
    let s = String(value ?? '').trim();
    if (!s) return fallback;
    const m = s.match(/^var\(\s*(--[\w-]+)\s*(?:,([^)]+))?\)$/);
    if (m) {
      let v = '';
      try { v = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim(); } catch (err) { v = ''; }
      s = v || String(m[2] || '').trim() || fallback;
    }
    return s;
  }

  _resolveSdfFont(fontId) {
    if (fontId) {
      const font = this.sdfFonts.get(fontId);
      if (font) return font;
      this._fontError(new SDFFontError(`Fuente SDF "${fontId}" no registrada · elige una fuente en Editor → UI o usa "font": true.`));
    }
    return this.getSDFFont();
  }

  _sdfKey(text, opts) {
    return [this.sdfRevision, this.getDpr(), opts.fontId || '', text, Number(opts.size) || 0, Number(opts.scale) || 1, Number(opts.maxWidth) || 0, opts.color || '', opts.bold ? 1 : 0, opts.className || ''].join('|');
  }

  // Envuelve el texto en líneas que caben en `maxWidth` px CSS usando las métricas SDF.
  _wrapSdfText(font, text, sizePx, maxWidth) {
    const limit = Math.max(8, (Number(maxWidth) || 0) * font.baseSize / Math.max(1, sizePx));
    const spaceAdv = font.glyphs.get(' ')?.advance ?? font.baseSize * 0.33;
    const advanceOf = (ch) => font.glyphs.get(ch)?.advance ?? font.baseSize * 0.5;
    const wordWidth = (word) => { let w = 0; for (const ch of word) w += advanceOf(ch); return w; };
    const out = [];
    for (const rawLine of String(text ?? '').split('\n')) {
      let cur = '';
      let curW = 0;
      for (const word of rawLine.split(' ')) {
        const w = wordWidth(word);
        const add = cur ? spaceAdv + w : w;
        if (cur && curW + add > limit) {
          out.push(cur);
          cur = word;
          curW = w;
        } else {
          cur = cur ? `${cur} ${word}` : word;
          curW += add;
        }
      }
      out.push(cur);
    }
    return out.join('\n');
  }

  _renderSdf(el, text, opts) {
    const font = this._resolveSdfFont(opts.fontId || '');
    if (!font) return false;
    const dpr = this.getDpr();
    const size = Math.max(4, Math.min(256, Number(opts.size) || 12));
    const scale = Math.max(0.25, Math.min(8, Number(opts.scale) || 1));
    const color = this.resolveUiColor(opts.color || 'var(--ink)');
    const key = this._sdfKey(text, opts);
    if (el.__sdfKey === key && el.firstElementChild && el.firstElementChild.classList.contains('sdf-text')) {
      this.sdfTexts.set(el, { text, options: opts });
      return true;
    }
    let rendered;
    try {
      const source = Number(opts.maxWidth) > 0 ? this._wrapSdfText(font, text, size * scale, opts.maxWidth) : text;
      rendered = font.renderText(source, { size: size * scale, dpr, color, bold: !!opts.bold, fallback: true });
    } catch (err) {
      this._fontError(err);
      return false;
    }
    let missingMsg = '';
    if (rendered.missing && rendered.missing.length) {
      missingMsg = missingGlyphMessage(font, rendered.missing);
      this._fontError(new SDFFontError(missingMsg, { missing: rendered.missing }));
    }
    el.__sdfKey = key;
    el.textContent = '';
    const canvas = rendered.canvas;
    canvas.className = `sdf-text${opts.className ? ' ' + opts.className : ''}`;
    canvas.style.display = 'block';
    canvas.style.width = `${Math.round(rendered.cssWidth * 100) / 100}px`;
    canvas.style.height = `${Math.round(rendered.cssHeight * 100) / 100}px`;
    canvas.style.imageRendering = 'auto';
    canvas.style.pointerEvents = 'none';
    canvas.style.maxWidth = 'none';
    canvas.style.flex = '0 0 auto';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = text;
    el.classList.add('sdf-host');
    el.append(canvas, sr);
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', text);
    if (missingMsg) {
      el.dataset.sdfMissing = rendered.missing.join('');
      el.title = missingMsg;
    } else if (el.dataset.sdfMissing) {
      delete el.dataset.sdfMissing;
    }
    this.sdfTexts.set(el, { text, options: opts });
    return true;
  }

  // Sustituye el texto de un elemento por un canvas SDF nítido (con texto
  // accesible oculto). Si no hay fuente SDF, deja el texto normal.
  setSdfText(el, text, options = {}) {
    if (!el) return false;
    const value = String(text ?? '');
    const rec = {
      text: value,
      options: {
        size: options.size,
        scale: options.scale,
        maxWidth: options.maxWidth,
        color: options.color || '',
        bold: !!options.bold,
        fontId: options.font === undefined || options.font === null || options.font === true || options.font === '' || options.font === 'default' ? '' : String(options.font),
        className: options.className || '',
      },
    };
    const ok = this._renderSdf(el, rec.text, rec.options);
    if (!ok) {
      delete el.__sdfKey;
      el.classList.remove('sdf-host');
      el.textContent = value;
      this.sdfTexts.delete(el);
    }
    return ok;
  }

  refreshSdfText() {
    let count = 0;
    for (const [el, rec] of [...this.sdfTexts]) {
      if (!el || !el.isConnected) { this.sdfTexts.delete(el); continue; }
      if (this._renderSdf(el, rec.text, rec.options)) count++;
    }
    return count;
  }

  applyTheme(name) {
    if (!THEMES[name]) return false;
    this.theme = name;
    const t = THEMES[name];
    const root = document.documentElement;
    root.style.setProperty('--forest', t.forest);
    root.style.setProperty('--forest-deep', t.deep);
    root.style.setProperty('--ink', t.ink);
    root.style.setProperty('--text', t.ink);
    root.style.setProperty('--surface', t.panel);
    root.dataset.theme = name;
    return true;
  }

  getThemes() {
    return Object.keys(THEMES);
  }

  // Acepta {top,right,bottom,left}, [top,right,bottom,left] o un número.
  normalizeNineSlice(ns, fallback = 16) {
    let top = fallback, right = fallback, bottom = fallback, left = fallback;
    if (typeof ns === 'number') {
      top = right = bottom = left = ns;
    } else if (Array.isArray(ns)) {
      top = num(ns[0], fallback); right = num(ns[1], top); bottom = num(ns[2], top); left = num(ns[3], right);
    } else if (ns && typeof ns === 'object') {
      top = num(ns.top, fallback);
      right = num(ns.right, top);
      bottom = num(ns.bottom, top);
      left = num(ns.left, right);
    }
    const c = (v) => Math.max(0, Math.min(32, Math.round(v)));
    return { top: c(top), right: c(right), bottom: c(bottom), left: c(left) };
  }

  // Textura procedural 9-slice en data URL, por tema. El centro se estira y
  // las esquinas/bordes conservan la decoración.
  nineSliceDataURL(themeName = this.theme) {
    const theme = THEMES[themeName] || THEMES.bosque;
    const key = `n9:${themeName}`;
    if (this.nineCache.has(key)) return this.nineCache.get(key);
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 96, 96);
    const grad = ctx.createLinearGradient(0, 0, 0, 96);
    grad.addColorStop(0, theme.panel);
    grad.addColorStop(1, themeName === 'void' ? '#040404' : '#030b08');
    ctx.fillStyle = grad;
    rounded(ctx, 5, 5, 86, 86, 14);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.forest;
    rounded(ctx, 5.5, 5.5, 85, 85, 14);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    rounded(ctx, 10.5, 10.5, 75, 75, 10);
    ctx.stroke();
    const accent = theme.forest;
    for (const [x, y, sx, sy] of [[14, 14, 1, 1], [82, 14, -1, 1], [14, 82, 1, -1], [82, 82, -1, -1]]) {
      ctx.fillStyle = accent;
      ctx.fillRect(sx > 0 ? x : x - 7, sy > 0 ? y : y - 7, 7, 2);
      ctx.fillRect(sx > 0 ? x : x - 2, sy > 0 ? y : y - 7, 2, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(sx > 0 ? x + 2 : x - 4, sy > 0 ? y + 2 : y - 4, 2, 2);
    }
    const glow = ctx.createRadialGradient(48, 48, 2, 48, 48, 46);
    glow.addColorStop(0, 'rgba(255,255,255,0.045)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    rounded(ctx, 8, 8, 80, 80, 11);
    ctx.fill();
    const url = c.toDataURL('image/png');
    this.nineCache.set(key, url);
    return url;
  }

  applyNineSliceToElement(el, node, options = {}) {
    if (!el || !node) return false;
    const slice = node.nineSlice || node.slice;
    if (!slice) return false;
    const m = this.normalizeNineSlice(slice, options.fallback ?? 16);
    const src = node.src || this.nineSliceDataURL(options.theme || this.theme);
    el.dataset.uiImage = '';
    el.dataset.uiPanel = '1';
    el.style.borderStyle = 'solid';
    el.style.borderColor = 'transparent';
    el.style.borderWidth = `${m.top}px ${m.right}px ${m.bottom}px ${m.left}px`;
    el.style.borderImageSource = `url("${src}")`;
    el.style.borderImageSlice = `${m.top} ${m.right} ${m.bottom} ${m.left} fill`;
    el.style.borderImageWidth = `${m.top}px ${m.right}px ${m.bottom}px ${m.left}px`;
    el.style.borderImageRepeat = 'stretch';
    el.style.borderImageOutset = '0';
    el.style.boxSizing = 'border-box';
    el.style.backgroundColor = 'transparent';
    el.style.backgroundImage = 'none';
    el.style.borderRadius = '0px';
    return true;
  }

  findNineSliceNode(layout) {
    let tree = layout;
    if (typeof layout === 'string') {
      try { tree = JSON.parse(layout); } catch (err) { return null; }
    }
    const visit = (node) => {
      if (!node || typeof node !== 'object') return null;
      if (node.nineSlice || node.slice) return node;
      for (const child of node.children || []) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    return visit(tree);
  }

  // ---------- Árbol de nodos del editor de UI ----------
  isContainerNode(node) {
    const type = node && (node.type || 'panel');
    return type === 'row' || type === 'column' || type === 'panel' || type === 'image';
  }

  // Nodo del layout a partir de la ruta que llevan los elementos montados
  // (0 es la raíz; 0.3.1 es el hijo 1 del hijo 3).
  nodeAtPath(layout, path) {
    const parts = Array.isArray(path) ? path : String(path ?? '').split('.').map((v) => parseInt(v, 10));
    if (!parts.length || parts[0] !== 0) return null;
    let node = layout;
    for (let i = 1; i < parts.length; i++) {
      const idx = parts[i];
      if (!node || !Array.isArray(node.children) || !Number.isInteger(idx) || idx < 0 || idx >= node.children.length) return null;
      node = node.children[idx];
    }
    return node && typeof node === 'object' ? node : null;
  }

  findNineSlicePath(layout) {
    const visit = (node, path) => {
      if (!node || typeof node !== 'object') return '';
      if (node.nineSlice || node.slice) return path;
      const children = Array.isArray(node.children) ? node.children : [];
      for (let i = 0; i < children.length; i++) {
        const found = visit(children[i], `${path}.${i}`);
        if (found) return found;
      }
      return '';
    };
    return visit(layout, '0');
  }

  isImageFile(file) {
    if (!file) return false;
    const type = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    return type === 'image/png' || type === 'image/svg+xml' || /\.(png|svg)$/.test(name);
  }

  // Nodo image 9-slice para una imagen PNG o SVG soltada en la vista previa.
  imageNodeFromDrop(info = {}) {
    const width = Math.max(16, Math.min(640, Math.round(Number(info.width) || 160)));
    const height = Math.max(16, Math.min(640, Math.round(Number(info.height) || 120)));
    const margin = Math.max(0, Math.min(16, Math.floor(Math.min(width, height) / 4)));
    return {
      type: 'image',
      name: String(info.name || 'Imagen').slice(0, 48),
      src: String(info.dataUrl || info.src || ''),
      anchor: 'top-left',
      offsetX: Math.round(Number(info.offsetX) || 0),
      offsetY: Math.round(Number(info.offsetY) || 0),
      nineSlice: { top: margin, right: margin, bottom: margin, left: margin },
      props: { width, height },
    };
  }

  // Añade un nodo al layout: como hijo si la raíz es un contenedor o
  // envolviendo la raíz en un panel cuando es un nodo hoja.
  appendImageNode(layout, node) {
    if (!layout || typeof layout !== 'object') {
      return { layout: { type: 'panel', children: [node] }, path: '0.0' };
    }
    if (this.isContainerNode(layout)) {
      if (!Array.isArray(layout.children)) layout.children = [];
      layout.children.push(node);
      return { layout, path: `0.${layout.children.length - 1}` };
    }
    return { layout: { type: 'panel', children: [layout, node] }, path: '0.1' };
  }

  // Aplica el panel 9-slice del layout al HUD del diario y/o del crafteo.
  applyHudLayout(layout, targets = ['questPanel']) {
    const node = this.findNineSliceNode(layout);
    if (!node) return 0;
    const ids = Array.isArray(targets) ? targets : [targets];
    let applied = 0;
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (this.applyNineSliceToElement(el, node)) applied++;
    }
    return applied;
  }

  applyAnchor(el, node) {
    if (!node || !node.anchor) return;
    el.style.position = 'absolute';
    el.style.top = '';
    el.style.right = '';
    el.style.bottom = '';
    el.style.left = '';
    const a = String(node.anchor);
    if (a === 'center') {
      el.style.left = '50%';
      el.style.top = '50%';
    } else {
      if (a.includes('top')) el.style.top = '10px';
      if (a.includes('bottom')) el.style.bottom = '10px';
      if (a.includes('left')) el.style.left = '10px';
      if (a.includes('right')) el.style.right = '10px';
    }
    el.dataset.anchor = a;
    this.positionElement(el, node);
  }

  positionElement(el, node) {
    if (!el || !node || !node.anchor) return;
    const x = num(node.offsetX, 0);
    const y = num(node.offsetY, 0);
    if (String(node.anchor) === 'center') {
      el.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
    } else {
      el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  // tree: { type, text, children, anchor, offsetX, offsetY, props, nineSlice, src }
  // Cada elemento montado lleva data-ui-path para poder arrastrar cualquier
  // nodo desde la vista previa del editor (0 es la raíz y 0.3.1 sus hijos).
  _el(node, actions, path = '0') {
    const type = node.type || 'panel';
    if (type === 'row' || type === 'column' || type === 'panel' || type === 'image') {
      const el = document.createElement(type === 'panel' ? 'section' : 'div');
      el.dataset.uiPath = path;
      el.className = type === 'row' ? 'ui-row' : type === 'column' ? 'ui-col' : type === 'image' ? 'ui-image' : 'ui-panel';
      if (type === 'row') { el.style.display = 'flex'; el.style.gap = '8px'; el.style.alignItems = 'center'; }
      if (type === 'column') { el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '8px'; }
      if (type === 'panel') {
        el.style.padding = '10px'; el.style.border = '1px solid var(--border)';
        el.style.borderRadius = '10px'; el.style.background = 'rgba(0,0,0,0.16)';
        el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '8px';
      }
      if (type === 'image') {
        if (node.nineSlice || node.slice) {
          this.applyNineSliceToElement(el, node);
          el.style.padding = '9px';
          el.style.display = 'flex';
          el.style.flexDirection = 'column';
          el.style.gap = '8px';
          el.style.color = 'var(--ink)';
          el.style.overflow = 'visible';
        } else if (node.src) {
          el.style.backgroundImage = `url("${node.src}")`;
          el.style.backgroundSize = 'contain';
          el.style.backgroundRepeat = 'no-repeat';
          el.style.backgroundPosition = 'center';
          el.style.minHeight = '24px';
        }
        el.dataset.uiImage = '';
      }
      // Los hijos con anclaje se posicionan respecto al contenedor.
      el.style.position = 'relative';
      const p = node.props || {};
      if (p.width !== undefined) el.style.width = typeof p.width === 'number' ? `${p.width}px` : p.width;
      if (p.height !== undefined) el.style.height = typeof p.height === 'number' ? `${p.height}px` : p.height;
      if (p.minWidth !== undefined) el.style.minWidth = typeof p.minWidth === 'number' ? `${p.minWidth}px` : p.minWidth;
      if (p.minHeight !== undefined) el.style.minHeight = typeof p.minHeight === 'number' ? `${p.minHeight}px` : p.minHeight;
      if (p.gap) el.style.gap = typeof p.gap === 'number' ? `${p.gap}px` : p.gap;
      if (p.justify) el.style.justifyContent = p.justify;
      if (p.align) el.style.alignItems = p.align;
      if (p.className) el.classList.add(...String(p.className).split(/\s+/));
      this.applyAnchor(el, node);
      const children = Array.isArray(node.children) ? node.children : [];
      for (let i = 0; i < children.length; i++) el.appendChild(this._el(children[i], actions, `${path}.${i}`));
      return el;
    }
    if (type === 'label') {
      const el = document.createElement('span');
      el.dataset.uiPath = path;
      const text = node.text ?? '';
      const useSdf = node.font !== undefined && node.font !== false && node.font !== null && node.font !== '';
      if (useSdf) {
        this.setSdfText(el, text, {
          font: node.font === true || node.font === 'default' ? undefined : String(node.font),
          size: node.size || 11,
          scale: node.scale ?? 1,
          maxWidth: node.maxWidth,
          color: node.color || (node.dim ? 'var(--muted)' : 'var(--ink)'),
          bold: !!node.bold,
          className: 'sdf-label',
        });
      } else {
        el.textContent = text;
      }
      el.style.fontSize = `${node.size || 11}px`;
      el.style.color = node.color || (node.dim ? 'var(--muted)' : 'var(--ink)');
      if (node.bold) el.style.fontWeight = '700';
      if (node.lineHeight) el.style.lineHeight = String(node.lineHeight);
      this.applyAnchor(el, node);
      return el;
    }
    if (type === 'button') {
      const el = document.createElement('button');
      el.dataset.uiPath = path;
      el.type = 'button';
      el.className = `btn ${node.accent ? 'accent' : 'ghost'}`;
      const text = node.text ?? 'Botón';
      const useSdf = node.font !== undefined && node.font !== false && node.font !== null && node.font !== '';
      if (useSdf) {
        this.setSdfText(el, text, {
          font: node.font === true || node.font === 'default' ? undefined : String(node.font),
          size: node.size || 11,
          scale: node.scale ?? 1,
          color: node.color || (node.accent ? '#000000' : 'var(--ink)'),
          bold: !!node.bold,
          className: 'sdf-btn',
        });
      } else {
        el.textContent = text;
      }
      el.dataset.focusable = '';
      if (node.action) {
        const fn = actions[node.action];
        if (fn) el.addEventListener('click', () => fn(node));
        else el.disabled = true;
      }
      if (node.disabled) el.disabled = true;
      this.applyAnchor(el, node);
      return el;
    }
    if (type === 'progress') {
      const el = document.createElement('div');
      el.style.height = '7px'; el.style.borderRadius = '5px'; el.style.background = 'rgba(255,255,255,0.09)'; el.style.overflow = 'hidden';
      const fill = document.createElement('i');
      const v = Math.max(0, Math.min(1, Number(node.value) || 0));
      fill.style.display = 'block'; fill.style.height = '100%'; fill.style.width = `${v * 100}%`;
      fill.style.background = 'linear-gradient(90deg, var(--forest), var(--amber))';
      el.appendChild(fill);
      if (node.label) {
        const wrap = document.createElement('div');
        wrap.style.display = 'flex'; wrap.style.justifyContent = 'space-between';
        const a = document.createElement('span'); a.textContent = node.label; a.style.fontSize = '10px'; a.style.color = 'var(--muted)';
        const b = document.createElement('b'); b.textContent = `${Math.round(v * 100)}%`; b.style.fontSize = '10px';
        wrap.append(a, b);
        const out = document.createElement('div');
        out.dataset.uiPath = path;
        out.append(wrap, el);
        this.applyAnchor(out, node);
        return out;
      }
      el.dataset.uiPath = path;
      this.applyAnchor(el, node);
      return el;
    }
    if (type === 'divider') {
      const el = document.createElement('div');
      el.dataset.uiPath = path;
      el.style.height = '1px'; el.style.background = 'var(--border)'; el.style.margin = '4px 0';
      this.applyAnchor(el, node);
      return el;
    }
    if (type === 'spacer') {
      const el = document.createElement('div');
      el.dataset.uiPath = path;
      el.style.flex = '1'; el.style.minHeight = `${node.height || 8}px`;
      this.applyAnchor(el, node);
      return el;
    }
    const span = document.createElement('span');
    span.dataset.uiPath = path;
    span.textContent = node.text ?? '';
    this.applyAnchor(span, node);
    return span;
  }

  mount(container, tree, actions = {}) {
    if (!container) return null;
    container.innerHTML = '';
    container.style.position = 'relative';
    const el = this._el(tree, actions, '0');
    container.appendChild(el);
    this.mounted.set(container, tree);
    return el;
  }
}

export class FocusNavigator {
  constructor() {
    this.lastScope = null;
  }

  _focusable(scope) {
    const root = scope || document;
    return [...root.querySelectorAll('[data-focusable]')].filter((el) => {
      if (el.disabled) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== 'hidden' && style.display !== 'none';
    });
  }

  _scope(el) {
    return el ? el.closest('[role="dialog"], #editorDrawer, #topbar, #hotbar, #craftPanel, #dialoguePanel, #settingsPanel, #multiplayerPanel') || document.body : document.body;
  }

  move(fromEl, dir) {
    const scope = this._scope(fromEl || document.activeElement);
    const list = this._focusable(scope);
    if (!list.length) return false;
    let idx = list.indexOf(fromEl || document.activeElement);
    if (idx < 0) idx = 0;
    if (dir === 'next' || dir === 'prev') {
      const step = dir === 'next' ? 1 : -1;
      const next = list[(idx + step + list.length) % list.length];
      next.focus();
      return true;
    }
    let best = null, bestScore = Infinity;
    const cur = fromEl ? localCenter(fromEl) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const cx = cur.x, cy = cur.y;
    for (const el of list) {
      if (el === fromEl) continue;
      const ec = localCenter(el);
      const ex = ec.x, ey = ec.y;
      const dx = ex - cx, dy = ey - cy;
      let ok = false, primary = 0, secondary = 0;
      if (dir === 'right' && dx > 2) { ok = true; primary = dx; secondary = Math.abs(dy); }
      if (dir === 'left' && dx < -2) { ok = true; primary = -dx; secondary = Math.abs(dy); }
      if (dir === 'down' && dy > 2) { ok = true; primary = dy; secondary = Math.abs(dx); }
      if (dir === 'up' && dy < -2) { ok = true; primary = -dy; secondary = Math.abs(dx); }
      if (!ok) continue;
      const score = primary + secondary * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) { best.focus(); return true; }
    return false;
  }

  next(scope) { return this.move(scope ? scope.querySelector('[data-focusable],button') : document.activeElement, 'next'); }
}
