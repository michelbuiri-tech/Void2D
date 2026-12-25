// Shader Graph 2D de Probon Studio: editor de materiales canvas_item por
// nodos (Canvas, Color, UV, Time, Ruido, Textura, Mezcla, Onda y Deformación
// de vértices) con compilador GLSL para WebGL2, vista previa sobre un sprite
// y guardado dentro del proyecto .probon.
import { hashUnit } from '../core/rng.js';
import { icon } from '../ui/icons.js';
import { localPointer, localDelta, localOffset } from '../ui/orientation.js';

const NODE_W = 172;
const INNER_W = 1100;
const INNER_H = 760;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 1.9;
const NODE_HEADER_H = 26;
const NODE_BODY_PAD = 10;
const NODE_ROW_H = 20;

const SOCKET_COLORS = { float: '#9ee8c3', vec2: '#67b7ff', vec4: '#f2b758' };
const SOCKET_NAMES = { float: 'float', vec2: 'vec2', vec4: 'vec4' };

export const SHADER_NODE_DEFS = {
  canvas: {
    title: 'Canvas', sub: 'salida canvas_item', color: '#f2b758',
    inputs: [
      { key: 'color', label: 'Color', type: 'vec4', default: 'spriteCol' },
      { key: 'deform', label: 'Vértices', type: 'vec2', default: 'vec2(0.0)' },
    ],
    outputs: [],
  },
  uv: {
    title: 'UV', sub: 'coordenada 0..1 del sprite', color: '#67b7ff',
    inputs: [],
    outputs: [{ key: 'uv', label: 'UV', type: 'vec2' }],
  },
  time: {
    title: 'Time', sub: 'tiempo animado en segundos', color: '#b8e5cf',
    inputs: [],
    outputs: [{ key: 't', label: 'Tiempo', type: 'float' }],
    params: [
      { key: 'speed', label: 'Velocidad', kind: 'range', min: 0, max: 4, step: 0.05, default: 1 },
    ],
  },
  color: {
    title: 'Color', sub: 'tinte RGBA constante', color: '#ff8c8c',
    inputs: [],
    outputs: [{ key: 'rgba', label: 'RGBA', type: 'vec4' }],
    params: [
      { key: 'color', label: 'Color', kind: 'color', default: '#4fa8e8' },
      { key: 'alpha', label: 'Alfa', kind: 'range', min: 0, max: 1, step: 0.01, default: 1 },
    ],
  },
  noise: {
    title: 'Ruido', sub: 'fBm procedural repetible', color: '#d69bff',
    inputs: [
      { key: 'uv', label: 'UV', type: 'vec2', default: 'uv' },
      { key: 'time', label: 'Time', type: 'float', default: 't' },
    ],
    outputs: [{ key: 'value', label: 'Valor', type: 'float' }],
    params: [
      { key: 'scale', label: 'Escala', kind: 'range', min: 1, max: 24, step: 0.5, default: 5 },
      { key: 'speed', label: 'Velocidad', kind: 'range', min: 0, max: 4, step: 0.05, default: 0.35 },
    ],
  },
  texture: {
    title: 'Textura', sub: 'muestrea el sprite base', color: '#9ccc65',
    inputs: [{ key: 'uv', label: 'UV', type: 'vec2', default: 'uv' }],
    outputs: [{ key: 'rgba', label: 'Sprite', type: 'vec4' }],
  },
  mix: {
    title: 'Mezcla', sub: 'A/B · alfa de A', color: '#f2b758',
    inputs: [
      { key: 'a', label: 'A', type: 'vec4', default: 'spriteCol' },
      { key: 'b', label: 'B', type: 'vec4', default: 'vec4(1.0, 1.0, 1.0, 1.0)' },
      { key: 'factor', label: 'Factor', type: 'float', default: '0.5' },
    ],
    outputs: [{ key: 'rgba', label: 'RGBA', type: 'vec4' }],
    params: [
      { key: 'dissolve', label: 'Disolver', kind: 'toggle', default: 0 },
      { key: 'threshold', label: 'Umbral', kind: 'range', min: 0, max: 1, step: 0.01, default: 0.5 },
      { key: 'soft', label: 'Borde', kind: 'range', min: 0, max: 0.25, step: 0.005, default: 0.03 },
    ],
  },
  wave: {
    title: 'Onda', sub: 'ondulación de UV', color: '#67b7ff',
    inputs: [
      { key: 'uv', label: 'UV', type: 'vec2', default: 'uv' },
      { key: 'time', label: 'Time', type: 'float', default: 't' },
    ],
    outputs: [{ key: 'uv', label: 'UV', type: 'vec2' }],
    params: [
      { key: 'amplitude', label: 'Amplitud', kind: 'range', min: 0, max: 0.15, step: 0.002, default: 0.014 },
      { key: 'frequency', label: 'Frecuencia', kind: 'range', min: 1, max: 40, step: 0.5, default: 14 },
      { key: 'speed', label: 'Velocidad', kind: 'range', min: 0, max: 8, step: 0.1, default: 2.4 },
    ],
  },
  deform: {
    title: 'Deformación de vértices', sub: 'offset de VERTEX', color: '#ffd27d',
    inputs: [
      { key: 'uv', label: 'UV', type: 'vec2', default: 'uv' },
      { key: 'time', label: 'Time', type: 'float', default: 't' },
    ],
    outputs: [{ key: 'offset', label: 'Offset', type: 'vec2' }],
    params: [
      { key: 'amplitude', label: 'Amplitud', kind: 'range', min: 0, max: 0.12, step: 0.001, default: 0.012 },
      { key: 'frequency', label: 'Frecuencia', kind: 'range', min: 1, max: 30, step: 0.5, default: 8 },
      { key: 'speed', label: 'Velocidad', kind: 'range', min: 0, max: 8, step: 0.1, default: 1.4 },
    ],
  },
};

const NODE_GROUPS = [
  ['Entradas', ['uv', 'time', 'color']],
  ['Texturas y ruido', ['texture', 'noise']],
  ['Operaciones 2D', ['wave', 'mix', 'deform']],
  ['Salida canvas_item', ['canvas']],
];

export const SHADER_TEMPLATES = [
  { id: 'agua', title: 'Agua', sub: 'UV + Time + Ruido' },
  { id: 'disolver', title: 'Disolver', sub: 'ruido + umbral' },
];

