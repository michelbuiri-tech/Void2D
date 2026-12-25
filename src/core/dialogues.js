// Diálogos ramificados de los proyectos 2D: conversaciones con nodos de inicio,
// línea (con retrato y hablante), opciones de respuesta, condiciones sobre
// variables y acciones al elegir. El mismo modelo se usa en Studio, BlankGame
// y el runtime de los juegos exportados.
import { RULE_OPERATORS, compareRuleValue } from './visual-rules.js';

export const DIALOGUE_VERSION = 1;
export const DIALOGUE_NODE_KINDS = Object.freeze(['start', 'line', 'choice', 'condition', 'action']);
export const DIALOGUE_NODE_LABELS = Object.freeze({
  start: 'Inicio',
  line: 'Línea',
  choice: 'Opciones',
  condition: 'Condición',
  action: 'Acción',
});
export const DIALOGUE_NODE_COLORS = Object.freeze({
  start: '#f2b758',
  line: '#67b7ff',
  choice: '#d69bff',
  condition: '#ffd27d',
  action: '#9ccc65',
});
export const DIALOGUE_ACTION_TYPES = Object.freeze(['set_var', 'add_var', 'change_scene']);
export const DIALOGUE_ACTION_LABELS = Object.freeze({
  set_var: 'Fijar variable',
  add_var: 'Sumar a variable',
  change_scene: 'Cambiar escena',
});
export const DIALOGUE_MAX_DIALOGUES = 64;
export const DIALOGUE_MAX_NODES = 128;
export const DIALOGUE_MAX_OPTIONS = 8;
export const DIALOGUE_MAX_ACTIONS = 8;
export const DIALOGUE_MAX_TEXT = 400;
export const DIALOGUE_MAX_SPEAKER = 40;
export const DIALOGUE_MAX_NAME = 48;

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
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

export function cleanDialogueId(value, fallback = 'dlg_1') {
  const raw = cleanText(value, 60).replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+/, '');
  return raw || fallback;
}

export function cleanDialogueVariable(value, fallback = 'variable') {
  const raw = cleanText(value, 40).replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^[^a-zA-Z_]+/, '').slice(0, 30);
  return raw || fallback;
}

export function cleanDialogueName(value, fallback = 'Conversación') {
  return cleanText(value, DIALOGUE_MAX_NAME) || fallback;
}

// Código de idioma para los textos alternativos (es, en, en-US, pt-BR…).
export function normalizeDialogueLocale(value) {
  const raw = String(value ?? '').trim().toLowerCase().replace('_', '-');
  if (!raw) return '';
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,4})?$/.test(raw)) return '';
  return raw;
}

function normalizeDialogueTranslations(raw, maxLen) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const locale = normalizeDialogueLocale(key);
    if (!locale) continue;
    const text = cleanText(value, maxLen);
    if (text) out[locale] = text;
  }
  return Object.keys(out).length ? out : null;
}

export function normalizeDialogueOperator(value) {
  const op = String(value ?? '').trim();
  return RULE_OPERATORS.includes(op) ? op : '>=';
}

export function normalizeDialogueCondition(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const variable = cleanDialogueVariable(raw.variable, '');
  if (!variable) return null;
  return {
    variable,
    op: normalizeDialogueOperator(raw.op),
    value: round3(raw.value, 0),
  };
}

export function normalizeDialogueAction(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = DIALOGUE_ACTION_TYPES.includes(raw.type) ? raw.type : '';
  if (!type) return null;
  if (type === 'change_scene') {
    const scene = cleanText(raw.scene, 60);
    if (!scene) return null;
    return { type, scene };
  }
  const variable = cleanDialogueVariable(raw.variable, '');
  if (!variable) return null;
  if (type === 'set_var') return { type, variable, value: round3(raw.value, 0) };
  return { type, variable, amount: round3(raw.amount, 0) };
}

