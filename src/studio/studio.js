// Probon Studio: espacio de trabajo visual estilo Godot/Unity con grafo de
// nodos, viewport vivo, copiloto de IA, galería pixel, optimizador y errores.
import { NodeGraph, createDefaultGraph } from './node-graph.js';
import { PixelGallery } from './pixel-gallery.js';
import { ProbonAI } from './probon-ai.js';
import { ProjectStore } from './project-store.js';
import { ProjectLibrary } from './project-library.js';
import { runTests } from '../tests/tests.js';
import { defaultAutotileRules, normalizeAutotileRules } from '../core/autotile.js';
import { defaultWangRules, normalizeWangRules } from '../core/wang.js';
import { isForcedLandscape } from '../ui/orientation.js';
import { ShaderGraph } from './shader-graph.js';
import { AIBridge } from './ai-bridge.js';
import { EngineCode, ENGINE_CODE_TEMPLATE } from './engine-code.js';
import { History } from './history.js';
import { VersionStore } from './versions.js';
import { generateChunkTiles } from '../core/worldgen.js';
import { icon } from '../ui/icons.js';
import { UI_LAYOUT_DEFAULT } from '../editor/editor.js';
import { createData } from '../game/data.js';
import { BUILTIN_MOD_ID } from '../mods/mods.js';
import { defaultBlankScene } from '../game/blank.js';
import {
  normalizeProjectMode, PROJECT_MODE_BLANK, PROJECT_MODE_COLONY,
} from './project-mode.js';

