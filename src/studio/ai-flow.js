// Flujo de trabajo con IA de Void2D Studio: un objetivo se envía a la IA
// configurada (FreeMilk, FreeBuff u otra a través de /api/ai), la IA responde
// con { reply, commands, done } y el motor ejecuta cada orden en la consola o
// en el puente de IA, le devuelve los resultados estructurados y repite hasta
// terminar o alcanzar los límites. Guarda una versión antes de empezar y el
// proyecto después de cada paso.
import { CONSOLE_COMMANDS, commandUsages, findCommand } from '../editor/console-commands.js';
import { AI_PROVIDERS, COMMAND_DEFS } from './ai-bridge.js';

export const AI_FLOW_LIMITS = Object.freeze({
  maxSteps: 12,
  maxCommandsPerStep: 24,
  maxRepeatedErrors: 2,
  maxErrorSteps: 3,
  maxReplyChars: 4000,
  maxResponseChars: 60000,
  maxDataChars: 700,
  maxChangedChars: 400,
});

// Cada proveedor recibe instrucciones de formato propias; la lectura acepta
// el JSON directo, dentro de un bloque de código o rodeado de texto.
export const AI_FLOW_PROFILES = Object.freeze({
  freemilk: {
    id: 'freemilk',
    name: 'FreeMilk',
    instructions: 'FreeMilk: responde solo con el objeto JSON directo, sin markdown ni texto adicional.',
  },
  freebuff: {
    id: 'freebuff',
    name: 'FreeBuff',
    instructions: 'FreeBuff: si envuelves la respuesta, usa un único bloque ```json ... ``` con el JSON completo y nada de texto fuera del bloque.',
  },
  custom: {
    id: 'custom',
    name: 'Otra IA',
    instructions: 'Otra IA compatible OpenAI: responde solo con el objeto JSON (o dentro de un bloque ```json```), sin explicaciones fuera de él.',
  },
});

export function getFlowProfile(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  return AI_FLOW_PROFILES[id] || AI_FLOW_PROFILES.custom;
}

export function normalizeFlowProvider(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  return AI_PROVIDERS.some((p) => p.id === id) ? id : 'freemilk';
}

