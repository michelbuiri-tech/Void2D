// Reglas visuales del grafo de Probon Studio: eventos (inicio, entrada,
// contacto y temporizador), condiciones sobre variables y acciones de
// movimiento, puntuación, creación de prefabs y cambio de escena.
import { PROJECT_ACTIONS } from './actions.js';

export const RULE_CATEGORIES = Object.freeze({
  event: 'Evento',
  condition: 'Condición',
  action: 'Acción',
});

export const RULE_NODE_TYPES = Object.freeze({
  event_start: {
    category: 'event', label: 'Inicio', title: 'Al iniciar', color: '#8fe5bf',
    description: 'Se ejecuta una vez al comenzar la escena o la prueba.',
  },
  event_input: {
    category: 'event', label: 'Entrada', title: 'Al pulsar', color: '#67b7ff',
    description: 'Se activa al pulsar una acción del proyecto.',
  },
  event_contact: {
    category: 'event', label: 'Contacto', title: 'Al tocar objeto', color: '#f2b758',
    description: 'Se activa cuando el objeto controlado toca el objeto indicado.',
  },
  event_timer: {
    category: 'event', label: 'Temporizador', title: 'Temporizador', color: '#d69bff',
    description: 'Se activa tras el tiempo indicado.',
  },
  condition_variable: {
    category: 'condition', label: 'Condición de variable', title: 'Si variable', color: '#ffd27d',
    description: 'Continúa sólo si la variable cumple la comparación.',
  },
  action_move: {
    category: 'action', label: 'Movimiento', title: 'Mover objeto', color: '#9ccc65',
    description: 'Desplaza un objeto de la escena en tiles.',
  },
  action_score: {
    category: 'action', label: 'Puntuación', title: 'Sumar puntuación', color: '#f2b758',
    description: 'Suma o resta puntos a una variable.',
  },
  action_spawn_prefab: {
    category: 'action', label: 'Crear prefab', title: 'Crear prefab', color: '#b8e5cf',
    description: 'Instancia un prefab de la escena.',
  },
  action_change_scene: {
    category: 'action', label: 'Cambiar escena', title: 'Cambiar escena', color: '#67b7ff',
    description: 'Abre otra escena del proyecto.',
  },
});

export const RULE_NODE_KIND_LIST = Object.freeze(Object.keys(RULE_NODE_TYPES));
export const RULE_OPERATORS = Object.freeze(['>=', '>', '<=', '<', '==', '!=']);
export const RULE_OPERATOR_LABELS = Object.freeze({
  '>=': 'mayor o igual que', '>': 'mayor que', '<=': 'menor o igual que',
  '<': 'menor que', '==': 'igual a', '!=': 'distinto de',
});
export const RULE_ACTIVE_SECONDS = 1.2;
const RUNTIME_TRACE_LIMIT = 160;
const RUNTIME_SCENE_CHANGE_LIMIT = 8;
const EXTENSION_NODE_DEFS = new Map();

function cleanText(value, max = 60) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cleanVariableName(value, fallback = 'puntos') {
  const raw = cleanText(value, 40);
  const clean = raw.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^[^a-zA-Z_]+/, '').slice(0, 30);
  return clean || fallback;
}

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round3(value, fallback = 0) {
  return Math.round(finite(value, fallback) * 1000) / 1000;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function isRuleNodeKind(kind) {
  return Object.prototype.hasOwnProperty.call(RULE_NODE_TYPES, kind) || EXTENSION_NODE_DEFS.has(kind);
}

export function isExtensionRuleKind(kind) {
  return EXTENSION_NODE_DEFS.has(kind);
}

export function isRuleLikeKind(kind) {
  return typeof kind === 'string' && (kind.startsWith('event_') || kind.startsWith('condition_') || kind.startsWith('action_'));
}

export function isEventRuleKind(kind) {
  return ruleNodeMeta(kind)?.category === 'event';
}

export function ruleNodeMeta(kind) {
  if (Object.prototype.hasOwnProperty.call(RULE_NODE_TYPES, kind)) return RULE_NODE_TYPES[kind];
  return EXTENSION_NODE_DEFS.get(kind) || null;
}

export function allRuleNodeKinds() {
  return [...RULE_NODE_KIND_LIST, ...EXTENSION_NODE_DEFS.keys()];
}

export function extensionRuleNodeKinds() {
  return [...EXTENSION_NODE_DEFS.keys()];
}

export function ruleNodeFields(kind) {
  const def = EXTENSION_NODE_DEFS.get(kind);
  if (!def) return [];
  return def.fields.map((field) => ({ ...field, options: field.options ? field.options.map((o) => ({ ...o })) : undefined }));
}

function normalizeExtensionRuleField(raw, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawName = cleanText(src.name, 40).replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^[^a-zA-Z_]+/, '');
  const name = rawName || `campo_${index + 1}`;
  const rawType = String(src.type || 'number').toLowerCase();
  const type = ['number', 'text', 'select', 'checkbox'].includes(rawType) ? rawType : 'number';
  let options = [];
  if (type === 'select') {
    for (const opt of Array.isArray(src.options) ? src.options : []) {
      if (opt && typeof opt === 'object') {
        const value = cleanText(opt.value ?? opt.id, 40);
        if (value) options.push({ value, label: cleanText(opt.label ?? opt.name ?? value, 60) || value });
      } else {
        const value = cleanText(opt, 40);
        if (value) options.push({ value, label: value });
      }
    }
    if (!options.length) options = [{ value: '0', label: '0' }];
  }
  let def = src.default;
  if (type === 'number') {
    const n = Number(def);
    def = Number.isFinite(n) ? round3(n, 0) : 0;
  } else if (type === 'checkbox') {
    def = def === true || def === 1 || def === 'true';
  } else if (type === 'select') {
    const wanted = cleanText(def, 40);
    def = options.some((o) => o.value === wanted) ? wanted : options[0].value;
  } else {
    def = cleanText(def, 80);
  }
  const field = { name, label: cleanText(src.label, 60) || name, type, default: def };
  if (type === 'number') {
    if (Number.isFinite(Number(src.min))) field.min = round3(Number(src.min), 0);
    if (Number.isFinite(Number(src.max))) field.max = round3(Number(src.max), 0);
    const step = Number(src.step);
    if (Number.isFinite(step) && step > 0) field.step = step;
  }
  if (type === 'select') field.options = options;
  if (type === 'text') field.placeholder = cleanText(src.placeholder, 60);
  return field;
}