const RIGHT_TABS = [
  ['ia', 'IA'],
  ['inspector', 'Inspector'],
  ['gallery', 'Galería'],
  ['versions', 'Versiones'],
  ['errors', 'Errores'],
  ['optimizer', 'Optimizador'],
];

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(ts) {
  try { return new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }); }
  catch (err) { return ''; }
}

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
    this.onApplied = options.onApplied || (() => {});
    this.onSubtitle = options.onSubtitle || (() => {});
    this.onClose = options.onClose || (() => {});
    this.onHome = options.onHome || null;
    this.onPlay = typeof options.onPlay === 'function' ? options.onPlay : null;
    this.onModeImport = typeof options.onModeImport === 'function' ? options.onModeImport : null;
    this.library = options.library || new ProjectLibrary();
    this.projects = this.library.list();
    this.projectId = this.library.activeId() || '';
    this.store = new ProjectStore({ key: this.library.projectKey(this.projectId), storage: this.library.storage });
    this.openState = false;
    this.rightTab = this.game?.mode === PROJECT_MODE_BLANK ? 'escena' : 'ia';
    this.blankFrameChoice = '';
    this.mobileGraph = false;
    this.viewportEl = null;
    this._vpKey = 'full';
    const activeEntry = this.projectId ? this.projects.find((p) => p.id === this.projectId) : null;
    this.projectName = activeEntry?.name || 'Probon';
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
    this.gallery = new PixelGallery({
      onToast: (m) => this.onToast(m),
      onChange: (label, key) => this._recordHistory(label, 'galería', key),
    });
    // Copia inicial de la galería y del grafo: así un proyecto nuevo vuelve a
    // los valores de fábrica aunque el proyecto anterior estuviera editado.
    this._defaultPixel = this.gallery.toJSON();
    this._defaultGraph = createDefaultGraph();
    this.shaderGraph = new ShaderGraph({
      engine: this.engine,
      onToast: (m) => this.onToast(m),
      onSave: () => this.saveAll(),
      onBack: () => this.closeShader(),
      onHome: () => this.onHome?.(),
      onChange: (label, key) => this._recordHistory(label, 'shader', key),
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
    this.versionStore = new VersionStore({ key: this.library.versionsKey(this.projectId) });
    this.projectVersions = this.versionStore.list();
    this.versionPreviewId = '';
    this.history = new History({
      limit: 60,
      capture: () => this._captureHistory(),
      apply: (snapshot) => this._applyHistory(snapshot),
      onChange: () => this._onHistoryChange(),
    });
    this._bindEditorHistory();
    this.history.seed('Inicio');
    if (this.game?.mode === PROJECT_MODE_BLANK) {
      this.game.onSceneChange = () => {
        if (this.openState && this.rightTab === 'escena') this.showRight('escena');
      };
    }
    this._createDom();
    this._bindHistoryKeys();
    this._onHistoryChange();
    this.log('Studio listo. Grafo de nodos, IA local, galería pixel y viewport en vivo.', 'ok');
  }

  isOpen() { return this.openState; }

  // Cambia las claves del proyecto activo (guardado, versiones y partida) sin
  // recargar; se usa si el primer proyecto se crea desde el propio Studio.
  _bindProject(id) {
    this.projectId = id || '';
    this.store = new ProjectStore({ key: this.library.projectKey(this.projectId), storage: this.library.storage });
    this.versionStore = new VersionStore({ key: this.library.versionsKey(this.projectId) });
    this.projectVersions = this.versionStore.list();
    this.projects = this.library.list();
    this.game?.useProjectKeys?.({
      saveKey: this.library.saveKey(this.projectId),
      projectKey: this.library.projectKey(this.projectId),
    });
  }

  // Contenido limpio de un proyecto nuevo: datos, UI, grafo, galería y física
  // de fábrica, sin restos del proyecto que estuviera abierto.
  newProjectContent(name = '', mode = PROJECT_MODE_COLONY) {
    const clean = String(name || '').trim().slice(0, 40) || 'Proyecto';
    const projectMode = normalizeProjectMode(mode);
    let pixel = null;
    try { pixel = JSON.parse(JSON.stringify(this._defaultPixel || this.gallery?.toJSON?.() || null)); } catch (err) { pixel = null; }
    if (!pixel) { try { pixel = new PixelGallery({}).toJSON(); } catch (err) { pixel = null; } }
    return {
      name: clean,
      mode: projectMode,
      seed: 1337,
      data: createData(),
      uiLayout: UI_LAYOUT_DEFAULT,
      uiHudTargets: [],
      sdfFonts: null,
      customMod: '',
      graph: createDefaultGraph(),
      pixel,
      shaderGraph: null,
      aiBridge: null,
      engineCode: '',
      atlasImports: [],
      autotile: defaultAutotileRules(),
      wang: defaultWangRules(),
      mapPhysics: { version: 1, colliders: [], joints: [] },
      blankScene: projectMode === PROJECT_MODE_BLANK ? defaultBlankScene() : null,
    };
  }

  // Aplica en silencio el proyecto activo de la biblioteca al arrancar: el
  // mundo, los datos, el mapa, los mods y la UI son los del proyecto elegido.
  openActiveProject() {
    const id = this.library.activeId();
    if (!id) return false;
    if (this.projectId !== id) this._bindProject(id);
    const project = this.library.load(id);
    if (!project) {
      const entry = this.library.get(id);
      if (entry && entry.name) {
        this.projectName = entry.name;
        const inp = this._q('#studioProjectName');
        if (inp) inp.value = this.projectName;
      }
      return false;
    }
    this.applyProject(project, { silent: true });
    this.history?.seed('Proyecto abierto');
    return true;
  }

  _q(sel) { return this.root?.querySelector(sel) || null; }

  isBlankProject() { return this.game?.mode === PROJECT_MODE_BLANK; }

  _rightTabs() {
    return this.isBlankProject() ? [['escena', 'Escena'], ...RIGHT_TABS] : RIGHT_TABS;
  }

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
          <button type="button" class="btn ghost home-btn" id="studioHome" data-focusable title="Volver al inicio"><span class="ico" aria-hidden="true">${icon('home')}</span><span class="lbl">Inicio</span></button>
          <button type="button" class="btn ghost" id="studioUndo" data-focusable title="Deshacer (Ctrl+Z)" disabled><span class="ico" aria-hidden="true">${icon('undo')}</span><span class="lbl">Deshacer</span></button>
          <button type="button" class="btn ghost" id="studioRedo" data-focusable title="Rehacer (Ctrl+Shift+Z)" disabled><span class="ico" aria-hidden="true">${icon('redo')}</span><span class="lbl">Rehacer</span></button>
          <button type="button" class="btn accent" id="studioSave" data-focusable><span class="ico" aria-hidden="true">${icon('save')}</span><span class="lbl">Guardar</span></button>
          <button type="button" class="btn ghost compact" id="studioExport" data-focusable title="Exportar .probon"><span class="ico" aria-hidden="true">${icon('upload')}</span><span class="lbl">Exportar</span></button>
          <button type="button" class="btn ghost compact" id="studioLoad" data-focusable title="Cargar proyecto"><span class="ico" aria-hidden="true">${icon('folder')}</span><span class="lbl">Cargar</span></button>
          <button type="button" class="btn ghost compact" id="studioImport" data-focusable title="Importar .probon"><span class="ico" aria-hidden="true">${icon('download')}</span><span class="lbl">Importar</span></button>
          <button type="button" class="btn ghost compact" id="studioShader" data-focusable title="Shader Graph 2D"><span class="ico" aria-hidden="true">${icon('layers')}</span><span class="lbl">Shader 2D</span></button>
          <button type="button" class="btn ghost compact" id="studioOptimize" data-focusable title="Optimizar 60 FPS"><span class="ico" aria-hidden="true">${icon('bolt')}</span><span class="lbl">Optimizar 60</span></button>
          <select id="studioTools" aria-label="Abrir herramienta" title="Abrir herramienta del editor">
            <option value="">Herramientas…</option>
            ${TOOL_TABS.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}
          </select>
          <button type="button" class="btn accent" id="studioPlay" data-focusable><span class="ico" aria-hidden="true">${icon('play')}</span><span class="lbl">Jugar</span></button>
          <input type="file" id="studioProjectFile" accept=".probon,.json,application/json" hidden>
        </div>
      </header>
      <div class="studio-body">
        <nav class="studio-mobile-dock" id="studioMobileDock" aria-label="Secciones del Studio">
          ${this.isBlankProject()
            ? `<button type="button" data-right="escena" data-focusable><span aria-hidden="true">${icon('layout')}</span><small>Escena</small></button>`
            : `<button type="button" data-mobile-graph data-focusable><span aria-hidden="true">${icon('sitemap')}</span><small>Escena</small></button>`}
          <button type="button" data-right="ia" data-focusable><span aria-hidden="true">${icon('cpu')}</span><small>IA</small></button>
          <button type="button" data-right="inspector" data-focusable><span aria-hidden="true">${icon('search')}</span><small>Inspector</small></button>
          <button type="button" data-right="gallery" data-focusable><span aria-hidden="true">${icon('image')}</span><small>Galería</small></button>
          <button type="button" data-right="versions" data-focusable><span aria-hidden="true">${icon('clock')}</span><small>Versiones</small></button>
          <button type="button" data-right="errors" data-focusable><span aria-hidden="true">${icon('alert')}</span><small>Errores</small></button>
          <button type="button" data-right="optimizer" data-focusable><span aria-hidden="true">${icon('bolt')}</span><small>Optimizar</small></button>
        </nav>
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
            ${this._rightTabs().map(([id, name]) => `<button type="button" data-right="${id}" data-focusable>${name}</button>`).join('')}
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
    this.viewportEl = root.querySelector('#studioViewport');
    if (typeof ResizeObserver !== 'undefined') {
      this._vpObserver = new ResizeObserver(() => this._fitViewport());
      if (this.viewportEl) this._vpObserver.observe(this.viewportEl);
      const vpBody = root.querySelector('.studio-body');
      if (vpBody) this._vpObserver.observe(vpBody);
    }
    this.shaderGraph.mount(root);
    this.graphHost = root.querySelector('#studioGraphHost');
    this.graph.mount(this.graphHost, { onSelect: (n) => this._onGraphSelect(n), onToast: (m) => this.onToast(m) });
    root.querySelector('#studioSave')?.addEventListener('click', () => this.saveAll());
    root.querySelector('#studioHome')?.addEventListener('click', () => this.onHome?.());
    root.querySelector('#studioUndo')?.addEventListener('click', () => this.undo());
    root.querySelector('#studioRedo')?.addEventListener('click', () => this.redo());
    root.querySelector('#studioExport')?.addEventListener('click', () => this.exportProject());
    root.querySelector('#studioLoad')?.addEventListener('click', () => this.loadProject());
    root.querySelector('#studioImport')?.addEventListener('click', () => root.querySelector('#studioProjectFile')?.click());
    root.querySelector('#studioOptimize')?.addEventListener('click', () => { this.optimizeNow(); });
    root.querySelector('#studioShader')?.addEventListener('click', () => this.openShader());
    root.querySelector('#studioPlay')?.addEventListener('click', () => {
      if (this.isBlankProject() && typeof this.onPlay === 'function') this.onPlay();
      else this.close();
    });
    const file = root.querySelector('#studioProjectFile');
    if (file) file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try {
        const data = await this.store.readFile(f);
        const nextMode = normalizeProjectMode(data?.mode);
        const curMode = normalizeProjectMode(this.game?.mode);
        if (nextMode !== curMode && typeof this.onModeImport === 'function') {
          this.onModeImport(data);
        } else {
          this.applyProject(data);
        }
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
    for (const b of root.querySelectorAll('[data-mobile-graph]')) b.addEventListener('click', () => this.showMobileGraph());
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
    this.mobileGraph = false;
    this.showRight(this.rightTab || 'ia');
    this.onLive();
    this._fitViewport();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => this._fitViewport());
    this.onToast('Studio abierto: grafo de nodos, IA, galería pixel y viewport en tiempo real.');
    this.audio?.ui('open');
  }

  // El viewport del Studio es el rectángulo donde se ve el proyecto en vivo:
  // el canvas del juego se coloca justo ahí para que la cámara centre al
  // jugador en el área visible (arriba en vertical, en el centro en
  // horizontal) mientras se usan las herramientas y los huesos.
  _fitViewport() {
    const canvas = this.engine?.canvas;
    if (!canvas || !this.root) return;
    let x = 0, y = 0, w = 0, h = 0;
    const visible = this.openState && !this.root.classList.contains('hidden') && !this.root.classList.contains('shader-mode');
    if (visible && this.viewportEl) {
      const r = this.viewportEl.getBoundingClientRect();
      if (r.width >= 2 && r.height >= 2) {
        if (isForcedLandscape(this.viewportEl)) {
          // Con #app girado 90°, el rectángulo visible tiene los ejes cambiados:
          // se pasa al espacio local del escenario para colocar el canvas ahí.
          const app = document.getElementById('app');
          const H = app ? app.clientHeight : 0;
          x = Math.round(r.top);
          y = Math.round(H - (r.left + r.width));
          w = Math.round(r.height);
          h = Math.round(r.width);
        } else {
          x = Math.round(r.left); y = Math.round(r.top);
          w = Math.round(r.width); h = Math.round(r.height);
        }
      }
    }
    const key = w > 0 ? `${x},${y},${w},${h}` : 'full';
    if (this._vpKey === key) return;
    this._vpKey = key;
    if (w > 0) {
      canvas.style.left = `${x}px`;
      canvas.style.top = `${y}px`;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    } else {
      canvas.style.left = '';
      canvas.style.top = '';
      canvas.style.width = '';
      canvas.style.height = '';
    }
    try { this.engine.resize(); } catch (err) { /* ignorar */ }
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
    this._fitViewport();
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
    this._fitViewport();
    this.onToast('Shader Graph 2D abierto: nodos canvas_item y vista previa sobre sprite.');
    this.audio?.ui('open');
  }

  closeShader() {
    if (!this.shaderGraph?.isOpen()) return;
    this.shaderGraph.close();
    this.root?.classList.remove('shader-mode');
    this._fitViewport();
    this.onLive();
    this.audio?.ui('close');
  }

  _refreshRightTabs() {
    if (!this.root) return;
    for (const b of this.root.querySelectorAll('[data-right]')) {
      b.classList.toggle('active', !this.mobileGraph && b.dataset.right === this.rightTab);
    }
    for (const b of this.root.querySelectorAll('[data-mobile-graph]')) {
      b.classList.toggle('active', !!this.mobileGraph);
    }
    this._q('.studio-body')?.classList.toggle('show-graph', !!this.mobileGraph);
  }

  showMobileGraph() {
    if (!this.openState) return;
    // «Escena» agranda el grafo; pulsado otra vez vuelve al taller con el
    // proyecto, el grafo y el panel elegido (huesos, galería, IA…) a la vez.
    this.mobileGraph = !this.mobileGraph;
    this._refreshRightTabs();
    this.onLive();
    this._fitViewport();
  }

  showRight(tab) {
    if (!this._rightTabs().some(([id]) => id === tab)) return;
    this.rightTab = tab;
    this.mobileGraph = false;
    this._refreshRightTabs();
    const body = this._q('#studioRightBody');
    if (!body) return;
    body.innerHTML = '';
    if (tab === 'escena') this._renderBlankScene(body);
    else if (tab === 'ia') this._renderAi(body);
    else if (tab === 'inspector') this._renderInspector(body);
    else if (tab === 'gallery') {
      this.gallery.mount(body, { onSaveProject: () => this.saveAll() });
      this.gallery.refitForDock();
    } else if (tab === 'versions') this._renderVersions(body);
    else if (tab === 'errors') this._renderErrors(body);
    else if (tab === 'optimizer') this._renderOptimizer(body);
    this._fitViewport();
  }

  refreshBlankScene() {
    if (this.openState && this.rightTab === 'escena' && this.isBlankProject()) this.showRight('escena');
  }

  _renderBlankScene(body) {
    if (!this.isBlankProject() || !body) return;
    const game = this.game;
    const scene = game.getScene ? game.getScene() : { sprites: [], controlledId: '' };
    const atlas = this.engine?.atlas;
    const imported = this.editor?.getImportedFrameNames ? this.editor.getImportedFrameNames() : [];
    const frames = imported.filter((name) => atlas?.frames && atlas.frames[name]);
    if (!frames.includes(this.blankFrameChoice)) this.blankFrameChoice = frames[0] || '';
    const sprites = Array.isArray(scene.sprites) ? scene.sprites : [];
    const controlled = scene.controlledId || sprites[0]?.id || '';
    const cam = scene.camera && typeof scene.camera === 'object' ? scene.camera : { x: 0, y: 0, zoom: 1.5 };
    const rows = sprites.map((rec) => {
      const isCtrl = rec.id === controlled;
      return `
        <div class="blank-sprite-row${isCtrl ? ' controlled' : ''}" data-blank-sprite="${esc(rec.id)}">
          <div class="blank-sprite-copy">
            <strong>${esc(rec.name)}</strong>
            <small>${esc(rec.frame)}${isCtrl ? ' · se mueve al probar' : ''}</small>
          </div>
          <div class="blank-sprite-fields">
            <label>X<input type="number" step="0.25" value="${Number(rec.x).toFixed(2)}" data-blank-x="${esc(rec.id)}" aria-label="X de ${esc(rec.name)}"></label>
            <label>Y<input type="number" step="0.25" value="${Number(rec.y).toFixed(2)}" data-blank-y="${esc(rec.id)}" aria-label="Y de ${esc(rec.name)}"></label>
          </div>
          <div class="tool-row">
            <button type="button" class="btn ghost small${isCtrl ? ' active' : ''}" data-blank-control="${esc(rec.id)}" data-focusable aria-pressed="${isCtrl ? 'true' : 'false'}">${isCtrl ? 'Controlado' : 'Mover al probar'}</button>
            <button type="button" class="btn ghost small" data-blank-remove="${esc(rec.id)}" data-focusable aria-label="Quitar ${esc(rec.name)}">${icon('trash')}<span>Quitar</span></button>
          </div>
        </div>`;
    }).join('');
    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>ESCENA 2D</strong><small>escena inicial · fondo y cámara</small></div>
        <span class="badge">2D vacío</span>
      </div>
      <p class="muted blank-scene-meta">Fondo ${esc(scene.background || '#0b2033')} · cámara (${Number(cam.x || 0).toFixed(1)}, ${Number(cam.y || 0).toFixed(1)}) · zoom ${Number(cam.zoom || 1.5).toFixed(2)}×</p>
      <div class="studio-insp-section blank-scene-section">
        <h3>Colocar sprite importado</h3>
        <div class="field-row"><label for="blankFrameSel">Frame</label>
          <select id="blankFrameSel" ${frames.length ? '' : 'disabled'}>
            ${frames.length ? frames.map((name) => `<option value="${esc(name)}"${name === this.blankFrameChoice ? ' selected' : ''}>${esc(name)}</option>`).join('') : '<option value="">Sin frames importados</option>'}
          </select>
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="blankAddSprite" data-focusable ${frames.length ? '' : 'disabled'}>Colocar sprite</button>
          <button type="button" class="btn ghost small" id="blankImportFrames" data-focusable>Importar PNG</button>
        </div>
        <p class="muted">${frames.length ? 'Elige un frame de la hoja PNG importada y colócalo en la escena. También puedes crearlo desde Herramientas → Importar.' : 'Importa una hoja PNG (cuadrícula, Aseprite o TexturePacker) para tener frames que colocar.'}</p>
      </div>
      <div class="studio-insp-section blank-scene-section">
        <h3>Sprites de la escena (${sprites.length})</h3>
        <div class="blank-sprite-list">${rows || '<p class="muted">Aún no hay sprites. Importa una hoja PNG y coloca uno.</p>'}</div>
      </div>
      <div class="studio-insp-section blank-scene-section">
        <div class="tool-row">
          <button type="button" class="btn accent" id="blankTestBtn" data-focusable ${sprites.length ? '' : 'disabled'}>${icon('play')}<span>Probar escena</span></button>
        </div>
        <p class="muted">Al probar, mueve el sprite controlado con WASD, flechas, mando o el joystick táctil. Después vuelve a editar para colocarlo en otra posición; la escena guardada no cambia al probar.</p>
      </div>
    `;
    const sel = body.querySelector('#blankFrameSel');
    sel?.addEventListener('change', () => { this.blankFrameChoice = sel.value; });
    body.querySelector('#blankAddSprite')?.addEventListener('click', () => {
      const frame = this.blankFrameChoice || frames[0] || '';
      if (!frame) { this.onToast('Importa primero una hoja PNG.'); return; }
      const rec = game.addSceneSprite(frame);
      if (!rec) { this.onToast('No se pudo colocar el sprite en la escena.'); return; }
      this.onToast(`Sprite "${frame}" colocado en la escena.`);
      this.audio?.ui('click');
      this.onLive();
    });
    body.querySelector('#blankImportFrames')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.openClassic('importar');
    });
    body.querySelector('#blankTestBtn')?.addEventListener('click', () => {
      if (typeof this.onPlay === 'function') this.onPlay();
      else this.close();
    });
    for (const btn of body.querySelectorAll('[data-blank-control]')) {
      btn.addEventListener('click', () => {
        game.setControlledSprite(btn.dataset.blankControl);
        this.audio?.ui('click');
        this.onLive();
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-remove]')) {
      btn.addEventListener('click', () => {
        game.removeSceneSprite(btn.dataset.blankRemove);
        this.onToast('Sprite quitado de la escena.');
        this.audio?.ui('click');
        this.onLive();
      });
    }
    const applyPos = (input) => {
      const id = input.dataset.blankX ? input.dataset.blankX : input.dataset.blankY;
      const xI = body.querySelector(`[data-blank-x="${id}"]`);
      const yI = body.querySelector(`[data-blank-y="${id}"]`);
      const x = parseFloat(xI?.value);
      const y = parseFloat(yI?.value);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      game.updateSceneSprite(id, { x, y });
      this.onLive();
    };
    for (const input of body.querySelectorAll('[data-blank-x],[data-blank-y]')) {
      input.addEventListener('change', () => applyPos(input));
    }
  }

  _onGraphSelect(node) {
    if (this.openState && this.rightTab === 'inspector') {
      const body = this._q('#studioRightBody');
      if (body) this._renderInspector(body);
    }
  }

  // ---------- Historial global (mapa, datos, UI, shader graph, atlas y galería) ----------
  _bindEditorHistory() {
    const e = this.editor;
    if (!e) return;
    e.onMapEdit = (info = {}) => {
      const tool = info && info.tool ? String(info.tool) : 'paint';
      const names = { paint: 'pintar tile', autotile: 'autotiling', build: 'colocar objeto', delete: 'borrar objeto', console: 'comandos de consola' };
      this._recordHistory(`Mapa: ${names[tool] || tool}`, 'mapa', `mapa:${tool}`);
    };
    e.onMapRulesEdit = (label, key) => this._recordHistory(`Mapa: ${label || 'reglas'}`, 'mapa', `mapa:${key || label || 'reglas'}`);
    e.onMapPhysicsEdit = (label, key) => this._recordHistory(`Mapa: ${label || 'colliders y joints'}`, 'mapa', key ? `mapa:${key}` : '');
    e.onDataEdit = (label) => this._recordHistory(`Datos: ${label || 'aplicar'}`, 'datos');
    e.onUiEdit = (label) => {
      const text = label || 'cambios';
      this._recordHistory(`UI: ${text}`, 'ui', `ui:${text.toLowerCase()}`);
    };
    e.onAtlasEdit = (label) => this._recordHistory(`Atlas externos: ${label || 'importar'}`, 'atlas');
  }

  _bindHistoryKeys() {
    window.addEventListener('keydown', (e) => {
      if (!this.openState) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target;
      const tag = t?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
      const key = String(e.key || '').toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); }
      else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); this.redo(); }
    });
  }

  _cloneJson(fn, fallback = null) {
    try {
      const from = typeof fn === 'function' ? fn() : fn;
      return from === undefined || from === null ? fallback : JSON.parse(JSON.stringify(from));
    } catch (err) {
      return fallback;
    }
  }

  _sameJson(a, b) {
    try { return JSON.stringify(a) === JSON.stringify(b); }
    catch (err) { return false; }
  }

  _captureHistoryMap() {
    const world = this.game.world;
    const serialized = world.serialize();
    return {
      seed: this.engine.seed | 0,
      chunks: serialized.chunks || [],
      autotile: serialized.autotile || null,
      wang: serialized.wang || null,
      physics: this.editor?.getMapPhysicsState?.() || null,
      buildings: [...this.game.buildings.values()].map((b) => ({ kind: b.kind, tx: b.tx, ty: b.ty, opened: b.opened || 0 })),
      removedResources: [...this.game.removedResources],
    };
  }

  _captureHistory() {
    return {
      name: this.projectName,
      map: this._cloneJson(() => this._captureHistoryMap()),
      data: this._cloneJson(() => this.game.data),
      ui: this.editor ? {
        layout: this.editor.uiLayoutText,
        hudTargets: [...(this.editor.hudTargets || [])],
        theme: this.ui?.theme || null,
      } : null,
      shaderGraph: this._cloneJson(() => this.shaderGraph?.getState?.()),
      atlasImports: this._cloneJson(() => this.editor?.getAtlasImports?.() || []),
      gallery: this._cloneJson(() => this.gallery?.toJSON?.()),
    };
  }

  _recordHistory(label, domain = 'general', coalesceKey = '') {
    if (!this.history) return false;
    const options = coalesceKey ? { coalesceKey, withinMs: 900 } : {};
    const text = String(label || 'Cambio');
    const ok = this.history.record(text, domain, options);
    // El cambio ya está aplicado al mundo y a la vista: aviso visible.
    if (ok) this.onApplied?.(text, domain);
    return ok;
  }

  _applyHistoryMap(map) {
    if (!map || typeof map !== 'object') return;
    const world = this.game.world;
    const g = this.game;
    const seed = Number.isFinite(Number(map.seed)) ? (Number(map.seed) | 0) : world.seed;
    const seedChanged = seed !== (world.seed | 0) || seed !== (this.engine.seed | 0);
    this.engine.seed = seed;
    world.seed = seed;
    world.overrides.clear();
    for (const item of map.chunks || []) {
      if (!Array.isArray(item) || item.length < 3) continue;
      const cx = item[0] | 0, cy = item[1] | 0;
      const entries = item[2] || [];
      const ov = new Map();
      for (let i = 0; i + 1 < entries.length; i += 2) ov.set(entries[i] | 0, entries[i + 1] & 255);
      if (ov.size) world.overrides.set(`${cx},${cy}`, ov);
    }
    world.autotileRules = normalizeAutotileRules(map.autotile);
    world.wangRules = map.wang ? normalizeWangRules(map.wang) : defaultWangRules();
    // Regenera los chunks cargados con la semilla y los deltas restaurados.
    for (const chunk of world.chunks.values()) {
      const tiles = generateChunkTiles(world.seed, chunk.cx, chunk.cy);
      if (chunk.tiles && chunk.tiles.length === tiles.length && typeof chunk.tiles.set === 'function') chunk.tiles.set(tiles);
      else chunk.tiles = tiles;
      world.applyOverrides(chunk.cx, chunk.cy, chunk.tiles);
      chunk.resourcesReady = false;
    }
    // Edificios y recursos retirados: se sincronizan con el estado restaurado.
    let resourcesDirty = seedChanged;
    const buildings = Array.isArray(map.buildings) ? map.buildings : null;
    if (buildings) {
      const wanted = new Set(buildings.map((b) => `${b.kind}@${b.tx | 0},${b.ty | 0}`));
      for (const [id, rec] of [...g.buildings]) {
        if (!wanted.has(`${rec.kind}@${rec.tx},${rec.ty}`)) {
          g._removeBuilding(id);
          resourcesDirty = true;
        }
      }
    }
    if (Array.isArray(map.removedResources)) {
      const next = new Set(map.removedResources.map(String));
      let changed = next.size !== g.removedResources.size;
      if (!changed) for (const k of next) if (!g.removedResources.has(k)) { changed = true; break; }
      if (changed) {
        g.removedResources = next;
        resourcesDirty = true;
      }
    }
    if (resourcesDirty) {
      const r = g.ecs.component('resource');
      for (const set of [...g.chunkResources.values()]) {
        for (const id of set) {
          if (!g.ecs.alive[id]) continue;
          const tx = r.tx[id], ty = r.ty[id];
          g.occupancy.delete(`${tx},${ty}`);
          g.claimedResources?.delete?.(id);
          g.ecs.destroy(id);
        }
      }
      g.chunkResources.clear();
    }
    if (buildings) {
      const have = new Set([...g.buildings.values()].map((rec) => `${rec.kind}@${rec.tx},${rec.ty}`));
      for (const b of buildings) {
        const key = `${b.kind}@${b.tx | 0},${b.ty | 0}`;
        if (have.has(key) || !g.data.buildings[b.kind]) continue;
        g._createBuilding(b.kind, b.tx | 0, b.ty | 0, b.opened | 0, false);
        have.add(key);
      }
    }
    if (resourcesDirty) {
      for (const chunk of world.chunks.values()) g._spawnResourcesForChunk(chunk);
    }
    if (map.physics) this.editor?.applyMapPhysicsState?.(map.physics);
    g._hudDirty = true;
    this.editor?.refreshAutotilePanel?.();
    this.editor?.refreshWangPanel?.();
  }

  _applyHistoryData(data) {
    if (!data || typeof data !== 'object') return;
    const g = this.game;
    let next = null;
    try { next = JSON.parse(JSON.stringify(data)); } catch (err) { next = null; }
    if (!next) return;
    try {
      if (this.editor && typeof this.editor._validateData === 'function') this.editor._validateData(next);
    } catch (err) {
      this.log(`Historial: datos inválidos, se omite el bloque: ${err.message}`, 'warn');
      return;
    }
    g.data.items = next.items;
    g.data.recipes = next.recipes;
    g.data.buildings = next.buildings;
    g.data.enemies = next.enemies;
    if (next.biomes) g.data.biomes = next.biomes;
    for (const id of Object.keys(g.data.items)) g._registerItemId(id);
    g._ensureHotbar();
    g.updateQuests?.();
    g._hudDirty = true;
  }

  _applyHistory(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    if (snapshot.map) this._applyHistoryMap(snapshot.map);
    if (snapshot.data) this._applyHistoryData(snapshot.data);
    if (snapshot.ui && this.editor) {
      const ui = snapshot.ui;
      if (typeof ui.layout === 'string') this.editor.uiLayoutText = ui.layout;
      this.editor.hudTargets = new Set((Array.isArray(ui.hudTargets) ? ui.hudTargets : [])
        .filter((id) => id === 'questPanel' || id === 'craftPanel'));
      if (ui.theme && this.ui?.applyTheme && this.ui.theme !== ui.theme && this.ui.getThemes?.().includes(ui.theme)) {
        this.ui.applyTheme(ui.theme);
      }
      this.editor.refreshUiTab?.();
      this.editor.applyUiHud?.();
    }
    if (snapshot.shaderGraph) {
      try { this.shaderGraph?.setState(snapshot.shaderGraph); }
      catch (err) { this.log(`No se pudo restaurar el Shader Graph: ${err.message}`, 'err'); }
    }
    if (Array.isArray(snapshot.atlasImports) && this.editor?.applyAtlasImports) {
      this.editor.applyAtlasImports(snapshot.atlasImports, { silent: true }).catch((err) => {
        this.log(`No se pudieron restaurar los atlas externos: ${err.message}`, 'err');
        this.diagnostics?.capture(err, { source: 'historial', hint: 'Reimporta el PNG + JSON desde Editor → Importar.' });
      });
    }
    if (snapshot.gallery) {
      try { this.gallery?.fromJSON(snapshot.gallery); }
      catch (err) { this.log(`No se pudo restaurar la galería: ${err.message}`, 'err'); }
    }
    this.game._hudDirty = true;
    if (this.editor?.tab === 'datos' && this.editor?.openState) this.editor._buildDataTab?.();
    if (this.openState && this.rightTab === 'inspector') {
      const body = this._q('#studioRightBody');
      if (body) this._renderInspector(body);
    }
    this.onLive();
  }

  _onHistoryChange() {
    const h = this.history;
    if (!h) return;
    const undoBtn = this._q('#studioUndo');
    const redoBtn = this._q('#studioRedo');
    if (undoBtn) {
      const can = h.canUndo();
      undoBtn.disabled = !can;
      undoBtn.title = can ? `Deshacer: ${h.entries[h.index].label} (Ctrl+Z)` : 'Nada que deshacer';
    }
    if (redoBtn) {
      const can = h.canRedo();
      redoBtn.disabled = !can;
      redoBtn.title = can ? `Rehacer: ${h.entries[h.index + 1].label} (Ctrl+Shift+Z)` : 'Nada que rehacer';
    }
    this._refreshVersions();
  }

  undo() {
    const done = this.history?.undo();
    if (!done) { this.onToast('Nada que deshacer.'); return false; }
    this.log(`Deshecho: ${done.label} (${done.domain}).`, 'warn');
    this.onToast(`Deshecho: ${done.label}.`);
    this.onApplied?.(`Deshecho: ${done.label}`, done.domain);
    if (this.openState) this.onLive();
    return true;
  }

  redo() {
    const done = this.history?.redo();
    if (!done) { this.onToast('Nada que rehacer.'); return false; }
    this.log(`Rehecho: ${done.label} (${done.domain}).`, 'ok');
    this.onToast(`Rehecho: ${done.label}.`);
    this.onApplied?.(`Rehecho: ${done.label}`, done.domain);
    if (this.openState) this.onLive();
    return true;
  }

  // ---------- Versiones visuales del proyecto ----------
  _refreshVersions() {
    if (!this.openState || this.rightTab !== 'versions') return;
    const body = this._q('#studioRightBody');
    if (body) this._renderVersions(body);
  }

  _buildVersionProject() {
    const project = this.buildProject();
    try { project.map = this._captureHistoryMap(); } catch (err) { /* versión sin mapa */ }
    return project;
  }

  _versionThumbnail() {
    try {
      const url = this.gallery?.scaledDataURL?.(this.gallery.current, 4, true);
      return typeof url === 'string' && url.startsWith('data:image/') ? url : null;
    } catch (err) {
      return null;
    }
  }

  _versionSummary(project) {
    const p = project || {};
    const d = p.data || {};
    const map = p.map || {};
    const chunks = Array.isArray(map.chunks) ? map.chunks : [];
    let tiles = 0;
    for (const c of chunks) tiles += Array.isArray(c?.[2]) ? Math.floor(c[2].length / 2) : 0;
    const pixel = p.pixel || {};
    const timelines = Array.isArray(pixel.timelines) ? pixel.timelines : [];
    let frames = 0;
    for (const t of timelines) frames += Array.isArray(t.frames) ? t.frames.length : 0;
    const shader = p.shaderGraph || {};
    const graph = p.graph || {};
    const physics = p.mapPhysics || (map.physics || null) || {};
    const code = typeof p.engineCode === 'string' ? p.engineCode : '';
    let layout = '—';
    try {
      const parsed = typeof p.uiLayout === 'string' && p.uiLayout.trim() ? JSON.parse(p.uiLayout) : null;
      layout = parsed ? String(parsed.type || 'ui') : '—';
    } catch (err) {
      layout = 'JSON';
    }
    return {
      items: Object.keys(d.items || {}).length,
      recipes: Object.keys(d.recipes || {}).length,
      buildings: Object.keys(d.buildings || {}).length,
      enemies: Object.keys(d.enemies || {}).length,
      chunks: chunks.length,
      tiles,
      buildingsMap: Array.isArray(map.buildings) ? map.buildings.length : 0,
      physicsColliders: Array.isArray(physics.colliders) ? physics.colliders.length : 0,
      physicsJoints: Array.isArray(physics.joints) ? physics.joints.length : 0,
      galleryLayers: Array.isArray(pixel.layers) ? pixel.layers.length : 0,
      galleryBones: Array.isArray(pixel.bones) ? pixel.bones.length : 0,
      galleryTimelines: timelines.length,
      galleryFrames: frames,
      shaderNodes: Array.isArray(shader.nodes) ? shader.nodes.length : 0,
      shaderEdges: Array.isArray(shader.edges) ? shader.edges.length : 0,
      graphNodes: Array.isArray(graph.nodes) ? graph.nodes.length : 0,
      atlasSheets: Array.isArray(p.atlasImports) ? p.atlasImports.length : 0,
      uiLayout: layout,
      uiHudTargets: Array.isArray(p.uiHudTargets) ? p.uiHudTargets.length : 0,
      engineCodeLines: code.trim() ? code.split('\n').length : 0,
    };
  }

  _summaryRows(s) {
    if (!s) return [];
    return [
      ['Mapa', `${s.tiles} tiles editados · ${s.buildingsMap} objetos · ${s.chunks} chunks · ${s.physicsColliders || 0} colliders · ${s.physicsJoints || 0} joints`],
      ['Datos', `${s.items} ítems · ${s.recipes} recetas · ${s.buildings} edificios · ${s.enemies} enemigos`],
      ['UI', `layout ${s.uiLayout} · ${s.uiHudTargets} paneles HUD`],
      ['Shader graph', `${s.shaderNodes} nodos · ${s.shaderEdges} cables`],
      ['Atlas externos', `${s.atlasSheets} hoja${s.atlasSheets === 1 ? '' : 's'}`],
      ['Galería pixel', `${s.galleryLayers} capas · ${s.galleryBones} huesos · ${s.galleryTimelines} timelines · ${s.galleryFrames} fotogramas`],
    ];
  }

  _summaryLine(s) {
    if (!s) return '';
    return `Mapa ${s.tiles} · Datos ${s.items}/${s.recipes} · Galería ${s.galleryFrames}f · Shader ${s.shaderNodes}n`;
  }

  _pushVersion(name, project = null, options = {}) {
    const built = project || this._buildVersionProject();
    const cleanName = String(name || '').trim().slice(0, 40) || `Versión ${this.projectVersions.length + 1}`;
    const entry = {
      id: `ver_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
      name: cleanName,
      createdAt: Date.now(),
      summary: this._versionSummary(built),
      thumbnail: options.thumbnail !== undefined ? options.thumbnail : this._versionThumbnail(),
      project: built,
    };
    let next = [entry, ...this.projectVersions];
    if (next.length > this.versionStore.limit) {
      // Al respaldar antes de restaurar, la versión restaurada no se descarta.
      const keep = options.keepId ? next.find((v) => v.id === options.keepId) : null;
      next = next.slice(0, this.versionStore.limit);
      if (keep && !next.some((v) => v.id === keep.id)) next[next.length - 1] = keep;
    }
    const saved = this.versionStore.save(next);
    if (!saved) {
      this.log(`No se pudo guardar la versión: ${this.versionStore.lastError || 'error'}`, 'err');
      if (!options.silent) this.onToast('No se pudo guardar la versión (revisa el espacio local).');
      return null;
    }
    this.projectVersions = next;
    return entry;
  }

  createVersion(name = '') {
    const entry = this._pushVersion(name);
    if (!entry) return null;
    this.versionPreviewId = entry.id;
    this.log(`Versión creada: ${entry.name}.`, 'ok');
    this.onToast(`Versión «${entry.name}» guardada con miniatura y resumen.`);
    this._refreshVersions();
    return entry;
  }

  previewVersion(id) {
    const ver = this.projectVersions.find((v) => v.id === id);
    if (!ver) return false;
    this.versionPreviewId = ver.id;
    this._refreshVersions();
    return true;
  }

  deleteVersion(id) {
    const idx = this.projectVersions.findIndex((v) => v.id === id);
    if (idx < 0) return false;
    const removed = this.projectVersions[idx];
    const next = this.projectVersions.filter((v) => v.id !== id);
    if (!this.versionStore.save(next)) {
      this.onToast('No se pudo borrar la versión.');
      this.log(`No se pudo borrar la versión: ${this.versionStore.lastError || 'error'}`, 'err');
      return false;
    }
    this.projectVersions = next;
    if (this.versionPreviewId === id) this.versionPreviewId = next[0]?.id || '';
    this.log(`Versión borrada: ${removed.name}.`, 'warn');
    this.onToast(`Versión «${removed.name}» borrada.`);
    this._refreshVersions();
    return true;
  }

  // Restaura una copia de la versión sin tocar el guardado actual: antes se
  // guarda el estado actual como versión «Antes de restaurar» y la partida /
  // proyecto en localStorage solo cambian cuando el usuario pulsa Guardar.
  restoreVersion(id) {
    const ver = this.projectVersions.find((v) => v.id === id);
    if (!ver || !ver.project) { this.onToast('Esa versión ya no está disponible.'); return false; }
    const current = this._buildVersionProject();
    const backup = this._sameJson(current, ver.project)
      ? null
      : this._pushVersion(`Antes de restaurar · ${ver.name}`.slice(0, 40), current, { silent: true, keepId: ver.id });
    try {
      this.applyProject(ver.project, { silent: true });
      if (ver.project.map) this._applyHistoryMap(ver.project.map);
    } catch (err) {
      this.log(`No se pudo restaurar la versión: ${err.message}`, 'err');
      this.onToast(`No se pudo restaurar la versión: ${err.message}`);
      this.diagnostics?.capture(err, { source: 'versiones', hint: 'La versión guardada puede estar incompleta.' });
      return false;
    }
    this.game._hudDirty = true;
    this.history?.record(`Restaurar versión «${ver.name}»`, 'versiones');
    this.log(`Versión restaurada: ${ver.name}.${backup ? ` Copia previa guardada como «${backup.name}».` : ''}`, 'ok');
    this.onToast(`Versión «${ver.name}» restaurada sin tocar el guardado actual.`);
    this.onLive();
    return true;
  }

  _renderVersions(body) {
    const h = this.history;
    const versions = this.projectVersions;
    let preview = versions.find((v) => v.id === this.versionPreviewId) || versions[0] || null;
    this.versionPreviewId = preview ? preview.id : '';
    const histEntries = h ? h.entries : [];
    let histHtml = '';
    if (histEntries.length) {
      const from = Math.max(0, histEntries.length - 24);
      const rows = [];
      for (let i = from; i < histEntries.length; i++) {
        const e = histEntries[i];
        const cls = i === h.index ? 'current' : i > h.index ? 'future' : 'past';
        rows.push(`<button type="button" class="hist-item ${cls}" data-hist="${i}" data-focusable title="${esc(e.label)}"><span class="hist-idx">${i + 1}</span><span class="hist-label">${esc(e.label)}</span><em>${esc(e.domain)} · ${esc(fmtTime(e.at))}</em></button>`);
      }
      histHtml = rows.join('');
    }
    const previewSummary = preview ? (preview.summary || this._versionSummary(preview.project)) : null;
    const previewHtml = preview ? `
      <div class="ver-preview">
        <div class="ver-thumb-big">${preview.thumbnail ? `<img src="${esc(preview.thumbnail)}" alt="Vista previa de ${esc(preview.name)}">` : '<span class="muted">Sin miniatura</span>'}</div>
        <div class="ver-info">
          <strong>${esc(preview.name)}</strong>
          <small>${esc(fmtTime(preview.createdAt))} · vista previa sin cambiar tu proyecto</small>
          <ul class="ver-summary">${this._summaryRows(previewSummary).map(([k, v]) => `<li><span>${esc(k)}</span><b>${esc(v)}</b></li>`).join('')}</ul>
          <div class="tool-row">
            <button type="button" class="btn accent small" id="verRestore" data-focusable>Restaurar esta versión</button>
            <button type="button" class="btn ghost small" id="verDelete" data-focusable>Borrar versión</button>
          </div>
        </div>
      </div>
    ` : '<p class="muted">Aún no hay versiones. Pulsa «Crear versión» para guardar una copia visual del proyecto actual.</p>';
    const cardsHtml = versions.map((v) => {
      const s = v.summary || this._versionSummary(v.project);
      return `<button type="button" class="ver-card${v.id === this.versionPreviewId ? ' active' : ''}" data-ver="${esc(v.id)}" data-focusable>
        <span class="ver-thumb">${v.thumbnail ? `<img src="${esc(v.thumbnail)}" alt="">` : '<span class="muted">—</span>'}</span>
        <span class="ver-card-copy"><b>${esc(v.name)}</b><small>${esc(fmtTime(v.createdAt))}</small><em>${esc(this._summaryLine(s))}</em></span>
      </button>`;
    }).join('');
    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>HISTORIAL GLOBAL</strong><small>${h ? `${h.index + 1} de ${h.entries.length} estados · mapa, datos, UI, shader, atlas y galería` : 'sin historial'}</small></div>
        <span class="badge">${h?.canUndo() ? 'deshacer listo' : 'inicio'}</span>
      </div>
      <p class="muted">Cada cambio de mapa, datos, UI, shader graph, atlas externos y galería queda registrado. Pulsa un paso para volver a él.</p>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="verUndo" data-focusable${h?.canUndo() ? '' : ' disabled'}>Deshacer</button>
        <button type="button" class="btn ghost small" id="verRedo" data-focusable${h?.canRedo() ? '' : ' disabled'}>Rehacer</button>
        <span class="muted" id="verHistStatus">${h?.canUndo() ? `Último: ${esc(h.entries[h.index].label)}` : 'Sin cambios todavía'}</span>
      </div>
      <div class="hist-list" id="verHistory">${histHtml || '<p class="muted">Sin pasos registrados.</p>'}</div>
      <div class="studio-panel-head ver-section-head">
        <div><strong>VERSIONES VISUALES</strong><small>${versions.length} copia${versions.length === 1 ? '' : 's'} · guardadas aparte de tu partida</small></div>
      </div>
      <p class="muted">Cada versión guarda miniatura, resumen y una copia del proyecto. Restaurar no sobrescribe el guardado actual: antes se crea una copia «Antes de restaurar» y tu partida guardada sigue intacta hasta que pulses Guardar.</p>
      <div class="tool-row">
        <input type="text" id="verName" placeholder="Nombre de la versión (opcional)" maxlength="40" autocomplete="off" spellcheck="false" style="flex:1">
        <button type="button" class="btn accent small" id="verCreate" data-focusable>Crear versión</button>
      </div>
      <div id="verPreview">${previewHtml}</div>
      ${cardsHtml ? `<div class="ver-list" id="verList">${cardsHtml}</div>` : ''}
    `;
    body.querySelector('#verUndo')?.addEventListener('click', () => this.undo());
    body.querySelector('#verRedo')?.addEventListener('click', () => this.redo());
    for (const b of body.querySelectorAll('[data-hist]')) {
      b.addEventListener('click', () => {
        const done = this.history?.jump(Number(b.dataset.hist));
        if (!done) return;
        const verb = done.undone ? 'Deshecho' : 'Rehecho';
        const steps = done.steps > 1 ? ` (${done.steps} pasos)` : '';
        this.log(`${verb}${steps}: ${done.label}.`, done.undone ? 'warn' : 'ok');
        this.onToast(`${verb}${steps}: ${done.label}.`);
        this.onLive();
      });
    }
    body.querySelector('#verCreate')?.addEventListener('click', () => {
      const input = body.querySelector('#verName');
      const name = input?.value || '';
      if (input) input.value = '';
      this.createVersion(name);
    });
    body.querySelector('#verRestore')?.addEventListener('click', () => {
      if (this.versionPreviewId) this.restoreVersion(this.versionPreviewId);
    });
    body.querySelector('#verDelete')?.addEventListener('click', () => {
      if (this.versionPreviewId) this.deleteVersion(this.versionPreviewId);
    });
    for (const b of body.querySelectorAll('[data-ver]')) {
      b.addEventListener('click', () => this.previewVersion(b.dataset.ver));
    }
  }

  frame(dt) {
    this.tickAuto(dt);
    this.engineCode?.tick(dt);
    this.shaderGraph?.frame(dt);
    if (this.openState && this.rightTab === 'gallery') this.gallery?.frame?.(dt);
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
    this._fitViewport();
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
    if (this.isBlankProject()) {
      const sprites = this.game.scene?.sprites?.length || 0;
      set('studioViewportInfo', `escena 2D · ${sprites} sprite${sprites === 1 ? '' : 's'} · ${Math.round(this.engine.fps || 60)} FPS · ${this.engine.renderer?.drawCalls || 0} draw calls`);
    } else {
      set('studioViewportInfo', `${Math.round(this.engine.fps || 60)} FPS · ${this.engine.renderer?.drawCalls || 0} draw calls · ${this.engine.stream?.stats.loaded || 0} chunks`);
    }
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
      add('Vida al máximo', () => {
        if (!g.ecs?.hasComponent?.('health')) { this.onToast('Este proyecto no tiene componente de salud.'); return; }
        const h = g.ecs.component('health'); h.hp[g.playerId] = h.maxHp[g.playerId]; g._hudDirty = true; this.onToast('Vida restaurada.');
      });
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
        if (ok) {
          const label = `IA externa: ${ok} orden${ok === 1 ? '' : 'es'}`;
          const recorded = this._recordHistory(label, 'ia');
          if (!recorded) this.onApplied?.(label, 'ia');
        }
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
        if (ok) {
          const label = `IA externa: ${ok} orden${ok === 1 ? '' : 'es'}`;
          const recorded = this._recordHistory(label, 'ia');
          if (!recorded) this.onApplied?.(label, 'ia');
        }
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
        this.onApplied?.('Código del motor ejecutado', 'código');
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
    const changed = Array.isArray(res.actions) && res.actions.length > 0;
    const label = `IA: ${String(text).trim().slice(0, 40)}`;
    const recorded = this._recordHistory(label, 'ia');
    // La IA local aplica al instante aunque el historial no cambie (p. ej. clima).
    if (changed && !recorded) this.onApplied?.(label, 'ia');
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
    const mode = normalizeProjectMode(this.game?.mode);
    const project = {
      name: this.projectName || 'Probon',
      mode,
      seed: this.engine.seed,
      data,
      uiLayout: this.editor?.uiLayoutText || '',
      uiHudTargets: [...(this.editor?.hudTargets || [])],
      sdfFonts: this.ui?.getFontsState?.() || null,
      customMod,
      graph: this.graph.getState(),
      pixel: this.gallery.toJSON(),
      shaderGraph: this.shaderGraph?.getState() || null,
      aiBridge: this.aiBridge?.getState?.() || null,
      engineCode: this.engineCode?.getCode?.() || '',
      atlasImports: this.editor?.getAtlasImports?.() || [],
      autotile: JSON.parse(JSON.stringify(this.game.world.autotileRules)),
      wang: JSON.parse(JSON.stringify(this.game.world.wangRules || defaultWangRules())),
      mapPhysics: this.editor?.getMapPhysicsState?.() || { version: 1, colliders: [], joints: [] },
    };
    if (mode === PROJECT_MODE_BLANK) {
      project.blankScene = this.game.getScene ? this.game.getScene() : defaultBlankScene();
      project.customMod = '';
    }
    return project;
  }

  saveAll() {
    let worldOk = this.game.save(true);
    const project = this.buildProject();
    // Si aún no hay proyecto en la biblioteca, el primer guardado lo crea.
    if (!this.projectId) {
      const entry = this.library.create(project, { name: project.name, active: true, mode: project.mode });
      if (!entry) {
        const err = this.library.lastError || 'No se pudo crear el proyecto.';
        this.log(`No se pudo guardar el proyecto: ${err}`, 'err');
        this.onToast('No se pudo guardar el proyecto.');
        this.diagnostics?.capture(new Error(err), { source: 'guardado', hint: 'Borra algún proyecto desde Inicio → Proyectos o revisa el espacio de localStorage.' });
        return false;
      }
      const versions = this.projectVersions.slice();
      this._bindProject(entry.id);
      if (versions.length) {
        this.versionStore.save(versions);
        this.projectVersions = this.versionStore.list();
      }
      // La partida ya guardada se copia a la clave del proyecto nuevo.
      worldOk = this.game.save(true);
    }
    const saved = this.library.save(this.projectId, project);
    if (saved) {
      this.projects = this.library.list();
      this.log(`Proyecto «${project.name}» guardado en este dispositivo (assets, atlas externos, grafo, galería, datos, UI, shader, mods y versiones).`, 'ok');
      this.onToast(worldOk ? `Proyecto «${project.name}» y partida guardados.` : `Proyecto «${project.name}» guardado; la partida no se pudo guardar.`);
      this.onLive();
    } else {
      const err = this.library.lastError || this.store.lastError || 'error';
      this.log(`No se pudo guardar el proyecto: ${err}`, 'err');
      this.onToast('No se pudo guardar el proyecto.');
      this.diagnostics?.capture(new Error(err), { source: 'guardado', hint: 'Revisa el espacio de localStorage o borra algún proyecto desde Inicio → Proyectos.' });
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

  applyProject(project, options = {}) {
    if (!project || typeof project !== 'object') return;
    try {
      const currentMode = normalizeProjectMode(this.game?.mode);
      const entryMode = this.library?.get?.(this.projectId)?.mode;
      const projectMode = normalizeProjectMode(project.mode ?? entryMode ?? currentMode);
      const blank = currentMode === PROJECT_MODE_BLANK;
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
        // El mod integrado vuelve a poner sus ítems, receta y misión sobre los
        // datos del proyecto (también en proyectos nuevos creados desde cero).
        this.mods?.reload?.(BUILTIN_MOD_ID);
      }
      if (project.sdfFonts) {
        const restored = this.ui?.restoreFontsState?.(project.sdfFonts);
        if (restored?.errors?.length) {
          for (const msg of restored.errors) this.log(`Fuente SDF: ${msg}`, 'err');
          this.diagnostics?.capture(new Error(restored.errors[0]), {
            source: 'proyecto', hint: 'El atlas SDF o sus métricas del .probon están incompletos; regenera la fuente desde Editor → UI.',
          });
        }
      }
      if (this.editor) {
        // Un layout vacío o ausente vuelve al panel 9-slice de fábrica.
        this.editor.uiLayoutText = project.uiLayout || UI_LAYOUT_DEFAULT;
        if (Array.isArray(project.uiHudTargets)) {
          this.editor.hudTargets = new Set(project.uiHudTargets.filter((id) => id === 'questPanel' || id === 'craftPanel'));
        }
        this.editor.refreshUiTab?.();
        this.editor.applyUiHud?.();
      }
      if (this.mods) {
        const customMod = typeof project.customMod === 'string' ? project.customMod : '';
        try {
          if (customMod) localStorage.setItem('probon.mod.custom', customMod);
          else localStorage.removeItem('probon.mod.custom');
        } catch (err) { /* ignorar */ }
        if (customMod) {
          if (this.mods.get('custom')) this.mods.reload('custom', customMod);
          else this.mods.addCustom(customMod, 'Mod personalizado');
        } else if (this.mods.get('custom')) {
          // El proyecto no trae mod personalizado: se quita el del anterior.
          this.mods.removeMod('custom');
        }
      }
      if (project.pixel) {
        this.gallery.fromJSON(project.pixel);
      } else if (this._defaultPixel) {
        try { this.gallery.fromJSON(JSON.parse(JSON.stringify(this._defaultPixel))); } catch (err) { /* galería de fábrica */ }
      }
      if (project.autotile) {
        this.game.world.autotileRules = normalizeAutotileRules(project.autotile);
        this.editor?.refreshAutotilePanel?.();
      }
      this.game.world.wangRules = project.wang ? normalizeWangRules(project.wang) : defaultWangRules();
      this.editor?.refreshWangPanel?.();
      if (blank && typeof this.game.applyScene === 'function') {
        const scene = project.blankScene || project.scene;
        this.game.applyScene(scene || defaultBlankScene());
      }
      if (project.mapPhysics && this.editor?.applyMapPhysicsState) {
        this.editor.applyMapPhysicsState(project.mapPhysics);
      }
      if (project.graph) {
        this.graph.setState(project.graph);
      } else {
        this.graph.setState(createDefaultGraph());
      }
      // Sin shader guardado el proyecto vuelve a la plantilla de fábrica.
      this.shaderGraph?.setState(project.shaderGraph || null);
      if (this.editor?.applyAtlasImports) {
        this.editor.applyAtlasImports(project.atlasImports || []).catch((err) => {
          this.log(`No se pudieron restaurar los atlas externos: ${err.message}`, 'err');
          this.diagnostics?.capture(err, { source: 'proyecto', hint: 'Reimporta el PNG + JSON desde Editor → Importar.' });
        });
      }
      if (project.aiBridge) this.aiBridge?.applyState?.(project.aiBridge);
      if (typeof project.engineCode === 'string') {
        this.engineCode?.setCode(project.engineCode);
      }
      this.game._hudDirty = true;
      if (!options.silent) {
        this.log(`Proyecto cargado: ${this.projectName}.`, 'ok');
        this.onToast(blank
          ? 'Proyecto 2D vacío cargado: escena, sprites importados, galería y atlas.'
          : 'Proyecto cargado: grafo, galería, datos, UI, fuentes SDF, shader 2D, código del motor y mods.');
        this.onApplied?.(`Proyecto cargado: ${this.projectName}`, 'proyecto');
        // Cargar o importar un proyecto completo reinicia la línea base del historial.
        this.history?.seed('Proyecto cargado');
      }
      this.showRight(this.rightTab);
      this.onLive();
    } catch (err) {
      this.log(`Error al cargar el proyecto: ${err.message}`, 'err');
      if (!options.silent) this.onToast(`Error al cargar: ${err.message}`);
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
