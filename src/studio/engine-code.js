// Código del motor: editor y ejecutor de VoidScript dentro de Void2D.
// El usuario escribe aquí el código que corre en el motor real con acceso a
// game, engine, studio, editor, graph, gallery, optimizer, ui y audio.
// Las IA vinculadas (FreeMilk, FreeBuff u otra) reciben este código en su
// prompt y pueden escribirlo (write_code) o ejecutarlo (run_code).
import { ScriptRuntime } from '../scripting/probon-script.js';
import { ScriptDebugSession, ScriptBreakpoints } from '../scripting/script-debugger.js';
import { getAppStorage } from '../core/app-storage.js';

export const ENGINE_CODE_KEY = 'probon.engine.code';
export const ENGINE_CODE_FILE = 'codigo-del-motor.pbs';

export const ENGINE_CODE_TEMPLATE = `// Código del motor · VoidScript
// Se ejecuta dentro de Void2D con game, engine, studio, editor, graph, gallery,
// optimizer, ui, audio, mods, player(), toast(msg) y changeScene(nombre).
// FreeMilk y FreeBuff reciben este texto en el prompt y pueden reemplazarlo o
// ejecutarlo con el comando run_code.

let p = player();
if (p != null) print("Jugador en", p.tx, p.ty, "· hora", game.timeOfDay);

// Ejemplo inmediato: cae la noche y el jugador recibe 5 bayas.
game.setTimeOfDay(0.9);
game.addItem("berry", 5);

// Lógica viva: se ejecuta en cada tick del motor mientras el juego corre.
on("tick", fn() {
  if (game.playerEnergy < 45) {
    game.playerEnergy = min(100, game.playerEnergy + 0.02);
  }
});

print("Código del motor listo.");
`;

function now() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function shallow(value, depth, seen) {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string') return JSON.stringify(value);
  if (t === 'number' || t === 'boolean' || t === 'bigint') return String(value);
  if (t === 'function') return 'fn';
  if (t !== 'object') return String(value);
  if (seen.has(value)) return '[circular]';
  if (depth >= 2) return Array.isArray(value) ? `[…${value.length}]` : '{…}';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const items = value.slice(0, 8).map((v) => shallow(v, depth + 1, seen));
      if (value.length > 8) items.push(`…${value.length - 8} más`);
      return `[${items.join(', ')}]`;
    }
    const keys = Object.keys(value);
    const parts = [];
    for (const k of keys.slice(0, 10)) {
      let v;
      try { v = value[k]; } catch (err) { v = '[error]'; }
      parts.push(`${k}: ${shallow(v, depth + 1, seen)}`);
    }
    if (keys.length > 10) parts.push('…');
    return `{${parts.join(', ')}}`;
  } finally {
    seen.delete(value);
  }
}