// Registra los nodos visuales que aportan las extensiones activas. Al
// desactivar una extensión sus nodos dejan de reconocerse, pero el grafo
// conserva el nodo y su configuración como referencia pendiente.
export function setExtensionRuleNodes(manifests = []) {
  EXTENSION_NODE_DEFS.clear();
  for (const manifest of Array.isArray(manifests) ? manifests : []) {
    if (!manifest || typeof manifest !== 'object') continue;
    const extId = cleanText(manifest.id, 40);
    if (!extId) continue;
    const extName = cleanText(manifest.name, 60) || extId;
    for (const rawNode of Array.isArray(manifest.nodes) ? manifest.nodes : []) {
      if (!rawNode || typeof rawNode !== 'object') continue;
      const kind = cleanText(rawNode.kind, 60);
      if (!kind || !kind.startsWith('extension_')) continue;
      if (Object.prototype.hasOwnProperty.call(RULE_NODE_TYPES, kind) || EXTENSION_NODE_DEFS.has(kind)) continue;
      const fields = (Array.isArray(rawNode.fields) ? rawNode.fields : []).slice(0, 16).map(normalizeExtensionRuleField);
      const rawEffect = rawNode.effect && typeof rawNode.effect === 'object' ? rawNode.effect : {};
      const effectType = rawEffect.type === 'set_value' ? 'set_value' : 'add_value';
      const effect = {
        type: effectType,
        extension: cleanText(rawEffect.extension, 40) || extId,
        field: cleanText(rawEffect.field, 40) || 'valor',
        amountField: cleanText(rawEffect.amountField, 40),
        valueField: cleanText(rawEffect.valueField, 40),
        amount: Number.isFinite(Number(rawEffect.amount)) ? round3(Number(rawEffect.amount), 0) : 0,
      };
      const title = cleanText(rawNode.title, 60) || kind;
      EXTENSION_NODE_DEFS.set(kind, {
        kind,
        category: 'action',
        label: cleanText(rawNode.label, 60) || title,
        title,
        description: cleanText(rawNode.description, 240),
        color: cleanText(rawNode.color, 20) || '#b8e5cf',
        summary: cleanText(rawNode.summary, 120),
        fields,
        effect,
        extensionId: extId,
        extensionName: extName,
      });
    }
  }
  return [...EXTENSION_NODE_DEFS.keys()];
}

export function captureExtensionRuleNodes() {
  const byExtension = new Map();
  for (const def of EXTENSION_NODE_DEFS.values()) {
    if (!byExtension.has(def.extensionId)) {
      byExtension.set(def.extensionId, { id: def.extensionId, name: def.extensionName, nodes: [] });
    }
    byExtension.get(def.extensionId).nodes.push({
      kind: def.kind,
      title: def.title,
      label: def.label,
      description: def.description,
      color: def.color,
      summary: def.summary,
      fields: def.fields.map((f) => ({ ...f, options: f.options ? f.options.map((o) => ({ ...o })) : undefined })),
      effect: { ...def.effect },
    });
  }
  return [...byExtension.values()];
}

export function restoreExtensionRuleNodes(snapshot) {
  return setExtensionRuleNodes(snapshot);
}