const TEMPLATES = {
  agua: {
    name: 'Agua animada',
    nodes: [
      { id: 'uv', type: 'uv', title: 'UV', x: 18, y: 84, params: {} },
      { id: 'time', type: 'time', title: 'Time', x: 18, y: 228, params: { speed: 1 } },
      { id: 'wave', type: 'wave', title: 'Onda', x: 206, y: 44, params: { amplitude: 0.014, frequency: 14, speed: 2.4 } },
      { id: 'noise', type: 'noise', title: 'Ruido', x: 206, y: 230, params: { scale: 5, speed: 0.35 } },
      { id: 'deform', type: 'deform', title: 'Deformación de vértices', x: 206, y: 420, params: { amplitude: 0.012, frequency: 8, speed: 1.4 } },
      { id: 'texture', type: 'texture', title: 'Textura', x: 394, y: 44, params: {} },
      { id: 'color', type: 'color', title: 'Color', x: 394, y: 238, params: { color: '#3d8fe0', alpha: 1 } },
      { id: 'mix', type: 'mix', title: 'Mezcla', x: 582, y: 118, params: { dissolve: 0, threshold: 0.5, soft: 0.03 } },
      { id: 'canvas', type: 'canvas', title: 'Canvas', x: 770, y: 126, params: {} },
    ],
    edges: [
      { from: 'uv', fromSocket: 'uv', to: 'wave', toSocket: 'uv' },
      { from: 'time', fromSocket: 't', to: 'wave', toSocket: 'time' },
      { from: 'wave', fromSocket: 'uv', to: 'texture', toSocket: 'uv' },
      { from: 'uv', fromSocket: 'uv', to: 'noise', toSocket: 'uv' },
      { from: 'time', fromSocket: 't', to: 'noise', toSocket: 'time' },
      { from: 'texture', fromSocket: 'rgba', to: 'mix', toSocket: 'a' },
      { from: 'color', fromSocket: 'rgba', to: 'mix', toSocket: 'b' },
      { from: 'noise', fromSocket: 'value', to: 'mix', toSocket: 'factor' },
      { from: 'uv', fromSocket: 'uv', to: 'deform', toSocket: 'uv' },
      { from: 'time', fromSocket: 't', to: 'deform', toSocket: 'time' },
      { from: 'deform', fromSocket: 'offset', to: 'canvas', toSocket: 'deform' },
      { from: 'mix', fromSocket: 'rgba', to: 'canvas', toSocket: 'color' },
    ],
  },
  disolver: {
    name: 'Disolver ruidoso',
    nodes: [
      { id: 'uv', type: 'uv', title: 'UV', x: 18, y: 84, params: {} },
      { id: 'time', type: 'time', title: 'Time', x: 18, y: 240, params: { speed: 1 } },
      { id: 'noise', type: 'noise', title: 'Ruido', x: 214, y: 140, params: { scale: 7, speed: 0.25 } },
      { id: 'texture', type: 'texture', title: 'Textura', x: 408, y: 44, params: {} },
      { id: 'color', type: 'color', title: 'Color', x: 408, y: 230, params: { color: '#0a2620', alpha: 0 } },
      { id: 'mix', type: 'mix', title: 'Mezcla', x: 606, y: 118, params: { dissolve: 1, threshold: 0.5, soft: 0.035 } },
      { id: 'canvas', type: 'canvas', title: 'Canvas', x: 794, y: 126, params: {} },
    ],
    edges: [
      { from: 'uv', fromSocket: 'uv', to: 'noise', toSocket: 'uv' },
      { from: 'time', fromSocket: 't', to: 'noise', toSocket: 'time' },
      { from: 'noise', fromSocket: 'value', to: 'mix', toSocket: 'factor' },
      { from: 'texture', fromSocket: 'rgba', to: 'mix', toSocket: 'a' },
      { from: 'color', fromSocket: 'rgba', to: 'mix', toSocket: 'b' },
      { from: 'mix', fromSocket: 'rgba', to: 'canvas', toSocket: 'color' },
    ],
  },
};

const TYPE_LABELS = { float: 'float', vec2: 'vec2', vec4: 'vec4' };

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function sanitizeId(value) {
  const s = String(value || '').replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[a-zA-Z_]/.test(s) ? s : `n_${s}`;
}

function normalizeHex(value, fallback = '#4fa8e8') {
  let s = String(value || '').trim();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  return fallback;
}

function hexToRgb(value) {
  const hex = normalizeHex(value, '#000000');
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ];
}

function defaultParams(def) {
  const out = {};
  for (const p of def?.params || []) out[p.key] = p.default;
  return out;
}

function nodeRows(def) {
  return Math.max((def?.inputs || []).length, (def?.outputs || []).length, 1);
}

function nodeHeight(def) {
  return NODE_HEADER_H + NODE_BODY_PAD + nodeRows(def) * NODE_ROW_H;
}

function socketTypeLabel(type) {
  return SOCKET_NAMES[type] || TYPE_LABELS[type] || 'float';
}

function formatNumber(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  if (Math.abs(n) >= 1) return n.toFixed(2);
  return n.toFixed(3);
}

function normalizeGraph(raw, fallbackTemplate) {
  const src = raw && typeof raw === 'object' && Array.isArray(raw.nodes) ? raw : null;
  if (!src || !src.nodes.length) {
    if (!fallbackTemplate) return normalizeGraph(TEMPLATES.agua, null);
    return { name: 'Agua animada', nodes: [], edges: [] };
  }
  const nodes = [];
  const usedIds = new Set();
  for (const item of src.nodes) {
    if (!item || typeof item !== 'object') continue;
    const type = String(item.type || '');
    const def = SHADER_NODE_DEFS[type];
    if (!def) continue;
    let id = String(item.id || `${type}_${nodes.length + 1}`);
    if (usedIds.has(id)) id = `${id}_${nodes.length + 1}`;
    usedIds.add(id);
    const params = defaultParams(def);
    const rawParams = item.params && typeof item.params === 'object' ? item.params : {};
    for (const p of def.params || []) {
      const v = rawParams[p.key];
      if (v === undefined) continue;
      if (p.kind === 'color') params[p.key] = normalizeHex(v, p.default);
      else if (p.kind === 'toggle') params[p.key] = Number(v) > 0.5 ? 1 : 0;
      else {
        const n = Number(v);
        params[p.key] = Number.isFinite(n) ? clamp(n, p.min, p.max) : p.default;
      }
    }
    nodes.push({
      id,
      type,
      title: String(item.title || def.title).slice(0, 48),
      x: clamp(Number(item.x) || 18, 0, INNER_W - NODE_W),
      y: clamp(Number(item.y) || 18, 0, INNER_H - nodeHeight(def)),
      params,
    });
  }
  if (!nodes.length) return fallbackTemplate ? { name: 'Agua animada', nodes: [], edges: [] } : normalizeGraph(TEMPLATES.agua, null);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = [];
  const takenInputs = new Set();
  for (const item of Array.isArray(src.edges) ? src.edges : []) {
    if (!item || typeof item !== 'object') continue;
    const fromId = String(item.from ?? item.a ?? '');
    const toId = String(item.to ?? item.b ?? '');
    const from = byId.get(fromId);
    const to = byId.get(toId);
    if (!from || !to || from.id === to.id) continue;
    const fromDef = SHADER_NODE_DEFS[from.type];
    const toDef = SHADER_NODE_DEFS[to.type];
    if (!fromDef || !toDef) continue;
    const fromSocket = String(item.fromSocket || item.outSocket || fromDef.outputs?.[0]?.key || '');
    const toSocket = String(item.toSocket || item.inSocket || toDef.inputs?.[0]?.key || '');
    const outSock = (fromDef.outputs || []).find((s) => s.key === fromSocket);
    const inSock = (toDef.inputs || []).find((s) => s.key === toSocket);
    if (!outSock || !inSock || outSock.type !== inSock.type) continue;
    const inputKey = `${to.id}::${toSocket}`;
    if (takenInputs.has(inputKey)) continue;
    takenInputs.add(inputKey);
    edges.push({ from: from.id, fromSocket, to: to.id, toSocket });
  }
  const name = String(src.name || 'Shader 2D').slice(0, 48) || 'Shader 2D';
  return { name, nodes, edges };
}

export function normalizeShaderGraphState(raw) {
  return normalizeGraph(raw, false);
}

export function createDefaultShaderGraph(template = 'agua') {
  return normalizeGraph(cloneJson(TEMPLATES[template] || TEMPLATES.agua), null);
}

function collectUniforms(nodes) {
  const defs = [];
  const used = new Set(['u_time', 'u_sprite', 'u_noiseTex']);
  const map = new Map();
  for (const node of nodes) {
    const def = SHADER_NODE_DEFS[node.type];
    for (const p of def?.params || []) {
      let base = `u_${sanitizeId(node.id)}_${sanitizeId(p.key)}`;
      let name = base;
      let n = 2;
      while (used.has(name)) { name = `${base}_${n++}`; }
      used.add(name);
      const item = {
        name,
        nodeId: node.id,
        key: p.key,
        glslType: p.kind === 'color' ? 'vec3' : 'float',
        control: p.kind,
        label: p.label,
        min: p.min,
        max: p.max,
        step: p.step,
        nodeTitle: node.title,
      };
      defs.push(item);
      map.set(`${node.id}::${p.key}`, name);
    }
  }
  return { defs, map };
}