export function normalizeDialogueActions(raw) {
  const out = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const action = normalizeDialogueAction(entry);
    if (action) out.push(action);
    if (out.length >= DIALOGUE_MAX_ACTIONS) break;
  }
  return out;
}

function cleanNodeCoords(raw, fallbackX, fallbackY) {
  return {
    x: Math.round(clamp(round3(raw?.x, fallbackX), 0, 2400)),
    y: Math.round(clamp(round3(raw?.y, fallbackY), 0, 1500)),
  };
}

export function defaultDialogueOption(index = 0) {
  return {
    id: `opt_${index + 1}`,
    label: `Opción ${index + 1}`,
    next: '',
    condition: null,
    actions: [],
  };
}

export function createDialogueNode(kind, id, x = 80, y = 80, extra = {}) {
  const cleanKind = DIALOGUE_NODE_KINDS.includes(kind) ? kind : 'line';
  const base = {
    id: cleanDialogueId(id, `node_${cleanKind}`),
    kind: cleanKind,
    ...cleanNodeCoords(extra, x, y),
  };
  if (cleanKind === 'start') return { ...base, next: '' };
  if (cleanKind === 'line') {
    const node = {
      ...base,
      speaker: cleanText(extra.speaker, DIALOGUE_MAX_SPEAKER) || '',
      text: cleanText(extra.text, DIALOGUE_MAX_TEXT) || '',
      portrait: cleanText(extra.portrait, 120) || '',
      next: '',
    };
    const textI18n = normalizeDialogueTranslations(extra.textI18n ?? extra.i18n, DIALOGUE_MAX_TEXT);
    const speakerI18n = normalizeDialogueTranslations(extra.speakerI18n, DIALOGUE_MAX_SPEAKER);
    if (textI18n) node.textI18n = textI18n;
    if (speakerI18n) node.speakerI18n = speakerI18n;
    return node;
  }
  if (cleanKind === 'choice') {
    const options = [];
    const rawOptions = Array.isArray(extra.options) ? extra.options : null;
    const count = rawOptions ? Math.min(rawOptions.length, DIALOGUE_MAX_OPTIONS) : 2;
    for (let i = 0; i < count; i++) {
      const src = rawOptions && rawOptions[i] && typeof rawOptions[i] === 'object' ? rawOptions[i] : {};
      const opt = defaultDialogueOption(i);
      const cleanOpt = {
        id: cleanDialogueId(src.id, opt.id),
        label: cleanText(src.label, 120) || opt.label,
        next: cleanText(src.next, 60),
        condition: normalizeDialogueCondition(src.condition),
        actions: normalizeDialogueActions(src.actions),
      };
      const labelI18n = normalizeDialogueTranslations(src.labelI18n, 120);
      if (labelI18n) cleanOpt.labelI18n = labelI18n;
      options.push(cleanOpt);
    }
    if (!options.length) options.push(defaultDialogueOption(0));
    const node = {
      ...base,
      text: cleanText(extra.text, 160) || '',
      options,
    };
    const textI18n = normalizeDialogueTranslations(extra.textI18n ?? extra.i18n, 160);
    if (textI18n) node.textI18n = textI18n;
    return node;
  }
  if (cleanKind === 'condition') {
    return {
      ...base,
      variable: cleanDialogueVariable(extra.variable, 'puntos'),
      op: normalizeDialogueOperator(extra.op),
      value: round3(extra.value, 0),
      then: '',
      else: '',
    };
  }
  return { ...base, actions: [], next: '' };
}