export function defaultRuleConfig(kind) {
  if (EXTENSION_NODE_DEFS.has(kind)) {
    const meta = EXTENSION_NODE_DEFS.get(kind);
    const out = {};
    for (const field of meta.fields) out[field.name] = field.default;
    return out;
  }
  switch (kind) {
    case 'event_start': return {};
    case 'event_input': return { action: 'jump' };
    case 'event_contact': return { target: '' };
    case 'event_timer': return { seconds: 1, repeat: false };
    case 'condition_variable': return { variable: 'puntos', op: '>=', value: 0 };
    case 'action_move': return { target: '@controlled', dx: 1, dy: 0 };
    case 'action_score': return { variable: 'puntos', amount: 1 };
    case 'action_spawn_prefab': return { prefab: '', dx: 1, dy: 0 };
    case 'action_change_scene': return { scene: '' };
    default: return {};
  }
}

export function normalizeRuleConfig(kind, raw) {
  if (EXTENSION_NODE_DEFS.has(kind)) {
    const meta = EXTENSION_NODE_DEFS.get(kind);
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const out = {};
    for (const field of meta.fields) {
      const value = src[field.name] !== undefined ? src[field.name] : field.default;
      if (field.type === 'number') {
        let n = Number(value);
        if (!Number.isFinite(n)) n = Number(field.default) || 0;
        n = round3(n, 0);
        if (field.min !== undefined) n = Math.max(field.min, n);
        if (field.max !== undefined) n = Math.min(field.max, n);
        out[field.name] = n;
      } else if (field.type === 'checkbox') {
        out[field.name] = !!(value === true || value === 1 || value === 'true' || value === 'on');
      } else if (field.type === 'select') {
        const s = String(value ?? '');
        out[field.name] = field.options.some((o) => o.value === s) ? s : field.options[0].value;
      } else {
        out[field.name] = cleanText(value, 80);
      }
    }
    return out;
  }
  const def = defaultRuleConfig(kind);
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  switch (kind) {
    case 'event_start':
      return {};
    case 'event_input':
      return { action: PROJECT_ACTIONS.includes(src.action) ? src.action : def.action };
    case 'event_contact':
      return { target: cleanText(src.target, 60) };
    case 'event_timer':
      return {
        seconds: clamp(round3(src.seconds, def.seconds), 0, 3600),
        repeat: !!src.repeat,
      };
    case 'condition_variable':
      return {
        variable: cleanVariableName(src.variable, def.variable),
        op: RULE_OPERATORS.includes(src.op) ? src.op : def.op,
        value: round3(src.value, def.value),
      };
    case 'action_move':
      return {
        target: cleanText(src.target ?? src.object, 60) || '@controlled',
        dx: round3(src.dx ?? src.x, def.dx),
        dy: round3(src.dy ?? src.y, def.dy),
      };
    case 'action_score':
      return {
        variable: cleanVariableName(src.variable, def.variable),
        amount: round3(src.amount ?? src.value, def.amount),
      };
    case 'action_spawn_prefab':
      return {
        prefab: cleanText(src.prefab ?? src.prefabId, 60),
        dx: round3(src.dx ?? src.x, def.dx),
        dy: round3(src.dy ?? src.y, def.dy),
      };
    case 'action_change_scene':
      return { scene: cleanText(src.scene ?? src.sceneId, 60) };
    default:
      return { ...def };
  }
}

export function normalizeRuleVariables(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const name = cleanVariableName(key, '');
    if (!name) continue;
    const n = Number(value);
    if (!Number.isFinite(n)) continue;
    out[name] = round3(n, 0);
  }
  return out;
}

export function normalizeRuleGraphState(raw) {
  const nodes = [];
  const ids = new Set();
  const sourceNodes = Array.isArray(raw?.nodes) ? raw.nodes : [];
  for (const item of sourceNodes) {
    if (!item || typeof item !== 'object') continue;
    const id = cleanText(item.id, 60);
    if (!id || ids.has(id)) continue;
    ids.add(id);
    const kind = typeof item.kind === 'string' && item.kind.trim() ? item.kind.trim() : 'custom';
    const node = {
      id,
      title: cleanText(item.title, 60) || id,
      kind,
      x: finite(item.x, 20),
      y: finite(item.y, 20),
    };
    if (isRuleNodeKind(kind)) node.config = normalizeRuleConfig(kind, item.config);
    else if (isRuleLikeKind(kind)) node.config = normalizeRuleConfig(kind, item.config);
    else if (kind.startsWith('extension_') && item.config && typeof item.config === 'object' && !Array.isArray(item.config)) {
      // Nodo de una extensión desactivada: se conserva su configuración para
      // que al reactivarla vuelva a funcionar tal como estaba.
      try { node.config = JSON.parse(JSON.stringify(item.config)); }
      catch (err) { node.config = { ...item.config }; }
    }
    nodes.push(node);
  }
  const edges = [];
  const sourceEdges = Array.isArray(raw?.edges) ? raw.edges : [];
  for (const edge of sourceEdges) {
    if (!edge || typeof edge !== 'object') continue;
    const a = cleanText(edge.a, 60);
    const b = cleanText(edge.b, 60);
    if (!a || !b || a === b || !ids.has(a) || !ids.has(b)) continue;
    edges.push({ a, b });
  }
  return { nodes, edges, variables: normalizeRuleVariables(raw?.variables) };
}

