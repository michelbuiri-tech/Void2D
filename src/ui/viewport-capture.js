// Captura del viewport de Probon: guarda un PNG sólo del escenario (el canvas
// del juego) o del mundo con el HUD. El HUD es DOM con estilos CSS, así que se
// clona en un iframe oculto del tamaño del viewport, se copian a cada nodo sus
// estilos calculados (con las media queries ya resueltas a ese tamaño) y se
// rasteriza con SVG foreignObject sobre una copia del canvas del juego.

export const CAPTURE_USAGE = 'capture [nombre] [hud|escenario]';

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

const STAGE_TOKENS = new Set([
  'escenario', 'solo-escenario', 'sin-hud', 'solo', 'stage', 'canvas',
  '--escenario', '--solo-escenario', '--sin-hud', '--stage', '--canvas',
]);
const HUD_TOKENS = new Set([
  'hud', 'mundo', 'completo', 'con-hud', '--hud', '--mundo', '--completo', '--con-hud',
]);

// Propiedades imprescindibles aunque la hoja de estilos no las nombre.
const BASE_STYLE_PROPS = [
  'display', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'float', 'clear',
  'box-sizing', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
  'border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat',
  'border-collapse', 'border-spacing',
  'outline-color', 'outline-style', 'outline-width', 'outline-offset',
  'appearance', '-webkit-appearance',
  'background-color', 'background-image', 'background-position-x', 'background-position-y',
  'background-size', 'background-repeat', 'background-origin', 'background-clip', 'background-blend-mode',
  'box-shadow', 'text-shadow', 'opacity', 'visibility', 'overflow-x', 'overflow-y',
  'clip-path', 'filter', 'backdrop-filter', '-webkit-backdrop-filter', 'mix-blend-mode',
  'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant',
  'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform',
  'text-decoration-line', 'text-decoration-color', 'text-decoration-thickness', 'text-underline-offset',
  'white-space', 'word-break', 'overflow-wrap', 'text-overflow', 'text-indent', 'vertical-align',
  'direction', 'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis',
  'justify-content', 'justify-items', 'justify-self', 'align-items', 'align-content', 'align-self',
  'place-content', 'place-items', 'place-self', 'order', 'gap', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-template-rows', 'grid-template-areas', 'grid-auto-columns',
  'grid-auto-rows', 'grid-auto-flow', 'grid-column-start', 'grid-column-end', 'grid-row-start',
  'grid-row-end', 'grid-area', 'transform', 'transform-origin', 'translate', 'rotate', 'scale',
  'perspective', 'perspective-origin', 'list-style-type', 'list-style-position', 'list-style-image',
  'object-fit', 'object-position', 'image-rendering', 'aspect-ratio',
];

// Propiedades de pintura de los SVG de iconos: se conservan sus atributos
// (fill, stroke, d…) y sólo se aplica el tamaño y el trazo calculados.
const SVG_STYLE_PROPS = [
  'display', 'width', 'height', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-self', 'order',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'position', 'top', 'right', 'bottom', 'left',
  'transform', 'transform-origin', 'opacity', 'visibility', 'color', 'vertical-align', 'overflow-x', 'overflow-y',
  'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset',
];

const INHERITED_PROPS = new Set([
  'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant',
  'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'white-space',
  'word-break', 'overflow-wrap', 'text-indent', 'direction', 'visibility', 'fill', 'stroke',
]);

const SKIP_STYLE_PROPS = new Set([
  'cursor', 'pointer-events', 'touch-action', 'user-select', '-webkit-user-select',
  'transition', 'transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay',
  'animation', 'animation-name', 'animation-duration', 'animation-timing-function', 'animation-delay',
  'animation-iteration-count', 'animation-direction', 'animation-fill-mode', 'animation-play-state',
  'will-change', 'scrollbar-width', 'scrollbar-color', 'overscroll-behavior', 'overscroll-behavior-x',
  'overscroll-behavior-y', '-webkit-tap-highlight-color', 'caret-color', 'resize', 'content',
  'quotes', 'counter-reset', 'counter-increment', 'speak', 'overflow-anchor',
]);

