// Historial global de cambios de Probon Studio: guarda estados completos de
// mapa, datos, UI, shader graph, atlas externos y galería con etiquetas, y
// permite deshacer, rehacer y saltar a cualquier paso del historial.
export class History {
  constructor(options = {}) {
    this.limit = Math.max(2, Math.round(Number(options.limit) || 60));
    this.capture = typeof options.capture === 'function' ? options.capture : () => ({});
    this.apply = typeof options.apply === 'function' ? options.apply : () => {};
    this.onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    this.entries = [];
    this.index = -1;
    this.replaying = false;
  }

  get seeded() { return this.index >= 0 && this.entries.length > 0; }

  canUndo() { return this.index > 0; }

  canRedo() { return this.index >= 0 && this.index < this.entries.length - 1; }

  current() {
    return this.seeded ? this.entries[this.index] : null;
  }

  getState() {
    return {
      index: this.index,
      entries: this.entries.map((e) => ({ label: e.label, domain: e.domain, at: e.at })),
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
    };
  }

  _snapshot() {
    try {
      const value = this.capture();
      return value === undefined ? null : JSON.parse(JSON.stringify(value));
    } catch (err) {
      return null;
    }
  }

  _same(a, b) {
    try { return JSON.stringify(a) === JSON.stringify(b); }
    catch (err) { return false; }
  }

  // Guarda el estado inicial como paso 0 del historial.
  seed(label = 'Inicio', domain = 'inicio') {
    const snapshot = this._snapshot();
    if (snapshot === null) return false;
    this.entries = [{ label: String(label || 'Inicio'), domain: String(domain || 'inicio'), at: Date.now(), snapshot }];
    this.index = 0;
    this.onChange(this);
    return true;
  }

  ensure() {
    if (this.seeded) return true;
    return this.seed();
  }

  // Registra el estado actual tras un cambio. Si el estado no cambió no crea
  // paso. Con coalesceKey, los gestos continuos (arrastrar el pincel, pintar
  // píxeles, mover sliders…) se funden en un solo paso dentro de withinMs.
  record(label = 'Cambio', domain = 'general', options = {}) {
    if (this.replaying) return false;
    const snapshot = this._snapshot();
    if (snapshot === null) return false;
    const text = String(label || 'Cambio');
    const dom = String(domain || 'general');
    const now = Date.now();
    if (!this.seeded) {
      this.entries = [{ label: 'Inicio', domain: 'inicio', at: now, snapshot }];
      this.index = 0;
      this.onChange(this);
      return false;
    }
    const prev = this.entries[this.index];
    if (prev && this._same(prev.snapshot, snapshot)) return false;
    const coalesceKey = options.coalesceKey ? String(options.coalesceKey) : '';
    const withinMs = Math.max(0, Number(options.withinMs ?? 900));
    if (coalesceKey && this.index === this.entries.length - 1 && prev && prev.coalesceKey === coalesceKey && now - prev.at <= withinMs) {
      prev.snapshot = snapshot;
      prev.label = text;
      prev.at = now;
      this.onChange(this);
      return true;
    }
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ label: text, domain: dom, at: now, snapshot, coalesceKey });
    while (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length - 1;
    this.onChange(this);
    return true;
  }

  _restore(entry) {
    let snapshot = null;
    try { snapshot = JSON.parse(JSON.stringify(entry.snapshot)); }
    catch (err) { return false; }
    this.replaying = true;
    try { this.apply(snapshot, { label: entry.label, domain: entry.domain }); }
    finally { this.replaying = false; }
    return true;
  }

  undo() {
    if (!this.canUndo()) return null;
    const from = this.entries[this.index];
    const target = this.entries[this.index - 1];
    if (!this._restore(target)) return null;
    this.index--;
    this.onChange(this);
    return { label: from.label, domain: from.domain };
  }

  redo() {
    if (!this.canRedo()) return null;
    const target = this.entries[this.index + 1];
    if (!this._restore(target)) return null;
    this.index++;
    this.onChange(this);
    return { label: target.label, domain: target.domain };
  }

  // Salta a cualquier paso del historial (deshace o rehace varios de golpe).
  jump(index) {
    const raw = Math.round(Number(index));
    if (!Number.isFinite(raw) || !this.entries.length) return null;
    const target = Math.max(0, Math.min(this.entries.length - 1, raw));
    const prev = this.index;
    if (target === prev) return null;
    const undone = target < prev;
    const entry = this.entries[target];
    const from = this.entries[prev];
    if (!this._restore(entry)) return null;
    this.index = target;
    this.onChange(this);
    return {
      label: undone ? from.label : entry.label,
      domain: undone ? from.domain : entry.domain,
      undone,
      steps: Math.abs(prev - target),
    };
  }
}