export function ruleNodeSummary(node) {
  if (!node || !isRuleNodeKind(node.kind)) return 'nodo libre';
  if (EXTENSION_NODE_DEFS.has(node.kind)) {
    const meta = EXTENSION_NODE_DEFS.get(node.kind);
    const cfg = normalizeRuleConfig(node.kind, node.config);
    if (meta.summary) return meta.summary.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => String(cfg[key] ?? ''));
    const parts = meta.fields.map((field) => `${field.label}: ${cfg[field.name]}`);
    return parts.length ? `${meta.title} · ${parts.join(' · ')}` : meta.title;
  }
  const cfg = normalizeRuleConfig(node.kind, node.config);
  switch (node.kind) {
    case 'event_start': return 'Al iniciar';
    case 'event_input': return `Entrada: ${cfg.action}`;
    case 'event_contact': return `Contacto: ${cfg.target || 'sin objeto'}`;
    case 'event_timer': return `Cada ${cfg.seconds} s${cfg.repeat ? ' (repite)' : ''}`;
    case 'condition_variable': return `Si ${cfg.variable} ${cfg.op} ${cfg.value}`;
    case 'action_move': return `Mover ${cfg.target === '@controlled' ? 'controlado' : (cfg.target || 'objeto')} (${cfg.dx}, ${cfg.dy})`;
    case 'action_score': return `${cfg.variable} ${cfg.amount >= 0 ? '+' : ''}${cfg.amount}`;
    case 'action_spawn_prefab': return `Crear prefab ${cfg.prefab || '—'}`;
    case 'action_change_scene': return `Escena → ${cfg.scene || '—'}`;
    default: return 'regla';
  }
}

export function compareRuleValue(op, left, right) {
  const a = finite(left, 0);
  const b = finite(right, 0);
  switch (op) {
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    case '==': return Math.abs(a - b) < 1e-9;
    case '!=': return Math.abs(a - b) >= 1e-9;
    default: return false;
  }
}

function refMatches(list, ref) {
  const wanted = cleanText(ref, 80);
  if (!wanted) return null;
  const lower = wanted.toLowerCase();
  return (list || []).find((item) => item && (String(item.id || '') === wanted || String(item.name || '').trim().toLowerCase() === lower)) || null;
}

function edgeKeyOf(a, b) {
  return `${a}->${b}`;
}