// Compila el grafo a GLSL ES 3.00 (canvas_item 2D): UV, Color, Time, Ruido,
// Textura, Mezcla, Onda, Deformación de vértices y salida Canvas.
export function compileShaderGraph(state) {
  const graph = normalizeShaderGraphState(state);
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const indexById = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const edges = graph.edges;
  const errors = [];
  const lines = [];
  const emitted = new Map();
  const stack = [];
  const stackSet = new Set();
  const { defs: uniformDefs, map: uniformMap } = collectUniforms(graph.nodes);

  const uName = (node, key) => uniformMap.get(`${node.id}::${key}`) || '0.0';
  const varBase = (node) => `v_${sanitizeId(node.id)}_${indexById.get(node.id) ?? 0}`;

  const resolveInput = (node, sock) => {
    const edge = edges.find((e) => e.to === node.id && e.toSocket === sock.key);
    if (edge) {
      const src = exprFor(edge.from);
      const out = src.outputs && src.outputs[edge.fromSocket];
      if (out) return out;
    }
    return sock.default || (sock.type === 'vec2' ? 'uv' : sock.type === 'vec4' ? 'spriteCol' : '0.0');
  };

  const exprFor = (nodeId) => {
    if (emitted.has(nodeId)) return emitted.get(nodeId);
    const node = nodes.get(nodeId);
    if (!node) return { outputs: {} };
    const def = SHADER_NODE_DEFS[node.type];
    if (!def) return { outputs: {} };
    if (stackSet.has(nodeId)) {
      const from = stack.indexOf(nodeId);
      const chain = stack.slice(from).map((id) => nodes.get(id)?.title || id).join(' → ');
      errors.push({ stage: 'graph', line: 0, message: `Ciclo de nodos: ${chain} → ${node.title}` });
      return { outputs: {} };
    }
    stack.push(nodeId);
    stackSet.add(nodeId);
    const input = {};
    for (const sock of def.inputs || []) input[sock.key] = resolveInput(node, sock);
    const vb = varBase(node);
    const out = {};
    const u = (key) => uName(node, key);
    if (node.type === 'uv') {
      out.uv = 'uv';
    } else if (node.type === 'time') {
      lines.push(`float ${vb}_t = t * ${u('speed')};`);
      out.t = `${vb}_t`;
    } else if (node.type === 'color') {
      lines.push(`vec4 ${vb}_rgba = vec4(${u('color')}, ${u('alpha')});`);
      out.rgba = `${vb}_rgba`;
    } else if (node.type === 'noise') {
      const uvE = input.uv || 'uv';
      const tE = input.time || 't';
      lines.push(`vec2 ${vb}_in_uv = ${uvE};`);
      lines.push(`float ${vb}_in_t = ${tE};`);
      lines.push(`vec2 ${vb}_uv = ${vb}_in_uv * ${u('scale')} + vec2(${vb}_in_t * ${u('speed')}, ${vb}_in_t * ${u('speed')} * 0.63);`);
      lines.push(`float ${vb}_value = texture(u_noiseTex, ${vb}_uv).r;`);
      out.value = `${vb}_value`;
    } else if (node.type === 'texture') {
      const uvE = input.uv || 'uv';
      lines.push(`vec4 ${vb}_rgba = texture(u_sprite, ${uvE});`);
      out.rgba = `${vb}_rgba`;
    } else if (node.type === 'wave') {
      const uvE = input.uv || 'uv';
      const tE = input.time || 't';
      lines.push(`vec2 ${vb}_in_uv = ${uvE};`);
      lines.push(`float ${vb}_in_t = ${tE};`);
      lines.push(`vec2 ${vb}_uv = ${vb}_in_uv + vec2(sin(${vb}_in_uv.y * ${u('frequency')} + ${vb}_in_t * ${u('speed')}), cos(${vb}_in_uv.x * ${u('frequency')} + ${vb}_in_t * ${u('speed')} * 0.8)) * ${u('amplitude')};`);
      out.uv = `${vb}_uv`;
    } else if (node.type === 'deform') {
      const uvE = input.uv || 'uv';
      const tE = input.time || 't';
      lines.push(`vec2 ${vb}_in_uv = ${uvE};`);
      lines.push(`float ${vb}_in_t = ${tE};`);
      lines.push(`vec2 ${vb}_offset = vec2(sin(${vb}_in_uv.y * ${u('frequency')} + ${vb}_in_t * ${u('speed')}), cos(${vb}_in_uv.x * ${u('frequency')} + ${vb}_in_t * ${u('speed')} * 0.8)) * ${u('amplitude')};`);
      out.offset = `${vb}_offset`;
    } else if (node.type === 'mix') {
      lines.push(`vec4 ${vb}_a = ${input.a || 'spriteCol'};`);
      lines.push(`vec4 ${vb}_b = ${input.b || 'vec4(1.0)'};`);
      lines.push(`float ${vb}_f = clamp(${input.factor || '0.5'}, 0.0, 1.0);`);
      lines.push(`float ${vb}_cut = smoothstep(${u('threshold')} - max(${u('soft')}, 0.001), ${u('threshold')} + max(${u('soft')}, 0.001), ${vb}_f);`);
      lines.push(`vec4 ${vb}_norm = vec4(mix(${vb}_a.rgb, ${vb}_b.rgb, ${vb}_f), ${vb}_a.a);`);
      lines.push(`vec4 ${vb}_dis = vec4(mix(${vb}_b.rgb, ${vb}_a.rgb, ${vb}_cut), mix(${vb}_b.a, ${vb}_a.a, ${vb}_cut));`);
      lines.push(`vec4 ${vb}_rgba = mix(${vb}_norm, ${vb}_dis, step(0.5, ${u('dissolve')}));`);
      out.rgba = `${vb}_rgba`;
    } else if (node.type === 'canvas') {
      out.color = input.color || 'spriteCol';
      out.deform = input.deform || 'vec2(0.0)';
    }
    stack.pop();
    stackSet.delete(nodeId);
    const res = { outputs: out };
    emitted.set(nodeId, res);
    return res;
  };

  const canvases = graph.nodes.filter((n) => n.type === 'canvas');
  if (!canvases.length) {
    errors.push({ stage: 'graph', line: 0, message: 'Falta un nodo Canvas de salida canvas_item.' });
  }
  const canvas = canvases[0] || null;
  const canvasOut = canvas ? exprFor(canvas.id) : { outputs: {} };
  const colorExpr = canvasOut.outputs?.color || 'spriteCol';
  const deformExpr = canvasOut.outputs?.deform || 'vec2(0.0)';

  const uniformDecls = uniformDefs.map((u) => `uniform ${u.glslType} ${u.name};`);
  const fragmentSource = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 v_uv;',
    'out vec4 outColor;',
    'uniform float u_time;',
    'uniform sampler2D u_sprite;',
    'uniform sampler2D u_noiseTex;',
    ...uniformDecls,
    'void main() {',
    '  vec2 uv = v_uv;',
    '  float t = u_time;',
    '  vec4 spriteCol = texture(u_sprite, v_uv);',
    ...lines.map((line) => `  ${line}`),
    `  outColor = ${colorExpr};`,
    '}',
  ].join('\n');
  const vertexSource = [
    '#version 300 es',
    'precision highp float;',
    'out vec2 v_uv;',
    'uniform float u_time;',
    'uniform sampler2D u_sprite;',
    'uniform sampler2D u_noiseTex;',
    ...uniformDecls,
    'void main() {',
    '  vec2 p = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));',
    '  vec2 uv = vec2(p.x, 1.0 - p.y);',
    '  float t = u_time;',
    '  vec4 spriteCol = texture(u_sprite, uv);',
    ...lines.map((line) => `  ${line}`),
    `  vec2 vertOffset = ${deformExpr};`,
    '  gl_Position = vec4(p * 2.0 - 1.0 + vertOffset * 2.0, 0.0, 1.0);',
    '  v_uv = uv;',
    '}',
  ].join('\n');

  return {
    graph,
    nodes: graph.nodes,
    edges: graph.edges,
    uniformDefs,
    errors,
    lines,
    fragmentSource,
    vertexSource,
    fragmentLines: fragmentSource.split('\n').length,
    vertexLines: vertexSource.split('\n').length,
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    canvasTitle: canvas?.title || '',
  };
}