function formatValue(value, max = 300) {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string') return value.length > max ? `${value.slice(0, max)}…` : value;
  if (t === 'number' || t === 'boolean' || t === 'bigint') return String(value);
  if (t === 'function') return 'fn';
  // Funciones de ProbonScript: no tiene sentido mostrar su estructura interna.
  if (t === 'object' && Array.isArray(value.params) && value.body && value.closure) {
    return `fn(${(value.params || []).join(', ')}) { … }`;
  }
  const out = shallow(value, 0, new Set());
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

export class EngineCode {
  constructor(options = {}) {
    this.studio = options.studio || null;
    this.storage = options.storage || getAppStorage();
    this._game = options.game || null;
    this._engine = options.engine || null;
    this.code = '';
    this.runtime = null;
    this.lastResult = null;
    this.lastError = null;
    this.lastLogs = [];
    this.history = [];
    this.hookErrors = new Map();
    this.breakpoints = new ScriptBreakpoints();
    this.debug = null;
    this.debugCode = '';
    this.debugStarted = 0;
    this.debugFinalized = false;
    this.lastDebugReport = null;
    this.onChange = null;
    this.onRun = null;
    this.onLog = null;
    this.onDebug = null;
    this.onErrorLine = null;
    this._load();
  }

  get game() { return this.studio?.game || this._game || null; }
  get engine() { return this.studio?.engine || this._engine || null; }
  get active() { return !!(this.runtime && this.runtime.hooks && this.runtime.hooks.length); }

  _load() {
    let saved = null;
    try { saved = this.storage?.getItem?.(ENGINE_CODE_KEY) ?? null; } catch (err) { saved = null; }
    if (typeof saved === 'string') this.code = saved;
    else this.code = ENGINE_CODE_TEMPLATE;
  }

  _persist() {
    try { this.storage?.setItem?.(ENGINE_CODE_KEY, this.code); } catch (err) { /* almacenamiento no disponible */ }
  }

  getCode() { return this.code; }

  setCode(source, options = {}) {
    const value = String(source ?? '');
    if (value !== this.code && this.runtime) this.runtime = null;
    this.code = value;
    if (options.persist !== false) this._persist();
    if (options.notify !== false && typeof this.onChange === 'function') {
      try { this.onChange(value); } catch (err) { /* ignorar */ }
    }
    return { ok: true, lines: value.split('\n').length };
  }

  _host() {
    const studio = this.studio;
    const runner = this;
    return {
      filename: ENGINE_CODE_FILE,
      log: (...args) => runner._log(args),
      onError: (err) => runner._hookError(err),
      toast: (message) => { if (studio?.onToast) studio.onToast(String(message ?? '')); },
      changeScene: (ref) => {
        const g = runner.game;
        try { return !!(g && typeof g.changeScene === 'function' && g.changeScene(ref)); }
        catch (err) { return false; }
      },
      player: () => {
        const g = runner.game;
        try {
          if (!g || typeof g._entityTile !== 'function') return null;
          const p = g._entityTile(g.playerId);
          return p ? { tx: p.tx, ty: p.ty, id: g.playerId } : null;
        } catch (err) { return null; }
      },
      game: this.game,
      engine: this.engine,
      studio,
      editor: studio?.editor || null,
      graph: studio?.graph || null,
      gallery: studio?.gallery || null,
      shaderGraph: studio?.shaderGraph || null,
      optimizer: studio?.optimizer || null,
      diagnostics: studio?.diagnostics || null,
      ui: studio?.ui || null,
      audio: studio?.audio || null,
      mods: studio?.mods || null,
    };
  }

  run(source = null, options = {}) {
    const explicit = source !== null && source !== undefined;
    const code = explicit ? String(source) : this.code;
    if (explicit) this.setCode(code, { notify: options.notify !== false });
    this.stopDebug();
    this.lastLogs = [];
    this.lastError = null;
    this.hookErrors.clear();
    const runtime = new ScriptRuntime(this._host());
    runtime.maxSteps = 250000;
    const started = now();
    let value;
    let ok = true;
    try {
      value = runtime.run(code);
    } catch (err) {
      ok = false;
      this.lastError = this._errorInfo(err);
    }
    const result = this._buildResult(runtime, code, started, ok, value, this.lastError);
    return this._finishResult(result, code, runtime);
  }

  // --- Depuración paso a paso de ProbonScript ---
  setBreakpoint(line) { return this.breakpoints.set(ENGINE_CODE_FILE, line); }
  clearBreakpoint(line) { return this.breakpoints.clear(ENGINE_CODE_FILE, line); }
  toggleBreakpoint(line) { return this.breakpoints.toggle(ENGINE_CODE_FILE, line); }
  getBreakpoints() { return this.breakpoints.list(ENGINE_CODE_FILE); }

  startDebug(source = null, options = {}) {
    const explicit = source !== null && source !== undefined;
    const code = explicit ? String(source) : this.code;
    if (explicit) this.setCode(code, { notify: options.notify !== false });
    if (this.debug) this.stopDebug();
    this.lastLogs = [];
    this.lastError = null;
    this.hookErrors.clear();
    this.debugCode = code;
    this.debugStarted = now();
    this.debugFinalized = false;
    const runtime = new ScriptRuntime(this._host());
    runtime.maxSteps = 250000;
    const session = new ScriptDebugSession(runtime, {
      source: code,
      file: ENGINE_CODE_FILE,
      breakpoints: this.breakpoints,
    });
    this.debug = session;
    const report = session.begin({ pauseOnEntry: options.pauseOnEntry !== false });
    return this._afterDebug(report);
  }

  debugStep() {
    if (!this.debug) return null;
    return this._afterDebug(this.debug.step());
  }

  debugContinueSync() {
    if (!this.debug) return null;
    return this._afterDebug(this.debug.continueSync());
  }

  debugContinue() {
    if (!this.debug) return Promise.resolve(null);
    const session = this.debug;
    const pending = session.continueAsync();
    if (pending && typeof pending.then === 'function') {
      return pending.then((report) => (this.debug === session ? this._afterDebug(report) : report));
    }
    return this._afterDebug(pending);
  }

  debugPause() {
    if (!this.debug) return null;
    return this.debug.pause();
  }

  stopDebug() {
    const session = this.debug;
    if (!session) return null;
    const report = session.stop();
    this.debug = null;
    return report;
  }

  _afterDebug(report) {
    if (!report) return report;
    this.lastDebugReport = report;
    if ((report.state === 'done' || report.state === 'error') && !this.debugFinalized) {
      this.debugFinalized = true;
      const runtime = this.debug ? this.debug.runtime : null;
      const ok = report.state === 'done';
      const error = ok ? null : this._debugErrorInfo(report.error);
      const result = this._buildResult(runtime, this.debugCode, this.debugStarted, ok, report.value, error);
      result.debug = true;
      this._finishResult(result, this.debugCode, runtime);
    }
    if (typeof this.onDebug === 'function') {
      try { this.onDebug(report); } catch (err) { /* ignorar */ }
    }
    return report;
  }

  _debugErrorInfo(info) {
    if (!info) return { name: 'Error', message: 'error', full: 'error', file: ENGINE_CODE_FILE, line: 0, col: 0, frames: [] };
    return {
      name: info.name || 'Error',
      message: info.message || 'error',
      full: info.full || info.message || 'error',
      file: info.file || ENGINE_CODE_FILE,
      line: Number(info.line) || 0,
      col: Number(info.col) || 0,
      frames: Array.isArray(info.frames) ? info.frames : [],
    };
  }

  _buildResult(runtime, code, started, ok, rawValue, error) {
    const ms = Math.round((now() - started) * 100) / 100;
    return {
      ok,
      value: ok ? formatValue(rawValue) : null,
      rawValue: ok ? rawValue : null,
      logs: this.lastLogs.slice(),
      error: ok ? null : error,
      hooks: ok && runtime ? runtime.hooks.map((h) => h.event) : [],
      ms,
      lines: code.split('\n').length,
      file: ENGINE_CODE_FILE,
    };
  }

  _finishResult(result, code, runtime) {
    this.runtime = result.ok ? runtime : null;
    this.lastResult = result;
    if (!result.ok) this.lastError = result.error;
    this._record(result, code);
    if (!result.ok) {
      const info = result.error || { file: ENGINE_CODE_FILE, line: 0, col: 0, message: 'error' };
      const full = `${info.file}${info.line ? ':' + info.line : ''}${info.col ? ':' + info.col : ''} · ${info.message}`;
      this.studio?.log?.(`Código del motor → ${full}`, 'err');
      try {
        this.studio?.diagnostics?.capture?.(new Error(info.message), {
          source: 'código del motor', file: info.file, line: info.line, col: info.col,
          hint: 'Revisa la línea indicada en Studio → IA → Código del motor y pulsa Ejecutar en el motor.',
        });
      } catch (err) { /* ignorar */ }
      this._notifyErrorLine(info);
    } else if (this.studio?.log) {
      const ev = result.hooks.length ? ` · eventos: ${result.hooks.join(', ')}` : '';
      const val = result.value && result.value !== 'undefined' && result.value !== 'null' ? ' · ' + result.value : '';
      this.studio.log(`Código del motor → ok en ${result.ms} ms${ev}${val}`, 'ok');
    }
    if (typeof this.onRun === 'function') {
      try { this.onRun(result); } catch (err) { /* ignorar */ }
    }
    return result;
  }

  _notifyErrorLine(info) {
    if (typeof this.onErrorLine === 'function') {
      try { this.onErrorLine(info); } catch (err) { /* ignorar */ }
    }
  }

  tick(dt = 0) {
    return this.emit('tick', { dt, engine: this.engine, game: this.game });
  }

  // Reparte un evento del motor a los on(evento, fn) de ProbonScript.
  emit(event, payload = null) {
    const runtime = this.runtime;
    if (!runtime || !runtime.hooks.length) return 0;
    return runtime.emit(event, payload).length;
  }

  stop() {
    const had = this.active;
    if (!this.runtime) return false;
    this.runtime = null;
    return had;
  }

  _record(result, code) {
    const info = result.error;
    const entry = {
      time: Date.now(),
      ok: result.ok,
      ms: result.ms,
      lines: result.lines,
      source: code.length > 1500 ? `${code.slice(0, 1500)}…` : code,
      value: result.ok ? result.value : null,
      message: result.ok
        ? (result.value || '')
        : `${info?.file || ENGINE_CODE_FILE}${info?.line ? ':' + info.line : ''} · ${info?.message || 'error'}`,
      hooks: result.hooks,
    };
    this.history.push(entry);
    if (this.history.length > 30) this.history.shift();
  }

  _errorInfo(err) {
    return {
      name: err?.name || 'Error',
      message: err?.detail || err?.message || String(err),
      full: err?.message || String(err),
      file: err?.file || ENGINE_CODE_FILE,
      line: Number(err?.line) || 0,
      col: Number(err?.col) || 0,
      frames: Array.isArray(err?.frames) ? err.frames : [],
    };
  }

  _log(args) {
    const line = args.map((a) => formatValue(a)).join(' ');
    this.lastLogs.push(line);
    if (this.lastLogs.length > 80) this.lastLogs.shift();
    if (this.studio?.log) this.studio.log(`Código del motor · ${line}`, '');
    else if (typeof console !== 'undefined') console.log('[Código del motor]', line);
    if (typeof this.onLog === 'function') {
      try { this.onLog(line); } catch (err) { /* ignorar */ }
    }
  }

  _hookError(err) {
    const info = this._errorInfo(err);
    this.lastError = info;
    const key = `${info.file}:${info.line}:${info.message}`;
    const time = Date.now();
    if (time - (this.hookErrors.get(key) || 0) < 2000) return;
    this.hookErrors.set(key, time);
    if (this.hookErrors.size > 40) {
      const oldest = [...this.hookErrors.entries()].sort((a, b) => a[1] - b[1])[0];
      if (oldest) this.hookErrors.delete(oldest[0]);
    }
    this.studio?.log?.(`Código del motor (on) → ${info.file}${info.line ? ':' + info.line : ''} · ${info.message}`, 'err');
    try {
      this.studio?.diagnostics?.capture?.(new Error(info.message), {
        source: 'código del motor', file: info.file, line: info.line, col: info.col,
        hint: 'Error en un evento on("tick") del Código del motor: revisa la línea indicada.',
      });
    } catch (e) { /* ignorar */ }
    this._notifyErrorLine(info);
  }
}