const NONE_SKIP_PROPS = new Set([
  'transform', 'translate', 'rotate', 'scale', 'filter', 'backdrop-filter', '-webkit-backdrop-filter',
  'box-shadow', 'text-shadow', 'clip-path', 'background-image', 'outline-style', 'list-style-image',
  'text-decoration-line',
]);

function normToken(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// Argumentos de la consola: capture [nombre] [hud|escenario]. Acepta la opción
// al principio o al final, con o sin «--», y nombres con espacios entre comillas.
export function parseCaptureCommand(words = []) {
  const list = (Array.isArray(words) ? words : [])
    .slice(1)
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  let mode = 'hud';
  const nameParts = [];
  for (const token of list) {
    const key = normToken(token);
    if (STAGE_TOKENS.has(key)) { mode = 'escenario'; continue; }
    if (HUD_TOKENS.has(key)) { mode = 'hud'; continue; }
    if (key.startsWith('--')) return { ok: false, mode, name: '', error: `Opción desconocida: ${token}. Uso: ${CAPTURE_USAGE}` };
    nameParts.push(token);
  }
  return { ok: true, mode, name: nameParts.join(' ').trim() };
}

// Nombre de archivo PNG limpio (sin rutas ni caracteres prohibidos) y con la
// fecha y hora actuales si no se indica nombre; siempre termina en .png.
export function captureFileName(rawName = '', date = new Date()) {
  const clean = String(rawName ?? '')
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 60);
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const stamp = d.toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const fallback = `void2d-${stamp}`;
  const base = (clean || fallback).replace(/\.png$/i, '') || fallback;
  return `${base}.png`;
}

// Tamaño real en bytes de un data URL PNG (base64 o texto escapado).
export function dataUrlSize(dataUrl) {
  if (typeof dataUrl !== 'string') return 0;
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const head = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  if (/;base64/i.test(head)) {
    const clean = payload.replace(/\s+/g, '');
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  }
  try {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(decodeURIComponent(payload)).length;
  } catch (err) { /* texto no escapado */ }
  return payload.length;
}