// Textura de ruido fBm tileable para el nodo Ruido y para muestrear en GLSL.
function makeNoiseCanvas(size = 128) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const acc = new Float32Array(size * size);
  const periods = [4, 8, 16, 32];
  const amps = [0.55, 0.27, 0.13, 0.05];
  for (let o = 0; o < periods.length; o++) {
    const period = periods[o];
    const cells = new Float32Array(period * period);
    for (let i = 0; i < cells.length; i++) cells[i] = hashUnit(0x9e37 + o * 977, i % period, Math.floor(i / period));
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * period;
      const iy = Math.floor(fy);
      const ty = fy - iy;
      const sy = ty * ty * (3 - 2 * ty);
      const y0 = iy % period;
      const y1 = (iy + 1) % period;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * period;
        const ix = Math.floor(fx);
        const tx = fx - ix;
        const sx = tx * tx * (3 - 2 * tx);
        const x0 = ix % period;
        const x1 = (ix + 1) % period;
        const v00 = cells[y0 * period + x0];
        const v10 = cells[y0 * period + x1];
        const v01 = cells[y1 * period + x0];
        const v11 = cells[y1 * period + x1];
        const a = v00 + (v10 - v00) * sx;
        const b = v01 + (v11 - v01) * sx;
        acc[y * size + x] += (a + (b - a) * sy) * amps[o];
      }
    }
  }
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(acc[i] * 255)));
    const p = i * 4;
    data[p] = v; data[p + 1] = v; data[p + 2] = v; data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function frameToCanvas(atlas, name, size = 64) {
  if (!atlas || !atlas.frames || !atlas.frames[name]) return null;
  const frame = atlas.frames[name];
  const source = typeof atlas.frameCanvas === 'function' ? atlas.frameCanvas(frame) : atlas.canvas;
  if (!source) return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const pad = Math.max(4, Math.round(size * 0.12));
  const scale = Math.max(1, Math.floor((size - pad * 2) / Math.max(frame.w, frame.h)));
  const w = frame.w * scale;
  const h = frame.h * scale;
  ctx.drawImage(source, frame.x, frame.y, frame.w, frame.h, Math.floor((size - w) / 2), Math.floor((size - h) / 2), w, h);
  return c;
}

function makeFallbackSprite(size = 64) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const px = Math.max(1, Math.floor((size * 0.72) / 16));
  const off = Math.floor((size - px * 16) / 2);
  const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(off + x * px, off + y * px, w * px, h * px); };
  rect(6, 3, 4, 4, '#d9a87d');
  rect(5, 2, 6, 1, '#3e2b24');
  rect(6, 4, 1, 1, '#1d1815');
  rect(9, 4, 1, 1, '#1d1815');
  rect(5, 7, 6, 5, '#2d8097');
  rect(5, 8, 1, 3, '#54a8b8');
  rect(4, 7, 1, 3, '#d9a87d');
  rect(11, 7, 1, 3, '#d9a87d');
  rect(6, 12, 2, 2, '#49372b');
  rect(8, 12, 2, 2, '#49372b');
  rect(4, 9, 1, 2, '#b7864d');
  return c;
}

function parseGlslErrors(log, stage) {
  const out = [];
  const text = String(log || '').trim();
  if (!text) return [{ stage, line: 0, message: 'Error de compilación sin detalle.' }];
  const re = /(?:ERROR|error):\s*\d+:(\d+):\s*(.*)/g;
  let m;
  while ((m = re.exec(text))) {
    out.push({ stage, line: parseInt(m[1], 10) || 0, message: (m[2] || 'Error de compilación').trim() });
  }
  if (!out.length) {
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const m2 = line.match(/(\d+):\d+:\s*(.+)/) || line.match(/(\d+):\s*(.+)/);
      if (m2) out.push({ stage, line: parseInt(m2[1], 10) || 0, message: m2[2].trim() });
      else out.push({ stage, line: 0, message: line });
    }
  }
  return out;
}