function normalizeDialogueNode(raw, index, usedIds) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = DIALOGUE_NODE_KINDS.includes(raw.kind) ? raw.kind : '';
  if (!kind) return null;
  let id = cleanDialogueId(raw.id, `node_${index + 1}`);
  if (usedIds.has(id)) {
    let n = 2;
    while (usedIds.has(`${id}_${n}`)) n++;
    id = `${id}_${n}`;
  }
  usedIds.add(id);
  const coords = cleanNodeCoords(raw, 80 + (index % 4) * 40, 80 + Math.floor(index / 4) * 50);
  if (kind === 'start') {
    return { id, kind, ...coords, next: cleanText(raw.next, 60) };
  }
  if (kind === 'line') {
    const node = {
      id, kind, ...coords,
      speaker: cleanText(raw.speaker, DIALOGUE_MAX_SPEAKER),
      text: cleanText(raw.text, DIALOGUE_MAX_TEXT),
      portrait: cleanText(raw.portrait, 120),
      next: cleanText(raw.next, 60),
    };
    const textI18n = normalizeDialogueTranslations(raw.textI18n ?? raw.i18n, DIALOGUE_MAX_TEXT);
    const speakerI18n = normalizeDialogueTranslations(raw.speakerI18n, DIALOGUE_MAX_SPEAKER);
    if (textI18n) node.textI18n = textI18n;
    if (speakerI18n) node.speakerI18n = speakerI18n;
    return node;
  }
  if (kind === 'choice') {
    const options = [];
    const usedOptions = new Set();
    for (const entry of Array.isArray(raw.options) ? raw.options : []) {
      if (!entry || typeof entry !== 'object') continue;
      let optId = cleanDialogueId(entry.id, `opt_${options.length + 1}`);
      if (usedOptions.has(optId)) {
        let n = 2;
        while (usedOptions.has(`${optId}_${n}`)) n++;
        optId = `${optId}_${n}`;
      }
      usedOptions.add(optId);
      const opt = {
        id: optId,
        label: cleanText(entry.label, 120) || `Opción ${options.length + 1}`,
        next: cleanText(entry.next, 60),
        condition: normalizeDialogueCondition(entry.condition),
        actions: normalizeDialogueActions(entry.actions),
      };
      const labelI18n = normalizeDialogueTranslations(entry.labelI18n, 120);
      if (labelI18n) opt.labelI18n = labelI18n;
      options.push(opt);
      if (options.length >= DIALOGUE_MAX_OPTIONS) break;
    }
    if (!options.length) options.push(defaultDialogueOption(0));
    const node = { id, kind, ...coords, text: cleanText(raw.text, 160), options };
    const textI18n = normalizeDialogueTranslations(raw.textI18n ?? raw.i18n, 160);
    if (textI18n) node.textI18n = textI18n;
    return node;
  }
  if (kind === 'condition') {
    return {
      id, kind, ...coords,
      variable: cleanDialogueVariable(raw.variable, 'puntos'),
      op: normalizeDialogueOperator(raw.op),
      value: round3(raw.value, 0),
      then: cleanText(raw.then, 60),
      else: cleanText(raw.else, 60),
    };
  }
  return {
    id, kind, ...coords,
    actions: normalizeDialogueActions(raw.actions),
    next: cleanText(raw.next, 60),
  };
}