export function formatFileSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${Math.round(n)} B`;
}

function isValidImageUrl(url) {
  return typeof url === 'string' && url.startsWith('data:image/') && url.length >= 32;
}

function collectCssInfo(doc) {
  const props = new Set(BASE_STYLE_PROPS);
  const customNames = new Set();
  const sheets = [];
  const pseudoRules = [];
  const visit = (rules) => {
    for (const rule of Array.from(rules || [])) {
      if (!rule) continue;
      if (rule.style && typeof rule.style.length === 'number') {
        for (let i = 0; i < rule.style.length; i++) {
          const name = String(rule.style[i] || '').toLowerCase();
          if (!name) continue;
          if (name.startsWith('--')) customNames.add(name);
          else if (!SKIP_STYLE_PROPS.has(name)) props.add(name);
        }
      }
      if (rule.cssText) {
        const names = rule.cssText.match(/--[a-zA-Z0-9_-]+/g);
        if (names) for (const name of names) customNames.add(name.toLowerCase());
      }
      if (rule.selectorText && /::(before|after)/i.test(rule.selectorText) && rule.cssText) {
        pseudoRules.push(rule.cssText);
      }
      if (rule.cssRules && rule.cssRules.length) visit(rule.cssRules);
    }
  };
  for (const sheet of Array.from(doc.styleSheets || [])) {
    let rules = null;
    try { rules = sheet.cssRules; } catch (err) { rules = null; }
    if (!rules) continue;
    for (const rule of Array.from(rules)) {
      if (rule && rule.cssText) sheets.push(rule.cssText);
    }
    visit(rules);
  }
  for (const el of [doc.documentElement, doc.getElementById('app')]) {
    const styleAttr = el && el.getAttribute ? el.getAttribute('style') || '' : '';
    const found = styleAttr.match(/--[a-zA-Z0-9_-]+/g);
    if (found) for (const name of found) customNames.add(name.toLowerCase());
  }
  return {
    css: sheets.join('\n'),
    pseudoCss: pseudoRules.join('\n'),
    props: Array.from(props),
    customNames: Array.from(customNames),
  };
}

function computedCustomProps(win, app, names) {
  const out = [];
  if (!win || typeof win.getComputedStyle !== 'function' || !app) return out;
  let cs = null;
  try { cs = win.getComputedStyle(app); } catch (err) { cs = null; }
  if (!cs) return out;
  for (const name of names) {
    let value = '';
    try { value = cs.getPropertyValue(name); } catch (err) { value = ''; }
    value = String(value || '').trim();
    if (value) out.push([name, value]);
  }
  return out;
}

// Pasa el bitmap de cada canvas del HUD a imagen de fondo del mismo canvas:
// así se conserva su etiqueta, sus clases y el selector CSS que lo dimensiona.
function copyCanvasBitmaps(app, clone, mainCanvas) {
  const srcList = app.querySelectorAll('canvas');
  const dstList = clone.querySelectorAll('canvas');
  const overlays = '#editorDrawer, #studio, .home-hub, .project-chooser, #loading';
  for (let i = 0; i < srcList.length; i++) {
    const src = srcList[i];
    const dst = dstList[i];
    if (!dst) continue;
    if (src === mainCanvas || src.id === 'game') { dst.remove(); continue; }
    if (src.closest && src.closest(overlays)) continue;
    if (typeof src.getClientRects === 'function' && src.getClientRects().length === 0) continue;
    let url = '';
    try { url = src.toDataURL('image/png'); } catch (err) { url = ''; }
    if (!isValidImageUrl(url)) continue;
    dst.style.backgroundImage = `url("${url}")`;
    dst.style.backgroundSize = '100% 100%';
    dst.style.backgroundRepeat = 'no-repeat';
    dst.style.backgroundPosition = 'center';
    dst.style.backgroundColor = 'transparent';
  }
}

// Copia el estado vivo de campos y listas (no viaja en los atributos del clon).
function syncFormState(app, clone) {
  const src = app.querySelectorAll('input, textarea, select');
  const dst = clone.querySelectorAll('input, textarea, select');
  for (let i = 0; i < src.length && i < dst.length; i++) {
    const a = src[i], b = dst[i];
    if (a.tagName === 'INPUT') {
      if (a.type === 'checkbox' || a.type === 'radio') {
        if (a.checked) b.setAttribute('checked', '');
        else b.removeAttribute('checked');
      } else {
        b.setAttribute('value', a.value ?? '');
      }
    } else if (a.tagName === 'TEXTAREA') {
      b.textContent = a.value ?? '';
    } else if (a.tagName === 'SELECT') {
      const opts = Array.from(b.options || []);
      for (let j = 0; j < opts.length; j++) {
        if (j === a.selectedIndex) opts[j].setAttribute('selected', '');
        else opts[j].removeAttribute('selected');
      }
    }
  }
}

// Convierte la app al estado de captura (viewport del juego con HUD) dentro del
// documento oculto, sin editor, estudio, inicio, selector de proyectos ni carga.
function prepareCaptureClone(app, clone, mainCanvas, cssWidth, cssHeight, customDecls) {
  copyCanvasBitmaps(app, clone, mainCanvas);
  syncFormState(app, clone);
  for (const sel of ['#editorDrawer', '#studio', '.home-hub', '.project-chooser', '#loading', '#game']) {
    for (const el of Array.from(clone.querySelectorAll(sel))) el.remove();
  }
  for (const cls of ['editor-open', 'editor-split', 'studio-open', 'hub-open', 'chooser-open']) {
    clone.classList.remove(cls);
  }
  const style = [
    'position:relative', 'inset:auto', 'top:0', 'left:0',
    `width:${cssWidth}px`, `height:${cssHeight}px`,
    'margin:0', 'padding:0', 'transform:none', 'transform-origin:0 0',
    'overflow:hidden', 'background:transparent',
  ];
  for (const [name, value] of customDecls) style.push(`${name}:${value}`);
  clone.setAttribute('style', `${style.join(';')};`);
  return clone;
}

function buildStyleText(cs, parentCs, allowed, inherited) {
  if (!cs || typeof cs.getPropertyValue !== 'function') return '';
  const out = [];
  for (const prop of allowed) {
    if (SKIP_STYLE_PROPS.has(prop)) continue;
    let value = '';
    try { value = cs.getPropertyValue(prop); } catch (err) { value = ''; }
    if (!value) continue;
    if (parentCs && inherited && INHERITED_PROPS.has(prop)) {
      let parentValue = '';
      try { parentValue = parentCs.getPropertyValue(prop); } catch (err) { parentValue = ''; }
      if (value === parentValue) continue;
    }
    if (value === 'none' && NONE_SKIP_PROPS.has(prop)) continue;
    out.push(`${prop}:${value}`);
  }
  return out.join(';');
}

// Reconstruye el árbol del HUD en un documento XML con los estilos calculados
// en línea; los nodos ocultos (display:none) no se copian.
function buildCaptureNode({ origin, xmlDoc, iwin, allowedList, parentCs, isRoot, rootVars }) {
  if (origin.nodeType === 3) return xmlDoc.createTextNode(origin.nodeValue || '');
  if (origin.nodeType !== 1) return null;
  const ns = origin.namespaceURI || XHTML_NS;
  let cs = null;
  try { cs = iwin.getComputedStyle(origin); } catch (err) { cs = null; }
  if (!isRoot && cs && cs.display === 'none') return null;
  const tag = ns === SVG_NS
    ? (origin.localName || origin.tagName || '')
    : String(origin.localName || origin.tagName || '').toLowerCase();
  if (!tag) return null;
  let node;
  try { node = xmlDoc.createElementNS(ns, tag); }
  catch (err) { node = xmlDoc.createElementNS(XHTML_NS, 'div'); }
  for (const attr of Array.from(origin.attributes || [])) {
    if (attr.name === 'style') continue;
    try {
      if (attr.namespaceURI) node.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
      else node.setAttribute(attr.name, attr.value);
    } catch (err) { /* atributo no válido en XML */ }
  }
  let style = '';
  if (ns === SVG_NS) {
    if (String(tag).toLowerCase() === 'svg') style = buildStyleText(cs, null, SVG_STYLE_PROPS, false);
  } else {
    style = buildStyleText(cs, parentCs, allowedList, true);
    if (isRoot) style = style ? `${style};${rootVars}` : rootVars;
  }
  if (style) node.setAttribute('style', style);
  if (ns === XHTML_NS) {
    const lower = String(tag).toLowerCase();
    if (lower === 'textarea') { node.textContent = origin.value || origin.textContent || ''; return node; }
    if (lower === 'br' || lower === 'input' || lower === 'img' || lower === 'hr' || lower === 'meta' || lower === 'link') return node;
  }
  const children = origin.childNodes || [];
  const nextParent = ns === XHTML_NS ? cs : null;
  for (let i = 0; i < children.length; i++) {
    const child = buildCaptureNode({
      origin: children[i], xmlDoc, iwin, allowedList,
      parentCs: nextParent, isRoot: false, rootVars: '',
    });
    if (child) node.appendChild(child);
  }
  return node;
}

function buildSvgDocument({ doc, iwin, stageRoot, cssWidth, cssHeight, cssInfo, customDecls }) {
  const xmlDoc = doc.implementation.createDocument(SVG_NS, 'svg', null);
  const svg = xmlDoc.documentElement;
  svg.setAttribute('width', String(cssWidth));
  svg.setAttribute('height', String(cssHeight));
  svg.setAttribute('viewBox', `0 0 ${cssWidth} ${cssHeight}`);
  if (cssInfo.pseudoCss) {
    const styleEl = xmlDoc.createElementNS(SVG_NS, 'style');
    styleEl.textContent = cssInfo.pseudoCss;
    svg.appendChild(styleEl);
  }
  const fo = xmlDoc.createElementNS(SVG_NS, 'foreignObject');
  fo.setAttribute('x', '0');
  fo.setAttribute('y', '0');
  fo.setAttribute('width', String(cssWidth));
  fo.setAttribute('height', String(cssHeight));
  svg.appendChild(fo);
  const wrapper = xmlDoc.createElementNS(XHTML_NS, 'div');
  wrapper.setAttribute('style', `position:relative;margin:0;padding:0;width:${cssWidth}px;height:${cssHeight}px;overflow:hidden;background:transparent;`);
  const rootVars = customDecls.map(([name, value]) => `${name}:${value};`).join('');
  const allowedList = cssInfo.props;
  const root = buildCaptureNode({
    origin: stageRoot, xmlDoc, iwin, allowedList,
    parentCs: null, isRoot: true, rootVars,
  });
  if (root) wrapper.appendChild(root);
  fo.appendChild(wrapper);
  return xmlDoc;
}

function serializeSvg(xmlDoc, win) {
  const serializer = (win && win.XMLSerializer) || (typeof XMLSerializer !== 'undefined' ? XMLSerializer : null);
  if (!serializer) throw new Error('Sin serializador XML');
  return new serializer().serializeToString(xmlDoc);
}

function svgXmlToDataUrl(xml) {
  try {
    if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(xml);
      let binary = '';
      const step = 0x4000;
      for (let i = 0; i < bytes.length; i += step) {
        const sub = bytes.subarray(i, i + step);
        let part = '';
        for (let j = 0; j < sub.length; j++) part += String.fromCharCode(sub[j]);
        binary += part;
      }
      return `data:image/svg+xml;charset=utf-8;base64,${btoa(binary)}`;
    }
  } catch (err) { /* usa texto escapado */ }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
}

// Crea el SVG del HUD: clona la app en un iframe oculto del mismo tamaño que
// el viewport para que las media queries y el layout se resuelvan igual que en
// el juego, y devuelve el markup SVG con los estilos ya congelados.
function buildHudSvg({ doc, win, app, canvas, cssWidth, cssHeight }) {
  const cssInfo = collectCssInfo(doc);
  const customDecls = computedCustomProps(win, app, cssInfo.customNames);
  const clone = app.cloneNode(true);
  prepareCaptureClone(app, clone, canvas, cssWidth, cssHeight, customDecls);
  const iframe = doc.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.width = String(cssWidth);
  iframe.height = String(cssHeight);
  iframe.style.cssText = `position:fixed;left:-100000px;top:0;width:${cssWidth}px;height:${cssHeight}px;border:0;opacity:0;pointer-events:none;`;
  const host = doc.body || doc.documentElement;
  host.appendChild(iframe);
  try {
    const idoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
    if (!idoc || !idoc.open) throw new Error('El navegador no permite preparar el HUD');
    const safeCss = String(cssInfo.css || '').replace(/<\/style/gi, '<\\/style');
    const baseCss = 'html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;}';
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${baseCss}${safeCss}</style></head><body>${clone.outerHTML}</body></html>`;
    idoc.open();
    idoc.write(html);
    idoc.close();
    const iwin = iframe.contentWindow;
    const stageRoot = idoc.getElementById('app') || idoc.body?.firstElementChild;
    if (!stageRoot || !iwin) throw new Error('No se pudo montar el HUD para la captura');
    const svgDoc = buildSvgDocument({ doc, iwin, stageRoot, cssWidth, cssHeight, cssInfo, customDecls });
    return serializeSvg(svgDoc, win);
  } finally {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}