class ShaderPreview {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.engine = options.engine || null;
    this.gl = null;
    this.vao = null;
    this.program = null;
    this.uniformLocs = [];
    this.timeLoc = null;
    this.spriteLoc = null;
    this.noiseLoc = null;
    this.noiseTex = null;
    this.spriteTextures = [];
    this.sprites = [];
    this.spriteIndex = 0;
    this.time = 0;
    this.lastSpriteSwap = 0;
    this.ready = false;
  }

  init() {
    if (!this.canvas) return false;
    let gl = null;
    try {
      gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false });
    } catch (err) {
      gl = null;
    }
    if (!gl) return false;
    this.gl = gl;
    this.vao = gl.createVertexArray();
    this.noiseTex = this._upload(makeNoiseCanvas(128), gl.LINEAR, gl.REPEAT);
    this.sprites = this._buildSprites();
    this.spriteTextures = this.sprites.map((s) => this._upload(s.canvas, gl.NEAREST, gl.CLAMP_TO_EDGE));
    this.ready = true;
    return true;
  }

  _buildSprites() {
    const list = [];
    const atlas = this.engine?.atlas;
    const sets = [['player_down0', 'player_down1'], ['slime0', 'slime1']];
    for (const names of sets) {
      for (const name of names) {
        const canvas = frameToCanvas(atlas, name);
        if (canvas) list.push({ name, canvas });
      }
      if (list.length) break;
    }
    if (!list.length) list.push({ name: 'sprite', canvas: makeFallbackSprite(64) });
    return list;
  }

  _upload(source, filter, wrap) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  applyProgram(compiled) {
    const gl = this.gl;
    if (!gl || !this.ready || !compiled) return [];
    const errors = [];
    const compileStage = (type, source, stage) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) || '';
        errors.push(...parseGlslErrors(log, stage));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compileStage(gl.VERTEX_SHADER, compiled.vertexSource, 'vertex');
    const fs = compileStage(gl.FRAGMENT_SHADER, compiled.fragmentSource, 'fragment');
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return errors;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || 'Error de enlace de programa.';
      errors.push({ stage: 'link', line: 0, message: String(log).trim() });
      gl.deleteProgram(prog);
      return errors;
    }
    if (this.program) gl.deleteProgram(this.program);
    this.program = prog;
    gl.useProgram(prog);
    this.timeLoc = gl.getUniformLocation(prog, 'u_time');
    this.spriteLoc = gl.getUniformLocation(prog, 'u_sprite');
    this.noiseLoc = gl.getUniformLocation(prog, 'u_noiseTex');
    if (this.spriteLoc) gl.uniform1i(this.spriteLoc, 0);
    if (this.noiseLoc) gl.uniform1i(this.noiseLoc, 1);
    this.uniformLocs = (compiled.uniformDefs || [])
      .map((u) => ({ ...u, loc: gl.getUniformLocation(prog, u.name) }))
      .filter((u) => u.loc !== null);
    return errors;
  }

  render(dt, graph) {
    const gl = this.gl;
    if (!gl || !this.program || !this.canvas) return;
    const cssW = Math.round(this.canvas.clientWidth || 0);
    const cssH = Math.round(this.canvas.clientHeight || 0);
    if (cssW < 2 || cssH < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cssW * dpr));
    const H = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    this.time += Math.max(0, Math.min(0.1, Number(dt) || 0));
    if (this.spriteTextures.length > 1 && this.time - this.lastSpriteSwap > 0.42) {
      this.lastSpriteSwap = this.time;
      this.spriteIndex = (this.spriteIndex + 1) % this.spriteTextures.length;
    }
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    const nodeMap = new Map((graph?.nodes || []).map((n) => [n.id, n]));
    if (this.timeLoc) gl.uniform1f(this.timeLoc, this.time);
    if (this.spriteLoc) gl.uniform1i(this.spriteLoc, 0);
    if (this.noiseLoc) gl.uniform1i(this.noiseLoc, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.spriteTextures[this.spriteIndex] || this.spriteTextures[0] || null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    for (const u of this.uniformLocs) {
      const node = nodeMap.get(u.nodeId);
      const raw = node?.params?.[u.key];
      if (u.glslType === 'vec3') {
        const rgb = hexToRgb(raw);
        gl.uniform3f(u.loc, rgb[0], rgb[1], rgb[2]);
      } else {
        gl.uniform1f(u.loc, Number(raw) || 0);
      }
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

export class ShaderGraph {
  constructor(options = {}) {
    this.engine = options.engine || null;
    this.onToast = options.onToast || (() => {});
    this.onSave = options.onSave || null;
    this.onBack = options.onBack || null;
    this.onHome = options.onHome || null;
    this.onChange = options.onChange || null;
    this.root = null;
    this.nodesEl = null;
    this.wiresEl = null;
    this.stage = null;
    this.inner = null;
    this.previewCanvas = null;
    this.preview = null;
    this.openState = false;
    this.graph = createDefaultShaderGraph('agua');
    this.view = { panX: 0, panY: 0, zoom: 1 };
    this.nodeEls = new Map();
    this.pendingWire = null;
    this.lastCompiled = null;
    this.lastErrors = [];
    this.idCounter = 1;
    this._cancelDrag = null;
  }

  isOpen() { return this.openState; }

  mount(host) {
    if (!host) return;
    const el = document.createElement('section');
    el.id = 'studioShaderScreen';
    el.className = 'studio-shader hidden';
    el.setAttribute('aria-label', 'Shader Graph 2D');
    el.innerHTML = `
      <header class="shader-topbar">
        <div class="shader-brand">
          <span class="shader-brand-mark" aria-hidden="true"></span>
          <div class="shader-brand-copy"><strong>SHADER GRAPH 2D</strong><small>canvas_item · nodos · material</small></div>
        </div>
        <label class="shader-name-field" for="shaderName"><span>Shader</span><input id="shaderName" type="text" maxlength="48" spellcheck="false" autocomplete="off" value="${String(this.graph.name).replace(/"/g, '&quot;')}"></label>
        <div class="shader-top-stats">
          <span class="pill good" id="shaderCompilePill">compilado</span>
          <span class="pill" id="shaderNodePill">0 nodos</span>
        </div>
        <div class="shader-top-actions">
          <button type="button" class="btn ghost" id="shaderHome" data-focusable>${icon('home')}<span class="btn-label">Inicio</span></button>
          <button type="button" class="btn accent" id="shaderSave" data-focusable>${icon('save')} Guardar</button>
          <button type="button" class="btn ghost" id="shaderBack" data-focusable>${icon('arrowLeft')} Volver</button>
        </div>
      </header>
      <div class="shader-body">
        <aside class="shader-palette" aria-label="Nodos disponibles">
          <div class="shader-panel-title"><strong>NODOS</strong><span class="muted">toca para añadir</span></div>
          <input type="text" id="shaderSearch" placeholder="Buscar nodo…" autocomplete="off" spellcheck="false" aria-label="Buscar nodo">
          <div class="shader-templates" id="shaderTemplates"></div>
          <div class="shader-node-list" id="shaderNodeList"></div>
        </aside>
        <main class="shader-stage" id="shaderStage" aria-label="Lienzo de nodos del shader">
          <div class="shader-stage-tools">
            <button type="button" class="btn ghost small" id="shaderZoomOut" data-focusable aria-label="Alejar">−</button>
            <span class="shader-zoom-info" id="shaderZoomInfo">100%</span>
            <button type="button" class="btn ghost small" id="shaderZoomIn" data-focusable aria-label="Acercar">+</button>
            <button type="button" class="btn ghost small" id="shaderFit" data-focusable>Ajustar</button>
          </div>
          <div class="shader-stage-hint">Arrastra de un puerto de salida a uno de entrada · toca un cable para borrarlo · arrastra el fondo para mover</div>
          <div class="shader-inner" id="shaderInner">
            <svg class="shader-wires" id="shaderWires" width="${INNER_W}" height="${INNER_H}" viewBox="0 0 ${INNER_W} ${INNER_H}" aria-hidden="true"></svg>
            <div class="shader-nodes" id="shaderNodes"></div>
          </div>
        </main>
        <aside class="shader-preview-pane" aria-label="Vista previa y uniforms">
          <div class="shader-panel-title"><strong>VISTA PREVIA</strong><span class="muted" id="shaderPreviewInfo">sprite · en vivo</span></div>
          <div class="shader-preview-content">
            <div class="shader-preview-wrap">
              <div class="shader-preview-screen"><canvas id="shaderPreview" width="256" height="256" aria-label="Vista previa del shader sobre un sprite"></canvas></div>
              <div class="shader-preview-meta"><span class="studio-live-dot"></span><span id="shaderPreviewState">canvas_item · en vivo</span></div>
            </div>
            <div class="shader-uniforms-block">
              <div class="shader-uniforms-head"><strong>UNIFORMS</strong><span class="muted" id="shaderUniformCount">0</span></div>
              <div id="shaderUniforms" class="shader-uniforms"></div>
            </div>
          </div>
        </aside>
      </div>
      <footer class="shader-console-bar">
        <div class="shader-console-head"><strong>CONSOLA DE COMPILACIÓN</strong><span class="muted" id="shaderConsoleInfo">sin compilar</span></div>
        <div id="shaderConsole" class="shader-console" role="log" aria-live="polite"></div>
      </footer>
    `;
    host.appendChild(el);
    this.root = el;
    this.stage = el.querySelector('#shaderStage');
    this.inner = el.querySelector('#shaderInner');
    this.nodesEl = el.querySelector('#shaderNodes');
    this.wiresEl = el.querySelector('#shaderWires');
    this.nameInput = el.querySelector('#shaderName');
    this.searchInput = el.querySelector('#shaderSearch');
    this.uniformsEl = el.querySelector('#shaderUniforms');
    this.previewCanvas = el.querySelector('#shaderPreview');
    this.previewInfo = el.querySelector('#shaderPreviewInfo');
    this.previewState = el.querySelector('#shaderPreviewState');
    this.zoomInfo = el.querySelector('#shaderZoomInfo');
    this.preview = new ShaderPreview(this.previewCanvas, { engine: this.engine });
    this.preview.init();
    this._buildTemplates();
    this._bind();
    this.renderPalette();
    this.renderGraph();
    this.recompile();
    this.updateStats();
  }

  _buildTemplates() {
    const host = this.root?.querySelector('#shaderTemplates');
    if (!host) return;
    host.innerHTML = '';
    const label = document.createElement('div');
    label.className = 'shader-cat';
    label.textContent = 'Plantillas';
    host.appendChild(label);
    const row = document.createElement('div');
    row.className = 'shader-template-row';
    for (const tpl of SHADER_TEMPLATES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ghost small';
      b.dataset.focusable = '';
      b.textContent = tpl.title;
      b.title = `${tpl.sub}`;
      b.addEventListener('click', () => this.loadTemplate(tpl.id));
      row.appendChild(b);
    }
    host.appendChild(row);
  }

  _bind() {
    const root = this.root;
    if (!root) return;
    root.querySelector('#shaderBack')?.addEventListener('click', () => {
      this.onBack?.();
    });
    root.querySelector('#shaderHome')?.addEventListener('click', () => {
      this.onHome?.();
    });
    root.querySelector('#shaderSave')?.addEventListener('click', () => {
      const ok = this.onSave ? this.onSave() : false;
      if (ok) this.onToast(`Shader "${this.graph.name}" guardado en el proyecto.`);
    });
    this.nameInput?.addEventListener('input', () => {
      this.graph.name = String(this.nameInput.value || 'Shader 2D').slice(0, 48);
      this.updateStats();
    });
    this.nameInput?.addEventListener('change', () => {
      this.onChange?.('Shader Graph · renombrar', 'shader:name');
    });
    this.searchInput?.addEventListener('input', () => this.renderPalette());
    root.querySelector('#shaderZoomIn')?.addEventListener('click', () => {
      this._zoomAtStageCenter(1.2);
    });
    root.querySelector('#shaderZoomOut')?.addEventListener('click', () => {
      this._zoomAtStageCenter(1 / 1.2);
    });
    root.querySelector('#shaderFit')?.addEventListener('click', () => this.fitView());

    this.stage?.addEventListener('wheel', (e) => {
      const factor = Math.exp(-e.deltaY * 0.0012);
      this._zoomAt(e.clientX, e.clientY, factor);
      e.preventDefault();
    }, { passive: false });

    this.stage?.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target?.closest?.('.shader-node')) return;
      if (e.target?.closest?.('.shader-stage-tools')) return;
      if (e.target?.closest?.('button, input, select, textarea')) return;
      if (e.target?.dataset?.edgeIndex !== undefined) return;
      if (e.target?.closest?.('.shader-wire-hit')) return;
      if (this.pendingWire) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const ox = this.view.panX;
      const oy = this.view.panY;
      let moved = false;
      const move = (ev) => {
        const d = localDelta(ev.clientX - startX, ev.clientY - startY, this.stage);
        if (!moved && Math.abs(d.x) + Math.abs(d.y) < 3) return;
        moved = true;
        this.view.panX = ox + d.x;
        this.view.panY = oy + d.y;
        this.applyView();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        this._cancelDrag = null;
      };
      this._cancelDrag = up;
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    this.uniformsEl?.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || !t.dataset || t.dataset.uniformNode === undefined) return;
      const node = this.graph.nodes.find((n) => n.id === t.dataset.uniformNode);
      if (!node) return;
      const key = t.dataset.uniformKey;
      if (key === undefined) return;
      const def = SHADER_NODE_DEFS[node.type];
      const param = (def?.params || []).find((p) => p.key === key);
      if (!param) return;
      let value;
      if (t.type === 'checkbox') value = t.checked ? 1 : 0;
      else if (param.kind === 'color') value = normalizeHex(t.value, param.default);
      else {
        const n = Number(t.value);
        value = Number.isFinite(n) ? clamp(n, param.min, param.max) : param.default;
      }
      node.params[key] = value;
      const row = t.closest('.shader-uniform');
      const valueEl = row?.querySelector('[data-uniform-value]');
      if (valueEl) valueEl.textContent = param.kind === 'toggle' ? (value ? 'on' : 'off') : param.kind === 'color' ? value : formatNumber(value);
      this.onChange?.(`Shader Graph · ${def.title} · ${param.label}`, `shader:uniform:${node.id}:${key}`);
    });
  }

  _structureChanged(toastMessage = '') {
    this.renderGraph();
    this.recompile();
    this.updateStats();
    if (toastMessage) this.onToast(toastMessage);
    this.onChange?.(`Shader Graph · ${toastMessage || 'cambio en el grafo'}`);
  }

  open() {
    if (!this.root) return;
    this.openState = true;
    this.root.classList.remove('hidden');
    this.renderGraph();
    this.recompile();
    this.fitView();
    this.refreshWires();
    this.preview?.render(0, this.graph);
  }

  close() {
    this.openState = false;
    this.root?.classList.add('hidden');
    this.pendingWire = null;
    if (this._cancelDrag) this._cancelDrag();
  }

  frame(dt) {
    if (!this.openState) return;
    this.preview?.render(dt, this.graph);
  }

  setState(raw) {
    this.graph = normalizeShaderGraphState(raw);
    if (this.nameInput) this.nameInput.value = this.graph.name;
    if (this.root) {
      this.renderGraph();
      this.recompile();
      this.updateStats();
    }
    this.fitView();
  }

  getState() {
    return cloneJson(this.graph);
  }

  loadTemplate(id) {
    const tpl = TEMPLATES[id] ? id : 'agua';
    this.graph = createDefaultShaderGraph(tpl);
    if (this.nameInput) this.nameInput.value = this.graph.name;
    if (this.searchInput) this.searchInput.value = '';
    this.renderPalette();
    this._structureChanged(`Plantilla cargada: ${this.graph.name}.`);
    this.fitView();
  }

  _uniqueNodeId(type) {
    const base = sanitizeId(type);
    let id = `${base}_${this.idCounter++}`;
    while (this.graph.nodes.some((n) => n.id === id)) id = `${base}_${this.idCounter++}`;
    return id;
  }

  _uniqueTitle(title) {
    const base = String(title || 'Nodo');
    if (!this.graph.nodes.some((n) => n.title === base)) return base;
    let i = 2;
    while (this.graph.nodes.some((n) => n.title === `${base} ${i}`)) i++;
    return `${base} ${i}`;
  }

  addNode(type) {
    const def = SHADER_NODE_DEFS[type];
    if (!def) return;
    if (type === 'canvas' && this.graph.nodes.some((n) => n.type === 'canvas')) {
      this.onToast('Ya hay un Canvas de salida; solo se necesita uno.');
      return;
    }
    const center = this._viewCenter();
    const h = nodeHeight(def);
    const stagger = (this.graph.nodes.length % 5) * 14;
    const node = {
      id: this._uniqueNodeId(type),
      type,
      title: this._uniqueTitle(def.title),
      x: clamp(center.x - NODE_W / 2 + stagger, 6, INNER_W - NODE_W - 6),
      y: clamp(center.y - h / 2 + stagger, 6, INNER_H - h - 6),
      params: defaultParams(def),
    };
    this.graph.nodes.push(node);
    this._structureChanged(`Nodo añadido: ${node.title}.`);
  }

  deleteNode(id) {
    const node = this.graph.nodes.find((n) => n.id === id);
    if (!node) return;
    this.graph.nodes = this.graph.nodes.filter((n) => n.id !== id);
    this.graph.edges = this.graph.edges.filter((e) => e.from !== id && e.to !== id);
    if (this.pendingWire && this.pendingWire.from === id) this.pendingWire = null;
    this._structureChanged(`Nodo eliminado: ${node.title}.`);
  }

  _wouldCycle(fromId, toId) {
    if (fromId === toId) return true;
    const seen = new Set();
    const visit = (id) => {
      if (id === fromId) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      for (const e of this.graph.edges) if (e.from === id) { if (visit(e.to)) return true; }
      return false;
    };
    return visit(toId);
  }

  connect(fromId, fromSocket, toId, toSocket) {
    const from = this.graph.nodes.find((n) => n.id === fromId);
    const to = this.graph.nodes.find((n) => n.id === toId);
    if (!from || !to) return false;
    const fromDef = SHADER_NODE_DEFS[from.type];
    const toDef = SHADER_NODE_DEFS[to.type];
    const outSock = (fromDef?.outputs || []).find((s) => s.key === fromSocket);
    const inSock = (toDef?.inputs || []).find((s) => s.key === toSocket);
    if (!outSock || !inSock) return false;
    if (outSock.type !== inSock.type) {
      this.onToast(`Puerto incompatible: ${socketTypeLabel(outSock.type)} → ${socketTypeLabel(inSock.type)}.`);
      return false;
    }
    if (from.id === to.id) {
      this.onToast('Un nodo no puede conectarse a sí mismo.');
      return false;
    }
    if (this._wouldCycle(from.id, to.id)) {
      this.onToast('Esa conexión crearía un ciclo en el grafo.');
      return false;
    }
    this.graph.edges = this.graph.edges.filter((e) => !(e.to === to.id && e.toSocket === toSocket));
    this.graph.edges.push({ from: from.id, fromSocket, to: to.id, toSocket });
    this._structureChanged(`Cable conectado: ${from.title} → ${to.title}.`);
    return true;
  }

  deleteEdge(index) {
    const edge = this.graph.edges[index];
    if (!edge) return;
    this.graph.edges.splice(index, 1);
    this._structureChanged('Cable eliminado.');
  }

  _onSocketDown(ev, node, sock) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const start = this._socketPoint(node.id, sock.key, 'out') || this._viewCenter();
    ev.preventDefault();
    ev.stopPropagation();
    this.pendingWire = { from: node.id, fromSocket: sock.key, type: sock.type, x: start.x, y: start.y };
    const toGraph = (e) => {
      const p = localPointer(this.stage, e.clientX, e.clientY);
      return {
        x: (p.x - this.view.panX) / this.view.zoom,
        y: (p.y - this.view.panY) / this.view.zoom,
      };
    };
    const move = (e) => {
      if (!this.pendingWire) return;
      const p = toGraph(e);
      this.pendingWire.x = p.x;
      this.pendingWire.y = p.y;
      this.refreshWires();
    };
    const up = (e) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this._cancelDrag = null;
      const pending = this.pendingWire;
      this.pendingWire = null;
      if (!pending) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const inEl = under?.closest?.('[data-socket-in]');
      if (inEl) {
        const toId = inEl.dataset.node;
        const toSocket = inEl.dataset.socketIn;
        this.connect(pending.from, pending.fromSocket, toId, toSocket);
      }
      this.refreshWires();
    };
    this._cancelDrag = up;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.refreshWires();
  }

  _onNodeDrag(ev, node) {
    if (ev.button !== undefined && ev.button !== 0) return;
    if (ev.target?.closest?.('.shader-node-del')) return;
    ev.preventDefault();
    ev.stopPropagation();
    const startX = ev.clientX;
    const startY = ev.clientY;
    const ox = node.x;
    const oy = node.y;
    const def = SHADER_NODE_DEFS[node.type];
    const h = nodeHeight(def);
    let moved = false;
    const move = (e) => {
      const d = localDelta(e.clientX - startX, e.clientY - startY, this.inner);
      const dx = d.x / this.view.zoom;
      const dy = d.y / this.view.zoom;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      moved = true;
      node.x = clamp(ox + dx, 4, INNER_W - NODE_W - 4);
      node.y = clamp(oy + dy, 4, INNER_H - h - 4);
      const el = this.nodeEls.get(node.id);
      if (el) { el.style.left = `${node.x}px`; el.style.top = `${node.y}px`; }
      this.refreshWires();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this._cancelDrag = null;
      if (moved) this.onChange?.(`Shader Graph · mover ${node.title}`, `shader:move:${node.id}`);
    };
    this._cancelDrag = up;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  _viewCenter() {
    const w = this.stage?.clientWidth || 0;
    const h = this.stage?.clientHeight || 0;
    return {
      x: (w / 2 - this.view.panX) / this.view.zoom,
      y: (h / 2 - this.view.panY) / this.view.zoom,
    };
  }

  _zoomAt(clientX, clientY, factor) {
    if (!this.stage) return;
    const p = localPointer(this.stage, clientX, clientY);
    const sx = p.x;
    const sy = p.y;
    const gx = (sx - this.view.panX) / this.view.zoom;
    const gy = (sy - this.view.panY) / this.view.zoom;
    const next = clamp(this.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.view.zoom = next;
    this.view.panX = sx - gx * next;
    this.view.panY = sy - gy * next;
    this.applyView();
  }

  _zoomAtStageCenter(factor) {
    if (!this.stage) return;
    const rect = this.stage.getBoundingClientRect();
    this._zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  }

  applyView() {
    if (this.inner) {
      this.inner.style.transformOrigin = '0 0';
      this.inner.style.transform = `translate(${this.view.panX}px, ${this.view.panY}px) scale(${this.view.zoom})`;
    }
    if (this.zoomInfo) this.zoomInfo.textContent = `${Math.round(this.view.zoom * 100)}%`;
  }

  fitView() {
    if (!this.stage) return;
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    if (w < 40 || h < 40) return;
    const nodes = this.graph.nodes;
    if (!nodes.length) {
      this.view.zoom = 1;
      this.view.panX = 0;
      this.view.panY = 0;
      this.applyView();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      const def = SHADER_NODE_DEFS[n.type];
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_W);
      maxY = Math.max(maxY, n.y + nodeHeight(def));
    }
    const pad = 34;
    const bw = Math.max(1, maxX - minX + pad * 2);
    const bh = Math.max(1, maxY - minY + pad * 2);
    const zoom = clamp(Math.min(w / bw, h / bh), 0.42, 1.05);
    this.view.zoom = zoom;
    this.view.panX = (w - (minX + maxX) * zoom) / 2;
    this.view.panY = (h - (minY + maxY) * zoom) / 2;
    this.applyView();
  }

  renderPalette() {
    const list = this.root?.querySelector('#shaderNodeList');
    if (!list) return;
    const q = String(this.searchInput?.value || '').trim().toLowerCase();
    list.innerHTML = '';
    let shown = 0;
    for (const [groupTitle, ids] of NODE_GROUPS) {
      const matches = ids.filter((id) => {
        const def = SHADER_NODE_DEFS[id];
        if (!def) return false;
        if (!q) return true;
        return `${def.title} ${def.sub} ${id}`.toLowerCase().includes(q);
      });
      if (!matches.length) continue;
      const head = document.createElement('div');
      head.className = 'shader-cat';
      head.textContent = groupTitle;
      list.appendChild(head);
      for (const id of matches) {
        const def = SHADER_NODE_DEFS[id];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'shader-pal-btn';
        b.dataset.focusable = '';
        const dot = document.createElement('span');
        dot.className = 'shader-pal-dot';
        dot.style.background = def.color;
        const txt = document.createElement('span');
        txt.className = 'shader-pal-text';
        const strong = document.createElement('strong');
        strong.textContent = def.title;
        const small = document.createElement('small');
        small.textContent = def.sub;
        txt.append(strong, small);
        b.append(dot, txt);
        b.addEventListener('click', () => this.addNode(id));
        list.appendChild(b);
        shown++;
      }
    }
    if (!shown) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = q ? `Sin nodos para "${q}".` : 'Sin nodos disponibles.';
      list.appendChild(p);
    }
  }

  renderGraph() {
    if (!this.nodesEl) return;
    this.nodesEl.innerHTML = '';
    this.nodeEls.clear();
    for (const node of this.graph.nodes) {
      const def = SHADER_NODE_DEFS[node.type];
      if (!def) continue;
      const el = document.createElement('div');
      el.className = `shader-node shader-node-${node.type}`;
      el.dataset.node = node.id;
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
      el.style.width = `${NODE_W}px`;
      el.style.setProperty('--node-accent', def.color || '#9ee8c3');
      const head = document.createElement('div');
      head.className = 'shader-node-head';
      const dot = document.createElement('span');
      dot.className = 'shader-node-dot';
      const name = document.createElement('span');
      name.className = 'shader-node-name';
      name.textContent = node.title;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'shader-node-del';
      del.textContent = '×';
      del.dataset.focusable = '';
      del.setAttribute('aria-label', `Eliminar nodo ${node.title}`);
      head.append(dot, name, del);
      const body = document.createElement('div');
      body.className = 'shader-node-body';
      const rows = nodeRows(def);
      for (let i = 0; i < rows; i++) {
        const row = document.createElement('div');
        row.className = 'shader-node-row';
        const inp = (def.inputs || [])[i];
        const out = (def.outputs || [])[i];
        if (inp) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'shader-sock in';
          b.dataset.socketIn = inp.key;
          b.dataset.node = node.id;
          b.title = `${inp.label} · ${socketTypeLabel(inp.type)}`;
          const sd = document.createElement('span');
          sd.className = 'shader-sock-dot';
          sd.style.background = SOCKET_COLORS[inp.type] || '#9ee8c3';
          const sl = document.createElement('span');
          sl.className = 'shader-sock-label';
          sl.textContent = inp.label;
          b.append(sd, sl);
          row.appendChild(b);
        }
        if (out) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'shader-sock out';
          b.dataset.socketOut = out.key;
          b.dataset.node = node.id;
          b.title = `${out.label} · ${socketTypeLabel(out.type)}`;
          const sl = document.createElement('span');
          sl.className = 'shader-sock-label';
          sl.textContent = out.label;
          const sd = document.createElement('span');
          sd.className = 'shader-sock-dot';
          sd.style.background = SOCKET_COLORS[out.type] || '#9ee8c3';
          b.append(sl, sd);
          b.addEventListener('pointerdown', (ev) => this._onSocketDown(ev, node, out));
          row.appendChild(b);
        }
        body.appendChild(row);
      }
      el.append(head, body);
      this.nodesEl.appendChild(el);
      this.nodeEls.set(node.id, el);
      head.addEventListener('pointerdown', (ev) => this._onNodeDrag(ev, node));
      del.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.deleteNode(node.id);
      });
    }
    this.refreshWires();
  }

  _socketPoint(nodeId, socketKey, dir) {
    const nodeEl = this.nodeEls.get(nodeId);
    if (!nodeEl) return null;
    const sock = nodeEl.querySelector(dir === 'out' ? `[data-socket-out="${socketKey}"]` : `[data-socket-in="${socketKey}"]`);
    const dot = sock?.querySelector('.shader-sock-dot') || sock;
    if (!dot || !this.inner) return null;
    const innerRect = this.inner.getBoundingClientRect();
    if (!innerRect || innerRect.width <= 0) return null;
    const r = dot.getBoundingClientRect();
    const p = localOffset(this.inner, r.left + r.width / 2, r.top + r.height / 2);
    return {
      x: p.x / this.view.zoom,
      y: p.y / this.view.zoom,
    };
  }

  _wirePath(p1, p2) {
    const dx = Math.max(34, Math.abs(p2.x - p1.x) * 0.45);
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${(p1.x + dx).toFixed(1)} ${p1.y.toFixed(1)}, ${(p2.x - dx).toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  refreshWires() {
    const svg = this.wiresEl;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    if (!this.inner || this.inner.getBoundingClientRect().width <= 0) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < this.graph.edges.length; i++) {
      const edge = this.graph.edges[i];
      const fromNode = this.graph.nodes.find((n) => n.id === edge.from);
      const fromDef = fromNode ? SHADER_NODE_DEFS[fromNode.type] : null;
      const outSock = (fromDef?.outputs || []).find((s) => s.key === edge.fromSocket);
      const p1 = this._socketPoint(edge.from, edge.fromSocket, 'out');
      const p2 = this._socketPoint(edge.to, edge.toSocket, 'in');
      if (!p1 || !p2) continue;
      const d = this._wirePath(p1, p2);
      const hit = document.createElementNS(ns, 'path');
      hit.setAttribute('d', d);
      hit.setAttribute('fill', 'none');
      hit.setAttribute('stroke', 'rgba(0,0,0,0.001)');
      hit.setAttribute('stroke-width', '14');
      hit.setAttribute('pointer-events', 'stroke');
      hit.setAttribute('data-edge-index', String(i));
      hit.setAttribute('class', 'shader-wire-hit');
      hit.style.cursor = 'pointer';
      hit.style.pointerEvents = 'stroke';
      const line = document.createElementNS(ns, 'path');
      line.setAttribute('d', d);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', SOCKET_COLORS[outSock?.type] || '#9ee8c3');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('pointer-events', 'none');
      svg.appendChild(hit);
      svg.appendChild(line);
      hit.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.deleteEdge(i);
      });
    }
    if (this.pendingWire) {
      const pending = this.pendingWire;
      const p1 = this._socketPoint(pending.from, pending.fromSocket, 'out') || { x: pending.x, y: pending.y };
      const p2 = { x: pending.x, y: pending.y };
      const line = document.createElementNS(ns, 'path');
      line.setAttribute('d', this._wirePath(p1, p2));
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', SOCKET_COLORS[pending.type] || '#9ee8c3');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-dasharray', '5 5');
      line.setAttribute('pointer-events', 'none');
      svg.appendChild(line);
    }
  }

  renderUniforms() {
    const box = this.uniformsEl;
    if (!box) return;
    box.innerHTML = '';
    let count = 0;
    let groups = 0;
    for (const node of this.graph.nodes) {
      const def = SHADER_NODE_DEFS[node.type];
      const params = def?.params || [];
      if (!params.length) continue;
      groups++;
      const group = document.createElement('div');
      group.className = 'shader-uniform-group';
      const gh = document.createElement('div');
      gh.className = 'shader-uniform-group-head';
      const dot = document.createElement('span');
      dot.className = 'shader-pal-dot';
      dot.style.background = def.color;
      const title = document.createElement('strong');
      title.textContent = node.title;
      gh.append(dot, title);
      group.appendChild(gh);
      for (const p of params) {
        const value = node.params[p.key];
        count++;
        const row = document.createElement('div');
        row.className = 'shader-uniform';
        if (p.kind === 'toggle') {
          const label = document.createElement('label');
          label.className = 'shader-toggle';
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.checked = Number(value) > 0.5;
          input.dataset.uniformNode = node.id;
          input.dataset.uniformKey = p.key;
          const span = document.createElement('span');
          span.textContent = p.label;
          const val = document.createElement('b');
          val.dataset.uniformValue = '';
          val.textContent = input.checked ? 'on' : 'off';
          label.append(input, span, val);
          row.appendChild(label);
        } else if (p.kind === 'color') {
          const top = document.createElement('div');
          top.className = 'shader-uniform-top';
          const label = document.createElement('label');
          label.textContent = p.label;
          const valueEl = document.createElement('b');
          valueEl.dataset.uniformValue = '';
          valueEl.textContent = normalizeHex(value, p.default);
          top.append(label, valueEl);
          const input = document.createElement('input');
          input.type = 'color';
          input.value = normalizeHex(value, p.default);
          input.dataset.uniformNode = node.id;
          input.dataset.uniformKey = p.key;
          row.append(top, input);
        } else {
          const top = document.createElement('div');
          top.className = 'shader-uniform-top';
          const label = document.createElement('label');
          label.textContent = p.label;
          const valueEl = document.createElement('b');
          valueEl.dataset.uniformValue = '';
          const n = Number(value);
          valueEl.textContent = formatNumber(n);
          top.append(label, valueEl);
          const input = document.createElement('input');
          input.type = 'range';
          input.min = String(p.min);
          input.max = String(p.max);
          input.step = String(p.step);
          input.value = String(Number.isFinite(n) ? n : p.default);
          input.dataset.uniformNode = node.id;
          input.dataset.uniformKey = p.key;
          row.append(top, input);
        }
        group.appendChild(row);
      }
      box.appendChild(group);
    }
    if (!groups) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'Añade Color, Time, Ruido, Onda o Deformación para editar sus uniforms.';
      box.appendChild(p);
    }
    const countEl = this.root?.querySelector('#shaderUniformCount');
    if (countEl) countEl.textContent = `${count} uniforms`;
  }

  updateStats() {
    const nodePill = this.root?.querySelector('#shaderNodePill');
    if (nodePill) nodePill.textContent = `${this.graph.nodes.length} nodos · ${this.graph.edges.length} cables`;
    if (this.previewInfo) this.previewInfo.textContent = `${this.graph.name || 'Shader'} · sprite`;
    if (this.previewState) {
      const sprites = this.preview?.sprites?.length || 0;
      this.previewState.textContent = `canvas_item · ${sprites || 1} sprite${sprites === 1 ? '' : 's'} · en vivo`;
    }
  }

  recompile(toastOnError = false) {
    if (!this.root) return;
    const compiled = compileShaderGraph(this.graph);
    const errors = compiled.errors.slice();
    if (this.preview && !this.preview.ready) {
      errors.push({ stage: 'graph', line: 0, message: 'WebGL2 no está disponible para la vista previa del shader.' });
    }
    let glErrors = [];
    if (this.preview) {
      if (errors.length === 0) glErrors = this.preview.applyProgram(compiled);
    }
    for (const e of glErrors) errors.push(e);
    this.lastCompiled = compiled;
    this.lastErrors = errors;
    this.renderCompileConsole(compiled, errors);
    this.renderUniforms();
    this.updateStats();
    if (toastOnError && errors.length) {
      this.onToast(`Shader con ${errors.length} ${errors.length === 1 ? 'error' : 'errores'} de compilación.`);
    }
  }

  renderCompileConsole(compiled, errors) {
    const box = this.root?.querySelector('#shaderConsole');
    const info = this.root?.querySelector('#shaderConsoleInfo');
    const pill = this.root?.querySelector('#shaderCompilePill');
    if (box) {
      box.innerHTML = '';
      if (!errors.length) {
        const ok = document.createElement('div');
        ok.className = 'ok';
        ok.textContent = `Compilación OK · ${compiled.fragmentLines} líneas GLSL (${compiled.vertexLines} de vértice) · ${compiled.nodeCount} nodos · ${compiled.edgeCount} cables · ${compiled.uniformDefs.length} uniforms.`;
        const out = document.createElement('div');
        out.textContent = `Salida canvas_item → ${compiled.canvasTitle || 'Canvas'} · shader "${this.graph.name}" · vista previa sobre sprite.`;
        box.append(ok, out);
      } else {
        for (const e of errors) {
          const stage = e.stage === 'vertex' ? 'vértice' : e.stage === 'fragment' ? 'fragmento' : e.stage === 'link' ? 'enlace' : 'grafo';
          const prefix = e.line > 0 ? `Línea ${e.line} · ${stage}` : `Error · ${stage}`;
          const d = document.createElement('div');
          d.className = 'err';
          d.textContent = `${prefix}: ${e.message}`;
          box.appendChild(d);
        }
      }
      box.scrollTop = box.scrollHeight;
    }
    if (info) info.textContent = errors.length ? `${errors.length} ${errors.length === 1 ? 'error' : 'errores'} de compilación` : `${compiled.nodeCount} nodos · ${compiled.uniformDefs.length} uniforms`;
    if (pill) {
      pill.textContent = errors.length ? `${errors.length} ${errors.length === 1 ? 'error' : 'errores'}` : 'compilado';
      pill.className = `pill${errors.length ? ' bad' : ' good'}`;
    }
  }
}