export function normalizeDialogueNodes(rawNodes) {
  const nodes = [];
  const usedIds = new Set();
  for (const raw of Array.isArray(rawNodes) ? rawNodes : []) {
    const node = normalizeDialogueNode(raw, nodes.length, usedIds);
    if (node) nodes.push(node);
    if (nodes.length >= DIALOGUE_MAX_NODES) break;
  }
  if (!nodes.length) {
    nodes.push({ id: 'start_1', kind: 'start', x: 40, y: 80, next: '' });
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const validRef = (ref) => (ref && byId.has(ref) ? ref : '');
  for (const node of nodes) {
    if (node.kind === 'start' || node.kind === 'line' || node.kind === 'action') {
      node.next = validRef(node.next);
    } else if (node.kind === 'condition') {
      node.then = validRef(node.then);
      node.else = validRef(node.else);
    } else if (node.kind === 'choice') {
      for (const option of node.options) option.next = validRef(option.next);
    }
  }
  let start = nodes.find((node) => node.kind === 'start');
  if (!start) {
    const firstTarget = nodes[0]?.id || '';
    start = { id: 'start_1', kind: 'start', x: 40, y: 80, next: firstTarget };
    while (byId.has(start.id)) start.id = `${start.id}_${nodes.length + 1}`;
    nodes.unshift(start);
    byId.set(start.id, start);
  }
  // Un inicio sin destino apunta a la primera línea u opción para que la
  // conversación recién creada sea jugable de inmediato.
  if (!start.next) {
    const candidate = nodes.find((node) => node.id !== start.id && (node.kind === 'line' || node.kind === 'choice'));
    if (candidate) start.next = candidate.id;
  }
  return { nodes, startNodeId: start.id };
}

export function normalizeDialogueConversation(raw, index = 0, usedIds = new Set()) {
  const src = raw && typeof raw === 'object' ? raw : {};
  let id = cleanDialogueId(src.id, `dlg_${index + 1}`);
  while (usedIds.has(id)) {
    let n = 2;
    while (usedIds.has(`${id}_${n}`)) n++;
    id = `${id}_${n}`;
  }
  usedIds.add(id);
  const { nodes } = normalizeDialogueNodes(src.nodes);
  return {
    id,
    name: cleanDialogueName(src.name, `Conversación ${index + 1}`),
    startOnPlay: src.startOnPlay === true,
    nodes,
  };
}

export function normalizeDialogueLibrary(raw) {
  const src = Array.isArray(raw) ? { dialogues: raw } : (raw && typeof raw === 'object' ? raw : {});
  const list = Array.isArray(src.dialogues) ? src.dialogues : [];
  const usedIds = new Set();
  const dialogues = [];
  let started = false;
  for (let i = 0; i < list.length && dialogues.length < DIALOGUE_MAX_DIALOGUES; i++) {
    const dialogue = normalizeDialogueConversation(list[i], i, usedIds);
    // Sólo una conversación arranca al jugar.
    if (dialogue.startOnPlay) {
      if (started) dialogue.startOnPlay = false;
      else started = true;
    }
    dialogues.push(dialogue);
  }
  return { version: DIALOGUE_VERSION, dialogues };
}

export function emptyDialogueLibrary() {
  return { version: DIALOGUE_VERSION, dialogues: [] };
}

// Conversación de ejemplo con dos ramas: se usa al crear una nueva desde el
// editor para poder probarla de inmediato.
export function createDefaultDialogue(index = 0, id = '') {
  const safeIndex = Math.max(0, Math.trunc(Number(index) || 0));
  const dialogueId = cleanDialogueId(id, `dlg_${safeIndex + 1}`);
  const suffix = safeIndex + 1;
  const startId = 'start_1';
  const lineId = 'line_1';
  const choiceId = 'choice_1';
  const branchA = 'line_a';
  const branchB = 'line_b';
  const nodes = [
    createDialogueNode('start', startId, 40, 210),
    createDialogueNode('line', lineId, 300, 180, {
      speaker: 'Hablante',
      text: 'Hola. ¿Qué quieres hacer?',
    }),
    createDialogueNode('choice', choiceId, 580, 150, {
      text: '',
      options: [
        { id: 'opt_1', label: 'Aceptar', next: branchA, condition: null, actions: [] },
        { id: 'opt_2', label: 'Preguntar', next: branchB, condition: null, actions: [] },
      ],
    }),
    createDialogueNode('line', branchA, 860, 70, {
      speaker: 'Hablante',
      text: '¡Gracias! Nos vemos.',
    }),
    createDialogueNode('line', branchB, 860, 310, {
      speaker: 'Hablante',
      text: 'Claro, te lo explico.',
    }),
  ];
  nodes[0].next = lineId;
  nodes[1].next = choiceId;
  return {
    id: dialogueId,
    name: `Conversación ${suffix}`,
    startOnPlay: false,
    nodes,
  };
}

export function findDialogue(library, ref) {
  const lib = normalizeDialogueLibrary(library);
  const key = cleanText(ref, 80);
  if (!key) return null;
  const lower = key.toLowerCase();
  return lib.dialogues.find((d) => d.id === key)
    || lib.dialogues.find((d) => String(d.name || '').toLowerCase() === lower)
    || null;
}

export function initialDialogueId(library) {
  const lib = normalizeDialogueLibrary(library);
  return lib.dialogues.find((d) => d.startOnPlay)?.id || '';
}

export function dialogueStartNodeId(dialogue) {
  const nodes = Array.isArray(dialogue?.nodes) ? dialogue.nodes : [];
  return nodes.find((n) => n.kind === 'start')?.id || nodes[0]?.id || '';
}

export function dialogueSummary(conversation) {
  const nodes = Array.isArray(conversation?.nodes) ? conversation.nodes : [];
  let lines = 0;
  let choices = 0;
  let conditions = 0;
  let actions = 0;
  for (const node of nodes) {
    if (node.kind === 'line') lines++;
    else if (node.kind === 'choice') {
      choices++;
      for (const opt of node.options || []) actions += (opt.actions || []).length;
    } else if (node.kind === 'condition') conditions++;
    else if (node.kind === 'action') actions += (node.actions || []).length;
  }
  return { nodes: nodes.length, lines, choices, conditions, actions };
}

export function dialogueVariables(library) {
  const lib = normalizeDialogueLibrary(library);
  const names = [];
  const add = (raw) => {
    const name = cleanDialogueVariable(raw, '');
    if (name && !names.includes(name)) names.push(name);
  };
  for (const dialogue of lib.dialogues) {
    for (const node of dialogue.nodes) {
      if (node.kind === 'condition') add(node.variable);
      if (node.kind === 'action') for (const action of node.actions) if (action.variable) add(action.variable);
      if (node.kind === 'choice') {
        for (const option of node.options) {
          if (option.condition) add(option.condition.variable);
          for (const action of option.actions) if (action.variable) add(action.variable);
        }
      }
    }
  }
  return names;
}

export function validateDialogueLibrary(raw, context = {}) {
  const library = normalizeDialogueLibrary(raw);
  const issues = [];
  const scenes = Array.isArray(context.scenes) ? context.scenes : null;
  const hasScene = (ref) => {
    if (!scenes) return true;
    const key = cleanText(ref, 80).toLowerCase();
    if (!key) return false;
    return scenes.some((s) => String(s.id || '').toLowerCase() === key || String(s.name || '').toLowerCase() === key);
  };
  for (const dialogue of library.dialogues) {
    const where = `Diálogo «${dialogue.name}»`;
    for (const node of dialogue.nodes) {
      if (node.kind === 'line' && !node.text) {
        issues.push({ dialogueId: dialogue.id, nodeId: node.id, severity: 'warning', message: `${where}: una línea no tiene texto.` });
      }
      if (node.kind === 'choice' && !node.options.length) {
        issues.push({ dialogueId: dialogue.id, nodeId: node.id, severity: 'warning', message: `${where}: una opción de diálogo no tiene respuestas.` });
      }
      if (node.kind === 'action') {
        for (const action of node.actions) {
          if (action.type === 'change_scene' && !hasScene(action.scene)) {
            issues.push({ dialogueId: dialogue.id, nodeId: node.id, severity: 'error', message: `${where}: la acción cambia a la escena «${action.scene}», que no existe.` });
          }
        }
      }
      if (node.kind === 'choice') {
        for (const option of node.options) {
          for (const action of option.actions) {
            if (action.type === 'change_scene' && !hasScene(action.scene)) {
              issues.push({ dialogueId: dialogue.id, nodeId: node.id, severity: 'error', message: `${where}: la opción «${option.label}» cambia a la escena «${action.scene}», que no existe.` });
            }
          }
        }
      }
    }
  }
  return { ok: issues.every((issue) => issue.severity !== 'error'), issues };
}

// Runtime de una conversación: sigue el flujo desde el inicio, evalúa las
// condiciones sobre las variables del juego, filtra las opciones disponibles y
// ejecuta las acciones elegidas. Las líneas se avanzan de una en una; los
// nodos de condición y acción se resuelven solos.
export class DialogueRuntime {
  constructor(library, options = {}) {
    this.library = normalizeDialogueLibrary(library);
    this.host = options.host && typeof options.host === 'object' ? options.host : null;
    this.locale = normalizeDialogueLocale(options.locale);
    this.localVariables = {};
    if (options.variables && typeof options.variables === 'object') {
      for (const [name, value] of Object.entries(options.variables)) {
        const key = cleanDialogueVariable(name, '');
        if (key) this.localVariables[key] = round3(value, 0);
      }
    }
    this.active = false;
    this.finished = false;
    this.dialogueId = '';
    this.conversation = null;
    this.nodeId = '';
    this.current = null;
    this.steps = 0;
    this.lastError = '';
    this.history = [];
  }

  setLibrary(raw) {
    this.library = normalizeDialogueLibrary(raw);
    if (this.active && this.conversation) {
      const live = this.library.dialogues.find((d) => d.id === this.conversation.id);
      if (!live) this.close();
      else this.conversation = live;
    }
    return this.library;
  }

  // Texto alternativo según el idioma activo; si falta, usa el texto base.
  _localized(defaultText, translations) {
    const base = String(defaultText ?? '');
    if (!this.locale || !translations || typeof translations !== 'object') return base;
    const exact = translations[this.locale];
    if (typeof exact === 'string' && exact) return exact;
    const short = this.locale.split('-')[0];
    const alt = translations[short];
    if (typeof alt === 'string' && alt) return alt;
    return base;
  }

  setLocale(locale) {
    this.locale = normalizeDialogueLocale(locale);
    if (this.active && this.nodeId && this.current) {
      const node = this._nodeById(this.nodeId);
      if (node) {
        if (this.current.kind === 'line') {
          this.current = {
            ...this.current,
            text: this._localized(node.text || '', node.textI18n),
            speaker: this._localized(node.speaker || '', node.speakerI18n),
          };
          if (this.history.length) {
            const last = this.history[this.history.length - 1];
            if (last.kind === 'line') {
              last.text = this.current.text;
              last.speaker = this.current.speaker;
            }
          }
        } else if (this.current.kind === 'choice') {
          this.current = {
            ...this.current,
            text: this._localized(node.text || '', node.textI18n),
            options: this._visibleOptions(node),
          };
        }
      }
    }
    return this.locale;
  }

  getLocale() { return this.locale; }

  getVariable(name) {
    const key = cleanDialogueVariable(name, '');
    if (!key) return 0;
    if (this.host && typeof this.host.getVariable === 'function') {
      const value = Number(this.host.getVariable(key));
      if (Number.isFinite(value)) return value;
    }
    const local = Number(this.localVariables[key]);
    return Number.isFinite(local) ? local : 0;
  }

  setVariable(name, value) {
    const key = cleanDialogueVariable(name, '');
    const n = Number(value);
    if (!key || !Number.isFinite(n)) return false;
    const rounded = round3(n, 0);
    this.localVariables[key] = rounded;
    if (this.host && typeof this.host.setVariable === 'function') {
      try { this.host.setVariable(key, rounded); } catch (err) { /* la variable local ya quedó fijada */ }
    }
    return true;
  }

  addVariable(name, amount) {
    return this.setVariable(name, this.getVariable(name) + round3(amount, 0));
  }

  start(ref = '') {
    const wanted = cleanText(ref, 80);
    const dialogue = wanted
      ? (this.library.dialogues.find((d) => d.id === wanted)
        || this.library.dialogues.find((d) => String(d.name || '').toLowerCase() === wanted.toLowerCase()))
      : this.library.dialogues.find((d) => d.startOnPlay) || this.library.dialogues[0] || null;
    if (!dialogue) {
      this.lastError = 'No hay ninguna conversación disponible.';
      return this.getState();
    }
    this.lastError = '';
    this.active = true;
    this.finished = false;
    this.dialogueId = dialogue.id;
    this.conversation = dialogue;
    this.steps = 0;
    this.current = null;
    this.history = [];
    this.nodeId = dialogueStartNodeId(dialogue);
    this._resolve(this.nodeId);
    return this.getState();
  }

  // Restaura una conversación guardada en la misma línea o elección, sin volver
  // a ejecutar las acciones ya aplicadas ni reiniciar desde el principio.
  restore(snapshot) {
    const data = snapshot && typeof snapshot === 'object' ? snapshot : null;
    if (!data || !data.dialogueId || !data.nodeId) return false;
    const dialogue = this.library.dialogues.find((d) => d.id === data.dialogueId);
    if (!dialogue) return false;
    const node = dialogue.nodes.find((n) => n.id === data.nodeId);
    if (!node || (node.kind !== 'line' && node.kind !== 'choice')) return false;
    this.active = true;
    this.finished = false;
    this.dialogueId = dialogue.id;
    this.conversation = dialogue;
    this.steps = Math.max(0, Math.trunc(Number(data.step) || 0));
    this.nodeId = node.id;
    this.lastError = '';
    this.history = [];
    if (node.kind === 'choice') {
      const options = this._visibleOptions(node);
      if (!options.length) { this._finish(); return true; }
      this.current = {
        kind: 'choice', nodeId: node.id, next: '', text: this._localized(node.text || '', node.textI18n),
        speaker: '', portrait: '', options,
      };
    } else {
      this.current = {
        kind: 'line', nodeId: node.id, next: node.next || '', text: this._localized(node.text || '', node.textI18n),
        speaker: this._localized(node.speaker || '', node.speakerI18n), portrait: node.portrait || '',
        options: [],
      };
      this._logHistory({ kind: 'line', speaker: this.current.speaker || '', text: this.current.text || '' });
    }
    return true;
  }

  _logHistory(entry) {
    if (!entry) return;
    if (entry.kind === 'line' && !entry.text && !entry.speaker) return;
    this.history.push({ kind: entry.kind, speaker: entry.speaker || '', text: entry.text || '' });
    if (this.history.length > 64) this.history.shift();
  }

  advance() {
    if (!this.active || !this.current) return this.getState();
    if (this.current.kind === 'line') {
      this.steps++;
      this._resolve(this.current.next || '');
    }
    return this.getState();
  }

  choose(index) {
    if (!this.active || !this.current || this.current.kind !== 'choice') return this.getState();
    const wanted = Math.trunc(Number(index));
    const option = (this.current.options || []).find((entry) => entry.index === wanted);
    if (!option) return this.getState();
    this._logHistory({ kind: 'reply', speaker: '', text: option.label });
    this.steps++;
    this._runActions(option.actions);
    this._resolve(option.next || '');
    return this.getState();
  }

  // Vuelve a filtrar las opciones visibles de la elección actual (por ejemplo
  // al cambiar una variable en la vista previa del editor).
  refresh() {
    if (!this.active || !this.current) return this.getState();
    if (this.current.kind === 'choice') {
      const node = this._nodeById(this.nodeId);
      if (!node) { this._finish(); return this.getState(); }
      const options = this._visibleOptions(node);
      if (!options.length) { this._finish(); return this.getState(); }
      this.current = { ...this.current, options };
    }
    return this.getState();
  }

  close() {
    if (this.active) this.finished = true;
    this.active = false;
    this.current = null;
    this.nodeId = '';
    this.history = [];
    return this.getState();
  }

  _nodeById(id) {
    if (!id || !this.conversation) return null;
    return this.conversation.nodes.find((node) => node.id === id) || null;
  }

  _runActions(actions) {
    for (const action of Array.isArray(actions) ? actions : []) {
      if (!action) continue;
      if (action.type === 'set_var') {
        this.setVariable(action.variable, action.value);
      } else if (action.type === 'add_var') {
        this.addVariable(action.variable, action.amount);
      } else if (action.type === 'change_scene') {
        if (this.host && typeof this.host.changeScene === 'function') {
          try {
            const ok = this.host.changeScene(action.scene);
            if (ok === false) this.lastError = `No se encontró la escena «${action.scene}».`;
          } catch (err) {
            this.lastError = err && err.message ? err.message : String(err);
          }
        }
      }
    }
  }

  _conditionOk(condition) {
    if (!condition) return true;
    return compareRuleValue(condition.op, this.getVariable(condition.variable), condition.value);
  }

  _visibleOptions(node) {
    const out = [];
    const options = Array.isArray(node?.options) ? node.options : [];
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      if (!this._conditionOk(option.condition)) continue;
      out.push({
        index: i,
        label: this._localized(option.label || `Opción ${i + 1}`, option.labelI18n),
        next: option.next || '',
        actions: option.actions || [],
      });
    }
    return out;
  }

  _resolve(nodeId) {
    let id = cleanText(nodeId, 60);
    let guard = 0;
    while (id && guard < DIALOGUE_MAX_NODES * 2) {
      guard++;
      const node = this._nodeById(id);
      if (!node) break;
      if (node.kind === 'start') {
        id = node.next || '';
        continue;
      }
      if (node.kind === 'condition') {
        const pass = compareRuleValue(node.op, this.getVariable(node.variable), node.value);
        id = pass ? (node.then || '') : (node.else || '');
        continue;
      }
      if (node.kind === 'action') {
        this._runActions(node.actions);
        id = node.next || '';
        continue;
      }
      if (node.kind === 'choice') {
        const options = this._visibleOptions(node);
        if (!options.length) { id = ''; break; }
        this.nodeId = id;
        this.current = {
          kind: 'choice',
          nodeId: id,
          next: '',
          text: this._localized(node.text || '', node.textI18n),
          speaker: '',
          portrait: '',
          options,
        };
        return;
      }
      // Línea de diálogo
      this.nodeId = id;
      this.current = {
        kind: 'line',
        nodeId: id,
        next: node.next || '',
        text: this._localized(node.text || '', node.textI18n),
        speaker: this._localized(node.speaker || '', node.speakerI18n),
        portrait: node.portrait || '',
        options: [],
      };
      this._logHistory({ kind: 'line', speaker: this.current.speaker, text: this.current.text });
      return;
    }
    this._finish();
  }

  _finish() {
    this.active = false;
    this.finished = true;
    this.current = null;
    this.nodeId = '';
    this.history = [];
  }

  getState() {
    if (!this.active || !this.current) {
      return {
        active: false,
        finished: !!this.finished,
        dialogueId: this.dialogueId || '',
        dialogueName: this.conversation?.name || '',
        nodeId: '',
        kind: '',
        speaker: '',
        text: '',
        portrait: '',
        options: [],
        step: this.steps,
        history: [],
        error: this.lastError || '',
      };
    }
    return {
      active: true,
      finished: false,
      dialogueId: this.dialogueId,
      dialogueName: this.conversation?.name || '',
      nodeId: this.nodeId,
      kind: this.current.kind,
      speaker: this.current.speaker || '',
      text: this.current.text || '',
      portrait: this.current.portrait || '',
      options: (this.current.options || []).map((opt) => ({ index: opt.index, label: opt.label })),
      step: this.steps,
      history: this.history.map((entry) => ({ ...entry })),
      error: this.lastError || '',
    };
  }
}

export function createDialogueRuntime(library, options = {}) {
  return new DialogueRuntime(library, options);
}
