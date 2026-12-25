// Panel de depuración paso a paso para los editores de ProbonScript:
// margen con números de línea para marcar puntos de interrupción por archivo y
// línea, botones Depurar/Paso/Continuar/Pausar/Detener, pila de llamadas y
// valores locales.
import { ScriptBreakpoints, formatDebugValue } from './script-debugger.js';

export class ScriptDebugPanel {
  constructor(options = {}) {
    this.container = options.container || null;
    this.textarea = options.textarea || null;
    this.gutter = options.gutter || null;
    this.breakpoints = options.breakpoints || new ScriptBreakpoints();
    this.getFile = typeof options.getFile === 'function' ? options.getFile : () => 'script.pbs';
    this.start = typeof options.start === 'function' ? options.start : null;
    this.step = typeof options.step === 'function' ? options.step : null;
    this.continueRun = typeof options.continueRun === 'function' ? options.continueRun : null;
    this.pause = typeof options.pause === 'function' ? options.pause : null;
    this.stop = typeof options.stop === 'function' ? options.stop : null;
    this.onToast = typeof options.onToast === 'function' ? options.onToast : null;
    this.onReport = typeof options.onReport === 'function' ? options.onReport : null;
    this.lastReport = null;
    this.els = null;
    this._busy = false;
    this._disposed = false;
    this._gutterFile = '';
    this._gutterLines = 0;
    this._build();
    this._bind();
    this.refreshGutter();
    this.render(null);
  }

  _build() {
    const root = this.container;
    if (!root) return;
    root.innerHTML = `
      <div class="tool-row script-debug-controls">
        <button type="button" class="btn accent small" data-debug="start" data-focusable>Depurar</button>
        <button type="button" class="btn ghost small" data-debug="step" data-focusable>Paso</button>
        <button type="button" class="btn ghost small" data-debug="continue" data-focusable>Continuar</button>
        <button type="button" class="btn ghost small" data-debug="pause" data-focusable>Pausar</button>
        <button type="button" class="btn ghost small" data-debug="stop" data-focusable>Detener</button>
        <button type="button" class="btn ghost small" data-debug="mark" data-focusable>Marcar línea</button>
      </div>
      <p class="muted script-debug-status" data-debug="status" aria-live="polite">Sin depurar. Toca un número de línea del margen y pulsa Depurar.</p>
      <div class="tool-row script-debug-bps" data-debug="bps" aria-label="Puntos de interrupción"></div>
      <div class="script-debug-panels">
        <div class="script-debug-box">
          <div class="script-debug-title">Pila de llamadas</div>
          <div class="log-list script-debug-list" data-debug="stack" aria-live="polite"></div>
        </div>
        <div class="script-debug-box">
          <div class="script-debug-title">Valores locales</div>
          <div class="log-list script-debug-list" data-debug="locals" aria-live="polite"></div>
        </div>
      </div>
    `;
    const q = (sel) => root.querySelector(sel);
    this.els = {
      start: q('[data-debug="start"]'),
      step: q('[data-debug="step"]'),
      continue: q('[data-debug="continue"]'),
      pause: q('[data-debug="pause"]'),
      stop: q('[data-debug="stop"]'),
      mark: q('[data-debug="mark"]'),
      status: q('[data-debug="status"]'),
      bps: q('[data-debug="bps"]'),
      stack: q('[data-debug="stack"]'),
      locals: q('[data-debug="locals"]'),
    };
  }