export function validateRuleGraph(rawState, context = {}) {
  const state = normalizeRuleGraphState(rawState);
  const issues = [];
  const invalidEdgeKeys = new Set();
  const invalidNodeIds = new Set();
  const nodesById = new Map(state.nodes.map((node) => [node.id, node]));
  const ruleNodes = state.nodes.filter((node) => isRuleNodeKind(node.kind) || isRuleLikeKind(node.kind));
  if (!ruleNodes.length) {
    return { ok: true, valid: true, issues: [], invalidEdgeKeys: [], invalidNodeIds: [] };
  }
  const ctx = context && typeof context === 'object' ? context : {};
  const objectsList = Array.isArray(ctx.objects) ? ctx.objects
    : Array.isArray(ctx.allObjects) ? ctx.allObjects
      : Array.isArray(ctx.sceneObjects) ? ctx.sceneObjects : null;
  const prefabsList = Array.isArray(ctx.prefabs) ? ctx.prefabs : null;
  const scenesList = Array.isArray(ctx.scenes) ? ctx.scenes : null;
  const addIssue = (message, extra = {}) => {
    issues.push({ severity: 'error', message, ...extra });
  };
  const addNodeIssue = (nodeId, message) => {
    invalidNodeIds.add(nodeId);
    addIssue(message, { nodeId });
  };
  const addEdgeIssue = (key, message) => {
    invalidEdgeKeys.add(key);
    addIssue(message, { edgeKey: key });
  };

  for (const node of ruleNodes) {
    const title = node.title || node.id;
    if (!isRuleNodeKind(node.kind)) {
      addNodeIssue(node.id, `«${title}» usa un tipo de regla desconocido (${node.kind}).`);
      continue;
    }
    const cfg = normalizeRuleConfig(node.kind, node.config);
    switch (node.kind) {
      case 'event_input':
        if (!PROJECT_ACTIONS.includes(cfg.action)) addNodeIssue(node.id, `La entrada «${title}» no tiene una acción válida.`);
        break;
      case 'event_contact':
        if (!cfg.target) addNodeIssue(node.id, `El contacto «${title}» necesita un objeto objetivo.`);
        else {
          if (ctx.controlledId && cfg.target === ctx.controlledId) addNodeIssue(node.id, `El contacto «${title}» debe apuntar a otro objeto distinto del controlado.`);
          if (objectsList && !refMatches(objectsList, cfg.target)) addNodeIssue(node.id, `El contacto «${title}» apunta a un objeto que no existe: ${cfg.target}.`);
        }
        break;
      case 'event_timer':
        if (!(cfg.seconds > 0)) addNodeIssue(node.id, `El temporizador «${title}» necesita un tiempo mayor que 0.`);
        break;
      case 'condition_variable':
        if (!cfg.variable) addNodeIssue(node.id, `La condición «${title}» necesita una variable.`);
        if (!RULE_OPERATORS.includes(cfg.op)) addNodeIssue(node.id, `La condición «${title}» tiene un operador inválido.`);
        break;
      case 'action_move':
        if (!cfg.target) addNodeIssue(node.id, `El movimiento «${title}» necesita un objeto.`);
        else {
          if (cfg.target !== '@controlled' && objectsList && !refMatches(objectsList, cfg.target)) addNodeIssue(node.id, `El movimiento «${title}» apunta a un objeto que no existe: ${cfg.target}.`);
          if (!cfg.dx && !cfg.dy) addNodeIssue(node.id, `El movimiento «${title}» tiene desplazamiento 0.`);
        }
        break;
      case 'action_score':
        if (!cfg.variable) addNodeIssue(node.id, `La puntuación «${title}» necesita una variable.`);
        break;
      case 'action_spawn_prefab':
        if (!cfg.prefab) addNodeIssue(node.id, `La acción «${title}» necesita un prefab.`);
        else if (prefabsList && !refMatches(prefabsList, cfg.prefab)) addNodeIssue(node.id, `El prefab «${cfg.prefab}» de «${title}» no existe en el proyecto.`);
        break;
      case 'action_change_scene':
        if (!cfg.scene) addNodeIssue(node.id, `La acción «${title}» necesita una escena de destino.`);
        else if (scenesList && !refMatches(scenesList, cfg.scene)) addNodeIssue(node.id, `La escena «${cfg.scene}» de «${title}» no existe en el proyecto.`);
        break;
      default:
        if (EXTENSION_NODE_DEFS.has(node.kind)) {
          const fields = EXTENSION_NODE_DEFS.get(node.kind).fields;
          for (const field of fields) {
            if (field.type === 'number' && !Number.isFinite(Number(cfg[field.name]))) {
              addNodeIssue(node.id, `La regla «${title}» necesita un número en «${field.label}».`);
            }
          }
        }
        break;
    }
  }

  const ruleEdges = [];
  for (const edge of state.edges) {
    const key = edgeKeyOf(edge.a, edge.b);
    const a = nodesById.get(edge.a);
    const b = nodesById.get(edge.b);
    const aRule = a && (isRuleNodeKind(a.kind) || isRuleLikeKind(a.kind));
    const bRule = b && (isRuleNodeKind(b.kind) || isRuleLikeKind(b.kind));
    if (!aRule && !bRule) continue;
    if (!a || !b) {
      addEdgeIssue(key, 'Conexión inválida: apunta a un nodo inexistente.');
      continue;
    }
    if (aRule !== bRule) {
      addEdgeIssue(key, `Conexión inválida: «${a.title || a.id}» y «${b.title || b.id}» no son ambos nodos de reglas.`);
      continue;
    }
    if (isEventRuleKind(b.kind)) {
      addEdgeIssue(key, `Conexión inválida: «${b.title || b.id}» es un evento y no puede recibir conexiones.`);
      continue;
    }
    ruleEdges.push({ edge, a, b, key });
  }

  // Un ciclo en la cadena de reglas hace que la ejecución no termine.
  const adjacency = new Map();
  for (const item of ruleEdges) {
    if (!adjacency.has(item.a.id)) adjacency.set(item.a.id, []);
    adjacency.get(item.a.id).push(item.b.id);
  }
  const reaches = (from, target) => {
    const seen = new Set();
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === target) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const next of adjacency.get(cur) || []) stack.push(next);
    }
    return false;
  };
  for (const item of ruleEdges) {
    if (reaches(item.b.id, item.a.id)) {
      addEdgeIssue(item.key, `Conexión inválida: ciclo entre «${item.a.title || item.a.id}» y «${item.b.title || item.b.id}».`);
    }
  }

  const validAdjacency = new Map();
  for (const item of ruleEdges) {
    if (invalidEdgeKeys.has(item.key)) continue;
    if (!validAdjacency.has(item.a.id)) validAdjacency.set(item.a.id, []);
    validAdjacency.get(item.a.id).push(item.b.id);
  }
  const reachable = new Set();
  const queue = [];
  for (const node of ruleNodes) {
    if (isEventRuleKind(node.kind)) {
      reachable.add(node.id);
      queue.push(node.id);
    }
  }
  while (queue.length) {
    const id = queue.shift();
    for (const next of validAdjacency.get(id) || []) {
      if (reachable.has(next)) continue;
      reachable.add(next);
      queue.push(next);
    }
  }
  for (const node of ruleNodes) {
    const title = node.title || node.id;
    const outs = validAdjacency.get(node.id) || [];
    if (isEventRuleKind(node.kind)) {
      if (!outs.length) addNodeIssue(node.id, `El evento «${title}» no tiene ninguna acción conectada.`);
    } else {
      if (!reachable.has(node.id)) addNodeIssue(node.id, `«${title}» no está conectado a ningún evento.`);
      if (node.kind === 'condition_variable' && !outs.length) {
        addNodeIssue(node.id, `La condición «${title}» no continúa con ninguna acción.`);
      }
    }
  }

  return {
    ok: issues.length === 0,
    valid: issues.length === 0,
    issues,
    invalidEdgeKeys: [...invalidEdgeKeys],
    invalidNodeIds: [...invalidNodeIds],
  };
}

