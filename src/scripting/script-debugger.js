// Depurador paso a paso de ProbonScript: puntos de interrupción por archivo y
// línea, pausa en una llamada, pila de llamadas, valores locales, avance
// instrucción a instrucción y continuación por rodajas sin bloquear la interfaz.
function clock() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

export class ScriptBreakpoints {
  constructor() {
    this.files = new Map();
  }

  _file(file) { return String(file || 'script.pbs'); }

  _line(line) {
    const n = Math.trunc(Number(line));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  set(file, line) {
    const f = this._file(file);
    const n = this._line(line);
    if (!n) return false;
    if (!this.files.has(f)) this.files.set(f, new Set());
    this.files.get(f).add(n);
    return true;
  }

  clear(file, line) {
    const f = this._file(file);
    const n = this._line(line);
    const set = this.files.get(f);
    if (!set || !set.has(n)) return false;
    set.delete(n);
    if (!set.size) this.files.delete(f);
    return true;
  }

  toggle(file, line) {
    if (this.has(file, line)) {
      this.clear(file, line);
      return false;
    }
    return this.set(file, line);
  }

  has(file, line) {
    const set = this.files.get(this._file(file));
    const n = this._line(line);
    return !!(set && n && set.has(n));
  }

  list(file) {
    const set = this.files.get(this._file(file));
    return set ? [...set].sort((a, b) => a - b) : [];
  }

  filesWithBreakpoints() {
    return [...this.files.keys()].sort();
  }

  entries() {
    const out = [];
    for (const file of this.filesWithBreakpoints()) {
      for (const line of this.list(file)) out.push({ file, line });
    }
    return out;
  }

  clearFile(file) { return this.files.delete(this._file(file)); }

  clearAll() { this.files.clear(); }
}

export function formatDebugValue(value, max = 160) {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string') {
    const text = JSON.stringify(value);
    return text.length > max ? `${text.slice(0, max)}…` : text;
  }
  if (t === 'number' || t === 'boolean' || t === 'bigint') return String(value);
  if (t === 'function') {
    if (Array.isArray(value.params) && value.body && value.closure) {
      return `fn(${(value.params || []).join(', ')}) { … }`;
    }
    return 'fn';
  }
  if (t !== 'object') return String(value);
  try {
    if (Array.isArray(value)) {
      const parts = value.slice(0, 8).map((v) => formatDebugValue(v, 40));
      if (value.length > 8) parts.push(`…${value.length - 8} más`);
      const text = `[${parts.join(', ')}]`;
      return text.length > max ? `${text.slice(0, max)}…` : text;
    }
    const keys = Object.keys(value);
    const parts = [];
    for (const k of keys.slice(0, 8)) {
      let v;
      try { v = value[k]; } catch (err) { v = '[error]'; }
      parts.push(`${k}: ${formatDebugValue(v, 40)}`);
    }
    if (keys.length > 8) parts.push('…');
    const text = `{${parts.join(', ')}}`;
    return text.length > max ? `${text.slice(0, max)}…` : text;
  } catch (err) {
    return '[objeto]';
  }
}

function normalizeError(err, fallbackFile, currentLine) {
  const src = err || {};
  const file = src.file || fallbackFile || '';
  const line = Number(src.line) || Number(currentLine) || 0;
  const message = src.detail || src.message || String(err || 'error');
  const frames = Array.isArray(src.frames) ? src.frames.map((f) => ({ ...f })) : [];
  return {
    name: src.name || 'Error',
    message,
    full: src.message || message,
    file,
    line,
    col: Number(src.col) || 0,
    frames,
  };
}

export class ScriptDebugSession {
  constructor(runtime, options = {}) {
    this.runtime = runtime;
    this.file = options.file || runtime?.file || 'script.pbs';
    if (runtime && options.file) runtime.file = this.file;
    this.source = String(options.source ?? '');
    this.breakpoints = options.breakpoints || null;
    this.schedule = typeof options.schedule === 'function'
      ? options.schedule
      : ((fn) => setTimeout(fn, 0));
    this.sliceMs = Math.max(1, Number(options.sliceMs) || 8);
    this.onState = typeof options.onState === 'function' ? options.onState : null;
    this.state = 'idle';
    this.reason = '';
    this.location = null;
    this.result = undefined;
    this.error = null;
    this.generator = null;
    this._suppressKey = '';
    this._pauseRequested = false;
    this._asyncPromise = null;
    this._asyncResolve = null;
  }

  get stack() { return this.runtime ? this.runtime.getScriptStack() : []; }

  get locals() { return this.runtime ? this.runtime.getLocals() : {}; }

  _isBreakpoint(cp) {
    return !!(this.breakpoints && this.breakpoints.has(cp.file, cp.line));
  }

  _emit() {
    if (typeof this.onState === 'function') {
      try { this.onState(this.report()); } catch (err) { /* la interfaz no rompe la ejecución */ }
    }
  }

