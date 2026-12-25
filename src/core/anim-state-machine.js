// Máquina de estados de animación con parámetros (bool, número, trigger) y
// transiciones por condiciones. Los estados apuntan a un clip de animación o
// a una lista de frames propia; no depende del DOM ni del motor.
export const ANIM_PARAM_TYPES = Object.freeze(['bool', 'number', 'trigger']);
export const ANIM_CONDITION_OPS = Object.freeze(['==', '!=', '>', '>=', '<', '<=', 'true', 'false']);
export const ANIM_DEF_LIMIT = 32;

function cleanName(value, max = 60) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeCondition(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const param = cleanName(raw.param ?? raw.parameter ?? raw.name, 40);
  if (!param) return null;
  let op = String(raw.op ?? raw.operator ?? '==').trim();
  if (!ANIM_CONDITION_OPS.includes(op)) op = '==';
  const cond = { param, op };
  if (op !== 'true' && op !== 'false') {
    if (raw.value === true || raw.value === false) cond.value = raw.value;
    else cond.value = typeof raw.value === 'string' && op === '!=' ? cleanName(raw.value, 60) : finite(raw.value, 0);
  }
  return cond;
}

function normalizeConditionList(raw) {
  const list = [];
  for (const item of Array.isArray(raw) ? raw : (raw ? [raw] : [])) {
    const cond = normalizeCondition(item);
    if (cond) list.push(cond);
  }
  return list;
}