  _bind() {
    const on = (el, ev, fn) => { if (el && typeof el.addEventListener === 'function') el.addEventListener(ev, fn); };
    on(this.els?.start, 'click', () => this._onStart());
    on(this.els?.step, 'click', () => this._onStep());
    on(this.els?.continue, 'click', () => this._onContinue());
    on(this.els?.pause, 'click', () => this._onPause());
    on(this.els?.stop, 'click', () => this._onStop());
    on(this.els?.mark, 'click', () => this._markAtCursor());
    on(this.els?.bps, 'click', (e) => {
      const chip = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-bp-line]') : null;
      if (!chip) return;
      this.toggleBreakpoint(Number(chip.dataset.bpLine));
    });
    on(this.gutter, 'click', (e) => {
      const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-line]') : null;
      if (!btn) return;
      this.toggleBreakpoint(Number(btn.dataset.line));
    });
    if (this.textarea) {
      on(this.textarea, 'input', () => this.refreshGutter());
      on(this.textarea, 'scroll', () => { if (this.gutter) this.gutter.scrollTop = this.textarea.scrollTop || 0; });
    }
  }

  _statusText(rep) {
    if (!rep) return 'Sin depurar. Toca un número de línea del margen y pulsa Depurar.';
    const loc = rep.location;
    const file = (loc && loc.file) || this.getFile();
    const where = loc ? `${file}:${loc.line || 0}` : file;
    if (rep.state === 'paused') {
      if (rep.reason === 'breakpoint') return `Pausado en ${where} · punto de interrupción.`;
      if (rep.reason === 'entry') return `Pausado al inicio · ${where}. Avanza con Paso o Continúa hasta un punto de interrupción.`;
      if (rep.reason === 'step') return `Pausado en ${where} · paso a paso.`;
      return `Pausado en ${where}.`;
    }
    if (rep.state === 'done') {
      const val = rep.value === undefined ? '' : ` · resultado: ${formatDebugValue(rep.value)}`;
      return `Depuración terminada · ${rep.steps || 0} instrucción(es)${val}.`;
    }
    if (rep.state === 'error') {
      const e = rep.error || {};
      return `Error en ${e.file || this.getFile()}:${e.line || 0} · ${e.message || 'fallo'}. Corrige el script y pulsa Depurar para reanudar.`;
    }
    if (rep.state === 'stopped') return 'Depuración detenida.';
    return 'Sin depurar.';
  }

  render(report) {
    this.lastReport = report || null;
    const rep = report || null;
    const b = this.els;
    if (!b) return;
    if (b.status) b.status.textContent = this._statusText(rep);
    if (b.stack) {
      b.stack.innerHTML = '';
      const frames = rep && Array.isArray(rep.stack) ? rep.stack : [];
      if (!frames.length) {
        const d = document.createElement('div');
        d.textContent = rep && rep.state === 'error' ? 'Sin pila disponible.' : 'Sin pila: el script no está en pausa.';
        b.stack.appendChild(d);
      } else {
        frames.forEach((f, i) => {
          const d = document.createElement('div');
          if (i === 0) d.className = 'ok';
          d.textContent = `#${i + 1} ${f.name || 'inicio'} · ${f.file || this.getFile()}:${f.line || 0}`;
          b.stack.appendChild(d);
        });
      }
    }
    if (b.locals) {
      b.locals.innerHTML = '';
      const entries = rep && rep.locals ? Object.entries(rep.locals) : [];
      if (!entries.length) {
        const d = document.createElement('div');
        d.textContent = rep && rep.state === 'paused' ? 'Sin variables locales.' : 'Sin locales: pausa el script para inspeccionarlos.';
        b.locals.appendChild(d);
      } else {
        for (const [name, value] of entries) {
          const d = document.createElement('div');
          d.textContent = `${name} = ${formatDebugValue(value)}`;
          b.locals.appendChild(d);
        }
      }
    }
    this._updateButtons(rep);
  }

  _updateButtons(rep) {
    const b = this.els;
    if (!b) return;
    const paused = !!(rep && rep.state === 'paused');
    const busy = !!this._busy;
    const set = (btn, disabled) => { if (btn) btn.disabled = !!disabled; };
    set(b.start, busy);
    set(b.step, !paused || busy);
    set(b.continue, !paused || busy);
    set(b.pause, !busy);
    set(b.stop, !(paused || busy));
    if (b.start) b.start.textContent = paused ? 'Reiniciar' : (rep && rep.state === 'error' ? 'Depurar de nuevo' : 'Depurar');
  }

  _applyReport(report) {
    this._busy = false;
    if (!report) {
      this.render(null);
      return null;
    }
    if (typeof this.onReport === 'function') {
      try { this.onReport(report); } catch (err) { /* la interfaz no rompe la depuración */ }
    }
    this.render(report);
    const line = (report.location && report.location.line) || (report.error && report.error.line) || 0;
    if (line) this.highlightLine(line);
    return report;
  }

  _showError(err) {
    this._busy = false;
    if (this.els?.status) {
      this.els.status.textContent = `Error: ${err && err.message ? err.message : String(err)}`;
    }
    this._updateButtons(this.lastReport);
  }

  _onStart() {
    if (!this.start) return;
    this._busy = false;
    let report = null;
    try { report = this.start(); } catch (err) { this._showError(err); return; }
    this._applyReport(report);
  }

  _onStep() {
    if (!this.step) return;
    let report = null;
    try { report = this.step(); } catch (err) { this._showError(err); return; }
    if (report) this._applyReport(report);
  }

  _onContinue() {
    if (!this.continueRun) return;
    let result = null;
    try { result = this.continueRun(); } catch (err) { this._showError(err); return; }
    if (result && typeof result.then === 'function') {
      this._busy = true;
      if (this.els?.status) this.els.status.textContent = 'Ejecutando script…';
      this._updateButtons(this.lastReport);
      result.then(
        (report) => { if (!this._disposed) this._applyReport(report); },
        (err) => { if (!this._disposed) this._showError(err); }
      );
    } else {
      this._applyReport(result);
    }
  }

  _onPause() {
    if (!this.pause) return;
    let report = null;
    try { report = this.pause(); } catch (err) { this._showError(err); return; }
    if (report && report.state === 'running' && this.els?.status) {
      this.els.status.textContent = 'Pausando en la siguiente instrucción…';
    }
  }

  _onStop() {
    if (!this.stop) return;
    let report = null;
    try { report = this.stop(); } catch (err) { this._showError(err); return; }
    this._busy = false;
    if (report) this._applyReport(report);
    else this.render(null);
  }

  refreshGutter() {
    this.renderBreakpoints();
    if (!this.gutter || !this.textarea) return;
    const lines = Math.max(1, String(this.textarea.value || '').split('\n').length);
    const file = this.getFile();
    if (this._gutterFile === file && this._gutterLines === lines && this.gutter.children.length === lines) {
      for (const btn of this.gutter.children) {
        const n = Number(btn.dataset.line);
        const on = this.breakpoints.has(file, n);
        btn.classList.toggle('has-breakpoint', on);
        btn.title = `Línea ${n} · ${on ? 'quitar' : 'marcar'} punto de interrupción`;
        btn.setAttribute('aria-label', `Línea ${n}: ${on ? 'quitar' : 'marcar'} punto de interrupción`);
      }
      this.gutter.scrollTop = this.textarea.scrollTop || 0;
      return;
    }
    this._gutterFile = file;
    this._gutterLines = lines;
    this.gutter.innerHTML = '';
    if (typeof document === 'undefined') return;
    for (let n = 1; n <= lines; n++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const on = this.breakpoints.has(file, n);
      btn.className = 'code-line' + (on ? ' has-breakpoint' : '');
      btn.dataset.line = String(n);
      btn.textContent = String(n);
      btn.title = `Línea ${n} · ${on ? 'quitar' : 'marcar'} punto de interrupción`;
      btn.setAttribute('aria-label', `Línea ${n}: ${on ? 'quitar' : 'marcar'} punto de interrupción`);
      this.gutter.appendChild(btn);
    }
    this.gutter.scrollTop = this.textarea.scrollTop || 0;
  }

  renderBreakpoints() {
    const box = this.els?.bps;
    if (!box) return;
    const file = this.getFile();
    const lines = this.breakpoints.list(file);
    box.innerHTML = '';
    if (!lines.length) {
      const span = document.createElement('span');
      span.className = 'muted';
      span.textContent = 'Sin puntos de interrupción en este archivo.';
      box.appendChild(span);
      return;
    }
    for (const line of lines) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'btn ghost small script-bp-chip';
      chip.dataset.bpLine = String(line);
      chip.textContent = `${file}:${line} ×`;
      chip.title = `Quitar punto de interrupción en ${file}:${line}`;
      box.appendChild(chip);
    }
  }

  refresh() {
    if (this.lastReport && this.lastReport.file && this.lastReport.file !== this.getFile()) this.render(null);
    this.refreshGutter();
  }

  reset() {
    this._busy = false;
    this.render(null);
  }

  toggleBreakpoint(line) {
    const n = Math.trunc(Number(line));
    if (!Number.isFinite(n) || n <= 0) return false;
    const file = this.getFile();
    const on = this.breakpoints.toggle(file, n);
    this.refreshGutter();
    if (this.onToast) this.onToast(on ? `Punto de interrupción en ${file}:${n}` : `Punto quitado en ${file}:${n}`);
    return on;
  }

  _markAtCursor() {
    if (!this.textarea) return;
    const pos = Number(this.textarea.selectionStart) || 0;
    const line = String(this.textarea.value || '').slice(0, pos).split('\n').length;
    this.toggleBreakpoint(line);
  }

  // Selecciona la línea exacta en el editor y la acerca a la vista sin abrir
  // el teclado en el móvil.
  highlightLine(line) {
    const ta = this.textarea;
    const n = Math.trunc(Number(line));
    if (!ta || !Number.isFinite(n) || n <= 0) return false;
    const lines = String(ta.value || '').split('\n');
    if (n > lines.length) return false;
    let start = 0;
    for (let i = 0; i < n - 1; i++) start += lines[i].length + 1;
    const end = start + lines[n - 1].length;
    try { ta.setSelectionRange(start, end); } catch (err) { /* selección opcional */ }
    try {
      let lineHeight = 17;
      if (typeof getComputedStyle === 'function') {
        const parsed = parseFloat(getComputedStyle(ta).lineHeight);
        if (Number.isFinite(parsed) && parsed > 0) lineHeight = parsed;
      }
      const view = Number(ta.clientHeight) || 0;
      const top = (n - 1) * lineHeight;
      if (view <= 0 || top < ta.scrollTop || top > ta.scrollTop + view - lineHeight * 2) {
        ta.scrollTop = Math.max(0, top - Math.max(0, view / 3));
      }
    } catch (err) { /* scroll opcional */ }
    if (this.gutter) this.gutter.scrollTop = ta.scrollTop || 0;
    return true;
  }

  dispose() {
    this._disposed = true;
  }
}
