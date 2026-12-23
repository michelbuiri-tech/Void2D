// Localizador de errores de Probon: captura fallos de ventana, promesas,
// motor y mods, los asocia a archivo/línea y ofrece pistas de corrección.
export class ErrorLocator {
  constructor(options = {}) {
    this.errors = [];
    this.maxErrors = 80;
    this.onChange = options.onChange || (() => {});
    this.installed = false;
    this.counter = 1;
    this.selfCheckLast = null;
  }

  install() {
    if (this.installed || typeof window === 'undefined') return;
    this.installed = true;
    window.addEventListener('error', (e) => {
      if (e.error) this.capture(e.error, { source: 'window', file: e.filename, line: e.lineno, col: e.colno });
      else this.capture(new Error(e.message || 'Error de ventana'), { source: 'window', file: e.filename, line: e.lineno, col: e.colno });
    });
    window.addEventListener('unhandledrejection', (e) => {
      const err = e.reason instanceof Error ? e.reason : new Error(String(e.reason ?? 'Promesa rechazada'));
      this.capture(err, { source: 'promesa' });
    });
    window.addEventListener('probon-error', (e) => {
      this.capture(new Error(String(e.detail || 'Error del motor')), { source: 'motor' });
    });
  }

  _cleanFile(file) {
    if (!file) return '';
    try {
      if (typeof location !== 'undefined' && location.origin && file.startsWith(location.origin)) {
        return file.slice(location.origin.length).split('?')[0];
      }
    } catch (err) { /* ignorar */ }
    return String(file).split('?')[0];
  }