function loadImageElement(doc, src) {
  return new Promise((resolve, reject) => {
    let done = false;
    const img = doc.createElement('img');
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error('El navegador tardó demasiado en componer la captura.'));
    }, 12000);
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ok) resolve(img);
      else reject(new Error('El navegador no pudo componer el HUD en la captura.'));
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    try { img.decoding = 'sync'; } catch (err) { /* opcional */ }
    img.src = src;
  });
}

// Captura el viewport y devuelve una promesa con { dataUrl, fallback, width, height }.
// En modo hud, si el navegador no puede componer el SVG, devuelve el PNG del
// escenario con fallback=true en vez de fallar. Debe llamarse desde un listener
// de frame del motor para leer el canvas WebGL antes de que se descarte.
export function captureViewportPng(options = {}) {
  const canvas = options.canvas || null;
  const doc = options.doc || (typeof document !== 'undefined' ? document : null);
  const win = options.win || (typeof window !== 'undefined' ? window : null);
  const mode = options.mode === 'escenario' ? 'escenario' : 'hud';
  if (!canvas || typeof canvas.toDataURL !== 'function') {
    return Promise.reject(new Error('No hay canvas del juego para capturar.'));
  }
  let stageUrl = '';
  try { stageUrl = canvas.toDataURL('image/png'); }
  catch (err) { return Promise.reject(new Error('No se pudo leer el canvas del juego.')); }
  if (!isValidImageUrl(stageUrl)) {
    return Promise.reject(new Error('El canvas aún no tiene imagen; prueba cuando el juego esté visible.'));
  }
  const cssWidth = Math.max(1, Math.round(Number(options.width) || Number(canvas.clientWidth) || Number(canvas.width) || 0));
  const cssHeight = Math.max(1, Math.round(Number(options.height) || Number(canvas.clientHeight) || Number(canvas.height) || 0));
  if (mode === 'escenario' || !doc || !win) {
    return Promise.resolve({ dataUrl: stageUrl, fallback: false, width: cssWidth, height: cssHeight });
  }
  const app = typeof doc.getElementById === 'function' ? doc.getElementById('app') : null;
  if (!app) return Promise.resolve({ dataUrl: stageUrl, fallback: true, width: cssWidth, height: cssHeight });
  const pixelW = Math.max(1, Math.round(Number(canvas.width) || cssWidth));
  const pixelH = Math.max(1, Math.round(Number(canvas.height) || cssHeight));
  let svgXml = '';
  try {
    svgXml = buildHudSvg({ doc, win, app, canvas, cssWidth, cssHeight });
  } catch (err) {
    return Promise.resolve({ dataUrl: stageUrl, fallback: true, width: cssWidth, height: cssHeight });
  }
  let svgUrl = '';
  try { svgUrl = svgXmlToDataUrl(svgXml); }
  catch (err) { return Promise.resolve({ dataUrl: stageUrl, fallback: true, width: cssWidth, height: cssHeight }); }
  // Se cargan el mundo y el HUD como imágenes y se pintan en una copia 2D:
  // el PNG final sale a la resolución nativa del canvas del juego.
  return Promise.all([
    loadImageElement(doc, stageUrl),
    loadImageElement(doc, svgUrl),
  ]).then(([stageImg, hudImg]) => {
    try {
      const baseCanvas = doc.createElement('canvas');
      baseCanvas.width = pixelW;
      baseCanvas.height = pixelH;
      const ctx = baseCanvas.getContext('2d');
      if (!ctx) throw new Error('Sin contexto 2D');
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(stageImg, 0, 0, pixelW, pixelH);
      ctx.drawImage(hudImg, 0, 0, pixelW, pixelH);
      const out = baseCanvas.toDataURL('image/png');
      if (!isValidImageUrl(out)) throw new Error('PNG vacío');
      return { dataUrl: out, fallback: false, width: cssWidth, height: cssHeight };
    } catch (err) {
      return { dataUrl: stageUrl, fallback: true, width: cssWidth, height: cssHeight };
    }
  }, () => ({ dataUrl: stageUrl, fallback: true, width: cssWidth, height: cssHeight }));
}
