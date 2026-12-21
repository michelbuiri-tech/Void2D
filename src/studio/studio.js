// Probon Studio: espacio de trabajo visual estilo Godot/Unity con grafo de
// nodos, viewport vivo, copiloto de IA, galería pixel, optimizador y errores.
import { NodeGraph } from './node-graph.js';
import { PixelGallery } from './pixel-gallery.js';
import { ProbonAI } from './probon-ai.js';
import { ProjectStore } from './project-store.js';
import { runTests } from '../tests/tests.js';
import { normalizeAutotileRules } from '../core/autotile.js';
import { defaultWangRules, normalizeWangRules } from '../core/wang.js';
import { ShaderGraph } from './shader-graph.js';
import { AIBridge } from './ai-bridge.js';
import { EngineCode, ENGINE_CODE_TEMPLATE } from './engine-code.js';

const RIGHT_TABS = [
  ['ia', 'IA'],
  ['inspector', 'Inspector'],
  ['gallery', 'Galería'],
  ['errors', 'Errores'],
  ['optimizer', 'Optimizador'],
];

const TOOL_TABS = [
  ['mapa', 'Mapa'], ['datos', 'Datos'], ['rig', 'Rig'], ['anim', 'Animación'],
  ['ui', 'UI'], ['particulas', 'Partículas'], ['fisica', 'Física'],
  ['script', 'Script / Mods'], ['importar', 'Importar'], ['consola', 'Consola'],
  ['perfil', 'Perfil'], ['inspector', 'Inspector'],
];

export class Studio {
  constructor(options = {}) {
    this.engine = options.engine;
    this.game = options.game;
    this.mods = options.mods;
    this.audio = options.audio || null;
    this.ui = options.ui || null;
    this.editor = options.editor || null;
    this.focus = options.focus || null;
    this.diagnostics = options.diagnostics || null;
    this.optimizer = options.optimizer || null;
    this.onToast = options.onToast || (() => {});
    this.onSubtitle = options.onSubtitle || (() => {});
    this.onClose = options.onClose || (() => {});
    this.store = new ProjectStore();
    this.openState = false;
    this.rightTab = 'ia';
    this.projectName = 'Probon';
    this.aiEnabled = true;
    this.aiMessages = [];
    this.consoleLog = [];
    this.wasPaused = false;
    this.wasBlock = false;
    this.liveTimer = 0;
    this.autoLogAt = 0;
    this.graph = new NodeGraph({
      onSelect: (node) => this._onGraphSelect(node),
      onToast: (m) => this.onToast(m),
    });
    this.gallery = new PixelGallery({ onToast: (m) => this.onToast(m) });
    this.shaderGraph = new ShaderGraph({
      engine: this.engine,
      onToast: (m) => this.onToast(m),
      onSave: () => this.saveAll(),
      onBack: () => this.closeShader(),
    });
    this.ai = new ProbonAI({
      game: this.game, engine: this.engine, mods: this.mods, ui: this.ui,
      graph: this.graph, gallery: this.gallery, studio: this,
    });
    this.aiBridge = new AIBridge({ studio: this });
    this.engineCode = new EngineCode({ studio: this });
    this.engineCode.onChange = () => this._syncEngineCodeUi();
    this.engineCode.onRun = () => { this._refreshEngineCodeLog(); this._syncEngineCodeUi(); };
    if (this.diagnostics) {
      this.diagnostics.onChange = () => this.onDiagnosticsChange();
    }
    if (this.optimizer) {
      this.optimizer.onLog = (m) => this.log(m, 'warn');
      this.optimizer.onChange = () => { if (this.openState && this.rightTab === 'optimizer') this._renderOptimizer(); };
    }
    this._createDom();
    this.log('Studio listo. Grafo de nodos, IA local, galería pixel y viewport en vivo.', 'ok');
  }

  isOpen() { return this.openState; }

  _q(sel) { return this.root?.querySelector(sel) || null; }