function cleanText(value, max = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function tryParseJson(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  try {
    let obj = JSON.parse(text);
    if (typeof obj === 'string' && /^[{\[]/.test(obj.trim())) {
      try { obj = JSON.parse(obj); } catch (err) { /* dejar string */ }
    }
    return obj;
  } catch (err) {
    return null;
  }
}

// Devuelve el índice del cierre del objeto JSON que empieza en start,
// respetando cadenas y escapes; -1 si no se cierra.
function objectEndAt(source, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function collectJsonCandidates(raw) {
  const source = String(raw ?? '').slice(0, AI_FLOW_LIMITS.maxResponseChars);
  const candidates = [source.trim()];
  const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  let match;
  while ((match = fence.exec(source))) {
    const body = String(match[1] || '').trim();
    if (body) candidates.push(body);
  }
  for (let i = 0; i < source.length; i++) {
    if (source[i] !== '{') continue;
    const end = objectEndAt(source, i);
    if (end > i) candidates.push(source.slice(i, end + 1).trim());
    if (candidates.length > 40) break;
  }
  return candidates;
}

function looksLikeFlowPayload(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  return [
    'reply', 'message', 'mensaje', 'response', 'text', 'content',
    'commands', 'actions', 'orders', 'ordenes', 'comandos',
    'done', 'finished', 'complete', 'completed', 'terminado',
  ].some((key) => Object.prototype.hasOwnProperty.call(obj, key));
}

export function normalizeFlowCommands(raw, limit = AI_FLOW_LIMITS.maxCommandsPerStep) {
  let list = raw;
  if (typeof list === 'string') {
    const parsed = tryParseJson(list);
    list = Array.isArray(parsed) ? parsed : null;
  }
  if (list && typeof list === 'object' && !Array.isArray(list)) {
    if (Object.prototype.hasOwnProperty.call(list, 'command') || Object.prototype.hasOwnProperty.call(list, 'cmd')) list = [list];
    else list = null;
  }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (out.length >= limit) break;
    if (typeof item === 'string') {
      const line = cleanText(item, 400);
      if (line) out.push({ command: 'console', args: { line } });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const command = cleanText(item.command || item.cmd || item.action || item.tool || item.name, 40);
    if (!command) continue;
    let args = null;
    if (typeof item.args === 'string') args = { line: item.args };
    else if (Array.isArray(item.args)) {
      args = {
        line: item.args
          .map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : String(v)))
          .join(' '),
      };
    } else if (item.args && typeof item.args === 'object') args = item.args;
    else if (item.params && typeof item.params === 'object' && !Array.isArray(item.params)) args = item.params;
    else if (item.arguments && typeof item.arguments === 'object' && !Array.isArray(item.arguments)) args = item.arguments;
    if (!args) {
      args = {};
      for (const [key, value] of Object.entries(item)) {
        if (['command', 'cmd', 'action', 'tool', 'name', 'args', 'params', 'arguments'].includes(key)) continue;
        if (value !== undefined && typeof value !== 'function') args[key] = value;
      }
    }
    let cloned;
    try { cloned = JSON.parse(JSON.stringify(args)); } catch (err) { cloned = {}; }
    out.push({ command, args: cloned && typeof cloned === 'object' && !Array.isArray(cloned) ? cloned : {} });
  }
  return out;
}

export function parseFlowResponse(raw, providerId = 'freemilk') {
  const profile = getFlowProfile(providerId);
  const source = String(raw ?? '').trim();
  if (!source) throw new Error(`La respuesta de ${profile.name} está vacía.`);
  let payload = null;
  for (const candidate of collectJsonCandidates(source)) {
    const obj = tryParseJson(candidate);
    if (looksLikeFlowPayload(obj)) { payload = obj; break; }
  }
  if (!payload) {
    throw new Error(`La respuesta de ${profile.name} no contiene un JSON válido con { reply, commands }.`);
  }
  const reply = firstString(
    payload.reply, payload.message, payload.mensaje, payload.response, payload.text, payload.content,
  ).slice(0, AI_FLOW_LIMITS.maxReplyChars);
  let rawCommands = payload.commands ?? payload.orders ?? payload.ordenes ?? payload.actions ?? payload.comandos;
  if (rawCommands === undefined && payload.cmd) rawCommands = [payload];
  const commands = normalizeFlowCommands(rawCommands ?? [], AI_FLOW_LIMITS.maxCommandsPerStep);
  const doneFlag = [payload.done, payload.finished, payload.complete, payload.completed, payload.terminado, payload.final]
    .some((v) => v === true || v === 'true' || v === 1);
  if (!reply && !commands.length && !doneFlag) {
    throw new Error(`La respuesta de ${profile.name} no trae reply ni commands.`);
  }
  return { reply, commands, done: doneFlag, provider: profile.id };
}

export function buildConsoleCatalog() {
  return CONSOLE_COMMANDS.map((c) => ({
    name: c.name,
    usages: commandUsages(c.name),
    desc: c.desc,
    ...(c.example ? { example: c.example } : {}),
    ...(Array.isArray(c.aliases) && c.aliases.length ? { aliases: c.aliases.slice() } : {}),
  }));
}

export function buildManualFlowPrompt(messages, providerName = 'FreeBuff') {
  const name = cleanText(providerName, 40) || 'FreeBuff';
  const parts = [
    `[Void2D · Flujo IA manual sin clave ni URL · pega este prompt en ${name} y trae su respuesta JSON]`,
  ];
  for (const msg of Array.isArray(messages) ? messages : []) {
    const content = String(msg?.content ?? '').trim();
    if (content) parts.push(content);
  }
  parts.push('Responde solo con el JSON {"reply":"...","commands":[...],"done":false}.');
  return parts.join('\n\n');
}

const SYSTEM_PROMPT_CACHE = new Map();

export function buildFlowSystemPrompt(options = {}) {
  const providerId = normalizeFlowProvider(options.providerId);
  const maxCommands = Math.max(1, Number(options.maxCommands) || AI_FLOW_LIMITS.maxCommandsPerStep);
  const maxSteps = Math.max(1, Number(options.maxSteps) || AI_FLOW_LIMITS.maxSteps);
  const cacheKey = `${providerId}:${maxCommands}:${maxSteps}`;
  if (SYSTEM_PROMPT_CACHE.has(cacheKey)) return SYSTEM_PROMPT_CACHE.get(cacheKey);
  const profile = getFlowProfile(providerId);
  const catalog = Array.isArray(options.catalog) ? options.catalog : buildConsoleCatalog();
  const lines = [
    'Eres el operador autónomo de flujos de trabajo de Void2D Studio (motor 2D). Ejecutas el objetivo completo sin pedir confirmación al usuario.',
    profile.instructions,
    'Responde SIEMPRE con un único JSON con esta forma exacta:',
    '{"reply":"mensaje breve en español","commands":[{"command":"console","args":{"line":"orden exacta de la consola"}}],"done":false}',
    '- Cada orden de "commands" se ejecuta en orden en la consola del editor o en el puente de IA y su resultado (ok, message, changed, data) te vuelve en el siguiente mensaje junto al estado actualizado del proyecto.',
    '- Forma recomendada: {"command":"console","args":{"line":"<orden exacta>"}} usando una orden del catálogo con su sintaxis y ejemplo.',
    '- También se aceptan órdenes de consola directas: {"command":"<comando>","args":{"line":"<suborden y argumentos>"}} y herramientas del puente de IA.',
    `- Máximo ${maxCommands} órdenes por respuesta; el flujo admite ${maxSteps} pasos en total.`,
    '- Si una orden falla, corrige el error con otra orden en el siguiente paso usando el mensaje recibido.',
    '- Puedes crear y editar escenas, objetos, datos, mapa, UI, partículas, código y scripts con los comandos del catálogo.',
    '- Cuando el objetivo esté completo, responde con "done": true y "commands": []. No hagas preguntas.',
    '- No inventes comandos ni incluyas claves, tokens o secretos.',
    '',
    'CATÁLOGO DE LA CONSOLA (nombre: usos — descripción · ejemplo):',
  ];
  for (const c of catalog) {
    const uses = Array.isArray(c.usages) && c.usages.length ? c.usages.join(' · ') : c.name;
    lines.push(`- ${c.name}: ${uses} — ${c.desc}${c.example ? ` · ej.: ${c.example}` : ''}`);
  }
  const bridge = Object.entries(COMMAND_DEFS)
    .map(([id, def]) => `${id}: ${def.summary}`)
    .join(' | ');
  lines.push('', `HERRAMIENTAS DEL PUENTE DE IA en "command": ${bridge}.`);
  const prompt = lines.join('\n');
  SYSTEM_PROMPT_CACHE.set(cacheKey, prompt);
  return prompt;
}

function countUiNodes(node) {
  if (!node || typeof node !== 'object') return 0;
  const kids = Array.isArray(node.children) ? node.children : [];
  return 1 + kids.reduce((n, k) => n + countUiNodes(k), 0);
}

// Estado compacto del proyecto: lo suficiente para que la IA decida órdenes
// sin enviar el proyecto entero, y una línea de resumen comparable por paso.
export function flowProjectState(studio) {
  const game = studio?.game || null;
  const editor = studio?.editor || null;
  let ctx = {};
  try { ctx = studio?.aiBridge?.context?.() || {}; } catch (err) { ctx = {}; }
  const data = game?.data || {};
  const items = Object.keys(data.items || {});
  const recipes = Object.keys(data.recipes || {});
  const buildings = Object.keys(data.buildings || {});
  const enemies = Object.keys(data.enemies || {});
  let quests = [];
  try {
    quests = (game?.questManager?.list?.() || []).map((q) => `${q.id}:${q.title || q.id}`);
  } catch (err) { quests = []; }
  let scenes = [];
  let activeScene = null;
  try {
    const st = game?.getScene?.();
    if (st && Array.isArray(st.scenes)) {
      scenes = st.scenes.slice(0, 20).map((s) => ({
        id: s.id,
        nombre: s.name || s.id,
        objetos: Array.isArray(s.objects) ? s.objects.length : 0,
      }));
      activeScene = st.scenes.find((s) => s.id === st.activeSceneId) || st.scenes[0] || null;
    }
  } catch (err) { scenes = []; }
  const sceneDetail = activeScene ? {
    id: activeScene.id,
    controlado: activeScene.controlledId || '',
    objetos: (activeScene.objects || []).slice(0, 40).map((o) => ({
      id: o.id, nombre: o.name, frame: o.frame, x: o.x, y: o.y,
      visible: o.visible !== false, dialogo: o.dialogue || '',
    })),
  } : (ctx.escena2D || null);
  let dialogues = [];
  try {
    dialogues = (game?.getDialogues?.().dialogues || []).slice(0, 20).map((d) => ({ id: d.id, nombre: d.name }));
  } catch (err) { dialogues = []; }
  let ui = { layout: '—', nodos: 0, hud: [] };
  try {
    const raw = editor?.uiLayoutText;
    if (typeof raw === 'string' && raw.trim()) {
      const parsed = JSON.parse(raw);
      ui = {
        layout: String(parsed?.type || 'ui'),
        nodos: countUiNodes(parsed),
        hud: Array.isArray(editor.hudTargets) ? editor.hudTargets.slice(0, 12) : [],
      };
    }
  } catch (err) { /* layout no disponible */ }
  let physics = { colliders: 0, joints: 0 };
  try {
    const mp = editor?.getMapPhysicsState?.() || {};
    physics = {
      colliders: Array.isArray(mp.colliders) ? mp.colliders.length : 0,
      joints: Array.isArray(mp.joints) ? mp.joints.length : 0,
    };
  } catch (err) { /* física no disponible */ }
  let particles = [];
  try {
    particles = (game?.getParticlePresets?.() || []).slice(0, 16).map((p) => ({ id: p.id, nombre: p.name || p.id }));
  } catch (err) { particles = []; }
  let code = '';
  try { code = studio?.engineCode?.getCode?.() || ''; } catch (err) { code = ''; }
  const codeLines = code.trim() ? code.split('\n').length : 0;
  let chunks = 0;
  try { chunks = Number(game?.world?.chunks?.size) || 0; } catch (err) { chunks = 0; }
  const summary = {
    items: items.length,
    recetas: recipes.length,
    misiones: quests.length,
    edificios: buildings.length,
    enemigos: enemies.length,
    escenas: scenes.length,
    objetos: scenes.reduce((n, s) => n + (Number(s.objetos) || 0), 0),
    dialogos: dialogues.length,
    nodosUI: ui.nodos,
    particulas: particles.length,
    lineasCodigo: codeLines,
    colliders: physics.colliders,
    joints: physics.joints,
    chunks,
    tema: ctx.tema || studio?.ui?.theme || '',
  };
  return {
    proyecto: studio?.projectName || ctx.proyecto || 'Void2D',
    modo: game?.mode || 'colony',
    resumen: summary,
    datos: {
      items: items.slice(0, 50).map((id) => `${id}:${data.items[id]?.name || id}`),
      recetas: recipes.slice(0, 30),
      misiones: quests.slice(0, 20),
      edificios: buildings.slice(0, 30),
      enemigos: enemies.slice(0, 30),
    },
    escenas: scenes,
    escenaActiva: sceneDetail,
    dialogos: dialogues,
    mapa: {
      wang: ctx.wang || null,
      autotile: Array.isArray(ctx.autotile) ? ctx.autotile : [],
      colliders: physics.colliders,
      joints: physics.joints,
      chunks,
    },
    ui,
    particulas: particles,
    codigoMotor: {
      lineas: codeLines,
      activo: !!studio?.engineCode?.active,
      eventos: ctx.codigoMotor?.eventos || [],
      vista: code ? code.slice(0, 600) : '',
    },
    plantillasGaleria: Array.isArray(ctx.plantillasGaleria) ? ctx.plantillasGaleria : [],
    plantillasShader: Array.isArray(ctx.plantillasShader) ? ctx.plantillasShader : [],
  };
}

function fmtDiffValue(value) {
  if (value === undefined) return '—';
  if (value === null) return 'null';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

export function diffFlowState(before, after) {
  const changes = [];
  const a = before?.resumen || {};
  const b = after?.resumen || {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) {
      changes.push(`${key}: ${fmtDiffValue(a[key])} → ${fmtDiffValue(b[key])}`);
    }
  }
  if (before?.proyecto && after?.proyecto && before.proyecto !== after.proyecto) {
    changes.push(`proyecto: ${before.proyecto} → ${after.proyecto}`);
  }
  return changes.slice(0, 12);
}

function boundValue(value, max = AI_FLOW_LIMITS.maxDataChars) {
  if (value === undefined || value === null) return null;
  try {
    const json = JSON.stringify(value);
    if (json.length <= max) return value;
    return { resumen: `${json.slice(0, max)}…` };
  } catch (err) {
    return String(value).slice(0, max);
  }
}

function quoteConsoleToken(value) {
  const s = String(value);
  return /\s/.test(s) ? `"${s.replace(/"/g, "'")}"` : s;
}

export function consoleLineFromCommand(name, args) {
  const base = cleanText(name, 40).toLowerCase();
  if (!base) return '';
  if (typeof args === 'string') return `${base} ${args.trim()}`.trim();
  if (Array.isArray(args)) {
    return `${base} ${args.map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : quoteConsoleToken(v))).join(' ')}`.trim();
  }
  const a = args && typeof args === 'object' ? args : {};
  for (const key of ['line', 'order', 'orden', 'args', 'argumentos', 'text', 'texto']) {
    if (typeof a[key] === 'string' && a[key].trim()) {
      const value = a[key].trim();
      const first = value.split(/\s+/)[0].toLowerCase();
      const def = findCommand(base);
      if (first === base || (def?.aliases || []).includes(first)) return value;
      return `${base} ${value}`;
    }
  }
  const parts = [base];
  const subKey = ['action', 'accion', 'sub', 'op', 'operation', 'tipo', 'type']
    .find((key) => typeof a[key] === 'string' && a[key].trim());
  if (subKey) parts.push(a[subKey].trim());
  for (const key of Object.keys(a)) {
    if (key === subKey) continue;
    const value = a[key];
    if (value === undefined || value === null || value === false) continue;
    if (value === true) { parts.push(key); continue; }
    if (typeof value === 'string') parts.push(quoteConsoleToken(value));
    else if (typeof value === 'number') parts.push(String(value));
    else parts.push(`${key}=${JSON.stringify(value)}`);
  }
  return parts.join(' ').trim();
}

function runConsoleLine(studio, line, name) {
  const editor = studio?.editor || null;
  if (!editor || typeof editor.executeCommand !== 'function') {
    return { command: name, line, ok: false, message: 'La consola del editor no está disponible.', data: null, changed: null };
  }
  const res = editor.executeCommand(line);
  if (!res) return { command: name, line, ok: false, message: 'La orden de consola estaba vacía.', data: null, changed: null };
  return {
    command: name,
    line: res.line || line,
    consoleCommand: res.command || '',
    ok: res.ok !== false,
    message: String(res.message || ''),
    data: res.data !== undefined ? res.data : (res.info !== undefined ? res.info : null),
    changed: res.changed !== undefined ? res.changed : null,
  };
}

function normalizeBridgeResult(name, res) {
  if (res && typeof res === 'object') {
    const out = { command: name, ok: res.ok !== false, message: String(res.message || '') };
    if (res.data !== undefined) out.data = res.data;
    if (res.changed !== undefined) out.changed = res.changed;
    return out;
  }
  if (typeof res === 'string') return { command: name, ok: true, message: res };
  return { command: name, ok: true, message: '' };
}

export function executeFlowCommand(studio, command) {
  const name = cleanText(command?.command, 40).toLowerCase();
  const rawArgs = command?.args;
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  if (!name) return { command: '', ok: false, message: 'Orden vacía.', data: null, changed: null };
  try {
    if (name === 'console' || name === 'cmd' || name === 'consola') {
      const line = typeof rawArgs === 'string'
        ? rawArgs
        : (args.line ?? args.text ?? args.order ?? args.orden ?? args.command ?? args.cmd ?? args.args ?? '');
      const textLine = cleanText(line, 2000);
      if (!textLine) return { command: 'console', ok: false, message: 'console necesita args.line con la orden.', data: null, changed: null };
      return runConsoleLine(studio, textLine, 'console');
    }
    if (Object.prototype.hasOwnProperty.call(COMMAND_DEFS, name)) {
      if (!studio?.aiBridge) return { command: name, ok: false, message: 'El puente de IA no está disponible.', data: null, changed: null };
      const def = COMMAND_DEFS[name];
      return normalizeBridgeResult(name, def.run(studio.aiBridge, args));
    }
    if (findCommand(name)) {
      const line = consoleLineFromCommand(name, rawArgs ?? args);
      return runConsoleLine(studio, line, name);
    }
    return {
      command: name,
      ok: false,
      message: `Comando desconocido "${name}"; usa el catálogo de la consola o del puente de IA.`,
      data: null,
      changed: null,
    };
  } catch (err) {
    return { command: name, ok: false, message: String(err?.message || err), data: null, changed: null };
  }
}

export function sanitizeFlowResult(result, command) {
  const res = result && typeof result === 'object' ? result : {};
  const out = {
    command: cleanText(res.command || command?.command || '', 40),
    ok: res.ok !== false,
    message: cleanText(res.message, 600),
  };
  if (res.line) out.line = cleanText(res.line, 400);
  if (res.data !== undefined && res.data !== null) out.data = boundValue(res.data, AI_FLOW_LIMITS.maxDataChars);
  if (res.changed !== undefined && res.changed !== null) out.changed = boundValue(res.changed, AI_FLOW_LIMITS.maxChangedChars);
  return out;
}

export function describeFlowChange(changed, max = 180) {
  if (changed === undefined || changed === null || changed === '') return '';
  let text = '';
  if (typeof changed === 'string') text = changed;
  else {
    try { text = JSON.stringify(changed); } catch (err) { text = String(changed); }
  }
  text = String(text).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function compactResultsForAi(results) {
  return (Array.isArray(results) ? results : []).slice(0, AI_FLOW_LIMITS.maxCommandsPerStep).map((r) => {
    const item = { command: r.command, ok: r.ok !== false, message: String(r.message || '').slice(0, 300) };
    if (r.changed !== undefined && r.changed !== null) item.changed = boundValue(r.changed, 260);
    if (r.data !== undefined && r.data !== null) item.data = boundValue(r.data, 420);
    return item;
  });
}

function stringifyBounded(value, max) {
  let text = '';
  try { text = JSON.stringify(value); } catch (err) { text = String(value); }
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export class AIFlow {
  constructor(options = {}) {
    this.studio = options.studio || null;
    this.limits = { ...AI_FLOW_LIMITS, ...(options.limits || {}) };
    this.onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    this.notify = typeof options.notify === 'function' ? options.notify : () => {};
    this.request = typeof options.request === 'function'
      ? options.request
      : async (providerId, messages) => {
        const bridge = this.studio?.aiBridge;
        if (!bridge || typeof bridge.chat !== 'function') throw new Error('El puente /api/ai no está disponible.');
        return bridge.chat(providerId, messages);
      };
    this.execute = typeof options.execute === 'function'
      ? options.execute
      : (command) => executeFlowCommand(this.studio, command);
    this.getState = typeof options.getState === 'function'
      ? options.getState
      : () => flowProjectState(this.studio);
    this.createVersion = typeof options.createVersion === 'function'
      ? options.createVersion
      : (name) => {
        const studio = this.studio;
        if (!studio) return null;
        if (typeof studio._pushVersion === 'function') return studio._pushVersion(name, null, { silent: true });
        if (typeof studio.createVersion === 'function') return studio.createVersion(name);
        return null;
      };
    this.save = typeof options.save === 'function'
      ? options.save
      : () => (this.studio && typeof this.studio.saveAll === 'function' ? this.studio.saveAll({ quiet: true }) : false);
    this.provider = normalizeFlowProvider(options.provider || 'freemilk');
    this.connection = options.connection === 'manual' ? 'manual' : 'api';
    this.objective = '';
    this.draftObjective = '';
    this.state = 'idle'; // idle | running | paused | done | stopped | error
    this.reason = '';
    this.steps = [];
    this.events = [];
    this.version = null;
    this.currentStep = 0;
    this.startedAt = 0;
    this.finishedAt = 0;
    this._runToken = 0;
    this._stopRequested = false;
    this._resumeWaiters = [];
    this._errorSig = '';
    this._errorRepeat = 0;
    this._errorSteps = 0;
    this._lastErrorText = '';
  }

  get active() { return this.state === 'running' || this.state === 'paused'; }
  get running() { return this.state === 'running'; }
  get paused() { return this.state === 'paused'; }
  get manual() { return this.connection === 'manual'; }

  setConnection(mode) {
    if (this.active) return false;
    this.connection = mode === 'manual' ? 'manual' : 'api';
    this._emit();
    return true;
  }

  providerName(providerId = this.provider) {
    const profile = getFlowProfile(providerId);
    const entry = AI_PROVIDERS.find((p) => p.id === providerId);
    return entry?.name || profile.name;
  }

  _emit() {
    try { this.onChange(); } catch (err) { /* la interfaz no debe romper el flujo */ }
  }

  _event(text, kind = 'info') {
    const entry = { ts: Date.now(), text: cleanText(text, 500), kind };
    this.events.push(entry);
    if (this.events.length > 80) this.events.shift();
    return entry;
  }

  _noteFailure(signature) {
    const sig = cleanText(signature, 300);
    if (sig && sig === this._errorSig) this._errorRepeat++;
    else { this._errorSig = sig; this._errorRepeat = 1; }
    this._errorSteps++;
  }

  _resetErrors() {
    this._errorSig = '';
    this._errorRepeat = 0;
    this._errorSteps = 0;
    this._lastErrorText = '';
  }

  _wake() {
    const waiters = this._resumeWaiters.splice(0);
    for (const resolve of waiters) {
      try { resolve(); } catch (err) { /* ignorar */ }
    }
  }

  async _waitIfPaused(token) {
    if (this.state !== 'paused' || token !== this._runToken) return;
    await new Promise((resolve) => { this._resumeWaiters.push(resolve); });
  }

  _pause(reason) {
    if (this._stopRequested || this.state === 'stopped' || this.state === 'done') return false;
    this.state = 'paused';
    this.reason = cleanText(reason || 'Pausado por el usuario.', 500);
    this._event(`Pausado: ${this.reason}`, 'warn');
    this._emit();
    this.notify(`Flujo IA pausado: ${this.reason.slice(0, 120)}`);
    return true;
  }

  pause(reason = '') {
    if (this.state !== 'running') return false;
    return this._pause(reason || 'Pausado por el usuario. Pulsa Reanudar para continuar.');
  }

  resume() {
    if (this.state !== 'paused') return false;
    this.state = 'running';
    this.reason = '';
    this._resetErrors();
    this._event('Flujo reanudado.', 'info');
    this._wake();
    this._emit();
    return true;
  }

  stop() {
    if (!this.active) return false;
    this._stopRequested = true;
    this._runToken++;
    this.state = 'stopped';
    this.reason = 'Detenido por el usuario.';
    this.finishedAt = Date.now();
    this._event('Flujo detenido por el usuario.', 'warn');
    this._wake();
    this._emit();
    this.notify('Flujo IA detenido.');
    return true;
  }

  _finish(state, reason) {
    if (this._stopRequested) return;
    this.state = state;
    this.reason = cleanText(reason || '', 500);
    this.finishedAt = Date.now();
    this._wake();
    if (state === 'done') {
      this._event(`Flujo terminado: ${this.reason || 'objetivo completado.'}`, 'ok');
      this.notify(`Flujo IA terminado: ${this.reason ? this.reason.slice(0, 120) : 'objetivo completado.'}`);
    } else if (state === 'error') {
      this._event(`Flujo con error: ${this.reason || 'error inesperado.'}`, 'err');
      this.notify(`Flujo IA con error: ${this.reason.slice(0, 120)}`);
    } else {
      this._event(this.reason || 'Flujo detenido por límite.', 'warn');
      this.notify(`Flujo IA detenido: ${this.reason.slice(0, 120)}`);
    }
    this._emit();
  }

  _safeState() {
    try {
      const state = this.getState();
      return state && typeof state === 'object' ? state : { resumen: {} };
    } catch (err) {
      return { resumen: {} };
    }
  }

  _safeExecute(command) {
    try {
      const res = this.execute(command);
      if (res && typeof res.then === 'function') {
        res.catch(() => {});
        return { command: command?.command || '', ok: false, message: 'La orden devolvió una promesa; usa órdenes síncronas.' };
      }
      return sanitizeFlowResult(res, command);
    } catch (err) {
      return { command: cleanText(command?.command, 40), ok: false, message: cleanText(err?.message || err, 600) };
    }
  }

  _previousStep() {
    return this.steps.length >= 2 ? this.steps[this.steps.length - 2] : null;
  }

  _historySummary() {
    const rows = [];
    for (const step of this.steps.slice(0, -1).slice(-8)) {
      const results = Array.isArray(step.results) ? step.results : [];
      const okCount = results.filter((r) => r.ok).length;
      const errCount = results.length - okCount;
      const reply = step.reply ? `: ${step.reply.slice(0, 110)}` : '';
      const error = step.error ? `: ${step.error.slice(0, 110)}` : '';
      rows.push(`Paso ${step.n} [${step.status}]${reply}${error}${results.length ? ` · ${okCount} ok, ${errCount} error(es)` : ''}`);
    }
    return rows.join('\n');
  }

  _buildMessages(stepNo, state) {
    const system = buildFlowSystemPrompt({
      providerId: this.provider,
      maxCommands: this.limits.maxCommandsPerStep,
      maxSteps: this.limits.maxSteps,
    });
    const parts = [
      `Objetivo del flujo: ${this.objective}`,
      `Paso ${stepNo} de ${this.limits.maxSteps}.`,
      `Estado compacto del proyecto (actualizado):\n${stringifyBounded(state, 12000)}`,
    ];
    const prev = this._previousStep();
    if (prev) {
      const results = compactResultsForAi(prev.results);
      if (results.length) parts.push(`Resultados del paso anterior:\n${stringifyBounded(results, 9000)}`);
      if (prev.error) parts.push(`Error del paso anterior: ${prev.error}`);
      if (this._lastErrorText) parts.push(this._lastErrorText);
      if (prev.changes?.length) parts.push(`Cambios detectados en el paso anterior: ${prev.changes.join(' · ')}`);
    }
    const history = this._historySummary();
    if (history) parts.push(`Historial breve:\n${history}`);
    parts.push('Responde ahora con el siguiente JSON {"reply":"...","commands":[...],"done":false}.');
    return [
      { role: 'system', content: system },
      { role: 'user', content: parts.join('\n\n') },
    ];
  }

  start(objective, providerId = this.provider) {
    if (this.active) return { ok: false, message: 'Ya hay un flujo en marcha. Páralo o espéralo antes de lanzar otro.' };
    const textObjective = cleanText(objective ?? this.draftObjective, 2000);
    if (!textObjective) return { ok: false, message: 'Escribe un objetivo para el flujo.' };
    this.provider = normalizeFlowProvider(providerId ?? this.provider);
    this.objective = textObjective;
    this.draftObjective = textObjective;
    this.state = 'running';
    this.reason = '';
    this.steps = [];
    this.events = [];
    this.version = null;
    this.currentStep = 0;
    this.startedAt = Date.now();
    this.finishedAt = 0;
    this._stopRequested = false;
    this._resetErrors();
    const token = ++this._runToken;
    // Versión automática antes de empezar para poder volver atrás.
    try {
      const short = this.objective.replace(/\s+/g, ' ').slice(0, 26);
      const name = `Antes de flujo IA · ${short}`.slice(0, 40);
      const entry = this.createVersion(name);
      if (entry && entry.id) {
        this.version = { id: entry.id, name: entry.name || name };
        this._event(`Versión «${this.version.name}» creada antes de empezar.`, 'ok');
      } else {
        this._event('Aviso: no se pudo crear la versión previa; el flujo continúa.', 'warn');
      }
    } catch (err) {
      this._event(`Aviso: no se pudo crear la versión previa (${cleanText(err?.message || err, 160)}).`, 'warn');
    }
    this._emit();
    this.notify(`Flujo IA iniciado con ${this.providerName()}.`);
    this._run(token).catch((err) => {
      if (this._stopRequested || token !== this._runToken) return;
      this._finish('error', `Error inesperado del flujo: ${err?.message || err}`);
    });
    return { ok: true, state: this.state, provider: this.provider, version: this.version };
  }

  async _run(token) {
    while (token === this._runToken) {
      if (this._stopRequested) return;
      if (this.state === 'paused') await this._waitIfPaused(token);
      if (token !== this._runToken || this._stopRequested) return;
      if (this.currentStep >= this.limits.maxSteps) {
        this._finish('stopped', `Se alcanzó el límite de ${this.limits.maxSteps} pasos.`);
        return;
      }
      const stepNo = this.currentStep + 1;
      const beforeState = this._safeState();
      const step = {
        n: stepNo,
        status: 'pensando',
        provider: this.provider,
        reply: '',
        commands: [],
        results: [],
        changes: [],
        error: '',
        raw: '',
        done: false,
        saved: false,
        startedAt: Date.now(),
        finishedAt: 0,
      };
      this.steps.push(step);
      this.currentStep = stepNo;
      this._emit();
      let raw = '';
      try {
        raw = await this.request(this.provider, this._buildMessages(stepNo, beforeState));
      } catch (err) {
        if (token !== this._runToken || this._stopRequested) return;
        step.status = 'error';
        step.error = cleanText(err?.message || err, 500);
        step.finishedAt = Date.now();
        this._event(`Paso ${stepNo}: no se pudo consultar a ${this.providerName()}: ${step.error}`, 'err');
        this._noteFailure(`ia:${step.error}`);
        this._emit();
        if (this._errorRepeat >= this.limits.maxRepeatedErrors || this._errorSteps >= this.limits.maxErrorSteps) {
          this._pause(`No se pudo consultar a ${this.providerName()}: ${step.error} Pulsa Reanudar para reintentar.`);
        }
        continue;
      }
      if (token !== this._runToken || this._stopRequested) return;
      if (this.state === 'paused') await this._waitIfPaused(token);
      if (token !== this._runToken || this._stopRequested) return;

      let parsed;
      try {
        parsed = parseFlowResponse(raw, this.provider);
      } catch (err) {
        step.status = 'error';
        step.error = cleanText(err?.message || err, 500);
        step.raw = String(raw ?? '').slice(0, 1200);
        step.finishedAt = Date.now();
        this._lastErrorText = `La respuesta anterior no era un JSON válido: ${step.error} Respuesta recibida: ${step.raw.slice(0, 500)}`;
        this._event(`Paso ${stepNo}: respuesta no válida de ${this.providerName()}: ${step.error}`, 'err');
        this._noteFailure(`parse:${step.error}`);
        this._emit();
        if (token !== this._runToken || this._stopRequested) return;
        if (this._errorRepeat >= this.limits.maxRepeatedErrors || this._errorSteps >= this.limits.maxErrorSteps) {
          this._pause(`La IA falló ${this._errorRepeat} vez/veces con el mismo error (${step.error}). Revisa el proveedor y pulsa Reanudar.`);
        }
        continue;
      }

      step.done = parsed.done;
      step.reply = parsed.reply;
      step.commands = parsed.commands;
      step.status = parsed.commands.length ? 'ejecutando' : 'ok';
      this._emit();

      if (parsed.commands.length) {
        for (const cmd of parsed.commands) {
          if (token !== this._runToken || this._stopRequested) return;
          if (this.state === 'paused') await this._waitIfPaused(token);
          if (token !== this._runToken || this._stopRequested) return;
          const clean = this._safeExecute(cmd);
          step.results.push(clean);
          if (!clean.ok) {
            this.studio?.log?.(`Flujo IA → ${clean.command}: error · ${clean.message}`.slice(0, 300), 'err');
          }
          this._emit();
        }
      }

      const afterState = this._safeState();
      step.changes = diffFlowState(beforeState, afterState);
      const failed = step.results.filter((r) => !r.ok);
      const okCount = step.results.length - failed.length;
      if (step.results.length) step.status = failed.length ? (okCount ? 'parcial' : 'error') : 'ok';
      else step.status = 'ok';
      step.finishedAt = Date.now();

      if (parsed.commands.length) {
        try {
          const saved = this.save();
          step.saved = saved !== false && saved !== null && saved !== undefined ? !!saved : false;
          if (!step.saved) this._event(`Paso ${stepNo}: no se pudo guardar el proyecto automáticamente.`, 'warn');
        } catch (err) {
          step.saved = false;
          this._event(`Paso ${stepNo}: error al guardar (${cleanText(err?.message || err, 160)}).`, 'warn');
        }
        this._event(
          `Paso ${stepNo}: ${step.results.length} orden(es), ${failed.length} error(es)${step.saved ? ' · guardado' : ''}.`,
          failed.length ? 'warn' : 'ok',
        );
      }
      try { this.studio?.onLive?.(); } catch (err) { /* ignorar */ }
      this._emit();

      if (failed.length) this._noteFailure(failed.map((r) => `${r.command}:${r.message}`).join(' | '));
      else if (parsed.commands.length) this._resetErrors();

      if (parsed.done || !parsed.commands.length) {
        this._finish('done', parsed.reply || (parsed.commands.length ? 'Órdenes aplicadas.' : 'Objetivo completado sin más órdenes.'));
        return;
      }

      if (failed.length && (this._errorRepeat >= this.limits.maxRepeatedErrors || this._errorSteps >= this.limits.maxErrorSteps)) {
        const first = failed[0];
        this._pause(`Errores repetidos (${this._errorRepeat} vez/veces): ${first.command}: ${first.message} Pulsa Reanudar para dar otra oportunidad a la IA con el estado actual.`);
      }
    }
  }
}