function readInputActions(input) {
  const src = input && typeof input === 'object' ? input : {};
  const x = finite(src.x, 0);
  const y = finite(src.y, 0);
  return {
    left: x <= -0.25,
    right: x >= 0.25,
    up: y <= -0.25,
    down: y >= 0.25,
    jump: !!src.jump,
  };
}

function objectColliderSize(object) {
  const col = object && object.collider && typeof object.collider === 'object' ? object.collider : null;
  if (!col) return { width: 1, height: 1 };
  const width = clamp(finite(col.width, 1), 0.1, 8);
  const height = clamp(finite(col.height, 1), 0.1, 8);
  return { width, height };
}

export class VisualRuleRuntime {
  constructor(graphState, options = {}) {
    this.graphState = normalizeRuleGraphState(graphState);
    this.options = options;
    this.variables = normalizeRuleVariables(this.graphState.variables);
    this.ruleNodes = new Map();
    this.validation = validateRuleGraph(this.graphState);
    for (const node of this.graphState.nodes) {
      if (!isRuleNodeKind(node.kind)) continue;
      this.ruleNodes.set(node.id, {
        ...node,
        config: normalizeRuleConfig(node.kind, node.config),
      });
    }
    this.startNodes = [];
    this.inputNodes = [];
    this.contactNodes = [];
    this.timerNodes = [];
    for (const node of this.ruleNodes.values()) {
      if (node.kind === 'event_start') this.startNodes.push(node);
      else if (node.kind === 'event_input') this.inputNodes.push(node);
      else if (node.kind === 'event_contact') this.contactNodes.push(node);
      else if (node.kind === 'event_timer') this.timerNodes.push(node);
    }
    const invalidEdges = new Set(this.validation.invalidEdgeKeys);
    const adjacency = new Map();
    for (const edge of this.graphState.edges) {
      const key = edgeKeyOf(edge.a, edge.b);
      if (invalidEdges.has(key)) continue;
      const a = this.ruleNodes.get(edge.a);
      const b = this.ruleNodes.get(edge.b);
      if (!a || !b || isEventRuleKind(b.kind)) continue;
      if (!adjacency.has(a.id)) adjacency.set(a.id, []);
      adjacency.get(a.id).push(b.id);
    }
    this.adjacency = adjacency;
    this.time = 0;
    this.sceneId = '';
    this.sceneTransitions = 0;
    this.sceneState = this._newSceneState();
    this.activeUntil = new Map();
    this.pendingSceneChange = '';
    this.trace = [];
  }

  _newSceneState() {
    return {
      contacts: new Map(),
      timers: new Map(),
      prevInput: new Map(),
    };
  }

  getVariables() {
    return { ...this.variables };
  }

  getVariable(name) {
    const value = Number(this.variables[name]);
    return Number.isFinite(value) ? value : 0;
  }

  setVariable(name, value) {
    const key = cleanVariableName(name, '');
    const n = Number(value);
    if (!key || !Number.isFinite(n)) return false;
    this.variables[key] = round3(n, 0);
    return true;
  }

  getActiveNodeIds(time = this.time) {
    const now = finite(time, this.time);
    const out = [];
    for (const [id, until] of this.activeUntil) {
      if (until >= now) out.push(id);
    }
    return out;
  }

  _markActive(id) {
    this.activeUntil.set(id, this.time + RULE_ACTIVE_SECONDS);
  }

  _trace(nodeId, phase, ok) {
    this.trace.push({ nodeId, phase, ok: !!ok, time: this.time });
    if (this.trace.length > RUNTIME_TRACE_LIMIT) this.trace.shift();
  }