  begin(options = {}) {
    if (this.state !== 'idle') return this.report();
    try {
      this.generator = this.runtime.startDebug(this.source);
    } catch (err) {
      return this._fail(err);
    }
    let r;
    try {
      r = this.generator.next();
    } catch (err) {
      return this._fail(err);
    }
    if (r.done) return this._complete(r.value);
    const cp = r.value && r.value.type === 'checkpoint' ? r.value : null;
    if (!cp) {
      this.state = 'running';
      return this._advance('continue');
    }
    if (options.pauseOnEntry !== false) return this._pause(cp, 'entry');
    this.location = { file: cp.file, line: cp.line };
    if (this._isBreakpoint(cp)) return this._pause(cp, 'breakpoint');
    this.state = 'running';
    return this._advance('continue');
  }

  step() {
    if (this.state !== 'paused') return this.report();
    this.state = 'running';
    this.reason = '';
    return this._advance('step');
  }

  continueSync() {
    if (this.state !== 'paused') return this.report();
    this.state = 'running';
    this.reason = '';
    return this._advance('continue');
  }

  // Continúa la ejecución por rodajas breves para no bloquear la interfaz.
  continueAsync() {
    if (this._asyncPromise) return this._asyncPromise;
    if (this.state !== 'paused') return Promise.resolve(this.report());
    const promise = new Promise((resolve) => { this._asyncResolve = resolve; });
    this._asyncPromise = promise;
    this.state = 'running';
    this.reason = '';
    this._pumpSlice();
    return promise;
  }

  pause() {
    if (this.state === 'running') this._pauseRequested = true;
    return this.report();
  }

  stop() {
    if (this.state === 'done' || this.state === 'error' || this.state === 'stopped') return this.report();
    this.state = 'stopped';
    this.reason = 'stopped';
    this.location = null;
    this._pauseRequested = false;
    this.generator = null;
    if (this.runtime && typeof this.runtime.stopDebug === 'function') this.runtime.stopDebug();
    this._settleAsync(this.report());
    this._emit();
    return this.report();
  }

  report() {
    const paused = this.state === 'paused';
    const error = this.error ? { ...this.error, frames: this.error.frames.slice() } : null;
    return {
      state: this.state,
      reason: this.reason,
      paused,
      done: this.state === 'done',
      error,
      value: this.state === 'done' ? this.result : undefined,
      location: this.location ? { ...this.location } : null,
      stack: paused ? this.runtime.getScriptStack() : (error ? error.frames : []),
      locals: paused ? this.runtime.getLocals() : {},
      file: this.file,
      steps: this.runtime ? (this.runtime.steps || 0) : 0,
    };
  }

  _advance(mode) {
    const gen = this.generator;
    if (!gen) return this.report();
    for (;;) {
      let r;
      try {
        r = gen.next();
      } catch (err) {
        return this._fail(err);
      }
      if (r.done) return this._complete(r.value);
      const cp = r.value;
      if (!cp || cp.type !== 'checkpoint') continue;
      const key = `${cp.file}:${cp.line}`;
      if (this._suppressKey && this._suppressKey !== key) this._suppressKey = '';
      if (mode === 'step') return this._pause(cp, 'step');
      if (this._pauseRequested) return this._pause(cp, 'pause');
      if (this._isBreakpoint(cp) && this._suppressKey !== key) return this._pause(cp, 'breakpoint');
    }
  }

  _pumpSlice() {
    if (this.state !== 'running' || !this.generator) {
      this._settleAsync(this.report());
      return;
    }
    const started = clock();
    for (;;) {
      let r;
      try {
        r = this.generator.next();
      } catch (err) {
        this._fail(err);
        this._settleAsync(this.report());
        return;
      }
      if (r.done) {
        this._complete(r.value);
        this._settleAsync(this.report());
        return;
      }
      const cp = r.value;
      if (cp && cp.type === 'checkpoint') {
        const key = `${cp.file}:${cp.line}`;
        if (this._suppressKey && this._suppressKey !== key) this._suppressKey = '';
        if (this._pauseRequested) {
          this._pause(cp, 'pause');
          this._settleAsync(this.report());
          return;
        }
        if (this._isBreakpoint(cp) && this._suppressKey !== key) {
          this._pause(cp, 'breakpoint');
          this._settleAsync(this.report());
          return;
        }
      }
      if (clock() - started >= this.sliceMs) {
        if (typeof this.schedule === 'function') {
          this.schedule(() => this._pumpSlice());
          return;
        }
      }
    }
  }

  _settleAsync(report) {
    this._asyncPromise = null;
    const resolve = this._asyncResolve;
    this._asyncResolve = null;
    if (typeof resolve === 'function') resolve(report);
  }

  _pause(cp, reason) {
    this.state = 'paused';
    this.reason = reason;
    this._pauseRequested = false;
    this.location = { file: cp.file, line: cp.line };
    this._suppressKey = `${cp.file}:${cp.line}`;
    this._emit();
    return this.report();
  }

  _complete(value) {
    this.state = 'done';
    this.reason = 'done';
    this.result = value;
    this.location = null;
    this._emit();
    return this.report();
  }

  _fail(err) {
    this.state = 'error';
    this.reason = 'error';
    this.error = normalizeError(err, this.file, this.runtime ? this.runtime.currentLine : 0);
    this.location = { file: this.error.file, line: this.error.line };
    this.generator = null;
    if (this.runtime && typeof this.runtime.stopDebug === 'function') this.runtime.stopDebug();
    this._emit();
    return this.report();
  }
}