  _createDom() {
    const root = document.createElement('div');
    root.id = 'studio';
    root.className = 'studio hidden';
    root.innerHTML = `
      <header class="studio-topbar">
        <div class="studio-brand">
          <span class="brand-mark">P</span>
          <div class="studio-brand-copy"><strong>PROBON STUDIO</strong><small>motor 2D · nodos · IA</small></div>
        </div>
        <div class="studio-project">
          <label for="studioProjectName">Proyecto</label>
          <input id="studioProjectName" type="text" value="${this.projectName}" maxlength="40" spellcheck="false">
        </div>
        <div class="studio-toplive">
          <span class="pill"><b id="studioFps">60</b> FPS</span>
          <span class="pill" id="studioQuality">alta</span>
          <span class="pill" id="studioErrorsBadge">0 errores</span>
          <span class="pill" id="studioAiBadge">IA activa</span>
        </div>
        <div class="studio-top-actions">
          <button type="button" class="btn accent" id="studioSave" data-focusable>Guardar</button>
          <button type="button" class="btn ghost" id="studioExport" data-focusable>Exportar</button>
          <button type="button" class="btn ghost" id="studioLoad" data-focusable>Cargar</button>
          <button type="button" class="btn ghost" id="studioImport" data-focusable>Importar</button>
          <button type="button" class="btn ghost" id="studioShader" data-focusable>Shader 2D</button>
          <button type="button" class="btn ghost" id="studioOptimize" data-focusable>Optimizar 60</button>
          <select id="studioTools" aria-label="Abrir herramienta" title="Abrir herramienta del editor">
            <option value="">Herramientas…</option>
            ${TOOL_TABS.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}
          </select>
          <button type="button" class="btn ghost" id="studioPlay" data-focusable>Jugar</button>
          <input type="file" id="studioProjectFile" accept=".probon,.json,application/json" hidden>
        </div>
      </header>
      <div class="studio-body">
        <aside class="studio-dock studio-left" aria-label="Escena y nodos">
          <div class="studio-dock-head">
            <div><strong>ESCENA</strong><span class="muted" id="studioGraphInfo">nodos en vivo</span></div>
            <span class="badge">Godot-like</span>
          </div>
          <div id="studioGraphHost" class="studio-graph-host"></div>
        </aside>
        <main class="studio-viewport" id="studioViewport">
          <div class="studio-viewport-tag"><span class="studio-live-dot"></span> VIEWPORT · juego en tiempo real</div>
          <div class="studio-viewport-corner" id="studioViewportInfo"></div>
        </main>
        <aside class="studio-dock studio-right" aria-label="Inspector, IA, galería y diagnóstico">
          <nav class="studio-right-tabs" id="studioRightTabs" aria-label="Paneles del Studio">
            ${RIGHT_TABS.map(([id, name]) => `<button type="button" data-right="${id}" data-focusable>${name}</button>`).join('')}
          </nav>
          <div id="studioRightBody" class="studio-right-body"></div>
        </aside>
      </div>
      <footer class="studio-bottom">
        <div class="studio-bottom-head"><strong>CONSOLA DEL STUDIO</strong><span class="muted" id="studioBottomInfo">acciones de IA, errores y optimizador</span></div>
        <div id="studioConsole" class="studio-console" role="log" aria-live="polite"></div>
      </footer>
    `;
    (document.getElementById('app') || document.body).appendChild(root);
    this.root = root;
    this.shaderGraph.mount(root);
    this.graphHost = root.querySelector('#studioGraphHost');
    this.graph.mount(this.graphHost, { onSelect: (n) => this._onGraphSelect(n), onToast: (m) => this.onToast(m) });
    root.querySelector('#studioSave')?.addEventListener('click', () => this.saveAll());
    root.querySelector('#studioExport')?.addEventListener('click', () => this.exportProject());
    root.querySelector('#studioLoad')?.addEventListener('click', () => this.loadProject());
    root.querySelector('#studioImport')?.addEventListener('click', () => root.querySelector('#studioProjectFile')?.click());
    root.querySelector('#studioOptimize')?.addEventListener('click', () => { this.optimizeNow(); });
    root.querySelector('#studioShader')?.addEventListener('click', () => this.openShader());
    root.querySelector('#studioPlay')?.addEventListener('click', () => this.close());
    const file = root.querySelector('#studioProjectFile');
    if (file) file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try {
        const data = await this.store.readFile(f);
        this.applyProject(data);
      } catch (err) {
        this.onToast(`No se pudo importar el proyecto: ${err.message}`);
        this.log(`Importación fallida: ${err.message}`, 'err');
        this.diagnostics?.capture(err, { source: 'proyecto', hint: 'Revisa que el archivo sea un .probon exportado por Probon Studio.' });
      }
      file.value = '';
    });
    root.querySelector('#studioTools')?.addEventListener('change', (e) => {
      const tab = e.target.value;
      e.target.value = '';
      if (tab) this.openClassic(tab);
    });
    root.querySelector('#studioProjectName')?.addEventListener('input', (e) => { this.projectName = e.target.value || 'Probon'; });
    for (const b of root.querySelectorAll('[data-right]')) b.addEventListener('click', () => this.showRight(b.dataset.right));
    this._refreshRightTabs();
  }

  open(options = {}) {
    if (this.openState) {
      if (this.shaderGraph?.isOpen()) this.closeShader();
      if (options.tab) this.showRight(options.tab);
      return;
    }
    this.openState = true;
    this.shaderGraph?.close();
    this.root?.classList.remove('shader-mode');
    this.wasPaused = this.engine.paused;
    this.wasBlock = this.engine.input.blockGameInput;
    if (this.editor?.isOpen()) this.editor.close();
    this.engine.setPaused(false);
    this.game.studioMode = true;
    this.engine.input.blockGameInput = true;
    this.engine.input.clearClicks();
    for (const m of document.querySelectorAll('.modal-panel')) m.classList.add('hidden');
    document.getElementById('app')?.classList.add('studio-open');
    this.root?.classList.remove('hidden');
    this.engine.resize();
    this.showRight(this.rightTab || 'ia');
    this.onLive();
    this.onToast('Studio abierto: grafo de nodos, IA, galería pixel y viewport en tiempo real.');
    this.audio?.ui('open');
  }

  close() {
    if (!this.openState) return;
    this.openState = false;
    this.shaderGraph?.close();
    this.root?.classList.remove('shader-mode');
    this.root?.classList.add('hidden');
    document.getElementById('app')?.classList.remove('studio-open');
    this.game.studioMode = false;
    this.engine.input.clearClicks();
    this.engine.setPaused(this.wasPaused);
    this.engine.input.blockGameInput = this.wasBlock;
    this.engine.resize();
    this.onClose();
    this.audio?.ui('close');
  }

  openClassic(tab = 'mapa') {
    this.close();
    if (this.editor) this.editor.open(tab);
  }

  openShader() {
    if (!this.openState) this.open();
    if (!this.openState) return;
    this.root?.classList.add('shader-mode');
    this.shaderGraph.open();
    this.onToast('Shader Graph 2D abierto: nodos canvas_item y vista previa sobre sprite.');
    this.audio?.ui('open');
  }

  closeShader() {
    if (!this.shaderGraph?.isOpen()) return;
    this.shaderGraph.close();
    this.root?.classList.remove('shader-mode');
    this.onLive();
    this.audio?.ui('close');
  }

  _refreshRightTabs() {
    if (!this.root) return;
    for (const b of this.root.querySelectorAll('[data-right]')) {
      b.classList.toggle('active', b.dataset.right === this.rightTab);
    }
  }

  showRight(tab) {
    if (!RIGHT_TABS.some(([id]) => id === tab)) return;
    this.rightTab = tab;
    this._refreshRightTabs();
    const body = this._q('#studioRightBody');
    if (!body) return;
    body.innerHTML = '';
    if (tab === 'ia') this._renderAi(body);
    else if (tab === 'inspector') this._renderInspector(body);
    else if (tab === 'gallery') {
      this.gallery.mount(body, { onSaveProject: () => this.saveAll() });
      this.gallery.refitForDock();
    } else if (tab === 'errors') this._renderErrors(body);
    else if (tab === 'optimizer') this._renderOptimizer(body);
  }

  _onGraphSelect(node) {
    if (this.openState && this.rightTab === 'inspector') {
      const body = this._q('#studioRightBody');
      if (body) this._renderInspector(body);
    }
  }

  frame(dt) {
    this.tickAuto(dt);
    this.engineCode?.tick(dt);
    this.shaderGraph?.frame(dt);
    if (!this.openState) return;
    this.liveTimer -= dt;
    if (this.liveTimer <= 0) {
      this.liveTimer = 0.25;
      this.onLive();
    }
  }

  tickAuto(dt) {
    if (this.optimizer && this.optimizer.autoEnabled) {
      const res = this.optimizer.auto(this.engine, this.game, dt);
      if (res) {
        this.log(`Optimizador automático: ${res.action}.`, 'warn');
        this.onLive();
      }
    }
  }

  onLive() {
    if (!this.engine || !this.game) return;
    this.graph.updateLive({
      engine: this.engine, game: this.game, audio: this.audio,
      aiEnabled: this.ai.enabled, errorCount: this.diagnostics?.count() || 0,
    });
    const set = (id, v) => { const el = this._q('#' + id); if (el) el.textContent = v; };
    set('studioFps', Math.round(this.engine.fps || 60));
    set('studioQuality', `calidad ${this.engine.renderer?.quality || 'high'}`);
    const errs = this.diagnostics?.count() || 0;
    const eb = this._q('#studioErrorsBadge');
    if (eb) { eb.textContent = `${errs} ${errs === 1 ? 'error' : 'errores'}`; eb.className = `pill${errs ? ' bad' : ''}`; }
    const ab = this._q('#studioAiBadge');
    if (ab) { ab.textContent = this.ai.enabled ? 'IA activa' : 'IA pausada'; ab.className = `pill${this.ai.enabled ? ' good' : ''}`; }
    set('studioGraphInfo', `${this.graph.nodes.size} nodos · ${this.graph.edges.length} conexiones`);
    set('studioViewportInfo', `${Math.round(this.engine.fps || 60)} FPS · ${this.engine.renderer?.drawCalls || 0} draw calls · ${this.engine.stream?.stats.loaded || 0} chunks`);
    if (this.rightTab === 'inspector' && this.openState) {
      // refresco ligero del inspector sin tocar el foco de los inputs
      const live = this._q('#studioInspectorLive');
      if (live) live.textContent = this._nodeLiveText(this.graph.selectedNode());
    }
  }

  onDiagnosticsChange() {
    const errs = this.diagnostics?.count() || 0;
    const eb = this._q('#studioErrorsBadge');
    if (eb) { eb.textContent = `${errs} ${errs === 1 ? 'error' : 'errores'}`; eb.className = `pill${errs ? ' bad' : ''}`; }
    if (this.openState && this.rightTab === 'errors') {
      const body = this._q('#studioRightBody');
      if (body) this._renderErrors(body);
    }
  }

  _nodeLiveText(node) {
    if (!node) return 'Sin nodo seleccionado.';
    const rec = this.graph.nodeEls.get(node.id);
    return rec?.stats?.textContent || '—';
  }

  _renderInspector(body) {
    const node = this.graph.selectedNode();
    if (!node) {
      body.innerHTML = '<p class="muted">Selecciona un nodo del grafo de la izquierda.</p>';
      return;
    }
    const edges = this.graph.edges.filter((e) => e.a === node.id || e.b === node.id).length;
    const stats = this._nodeLiveText(node);
    body.innerHTML = `
      <div class="studio-insp-head">
        <span class="studio-node-dot" style="background:${node.kind === 'custom' ? '#b8e5cf' : 'var(--forest)'}"></span>
        <div><strong>${node.title}</strong><small>${node.kind} · nodo ${node.id}</small></div>
      </div>
      <div class="studio-insp-section">
        <h3>En vivo</h3>
        <p id="studioInspectorLive" class="studio-live-value">${stats}</p>
        <div class="stat-line"><span>Conexiones</span><b>${edges}</b></div>
        <div class="stat-line"><span>Posición en grafo</span><b>${Math.round(node.x)}, ${Math.round(node.y)}</b></div>
      </div>
      <div class="studio-insp-section">
        <h3>Acciones del nodo</h3>
        <div class="tool-row" id="studioNodeActions"></div>
      </div>
      <div class="studio-insp-section">
        <h3>Nombre</h3>
        <div class="field-row"><label>Título</label><input type="text" id="studioNodeTitle" value="${String(node.title).replace(/"/g, '&quot;')}"></div>
        <button type="button" class="btn ghost small" id="studioNodeRename" data-focusable>Renombrar nodo</button>
      </div>
      <p class="muted">Los valores se actualizan en tiempo real. El grafo está vinculado al motor, al juego y al copiloto IA.</p>
    `;
    const actions = body.querySelector('#studioNodeActions');
    const add = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost small'; b.textContent = label; b.dataset.focusable = '';
      b.addEventListener('click', fn);
      actions?.appendChild(b);
    };
    const g = this.game, e = this.engine, a = this.audio;
    if (node.kind === 'player') {
      add('Ir al jugador', () => { const p = g._entityTile(g.playerId); e.camera.x = p.tx + 0.5; e.camera.y = p.ty + 0.5; this.onToast('Cámara centrada en el jugador.'); });
      add('Vida al máximo', () => { const h = g.ecs.component('health'); h.hp[g.playerId] = h.maxHp[g.playerId]; g._hudDirty = true; this.onToast('Vida restaurada.'); });
      add('Energía y hambre 100', () => { g.playerEnergy = 100; g.playerHunger = 100; g._hudDirty = true; this.onToast('Energía y hambre restauradas.'); });
    } else if (node.kind === 'world') {
      add('Centrar cámara', () => { const p = g._entityTile(g.playerId); e.camera.x = p.tx + 0.5; e.camera.y = p.ty + 0.5; });
      add('Guardar mundo', () => { g.save(); this.onToast('Mundo guardado.'); });
    } else if (node.kind === 'camera') {
      add('Zoom 1.35', () => { g.cameraZoom = 1.35; this.onToast('Zoom 1.35.'); });
      add('Zoom 1.55', () => { g.cameraZoom = 1.55; this.onToast('Zoom 1.55.'); });
      add('Zoom 1.8', () => { g.cameraZoom = 1.8; this.onToast('Zoom 1.8.'); });
    } else if (node.kind === 'render') {
      add('Calidad alta', () => { e.renderer.setQuality('high'); e.renderer.setLightBudget(8); this.onToast('Calidad alta.'); });
      add('Calidad media', () => { e.renderer.setQuality('medium'); e.renderer.setLightBudget(6); this.onToast('Calidad media.'); });
      add('Calidad baja', () => { e.renderer.setQuality('low'); e.renderer.setLightBudget(4); this.onToast('Calidad baja.'); });
      add('Stress 10k sprites', () => { this.editor?.runSpriteStress?.(10000); this.onToast('Stress de 10 000 sprites creado.'); });
      add('Limpiar stress', () => { this.editor?.clearStress?.(); });
    } else if (node.kind === 'physics') {
      add('Abrir laboratorio', () => this.openClassic('fisica'));
      add('Centrar cámara', () => { const p = g._entityTile(g.playerId); e.camera.x = p.tx + 0.5; e.camera.y = p.ty + 0.5; });
    } else if (node.kind === 'audio') {
      add(a?.musicEnabled ? 'Apagar música' : 'Encender música', () => { a?.setMusicEnabled(!a.musicEnabled); this.onToast(`Música ${a?.musicEnabled ? 'encendida' : 'apagada'}.`); this.showRight('inspector'); });
      add(a?.sfxEnabled ? 'Apagar SFX' : 'Encender SFX', () => { a?.setSfxEnabled(!a.sfxEnabled); this.onToast(`SFX ${a?.sfxEnabled ? 'encendidos' : 'apagados'}.`); this.showRight('inspector'); });
      add('Abrir ajustes de audio', () => { this.openClassic('ui'); });
    } else if (node.kind === 'ai') {
      add(this.ai.enabled ? 'Pausar copiloto' : 'Activar copiloto', () => { this.ai.enabled = !this.ai.enabled; this.onToast(`Copiloto IA ${this.ai.enabled ? 'activo' : 'pausado'}.`); this.onLive(); this.showRight('inspector'); });
      add('Abrir panel IA', () => this.showRight('ia'));
    } else if (node.kind === 'save') {
      add('Guardar proyecto y partida', () => this.saveAll());
      add('Exportar archivo .probon', () => this.exportProject());
    } else if (node.kind === 'optimizer') {
      add('Optimizar para 60 FPS', () => this.optimizeNow());
      add('Abrir optimizador', () => this.showRight('optimizer'));
    } else if (node.kind === 'errors') {
      add('Analizar ahora', () => { const issues = this.diagnostics?.selfCheck(e, g, this.mods) || []; this.onToast(`Diagnóstico: ${issues.length} incidencias.`); this.showRight('errors'); });
      add('Abrir errores', () => this.showRight('errors'));
    } else if (node.kind === 'colonists') {
      add('Añadir colono', () => { const p = g._entityTile(g.playerId); const sp = g._findFreeTileNear(p.tx, p.ty, 1, 3); if (sp) { g._createColonist(Math.round((sp.tx + 0.5) * 1024), Math.round((sp.ty + 0.5) * 1024)); this.onToast('Colono añadido.'); } });
      add('Abrir colonia', () => { this.close(); document.getElementById('colonyToggle')?.click(); });
    } else if (node.kind === 'enemies') {
      add('Crear limo', () => { const id = g._spawnEnemyNearPlayer(); this.onToast(id ? `Limo creado: ${id}.` : 'No se pudo crear el limo.'); });
    } else if (node.kind === 'ecs') {
      add('Abrir inspector ECS', () => this.openClassic('inspector'));
      add('Crear colono', () => { const p = g._entityTile(g.playerId); const sp = g._findFreeTileNear(p.tx, p.ty, 1, 3); if (sp) g._createColonist(Math.round((sp.tx + 0.5) * 1024), Math.round((sp.ty + 0.5) * 1024)); });
    } else {
      add('Seleccionar en IA', () => this.showRight('ia'));
      add('Abrir inspector ECS', () => this.openClassic('inspector'));
    }
    body.querySelector('#studioNodeRename')?.addEventListener('click', () => {
      const input = body.querySelector('#studioNodeTitle');
      const title = (input?.value || '').trim() || node.title;
      node.title = title;
      this.graph.refresh();
      this.graph.select(node.id);
      this.onToast(`Nodo renombrado: ${title}`);
      this.onLive();
    });
  }

  _syncEngineCodeUi() {
    const ta = this._q('#engineCode');
    if (ta && ta.value !== this.engineCode.code) ta.value = this.engineCode.code;
    const status = this._q('#engineCodeStatus');
    if (!status) return;
    const ec = this.engineCode;
    if (ec.active) {
      status.textContent = `activo · ${ec.runtime.hooks.length} evento(s) on(…) en marcha.`;
    } else if (ec.runtime) {
      status.textContent = 'ejecutado; sin eventos on(…) activos.';
    } else if (ec.lastResult && !ec.lastResult.ok && ec.lastError) {
      status.textContent = `error ${ec.lastError.file}:${ec.lastError.line || 0} · ${ec.lastError.message}`;
    } else {
      status.textContent = 'Código actualizado; pulsa Ejecutar en el motor.';
    }
  }

  _engineCodeLines() {
    const res = this.engineCode?.lastResult;
    if (!res) return [{ type: '', text: 'Aún no has ejecutado código del motor.' }];
    const lines = [];
    for (const l of res.logs || []) lines.push({ type: '', text: `print · ${l}` });
    if (res.ok) {
      const parts = [`Código del motor ejecutado en ${res.ms} ms`];
      if (res.hooks?.length) parts.push(`eventos activos: ${res.hooks.join(', ')}`);
      if (res.value && res.value !== 'undefined' && res.value !== 'null') parts.push(`resultado: ${res.value}`);
      lines.push({ type: 'ok', text: `${parts.join(' · ')}.` });
    } else if (res.error) {
      const e = res.error;
      lines.push({ type: 'err', text: `${e.file}${e.line ? ':' + e.line : ''}${e.col ? ':' + e.col : ''} · ${e.message}` });
    }
    if (!lines.length) lines.push({ type: '', text: 'Ejecución sin salida.' });
    return lines;
  }

  _refreshEngineCodeLog() {
    const box = this._q('#engineCodeLog');
    if (!box) return;
    box.innerHTML = '';
    for (const l of this._engineCodeLines().slice(-40)) {
      const d = document.createElement('div');
      d.className = l.type;
      d.textContent = l.text;
      box.appendChild(d);
    }
    box.scrollTop = box.scrollHeight;
  }

  _renderAi(body) {
    if (!this.aiMessages.length) {
      this.aiMessages.push({ role: 'assistant', text: 'Soy el copiloto IA local de Probon, conectado al grafo de nodos, al runtime y a la galería pixel. Puedo cambiar clima/hora, crear colonos o limos, dar ítems, añadir/conectar nodos, pintar sprites y optimizar para 60 FPS. Prueba: «pon tormenta», «pinta un árbol», «crea un colono», «optimiza 60 FPS».' });
    }
    body.innerHTML = `
      <div class="studio-ai-intro">
        <div class="studio-ai-title"><span class="studio-live-dot"></span> Copiloto IA en tiempo real</div>
        <p class="muted">IA local sin claves: traduce lenguaje natural a acciones del motor y del grafo. Cada orden se aplica al viewport.</p>
      </div>
      <div id="studioAiMessages" class="studio-ai-messages" aria-live="polite"></div>
      <div class="studio-ai-suggest" id="studioAiSuggest"></div>
      <div class="tool-row">
        <input type="text" id="studioAiInput" placeholder="pon tormenta · pinta un árbol · optimiza 60 FPS" autocomplete="off" spellcheck="false" style="flex:1">
        <button type="button" class="btn accent small" id="studioAiSend" data-focusable>Enviar</button>
      </div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="studioAiClear" data-focusable>Limpiar chat</button>
        <button type="button" class="btn ghost small" id="studioAiToggle" data-focusable>${this.ai.enabled ? 'Pausar copiloto' : 'Activar copiloto'}</button>
      </div>
      <div class="studio-ai-intro" style="margin-top:10px">
        <div class="studio-ai-title"><span class="studio-live-dot"></span> Puente de IA externa · FreeMilk / FreeBuff / otra</div>
        <p class="muted">Elige un rol del motor y una IA externa. Copia el prompt en FreeMilk, FreeBuff u otra IA y pega aquí su respuesta JSON, o pide directo si el servidor tiene un endpoint compatible con OpenAI. El prompt incluye tu Código del motor y la IA puede ejecutarlo con run_code.</p>
      </div>
      <div class="tool-row">
        <select id="aiBridgeRole" aria-label="Rol de la IA externa">${Object.entries(this.aiBridge.roles).map(([id, r]) => `<option value="${id}">${r.name}</option>`).join('')}</select>
        <select id="aiBridgeProvider" aria-label="IA externa">${this.aiBridge.providers.map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}</select>
      </div>
      <div class="tool-row">
        <input type="text" id="aiBridgeTask" placeholder="Orden: crea una espada de cristal… o escribe código para el motor…" autocomplete="off" spellcheck="false" style="flex:1">
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="aiBridgePrompt" data-focusable>Generar prompt</button>
        <button type="button" class="btn ghost small" id="aiBridgeAsk" data-focusable>Pedir directo</button>
        <span class="muted" id="aiBridgeStatus">Conexión manual lista.</span>
      </div>
      <div class="field-row"><label>Endpoint</label><input type="text" id="aiBridgeEndpoint" placeholder="https://…/v1/chat/completions (opcional)" autocomplete="off" spellcheck="false"></div>
      <div class="field-row"><label>Modelo</label><input type="text" id="aiBridgeModel" placeholder="modelo (opcional)" autocomplete="off" spellcheck="false"></div>
      <textarea id="aiBridgePromptText" class="json-editor" style="min-height:110px;font-size:9px" spellcheck="false" placeholder="Aquí aparece el prompt para FreeMilk, FreeBuff u otra IA."></textarea>
      <textarea id="aiBridgeResponse" class="json-editor" style="min-height:80px;font-size:9px" spellcheck="false" placeholder='Pega aquí la respuesta JSON: {"reply":"...","commands":[...]}'></textarea>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="aiBridgeRun" data-focusable>Ejecutar respuesta</button>
        <button type="button" class="btn ghost small" id="aiBridgeCopy" data-focusable>Copiar prompt</button>
      </div>
      <div id="aiBridgeLog" class="log-list" aria-live="polite"></div>
      <div class="studio-ai-intro" style="margin-top:10px">
        <div class="studio-ai-title"><span class="studio-live-dot"></span> Código del motor · ProbonScript</div>
        <p class="muted">Escribe aquí el código que se ejecuta dentro del motor. FreeMilk y FreeBuff lo reciben dentro del prompt (rol «Programador del motor» o «Creador sin código») y pueden reemplazarlo con write_code o ejecutarlo con run_code; tú puedes hacerlo con «Ejecutar en el motor».</p>
      </div>
      <textarea id="engineCode" class="code-editor" style="min-height:150px;font-size:9px" spellcheck="false" placeholder="// ProbonScript: game, engine, studio, on(&quot;tick&quot;, fn() { ... })"></textarea>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="engineCodeRun" data-focusable>Ejecutar en el motor</button>
        <button type="button" class="btn ghost small" id="engineCodeStop" data-focusable>Detener on(…)</button>
        <button type="button" class="btn ghost small" id="engineCodeTpl" data-focusable>Plantilla</button>
        <span class="muted" id="engineCodeStatus">Sin ejecutar.</span>
      </div>
      <p class="muted">Globals: <code>game</code> · <code>engine</code> · <code>studio</code> · <code>editor</code> · <code>graph</code> · <code>gallery</code> · <code>optimizer</code> · <code>ui</code> · <code>audio</code> · <code>mods</code> · <code>player()</code> · <code>toast()</code></p>
      <div id="engineCodeLog" class="log-list" aria-live="polite"></div>
    `;
    const suggestions = ['pon tormenta', 'haz de noche', 'crea un colono', 'añade 20 madera', 'pinta un árbol', 'añade un nodo Audio', 'conecta IA con Colonos', 'optimiza 60 FPS', 'guarda'];
    const sug = body.querySelector('#studioAiSuggest');
    for (const s of suggestions) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost small'; b.textContent = s; b.dataset.focusable = '';
      b.addEventListener('click', () => {
        const input = body.querySelector('#studioAiInput');
        if (input) { input.value = s; input.focus(); }
      });
      sug?.appendChild(b);
    }
    const input = body.querySelector('#studioAiInput');
    const send = () => {
      if (!input) return;
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      this.handleAi(text);
    };
    body.querySelector('#studioAiSend')?.addEventListener('click', send);
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
    body.querySelector('#studioAiClear')?.addEventListener('click', () => { this.aiMessages = []; this._renderAi(body); });
    body.querySelector('#studioAiToggle')?.addEventListener('click', () => {
      this.ai.enabled = !this.ai.enabled;
      this.onToast(`Copiloto IA ${this.ai.enabled ? 'activo' : 'pausado'}.`);
      this.onLive();
      this._renderAi(body);
    });

    // Puente de IA externa: rol + prompt manual o endpoint compatible OpenAI.
    const bRole = body.querySelector('#aiBridgeRole');
    const bProvider = body.querySelector('#aiBridgeProvider');
    const bTask = body.querySelector('#aiBridgeTask');
    const bEndpoint = body.querySelector('#aiBridgeEndpoint');
    const bModel = body.querySelector('#aiBridgeModel');
    const bPrompt = body.querySelector('#aiBridgePromptText');
    const bResponse = body.querySelector('#aiBridgeResponse');
    const bStatus = body.querySelector('#aiBridgeStatus');
    const bLog = body.querySelector('#aiBridgeLog');
    const bPromptBtn = body.querySelector('#aiBridgePrompt');
    const bAskBtn = body.querySelector('#aiBridgeAsk');
    const setBridgeStatus = (msg) => { if (bStatus) bStatus.textContent = msg; };
    const renderBridgeLog = () => {
      if (!bLog) return;
      bLog.innerHTML = '';
      if (!this.aiBridge.history.length) {
        const p = document.createElement('div');
        p.className = 'muted';
        p.textContent = 'Aún no hay órdenes externas ejecutadas.';
        bLog.appendChild(p);
        return;
      }
      for (const entry of this.aiBridge.history.slice(-8)) {
        const head = document.createElement('div');
        head.className = 'ok';
        head.textContent = `IA ${entry.role}: ${entry.reply || '(sin mensaje)'}`;
        bLog.appendChild(head);
        for (const r of entry.results) {
          const line = document.createElement('div');
          line.className = r.ok ? 'ok' : 'err';
          line.textContent = `→ ${r.command}: ${r.ok ? 'OK' : 'ERROR'}${r.message ? ' · ' + r.message : ''}`;
          bLog.appendChild(line);
        }
      }
      bLog.scrollTop = bLog.scrollHeight;
    };
    const roleHint = () => { setBridgeStatus(this.aiBridge.getRole(bRole?.value).summary); };
    const providerHint = () => {
      const p = this.aiBridge.getProvider(bProvider?.value);
      setBridgeStatus(`Manual: copia el prompt en ${p.name}. Directo: ${p.env}.`);
    };
    const copyPrompt = (textValue) => {
      if (!textValue) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(textValue).then(() => setBridgeStatus('Prompt copiado al portapapeles.')).catch(() => setBridgeStatus('Copia el texto del cuadro de prompt.'));
      } else {
        setBridgeStatus('Copia el texto del cuadro de prompt.');
      }
    };
    bRole?.addEventListener('change', roleHint);
    bProvider?.addEventListener('change', providerHint);
    bPromptBtn?.addEventListener('click', () => {
      const task = bTask?.value.trim() || '';
      if (!task) { setBridgeStatus('Escribe una orden para la IA externa.'); bTask?.focus(); return; }
      bPrompt.value = this.aiBridge.buildPrompt(bRole.value, task, bProvider.value);
      bResponse.value = '';
      setBridgeStatus('Prompt listo: pégalo en la IA externa y pega aquí su respuesta JSON.');
      copyPrompt(bPrompt.value);
    });
    body.querySelector('#aiBridgeCopy')?.addEventListener('click', () => {
      if (!bPrompt.value.trim()) {
        const task = bTask?.value.trim() || 'Crea contenido inicial para el juego.';
        bPrompt.value = this.aiBridge.buildPrompt(bRole.value, task, bProvider.value);
      }
      copyPrompt(bPrompt.value);
    });
    body.querySelector('#aiBridgeRun')?.addEventListener('click', () => {
      if (!bResponse.value.trim()) { setBridgeStatus('Pega primero la respuesta JSON de la IA.'); bResponse.focus(); return; }
      try {
        const entry = this.aiBridge.run(bRole.value, bResponse.value);
        renderBridgeLog();
        const ok = entry.results.filter((r) => r.ok).length;
        const err = entry.results.length - ok;
        setBridgeStatus(entry.results.length ? `Ejecutadas ${ok} orden(es)${err ? `, ${err} error(es)` : ''}.` : 'Respuesta leída sin órdenes para ejecutar.');
        this.onToast(entry.results.length ? `IA externa: ${ok} orden(es) aplicada(s).` : 'IA externa: sin cambios.');
      } catch (err) {
        setBridgeStatus(`Error en la respuesta: ${err.message}`);
        this.onToast(`IA externa: ${err.message}`);
      }
    });
    bAskBtn?.addEventListener('click', async () => {
      const task = bTask?.value.trim() || '';
      if (!task) { setBridgeStatus('Escribe una orden para la IA externa.'); bTask?.focus(); return; }
      const provider = bProvider.value;
      setBridgeStatus(`Consultando ${this.aiBridge.getProvider(provider).name}…`);
      if (bAskBtn) bAskBtn.disabled = true;
      try {
        const content = await this.aiBridge.request(provider, bRole.value, task, {
          endpoint: bEndpoint?.value.trim() || '',
          model: bModel?.value.trim() || '',
        });
        bResponse.value = content;
        const entry = this.aiBridge.run(bRole.value, content);
        renderBridgeLog();
        const ok = entry.results.filter((r) => r.ok).length;
        setBridgeStatus(`IA conectada: ${ok} orden(es) aplicada(s).`);
        this.onToast(`IA externa: ${ok} orden(es) aplicada(s).`);
      } catch (err) {
        bPrompt.value = this.aiBridge.buildPrompt(bRole.value, task, provider);
        setBridgeStatus(`${err.message} Prompt manual listo para copiar.`);
        this.onToast('Sin conexión directa; usa el prompt manual.');
      } finally {
        if (bAskBtn) bAskBtn.disabled = false;
      }
    });
    roleHint();
    renderBridgeLog();
    this.aiBridge.serverStatus().then((st) => {
      if (!st || !st.ok || !st.providers) return;
      const configured = Object.entries(st.providers).filter(([, v]) => v && v.configured).map(([id]) => this.aiBridge.getProvider(id).name);
      if (bStatus && bStatus.textContent === this.aiBridge.getRole(bRole?.value).summary) {
        setBridgeStatus(configured.length ? `Directo listo: ${configured.join(', ')}. El prompt manual siempre funciona.` : 'Directo sin configurar; el prompt manual funciona con FreeMilk, FreeBuff u otra IA.');
      }
    });
    // Código del motor: ProbonScript que corre dentro del motor real.
    const codeTa = body.querySelector('#engineCode');
    const codeStatus = body.querySelector('#engineCodeStatus');
    if (codeTa) {
      codeTa.value = this.engineCode.getCode();
      codeTa.addEventListener('input', () => this.engineCode.setCode(codeTa.value));
    }
    body.querySelector('#engineCodeRun')?.addEventListener('click', () => {
      if (codeTa) this.engineCode.setCode(codeTa.value, { notify: false });
      const res = this.engineCode.run();
      if (res.ok) {
        const parts = [`${res.ms} ms`];
        if (res.hooks?.length) parts.push(`${res.hooks.length} evento(s) on(…) activos`);
        if (res.value && res.value !== 'undefined' && res.value !== 'null') parts.push(`resultado: ${res.value}`);
        if (codeStatus) codeStatus.textContent = `ok · ${parts.join(' · ')}.`;
        this.onToast(res.hooks?.length ? `Código del motor ejecutado · ${res.hooks.length} evento(s) activos.` : 'Código del motor ejecutado.');
        for (const ev of res.hooks || []) this.log(`Código del motor · on("${ev}") activo.`, 'ok');
        this.onLive();
      } else {
        const e = res.error || {};
        if (codeStatus) codeStatus.textContent = `error ${e.file || 'codigo-del-motor.pbs'}:${e.line || 0} · ${e.message || 'fallo'}`;
        this.onToast(`Código del motor: error en la línea ${e.line || '?'}.`);
      }
    });
    body.querySelector('#engineCodeStop')?.addEventListener('click', () => {
      const had = this.engineCode.stop();
      if (codeStatus) codeStatus.textContent = had ? 'Eventos on(…) detenidos.' : 'No había eventos on(…) activos.';
      this.onToast(had ? 'Eventos del código del motor detenidos.' : 'No hay eventos activos.');
    });
    body.querySelector('#engineCodeTpl')?.addEventListener('click', () => {
      this.engineCode.setCode(ENGINE_CODE_TEMPLATE);
      if (codeStatus) codeStatus.textContent = 'Plantilla cargada; pulsa Ejecutar en el motor.';
      codeTa?.focus();
    });
    this._refreshEngineCodeLog();
    this._renderAiMessages();
  }

  _renderAiMessages() {
    const box = this._q('#studioAiMessages');
    if (!box) return;
    box.innerHTML = '';
    for (const m of this.aiMessages) {
      const d = document.createElement('div');
      d.className = `studio-ai-msg ${m.role}`;
      const who = document.createElement('span');
      who.className = 'studio-ai-who';
      who.textContent = m.role === 'user' ? 'TÚ' : 'IA';
      const text = document.createElement('div');
      text.textContent = m.text;
      d.append(who, text);
      box.appendChild(d);
    }
    box.scrollTop = box.scrollHeight;
  }

  handleAi(text) {
    this.aiMessages.push({ role: 'user', text });
    const res = this.ai.handle(text);
    this.aiMessages.push({ role: 'assistant', text: res.reply });
    this._renderAiMessages();
    const input = this._q('#studioAiInput');
    if (input) input.focus();
    this.onLive();
  }

  _renderErrors(body) {
    const issues = this.diagnostics?.list() || [];
    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>LOCALIZADOR DE ERRORES</strong><small>${issues.length} incidencias capturadas</small></div>
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="errCheck" data-focusable>Analizar ahora</button>
        <button type="button" class="btn ghost small" id="errFix" data-focusable>Autocorregir</button>
        <button type="button" class="btn ghost small" id="errClear" data-focusable>Limpiar</button>
      </div>
      <div id="errList" class="studio-error-list"></div>
    `;
    const list = body.querySelector('#errList');
    if (!issues.length) {
      list.innerHTML = '<p class="muted">Sin errores. El localizador revisa WebGL, ECS, transforms, frames del atlas, chunks, mods, guardado y presupuesto de frame.</p>';
    } else {
      for (const e of issues) {
        const card = document.createElement('div');
        card.className = `studio-error ${e.severity === 'error' ? 'err' : 'warn'}`;
        const head = document.createElement('div');
        head.className = 'studio-error-head';
        const title = document.createElement('strong');
        title.textContent = `${e.source || 'runtime'}${e.file ? ' · ' + e.file : ''}${e.line ? ':' + e.line + (e.col ? ':' + e.col : '') : ''}`;
        const time = document.createElement('span');
        time.textContent = new Date(e.time).toLocaleTimeString('es-ES', { hour12: false });
        head.append(title, time);
        const msg = document.createElement('p');
        msg.textContent = e.message || e.name || 'Error';
        const hint = document.createElement('div');
        hint.className = 'studio-error-hint';
        hint.textContent = `Pista: ${e.hint || 'Revisa la consola.'}`;
        card.append(head, msg, hint);
        if (e.stack) {
          const det = document.createElement('details');
          const sum = document.createElement('summary');
          sum.textContent = 'Ver pila / localización';
          const pre = document.createElement('pre');
          pre.textContent = e.stack;
          det.append(sum, pre);
          card.appendChild(det);
        }
        if (e.entityId) {
          const ed = document.createElement('div');
          ed.className = 'muted';
          ed.textContent = `Entidades afectadas: ${typeof e.entityId === 'object' ? (e.entityId.ids || []).join(', ') : e.entityId}`;
          card.appendChild(ed);
        }
        list.appendChild(card);
      }
    }
    body.querySelector('#errCheck')?.addEventListener('click', () => {
      const before = this.diagnostics?.count() || 0;
      const found = this.diagnostics?.selfCheck(this.engine, this.game, this.mods) || [];
      this.log(`Diagnóstico: ${found.length} incidencias nuevas.`, found.length ? 'warn' : 'ok');
      this.onToast(found.length ? `Localizador: ${found.length} incidencias.` : 'Localizador: sin errores nuevos.');
      this._renderErrors(body);
      this.onLive();
    });
    body.querySelector('#errFix')?.addEventListener('click', () => {
      const fixed = this.diagnostics?.autoFix(this.engine, this.game) || 0;
      this.log(`Autocorrección: ${fixed} valores reparados.`, fixed ? 'ok' : '');
      this.onToast(fixed ? `Autocorregidos ${fixed} problemas.` : 'No hay nada que autocorregir.');
      this._renderErrors(body);
      this.onLive();
    });
    body.querySelector('#errClear')?.addEventListener('click', () => { this.diagnostics?.clear(); this._renderErrors(body); this.onLive(); });
  }

  _renderOptimizer(body) {
    const rep = this.optimizer?.analyze(this.engine, this.game) || null;
    if (!rep) {
      body.innerHTML = '<p class="muted">Optimizador no disponible.</p>';
      return;
    }
    const bar = (label, value, max, unit = '') => {
      const pct = Math.max(0, Math.min(100, (value / max) * 100));
      return `<div class="studio-meter"><div class="studio-meter-head"><span>${label}</span><b>${value.toFixed(1)}${unit} / ${max}${unit}</b></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
    };
    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>OPTIMIZADOR 60 FPS</strong><small>presupuesto de frame, render y memoria</small></div>
        <span class="badge ${rep.score >= 85 ? '' : 'warn'}">${rep.score}/100</span>
      </div>
      <div class="studio-insp-section">
        ${bar('Frame medio', rep.frameAvg, 16.7, ' ms')}
        ${bar('Frame p95', rep.frameP95, 20, ' ms')}
        ${bar('Draw calls', rep.drawCalls, 30)}
        ${bar('Memoria', rep.memoryMB, 420, ' MB')}
      </div>
      <div class="studio-insp-section">
        <div class="stat-line"><span>FPS</span><b>${rep.fps.toFixed(1)}</b></div>
        <div class="stat-line"><span>Sprites visibles</span><b>${rep.visibleSprites}</b></div>
        <div class="stat-line"><span>Entidades / chunks</span><b>${rep.entities} / ${rep.chunks}</b></div>
        <div class="stat-line"><span>Luces / partículas</span><b>${rep.lights} / ${rep.particles}</b></div>
        <div class="stat-line"><span>Calidad actual</span><b>${rep.quality}</b></div>
      </div>
      <div class="studio-insp-section">
        <h3>Diagnóstico</h3>
        ${rep.issues.length ? rep.issues.map((x) => `<p class="studio-issue">• ${x}</p>`).join('') : '<p class="muted">Sin incidencias de rendimiento.</p>'}
        ${rep.suggestions.map((x) => `<p class="studio-suggestion">→ ${x}</p>`).join('')}
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="optApply" data-focusable>Aplicar 60 FPS</button>
        <button type="button" class="btn ghost small" id="optAnalyze" data-focusable>Analizar</button>
        <button type="button" class="btn ghost small" id="optAuto" data-focusable>Auto: ${this.optimizer.autoEnabled ? 'on' : 'off'}</button>
      </div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="optStress" data-focusable>Stress 10k sprites</button>
        <button type="button" class="btn ghost small" id="optClearStress" data-focusable>Limpiar stress</button>
      </div>
      <p class="muted">El optimizador baja calidad, luces, radio de chunks y partículas si el frame supera el presupuesto; vuelve a subir cuando hay margen estable.</p>
    `;
    body.querySelector('#optApply')?.addEventListener('click', () => { this.optimizeNow(); this._renderOptimizer(body); });
    body.querySelector('#optAnalyze')?.addEventListener('click', () => { this.optimizer.analyze(this.engine, this.game); this._renderOptimizer(body); this.onLive(); });
    body.querySelector('#optAuto')?.addEventListener('click', () => { this.optimizer.setAuto(!this.optimizer.autoEnabled); this.onToast(`Optimizador automático ${this.optimizer.autoEnabled ? 'activado' : 'desactivado'}.`); this._renderOptimizer(body); });
    body.querySelector('#optStress')?.addEventListener('click', () => { this.editor?.runSpriteStress?.(10000); this.onToast('Stress de 10 000 sprites creado.'); setTimeout(() => { if (this.openState && this.rightTab === 'optimizer') this._renderOptimizer(body); }, 500); });
    body.querySelector('#optClearStress')?.addEventListener('click', () => { this.editor?.clearStress?.(); this.onToast('Stress eliminado.'); setTimeout(() => { if (this.openState && this.rightTab === 'optimizer') this._renderOptimizer(body); }, 200); });
  }

  optimizeNow() {
    const res = this.optimizer?.apply60(this.engine, this.game, 'auto');
    if (res) {
      this.log(`Optimizador manual: ${res.action}.`, 'ok');
      this.onToast(`Optimizado: ${res.action}.`);
      this.onLive();
    } else this.onToast('No se pudo aplicar el optimizador.');
  }

  log(text, type = '') {
    const time = new Date().toLocaleTimeString('es-ES', { hour12: false });
    this.consoleLog.push({ text: String(text), type, time });
    if (this.consoleLog.length > 80) this.consoleLog.shift();
    const el = this._q('#studioConsole');
    if (!el) return;
    el.innerHTML = '';
    for (const line of this.consoleLog) {
      const d = document.createElement('div');
      d.className = line.type || '';
      d.textContent = `[${line.time}] ${line.text}`;
      el.appendChild(d);
    }
    el.scrollTop = el.scrollHeight;
  }

  buildProject() {
    let data = null;
    try { data = JSON.parse(JSON.stringify(this.game.data)); } catch (err) { data = null; }
    let customMod = '';
    try { customMod = localStorage.getItem('probon.mod.custom') || ''; } catch (err) { customMod = ''; }
    return {
      name: this.projectName || 'Probon',
      seed: this.engine.seed,
      data,
      uiLayout: this.editor?.uiLayoutText || '',
      uiHudTargets: [...(this.editor?.hudTargets || [])],
      customMod,
      graph: this.graph.getState(),
      pixel: this.gallery.toJSON(),
      shaderGraph: this.shaderGraph?.getState() || null,
      aiBridge: this.aiBridge?.getState?.() || null,
      engineCode: this.engineCode?.getCode?.() || '',
      atlasImports: this.editor?.getAtlasImports?.() || [],
      autotile: JSON.parse(JSON.stringify(this.game.world.autotileRules)),
      wang: JSON.parse(JSON.stringify(this.game.world.wangRules || defaultWangRules())),
    };
  }

  saveAll() {
    const worldOk = this.game.save(true);
    const project = this.buildProject();
    const saved = this.store.save(project);
    if (saved) {
      this.log('Proyecto guardado en este dispositivo (assets, atlas externos, grafo, galería, datos, UI, shader y mods).', 'ok');
      this.onToast(worldOk ? 'Proyecto y partida guardados.' : 'Proyecto guardado; la partida no se pudo guardar.');
      this.onLive();
    } else {
      this.log(`No se pudo guardar el proyecto: ${this.store.lastError || 'error'}`, 'err');
      this.onToast('No se pudo guardar el proyecto.');
      this.diagnostics?.capture(new Error(this.store.lastError || 'No se pudo guardar el proyecto'), { source: 'guardado', hint: 'Revisa el espacio de localStorage o exporta el proyecto a archivo.' });
    }
    return !!saved;
  }

  exportProject() {
    const project = this.buildProject();
    const slug = String(this.projectName || 'probon').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'probon';
    if (this.store.download(project, `${slug}.probon`)) {
      this.onToast('Proyecto exportado como archivo .probon.');
      this.log('Proyecto exportado a archivo .probon.', 'ok');
    } else {
      this.onToast('No se pudo exportar el proyecto.');
      this.log(`Exportación fallida: ${this.store.lastError || 'error'}`, 'err');
    }
  }

  loadProject() {
    const project = this.store.load();
    if (!project) {
      this.onToast(this.store.lastError ? `No se pudo cargar: ${this.store.lastError}` : 'No hay proyecto guardado en este dispositivo.');
      return;
    }
    this.applyProject(project);
  }

  applyProject(project) {
    if (!project || typeof project !== 'object') return;
    try {
      if (project.name) {
        this.projectName = project.name;
        const inp = this._q('#studioProjectName');
        if (inp) inp.value = this.projectName;
      }
      if (project.data) {
        if (this.editor && typeof this.editor._validateData === 'function') {
          this.editor._validateData(JSON.parse(JSON.stringify(project.data)));
        }
        this.game.data.items = project.data.items;
        this.game.data.recipes = project.data.recipes;
        this.game.data.buildings = project.data.buildings;
        this.game.data.enemies = project.data.enemies;
        if (project.data.biomes) this.game.data.biomes = project.data.biomes;
        for (const id of Object.keys(project.data.items)) this.game._registerItemId(id);
        this.game._ensureHotbar();
        this.game.updateQuests?.();
      }
      if (project.uiLayout && this.editor) {
        this.editor.uiLayoutText = project.uiLayout;
        if (Array.isArray(project.uiHudTargets)) {
          this.editor.hudTargets = new Set(project.uiHudTargets.filter((id) => id === 'questPanel' || id === 'craftPanel'));
        }
        this.editor.refreshUiTab?.();
        this.editor.applyUiHud?.();
      }
      if (project.customMod) {
        try { localStorage.setItem('probon.mod.custom', project.customMod); } catch (err) { /* ignorar */ }
        if (this.mods?.get('custom')) this.mods.reload('custom', project.customMod);
        else this.mods?.addCustom(project.customMod, 'Mod personalizado');
      }
      if (project.pixel) this.gallery.fromJSON(project.pixel);
      if (project.autotile) {
        this.game.world.autotileRules = normalizeAutotileRules(project.autotile);
        this.editor?.refreshAutotilePanel?.();
      }
      this.game.world.wangRules = project.wang ? normalizeWangRules(project.wang) : defaultWangRules();
      this.editor?.refreshWangPanel?.();
      if (project.graph) {
        this.graph.setState(project.graph);
      }
      if (project.shaderGraph) {
        this.shaderGraph?.setState(project.shaderGraph);
      }
      if (Array.isArray(project.atlasImports) && this.editor?.applyAtlasImports) {
        this.editor.applyAtlasImports(project.atlasImports).catch((err) => {
          this.log(`No se pudieron restaurar los atlas externos: ${err.message}`, 'err');
          this.diagnostics?.capture(err, { source: 'proyecto', hint: 'Reimporta el PNG + JSON desde Editor → Importar.' });
        });
      }
      if (project.aiBridge) this.aiBridge?.applyState?.(project.aiBridge);
      if (typeof project.engineCode === 'string') {
        this.engineCode?.setCode(project.engineCode);
      }
      this.game._hudDirty = true;
      this.log(`Proyecto cargado: ${this.projectName}.`, 'ok');
      this.onToast('Proyecto cargado: grafo, galería, datos, UI, shader 2D, código del motor y mods.');
      this.showRight(this.rightTab);
      this.onLive();
    } catch (err) {
      this.log(`Error al cargar el proyecto: ${err.message}`, 'err');
      this.onToast(`Error al cargar: ${err.message}`);
      this.diagnostics?.capture(err, { source: 'proyecto', hint: 'El archivo .probon puede tener datos incompletos o de otra versión.' });
    }
  }

  runTests() {
    try {
      const results = runTests(this.engine, this.game);
      let pass = 0;
      for (const r of results) {
        this.log(`${r.ok ? 'OK' : 'FALLO'} · ${r.name}${r.ok ? '' : ' · ' + r.message}`, r.ok ? 'ok' : 'err');
        if (r.ok) pass++;
        else this.diagnostics?.capture(new Error(r.message || r.name), { source: 'test', hint: `Prueba fallida: ${r.name}` });
      }
      this.onToast(`Pruebas: ${pass}/${results.length} correctas.`);
      this.onLive();
    } catch (err) {
      this.log(`Las pruebas fallaron: ${err.message}`, 'err');
      this.onToast('Las pruebas no pudieron ejecutarse.');
      this.diagnostics?.capture(err, { source: 'test' });
    }
  }
}