  _sceneIdOf(env) {
    try {
      const id = typeof env?.getSceneId === 'function' ? env.getSceneId() : env?.sceneId;
      return id ? String(id) : '';
    } catch (err) {
      return '';
    }
  }

  start(env) {
    this.time = 0;
    this.sceneId = this._sceneIdOf(env);
    this.sceneState = this._newSceneState();
    this.pendingSceneChange = '';
    this._fireStartEvents(env);
    this._settleSceneChanges(env);
    return true;
  }

  enterScene(env) {
    const nextId = this._sceneIdOf(env);
    if (nextId) this.sceneId = nextId;
    this.sceneState = this._newSceneState();
    this.pendingSceneChange = '';
    this._fireStartEvents(env);
    this._settleSceneChanges(env);
    return true;
  }

  step(dt, env) {
    const delta = Math.max(0, Number(dt) || 0);
    if (delta <= 0) return false;
    this.time += delta;
    for (const [id, until] of [...this.activeUntil]) {
      if (until < this.time) this.activeUntil.delete(id);
    }
    const sceneAtStart = this.sceneId || this._sceneIdOf(env);

    for (const node of this.timerNodes) {
      const cfg = node.config;
      const seconds = Math.max(0.05, finite(cfg.seconds, 1));
      let rec = this.sceneState.timers.get(node.id);
      if (!rec) {
        rec = { elapsed: 0, fired: false };
        this.sceneState.timers.set(node.id, rec);
      }
      if (!cfg.repeat && rec.fired) continue;
      rec.elapsed += delta;
      if (rec.elapsed + 1e-9 >= seconds) {
        if (cfg.repeat) rec.elapsed = rec.elapsed % seconds;
        else rec.fired = true;
        this._triggerEventNode(node, env);
        this._settleSceneChanges(env);
        if (this._sceneIdOf(env) !== sceneAtStart) return true;
      }
    }

    const inputActions = readInputActions(typeof env?.getInput === 'function' ? env.getInput() : null);
    let inputChangedScene = false;
    for (const node of this.inputNodes) {
      const action = node.config.action;
      const down = !!inputActions[action];
      const was = !!this.sceneState.prevInput.get(action);
      if (down && !was) {
        this._triggerEventNode(node, env);
        this._settleSceneChanges(env);
        if (this._sceneIdOf(env) !== sceneAtStart) { inputChangedScene = true; break; }
      }
    }
    this.sceneState.prevInput = new Map(Object.entries(inputActions));
    if (inputChangedScene) return true;

    for (const node of this.contactNodes) {
      const inside = this._contactInside(node, env);
      const was = !!this.sceneState.contacts.get(node.id);
      if (inside) this.sceneState.contacts.set(node.id, true);
      else this.sceneState.contacts.delete(node.id);
      if (inside && !was) {
        this._triggerEventNode(node, env);
        this._settleSceneChanges(env);
        if (this._sceneIdOf(env) !== sceneAtStart) return true;
      }
    }
    return true;
  }

  _contactInside(node, env) {
    const targetRef = node.config.target;
    if (!targetRef) return false;
    const getControlled = typeof env?.getControlledId === 'function' ? env.getControlledId : () => env?.controlledId;
    const controlledId = String(getControlled() || '');
    if (!controlledId) return false;
    const objects = typeof env?.getSceneObjects === 'function' ? env.getSceneObjects() : [];
    const target = refMatches(objects, targetRef);
    if (!target || target.id === controlledId) return false;
    const visible = typeof env?.getVisibleIds === 'function' ? env.getVisibleIds() : null;
    if (visible && (typeof visible.has === 'function') && (!visible.has(target.id) || !visible.has(controlledId))) return false;
    const positions = typeof env?.getPositions === 'function' ? env.getPositions() : null;
    if (!positions || typeof positions.get !== 'function') return false;
    const cp = positions.get(controlledId);
    const tp = positions.get(target.id);
    if (!cp || !tp) return false;
    const controlled = refMatches(objects, controlledId);
    const cSize = objectColliderSize(controlled);
    const tSize = objectColliderSize(target);
    const overlapX = Math.abs(cp.x - tp.x) <= (cSize.width + tSize.width) / 2 + 0.05;
    const overlapY = Math.abs(cp.y - tp.y) <= (cSize.height + tSize.height) / 2 + 0.05;
    return overlapX && overlapY;
  }

  _fireStartEvents(env) {
    for (const node of this.startNodes) {
      this._triggerEventNode(node, env);
    }
  }