export function normalizeAnimMachine(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const parameters = [];
  const seenParams = new Set();
  for (const entry of (Array.isArray(raw.parameters) ? raw.parameters : []).slice(0, ANIM_DEF_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue;
    const name = cleanName(entry.name, 40);
    if (!name || seenParams.has(name)) continue;
    seenParams.add(name);
    const type = ANIM_PARAM_TYPES.includes(entry.type) ? entry.type : 'number';
    const def = type === 'bool' ? !!entry.default
      : type === 'trigger' ? false
        : finite(entry.default, 0);
    parameters.push({ name, type, default: def });
  }
  const states = [];
  const seenStates = new Set();
  for (const entry of (Array.isArray(raw.states) ? raw.states : []).slice(0, ANIM_DEF_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue;
    const name = cleanName(entry.name, 40);
    if (!name || seenStates.has(name)) continue;
    seenStates.add(name);
    const frames = (Array.isArray(entry.frames) ? entry.frames : []).map((f) => cleanName(f, 120)).filter(Boolean).slice(0, 64);
    states.push({
      name,
      animation: cleanName(entry.animation ?? entry.clip, 60),
      frames,
      fps: Math.max(1, Math.min(60, finite(entry.fps, 12))),
      loop: entry.loop !== false,
      speed: Math.max(0.05, Math.min(4, finite(entry.speed, 1))),
    });
  }
  if (!states.length) return null;
  const transitions = [];
  for (const entry of (Array.isArray(raw.transitions) ? raw.transitions : []).slice(0, ANIM_DEF_LIMIT * 4)) {
    if (!entry || typeof entry !== 'object') continue;
    const to = cleanName(entry.to, 40);
    if (!to || !seenStates.has(to)) continue;
    const fromRaw = cleanName(entry.from, 40);
    const from = fromRaw && seenStates.has(fromRaw) ? fromRaw : '*';
    const all = normalizeConditionList(entry.when ?? entry.conditions ?? entry.all);
    const any = normalizeConditionList(entry.any);
    if (!all.length && !any.length) continue;
    transitions.push({ from, to, all, any });
  }
  const initial = seenStates.has(cleanName(raw.initial, 40)) ? cleanName(raw.initial, 40) : states[0].name;
  return { parameters, states, transitions, initial };
}

export class AnimStateMachine {
  constructor(raw) {
    this.def = normalizeAnimMachine(raw);
    this.current = '';
    this.time = 0;
    this.values = {};
    this.triggers = {};
    this.reset();
  }

  get valid() { return !!this.def; }

  reset() {
    if (!this.def) { this.current = ''; this.time = 0; return; }
    this.values = {};
    this.triggers = {};
    for (const p of this.def.parameters) this.values[p.name] = p.default;
    this.current = this.def.initial;
    this.time = 0;
  }

  setParameter(name, value) {
    if (!this.def) return false;
    const key = String(name ?? '').trim();
    const param = this.def.parameters.find((p) => p.name === key);
    if (!param) return false;
    if (param.type === 'trigger') {
      if (value) this.triggers[key] = true;
      return true;
    }
    this.values[key] = param.type === 'bool' ? !!value : finite(value, 0);
    return true;
  }

  setTrigger(name) { return this.setParameter(name, true); }

  get state() { return this.current; }

  getState() { return { state: this.current, time: this.time }; }

  _paramValue(name) {
    const param = this.def.parameters.find((p) => p.name === name);
    if (!param) return undefined;
    if (param.type === 'trigger') return !!this.triggers[name];
    return this.values[name];
  }

  _conditionMet(cond) {
    const value = this._paramValue(cond.param);
    const param = this.def.parameters.find((p) => p.name === cond.param);
    if (param?.type === 'trigger') {
      if (cond.op === 'true' || cond.op === '==') return value === true;
      if (cond.op === 'false' || cond.op === '!=') return value === false;
      return false;
    }
    switch (cond.op) {
      case 'true': return !!value;
      case 'false': return !value;
      case '==': return value === cond.value;
      case '!=': return value !== cond.value;
      case '>': return Number(value) > Number(cond.value);
      case '>=': return Number(value) >= Number(cond.value);
      case '<': return Number(value) < Number(cond.value);
      case '<=': return Number(value) <= Number(cond.value);
      default: return false;
    }
  }

  _transitionMet(t) {
    if (t.all.length && !t.all.every((c) => this._conditionMet(c))) return false;
    if (t.any.length && !t.any.some((c) => this._conditionMet(c))) return false;
    return true;
  }

  // Avanza el tiempo del estado y evalúa las transiciones salientes. Devuelve
  // true si cambió de estado.
  update(dt) {
    if (!this.def) return false;
    this.time += Math.max(0, finite(dt, 0));
    let changed = false;
    const applied = new Set();
    for (let guard = 0; guard < 8; guard++) {
      let picked = null;
      for (const t of this.def.transitions) {
        if (applied.has(t)) continue;
        if (t.from !== '*' && t.from !== this.current) continue;
        const conds = [...t.all, ...t.any];
        const usesTrigger = conds.some((c) => this.def.parameters.find((p) => p.name === c.param)?.type === 'trigger');
        if (t.to === this.current && !usesTrigger) continue;
        if (this._transitionMet(t)) { picked = t; break; }
      }
      if (!picked) break;
      applied.add(picked);
      for (const c of [...picked.all, ...picked.any]) {
        if (this.def.parameters.find((p) => p.name === c.param)?.type === 'trigger') this.triggers[c.param] = false;
      }
      this.current = picked.to;
      this.time = 0;
      changed = true;
    }
    return changed;
  }

  currentStateDef() {
    if (!this.def) return null;
    return this.def.states.find((s) => s.name === this.current) || null;
  }

  // Frame visible del estado actual. `clips` permite resolver un estado que
  // referencia una animación por nombre en vez de frames propios.
  currentFrameName(clips = null) {
    const state = this.currentStateDef();
    if (!state) return '';
    let frames = state.frames;
    let fps = state.fps;
    let loop = state.loop;
    if (!frames.length && state.animation) {
      const clip = clips ? (clips instanceof Map ? clips.get(state.animation) : clips[state.animation]) : null;
      if (clip && Array.isArray(clip.frames) && clip.frames.length) {
        frames = clip.frames;
        if (Number.isFinite(Number(clip.fps))) fps = Number(clip.fps);
        if (typeof clip.loop === 'boolean') loop = clip.loop;
      }
    }
    if (!frames.length) return '';
    const rate = Math.max(1, Number(fps) || 12) * Math.max(0.05, Number(state.speed) || 1);
    const step = Math.floor(Math.max(0, this.time) * rate);
    const index = loop
      ? ((step % frames.length) + frames.length) % frames.length
      : Math.max(0, Math.min(frames.length - 1, step));
    return frames[index] || '';
  }

  toJSON() {
    if (!this.def) return null;
    return JSON.parse(JSON.stringify(this.def));
  }
}