  _parseStack(stack) {
    if (!stack) return { file: '', line: 0, col: 0, frames: [] };
    const frames = [];
    const lines = String(stack).split('\n').slice(1, 12);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      let m = line.match(/\(?((?:https?:\/\/|\/|\.{0,2}\/)?[A-Za-z0-9_./@-]+\.(?:js|mjs|html))(?::(\d+))?(?::(\d+))?\)?/);
      if (!m) m = line.match(/at\s+(?:async\s+)?(.*?)\s+\((.*):(\d+):(\d+)\)/);
      if (m) {
        const file = this._cleanFile(m[2] || m[1] || '');
        const ln = Number(m[3] || m[2] || 0);
        const col = Number(m[4] || m[3] || 0);
        frames.push({ raw: line, file, line: ln, col });
      } else {
        frames.push({ raw: line, file: '', line: 0, col: 0 });
      }
    }
    const first = frames.find((f) => f.file) || frames[0] || { file: '', line: 0, col: 0 };
    return { file: first.file, line: first.line, col: first.col, frames };
  }

  _hint(message, source) {
    const m = String(message || '').toLowerCase();
    if (m.includes('webgl2') || m.includes('context')) return 'Revisa WebGL2 y la aceleración gráfica; prueba calidad baja en el Studio.';
    if (m.includes('shader') || m.includes('glsl') || m.includes('program')) return 'El shader no compiló: revisa el uniform/layout en src/render/renderer.js.';
    if (m.includes('frame') || m.includes('framebuffer')) return 'Fallo de render target: vuelve a llamar a engine.resize() o baja la calidad.';
    if (m.includes('import') || m.includes('module') || m.includes('fetch')) return 'Fallo de carga de un módulo: revisa la ruta relativa y que el servidor Node esté activo.';
    if (m.includes('identificador no definido') || m.includes('no definida')) return 'Variable inexistente en ProbonScript: revisa el nombre y que se haya declarado antes.';
    if (m.includes('límite de pasos') || m.includes('bucle')) return 'Posible bucle infinito en un script o mod: añade una condición de salida.';
    if (m.includes('json')) return 'JSON inválido: revisa comas, comillas y llaves en el editor de datos/importación.';
    if (m.includes('mod')) return 'El mod no cargó: revisa el número de línea en el editor Script y aplica de nuevo.';
    if (source === 'mod') return 'Error de mod: corrige el script y pulsa Validar y aplicar.';
    return 'Pulsa Analizar ahora: el localizador revisará ECS, render, chunks, mods y guardado.';
  }

  capture(error, meta = {}) {
    const err = error instanceof Error ? error : new Error(String(error ?? 'Error desconocido'));
    const parsed = this._parseStack(err.stack);
    const file = this._cleanFile(meta.file || parsed.file || '');
    const line = Number(meta.line || parsed.line || 0);
    const col = Number(meta.col || parsed.col || 0);
    const entry = {
      id: this.counter++,
      time: Date.now(),
      message: err.message || String(err),
      name: err.name || 'Error',
      stack: err.stack || '',
      file,
      line,
      col,
      source: meta.source || 'runtime',
      hint: meta.hint || this._hint(err.message, meta.source),
      extra: meta.extra || null,
    };
    this.errors.push(entry);
    if (this.errors.length > this.maxErrors) this.errors.shift();
    this.onChange();
    return entry;
  }

  clear() {
    this.errors = [];
    this.selfCheckLast = null;
    this.onChange();
  }

  // Revisa el estado interno buscando problemas que no siempre lanzan excepción.
  selfCheck(engine, game, mods = null) {
    const issues = [];
    const push = (severity, message, source, hint, entityId = null) => {
      issues.push({ severity, message, source, hint, entityId });
    };
    if (!engine) { push('error', 'El motor no está inicializado.', 'motor', 'Pulsa Run para reiniciar la app.'); return issues; }
    const gl = engine.renderer?.gl;
    if (gl) {
      if (gl.isContextLost && gl.isContextLost()) push('error', 'El contexto WebGL2 se perdió.', 'render', 'Cierra otras pestañas con WebGL y recarga la página.');
      const err = gl.getError ? gl.getError() : 0;
      if (err) push('warn', `WebGL informó de un error (código ${err}).`, 'render', 'Baja la calidad en Optimizador y revisa los shaders.');
    }
    if (engine.lastError) push('error', String(engine.lastError).split('\n')[0], 'motor', 'Revisa el sistema que aparece en la pila.');
    if (game) {
      const blank = game.mode === 'blank';
      if (!blank && (!game.playerId || !game.ecs.alive[game.playerId])) push('error', 'El jugador no tiene entidad viva.', 'juego', 'Reinicia la partida o pulsa Run.');
      if (game.saveManager?.lastError) push('warn', `Guardado: ${game.saveManager.lastError}`, 'guardado', 'Revisa el espacio de localStorage o usa Exportar.');
      const ecs = game.ecs;
      if (ecs && game.engine) {
        const ids = ecs.query(['sprite']);
        const s = ecs.component('sprite');
        let badFrames = 0, badEntities = [];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const frame = s.frame[id];
          if (frame === undefined || frame >= game.engine.atlas.byId.length) {
            badFrames++;
            if (badEntities.length < 6) badEntities.push(id);
          }
        }
        if (badFrames) push('warn', `${badFrames} sprites usan un frame inexistente del atlas.`, 'ECS/atlas', 'El localizador puede corregirlos con el botón Autocorregir.', { ids: badEntities });
        const t = ecs.component('transform');
        const tids = ecs.query(['transform']);
        let out = 0;
        for (let i = 0; i < tids.length; i++) {
          const id = tids[i];
          if (!Number.isFinite(t.x[id]) || !Number.isFinite(t.y[id]) || Math.abs(t.x[id]) > 2e9 || Math.abs(t.y[id]) > 2e9) out++;
        }
        if (out) push('warn', `${out} entidades tienen transform fuera de rango.`, 'ECS/transform', 'Usa Autocorregir para devolverlas al jugador.');
      }
      if (game.engine) {
        const loaded = game.engine.stream.stats.loaded;
        if (!blank && loaded === 0) push('warn', 'No hay chunks cargados alrededor del jugador.', 'chunks', 'Pulsa Run o teleporta al jugador a una zona válida.');
        if (!blank && game.engine.stream.stats.pending > 64) push('warn', `Hay ${game.engine.stream.stats.pending} chunks pendientes en la cola.`, 'chunks', 'El optimizador puede reducir el radio de streaming.');
      }
    }
    if (mods) {
      for (const m of mods.list()) {
        if (m.error) push('error', m.error, `mod:${m.id}`, 'Corrige el script y pulsa Validar y aplicar en el editor de mods.');
      }
    }
    if (engine.renderer && engine.renderer.drawCalls > 30) {
      push('warn', `Draw calls actuales: ${engine.renderer.drawCalls} (contrato ≤ 30).`, 'render', 'Aplica la optimización de 60 FPS.');
    }
    const rep = engine.profiler?.report?.();
    if (rep) {
      if (rep.frameP95 > 20) push('warn', `Frame p95 ${rep.frameP95.toFixed(1)} ms (contrato ≤ 20 ms).`, 'perfilador', 'Aplica la optimización de 60 FPS.');
      if (rep.frameAvg > 16.9) push('warn', `Frame medio ${rep.frameAvg.toFixed(1)} ms; el objetivo es 16.7 ms.`, 'perfilador', 'Baja la calidad o reduce el radio de chunks.');
      if (rep.memoryMB > 420) push('warn', `Memoria JS ${rep.memoryMB.toFixed(0)} MB; puede haber presión en móvil.`, 'memoria', 'Limpia el stress de sprites y recarga.');
    }
    const entries = issues.map((it) => ({
      ...it,
      id: this.counter++,
      time: Date.now(),
      message: it.message,
      hint: it.hint,
      source: it.source,
      file: '',
      line: 0,
      stack: '',
      severity: it.severity,
    }));
    this.selfCheckLast = entries;
    this.errors.push(...entries);
    if (this.errors.length > this.maxErrors) this.errors = this.errors.slice(-this.maxErrors);
    this.onChange();
    return entries;
  }

  autoFix(engine, game) {
    if (!engine || !game) return 0;
    let fixed = 0;
    const ecs = game.ecs;
    if (ecs && engine.atlas) {
      const ids = ecs.query(['sprite']);
      const s = ecs.component('sprite');
      const fallback = engine.atlas.frameId('missing');
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (s.frame[id] === undefined || s.frame[id] >= engine.atlas.byId.length) {
          s.frame[id] = fallback;
          fixed++;
        }
      }
      const t = ecs.component('transform');
      const tids = ecs.query(['transform']);
      for (let i = 0; i < tids.length; i++) {
        const id = tids[i];
        if (!Number.isFinite(t.x[id]) || Math.abs(t.x[id]) > 2e9) { t.x[id] = 0; fixed++; }
        if (!Number.isFinite(t.y[id]) || Math.abs(t.y[id]) > 2e9) { t.y[id] = 0; fixed++; }
      }
    }
    if (fixed) game._hudDirty = true;
    return fixed;
  }

  list() {
    return this.errors.slice().reverse();
  }

  count() {
    return this.errors.length;
  }
}