  _settleSceneChanges(env) {
    let guard = 0;
    while (this.pendingSceneChange && guard < RUNTIME_SCENE_CHANGE_LIMIT) {
      guard++;
      const ref = this.pendingSceneChange;
      this.pendingSceneChange = '';
      const before = this._sceneIdOf(env);
      let ok = false;
      try {
        ok = typeof env?.changeScene === 'function' ? !!env.changeScene(ref) : false;
      } catch (err) {
        ok = false;
      }
      const after = this._sceneIdOf(env);
      if (!ok || !after || after === before) break;
      this.sceneId = after;
      this.sceneTransitions++;
      this.sceneState = this._newSceneState();
      this._fireStartEvents(env);
    }
    if (guard >= RUNTIME_SCENE_CHANGE_LIMIT) this.pendingSceneChange = '';
  }

  _triggerEventNode(node, env) {
    if (!node || !this.ruleNodes.has(node.id)) return false;
    this._markActive(node.id);
    this._trace(node.id, 'event', true);
    const visited = new Set([node.id]);
    this._walk(node.id, env, visited, 0);
    return true;
  }

  _walk(fromId, env, visited, depth) {
    if (depth > 64) return;
    for (const nextId of this.adjacency.get(fromId) || []) {
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const node = this.ruleNodes.get(nextId);
      if (!node || isEventRuleKind(node.kind)) continue;
      this._markActive(nextId);
      if (node.kind === 'condition_variable') {
        const pass = this._evalCondition(node);
        this._trace(nextId, 'condition', pass);
        if (pass) this._walk(nextId, env, visited, depth + 1);
        continue;
      }
      const ok = this._runAction(node, env);
      this._trace(nextId, 'action', ok);
      this._walk(nextId, env, visited, depth + 1);
    }
  }

  _evalCondition(node) {
    const cfg = node.config;
    return compareRuleValue(cfg.op, this.getVariable(cfg.variable), cfg.value);
  }

  _runAction(node, env) {
    const cfg = node.config;
    switch (node.kind) {
      case 'action_score':
        this.variables[cfg.variable] = round3(this.getVariable(cfg.variable) + cfg.amount, 0);
        return true;
      case 'action_move': {
        const controlled = typeof env?.getControlledId === 'function' ? env.getControlledId() : env?.controlledId;
        const target = !cfg.target || cfg.target === '@controlled' ? controlled : cfg.target;
        if (!target || typeof env?.moveObject !== 'function') return false;
        return !!env.moveObject(target, cfg.dx, cfg.dy);
      }
      case 'action_spawn_prefab': {
        if (!cfg.prefab || typeof env?.spawnPrefab !== 'function') return false;
        let base = null;
        if (typeof env?.getControlledId === 'function' && typeof env?.getPositions === 'function') {
          const positions = env.getPositions();
          const controlled = env.getControlledId();
          if (positions && controlled && typeof positions.get === 'function') base = positions.get(controlled) || null;
        }
        if (!base && typeof env?.getSpawnBase === 'function') {
          try { base = env.getSpawnBase(); } catch (err) { base = null; }
        }
        const x = round3((base?.x ?? 0) + cfg.dx, 0);
        const y = round3((base?.y ?? 0) + cfg.dy, 0);
        return !!env.spawnPrefab(cfg.prefab, { x, y });
      }
      case 'action_change_scene':
        if (!cfg.scene) return false;
        this.pendingSceneChange = cfg.scene;
        return true;
      default:
        if (EXTENSION_NODE_DEFS.has(node.kind)) return this._runExtensionAction(node, env);
        return true;
    }
  }

  _runExtensionAction(node, env) {
    const meta = EXTENSION_NODE_DEFS.get(node.kind);
    if (!meta || !meta.effect) return false;
    const cfg = normalizeRuleConfig(node.kind, node.config);
    const effect = meta.effect;
    const extensionId = effect.extension || meta.extensionId;
    const field = effect.field || 'valor';
    let amount = effect.amount;
    if (effect.type === 'set_value') {
      if (effect.valueField) amount = Number(cfg[effect.valueField]);
      else if (effect.amountField) amount = Number(cfg[effect.amountField]);
      else if (cfg.value !== undefined) amount = Number(cfg.value);
    } else if (effect.amountField) {
      amount = Number(cfg[effect.amountField]);
    } else if (cfg.amount !== undefined) {
      amount = Number(cfg.amount);
    }
    if (!Number.isFinite(amount)) amount = 0;
    let data = null;
    if (typeof env?.getExtensionData === 'function') {
      try { data = env.getExtensionData(); } catch (err) { data = null; }
    } else if (env && env.extensionData && typeof env.extensionData === 'object') {
      data = env.extensionData;
    }
    if (!data || typeof data !== 'object') return false;
    if (!data[extensionId] || typeof data[extensionId] !== 'object') data[extensionId] = {};
    const current = Number(data[extensionId][field]);
    const base = Number.isFinite(current) ? current : 0;
    data[extensionId][field] = round3(effect.type === 'set_value' ? amount : base + amount, 0);
    return true;
  }
}

export function createRuleRuntime(graphState, options = {}) {
  return new VisualRuleRuntime(graphState, options);
}
