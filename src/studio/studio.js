// Void2D Studio: espacio de trabajo visual estilo Godot/Unity con grafo de
// nodos, viewport vivo, copiloto de IA, galería pixel, optimizador y errores.
import { EDITOR_TABS } from '../editor/tabs.js';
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
import { DialogueEditor } from './dialogue-editor.js';
import { emptyDialogueLibrary } from '../core/dialogues.js';
import { AIBridge } from './ai-bridge.js';
import { AIFlow, describeFlowChange, buildManualFlowPrompt } from './ai-flow.js';
import { syncExternalJobsState, executeExternalJobOrder } from './planner-jobs.js';
import { mountAiConnectCard } from './ai-connect.js';
import { EngineCode, ENGINE_CODE_TEMPLATE, ENGINE_CODE_FILE } from './engine-code.js';
import { ScriptDebugPanel } from '../scripting/script-debug-ui.js';
import {
  analyzeWebGameExport, buildWebGameExport, loadWebGameRuntimeSources, downloadWebGamePackage,
} from '../export/game-export.js';
import {
  ANDROID_ORIENTATIONS, defaultAndroidConfig, normalizeAndroidConfig,
  buildGameAndroidProject, downloadAndroidProject,
} from '../export/android-export.js';
import {
  IOS_ORIENTATIONS, IOS_SAFE_AREAS, IOS_SIGNING_STYLES,
  defaultIosConfig, normalizeIosConfig, buildGameIosProject, downloadIosProject,
} from '../export/ios-export.js';
import {
  defaultDesktopConfig, normalizeDesktopConfig, buildGameDesktopProject, downloadDesktopProject,
} from '../export/desktop-export.js';
import { History } from './history.js';
import { GameTestSession, TEST_MODE_SCENE, TEST_MODE_GAME } from './test-session.js';
import { gridAtlas } from '../editor/importers.js';
import { SDFFont } from '../ui/sdf-font.js';
import {
  ResourceLibrary, defaultResourceLibrary, RESOURCE_TYPES, RESOURCE_TYPE_LABELS,
  collectResourceUsages, replaceSceneResourceReferences, replaceFontInUiLayout,
  renameObjectResourceRefs, cleanFolderName, cleanResourceName,
} from './resource-library.js';
import { VersionStore } from './versions.js';
import { generateChunkTiles } from '../core/worldgen.js';
import { icon } from '../ui/icons.js';
import { UI_LAYOUT_DEFAULT } from '../editor/editor.js';
import { createData } from '../game/data.js';
import { BUILTIN_MOD_ID } from '../mods/mods.js';
import { defaultBlankScene } from '../game/blank.js';
import { buildSceneTree, objectSubtreeIds, normalizeSceneLibrary, findPrefabByRef, prefabRootPart, findPrefabCycle, SCENE_LAYER_SPEED_MIN, SCENE_LAYER_SPEED_MAX } from '../core/scene-tree.js';
import { CHARACTER_MODES, CHARACTER_MODE_LABELS } from '../core/character.js';
import {
  PROJECT_ACTIONS, PROJECT_ACTION_LABELS, GAMEPAD_BUTTON_IDS,
  actionKeyLabel, gamepadButtonLabel, defaultProjectActions, defaultProjectActions2,
} from '../core/actions.js';
import {
  normalizeProjectMode, PROJECT_MODE_BLANK, PROJECT_MODE_COLONY,
} from './project-mode.js';
import {
  RULE_OPERATORS, RULE_OPERATOR_LABELS, isRuleNodeKind, ruleNodeMeta,
  normalizeRuleConfig, ruleNodeSummary, ruleNodeFields,
} from '../core/visual-rules.js';
import {
  EXTENSION_FORMAT, EXTENSION_MANIFEST_VERSION, EXTENSION_API_VERSION,
  EXTENSION_FILE_FORMAT, COUNTER_EXTENSION_MANIFEST, defaultProjectExtensions, normalizeProjectExtensions,
  applyExtensionRuntime, loadInstalledExtensions, installLocalExtension,
  uninstallLocalExtension, parseExtensionManifest, checkExtensionCompatibility,
  enableProjectExtension, disableProjectExtension, setProjectExtensionData,
  activeExtensionManifests, extensionDiagnostics, extensionDataDefaults,
  buildExtensionFile, extensionFileText, extensionFileName, parseExtensionFile,
  updateProjectExtensionManifest,
} from '../core/extensions.js';
import { APP_VERSION } from '../ui/app-install.js';

const RIGHT_TABS = [
  ['ia', 'IA'],
  ['flow', 'Flujo IA'],
  ['inspector', 'Inspector'],
  ['extensions', 'Extensiones'],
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

function exportSizeLabel(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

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
    this.onGuide = typeof options.onGuide === 'function' ? options.onGuide : null;
    this.onWebGameExported = typeof options.onWebGameExported === 'function' ? options.onWebGameExported : null;
    this.learnGame = '';
    this.library = options.library || new ProjectLibrary();
    this.projects = this.library.list();
    this.projectId = this.library.activeId() || '';
    this.store = new ProjectStore({ key: this.library.projectKey(this.projectId), storage: this.library.storage });
    this.openState = false;
    this.rightTab = this.game?.mode === PROJECT_MODE_BLANK ? 'escena' : 'ia';
    this.blankFrameChoice = '';
    this.blankSelectedObject = '';
    this.blankEditingPrefab = '';
    this.blankSelectedPrefabPart = '';
    this.blankPrefabNameDraft = '';
    this.testSession = null;
    this.testUi = null;
    this.testMode = this.game?.mode === PROJECT_MODE_BLANK ? TEST_MODE_SCENE : TEST_MODE_GAME;
    this.resourceLibrary = new ResourceLibrary();
    this.extensionState = defaultProjectExtensions();
    this.extensionImportError = '';
    this.extensionPendingImport = null;
    this.resourceFolderId = 'all';
    this.resourceSearch = '';
    this.resourceTypeFilter = 'all';
    this.resourceSelectedId = '';
    this.resourceDeleteId = '';
    this.resourceReplacementId = '';
    this.mobileGraph = false;
    this.viewportEl = null;
    this._vpKey = 'full';
    const activeEntry = this.projectId ? this.projects.find((p) => p.id === this.projectId) : null;
    this.projectName = activeEntry?.name || 'Void2D';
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
      onChange: (label, key) => this._onGraphEdited(label, key),
      getRuleContext: () => this._ruleValidationContext(),
    });
    this.game?.setRuleGraph?.(this.graph.getState());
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
    this.dialogueEditor = new DialogueEditor({
      engine: this.engine,
      getLibrary: () => (this.isBlankProject() && typeof this.game?.getDialogues === 'function' ? this.game.getDialogues() : emptyDialogueLibrary()),
      getFrames: () => this._dialogueFrameNames(),
      getAtlas: () => this.engine?.atlas || null,
      getVariables: () => this._dialogueGraphVariables(),
      getScenes: () => this._dialogueSceneList(),
      onToast: (m) => this.onToast(m),
      onSave: () => this.saveAll(),
      onBack: () => this.closeDialogues(),
      onHome: () => this.onHome?.(),
      onChange: (label, key) => {
        if (typeof this.game?.setDialogues === 'function' && this.dialogueEditor) {
          try { this.game.setDialogues(this.dialogueEditor.getState()); }
          catch (err) { this.log?.(`No se pudieron aplicar los diálogos: ${err.message}`, 'err'); }
        }
        this._recordHistory(label, 'dialogos', key);
        this.onLive?.();
      },
    });
    this.ai = new ProbonAI({
      game: this.game, engine: this.engine, mods: this.mods, ui: this.ui,
      graph: this.graph, gallery: this.gallery, studio: this,
    });
    this.aiBridge = new AIBridge({ studio: this });
    this.aiFlow = new AIFlow({
      studio: this,
      request: (providerId, messages) => this._aiFlowRequest(providerId, messages),
      onChange: () => this._refreshAiFlow(),
      notify: (m) => this.onToast?.(m),
    });
    this._flowAiStatus = null;
    this._flowManualPending = null;
    this._flowManualPrompt = '';
    this._flowManualCopyStatus = '';
    this.externalJobs = new Map();
    this._aiConnectCard = null;
    this.engineCode = new EngineCode({ studio: this, storage: this.library?.storage || undefined });
    this.engineCode.onChange = () => this._syncEngineCodeUi();
    this.engineCode.onRun = (res) => {
      this._refreshEngineCodeLog();
      this._syncEngineCodeUi();
      if (res && res.ok) this._engineDebugPendingLine = 0;
    };
    this.engineCode.onErrorLine = (info) => this._highlightEngineCodeLine(info);
    this._engineDebugPanel = null;
    this._engineDebugPendingLine = 0;
    if (this.diagnostics) {
      this.diagnostics.onChange = () => this.onDiagnosticsChange();
    }
    if (this.optimizer) {
      this.optimizer.onLog = (m) => this.log(m, 'warn');
      this.optimizer.onChange = () => { if (this.openState && this.rightTab === 'optimizer') this._renderOptimizer(); };
    }
    this.versionStore = new VersionStore({ key: this.library.versionsKey(this.projectId), storage: this.library.storage });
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
        if (this.openState && this.rightTab === 'escena' && !this.game.testing) this.showRight('escena');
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
    this.versionStore = new VersionStore({ key: this.library.versionsKey(this.projectId), storage: this.library.storage });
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
      actions: defaultProjectActions(),
      actions2: defaultProjectActions2(),
      coop: false,
      resources: defaultResourceLibrary(),
      rig: null,
      blankScene: projectMode === PROJECT_MODE_BLANK ? defaultBlankScene() : null,
      dialogues: projectMode === PROJECT_MODE_BLANK ? emptyDialogueLibrary() : null,
      learnGame: '',
      extensions: defaultProjectExtensions(),
    };
  }

  // Datos de apoyo del editor de diálogos: frames del atlas para los retratos,
  // variables del grafo de reglas y escenas disponibles para las acciones.
  _dialogueFrameNames() {
    const atlas = this.engine?.atlas;
    const available = atlas?.frames ? Object.keys(atlas.frames) : [];
    const imported = this.editor?.getImportedFrameNames ? this.editor.getImportedFrameNames() : [];
    const validImported = (Array.isArray(imported) ? imported : []).filter((name) => available.includes(name));
    return validImported.length ? validImported : available.slice().sort();
  }

  _dialogueGraphVariables() {
    try {
      const state = this.graph?.getState?.();
      const vars = state && state.variables && typeof state.variables === 'object' ? state.variables : {};
      return { ...vars };
    } catch (err) {
      return {};
    }
  }

  _dialogueSceneList() {
    try {
      if (typeof this.game?.getScenes === 'function') {
        return this.game.getScenes().map((scene) => ({ id: scene.id, name: scene.name }));
      }
    } catch (err) { /* sin escenas */ }
    return [];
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

  _syncGuideButton() {
    const btn = this._q('#studioGuide');
    if (!btn) return;
    btn.classList.toggle('hidden', !(this.learnGame && this.isBlankProject()));
  }

  // Aplica las extensiones activas del proyecto al motor (componentes ECS y
  // nodos visuales) y comparte los datos de extensión con el juego.
  _applyExtensionRuntime() {
    const result = applyExtensionRuntime({ extState: this.extensionState, engine: this.engine, game: this.game });
    this.extensionState = result.state || normalizeProjectExtensions(this.extensionState);
    if (this.graph && typeof this.graph.refreshRuleKinds === 'function') {
      try { this.graph.refreshRuleKinds(); } catch (err) { /* grafo aún no montado */ }
    }
    if (this.openState && this.rightTab === 'inspector') {
      const body = this._q ? this._q('#studioRightBody') : null;
      if (body && typeof this._renderInspector === 'function') this._renderInspector(body);
    }
    return result;
  }

  _rightTabs() {
    const resources = [['resources', 'Recursos']];
    return this.isBlankProject()
      ? [['escena', 'Escena'], ...resources, ...RIGHT_TABS]
      : [...resources, ...RIGHT_TABS];
  }

  _createDom() {
    const root = document.createElement('div');
    root.id = 'studio';
    root.className = 'studio hidden';
    root.innerHTML = `
      <header class="studio-topbar">
        <div class="studio-brand">
          <span class="brand-mark" aria-hidden="true"></span>
          <div class="studio-brand-copy"><strong>Void2D</strong><small>Studio</small></div>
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
          <button type="button" class="btn ghost compact" id="studioExport" data-focusable title="Exportar proyecto (.probon)" aria-label="Exportar proyecto (.probon)"><span class="ico" aria-hidden="true">${icon('upload')}</span><span class="lbl">Proyecto</span></button>
          <button type="button" class="btn ghost compact" id="studioExportGame" data-focusable title="Exportar juego web independiente" aria-label="Exportar juego web independiente"><span class="ico" aria-hidden="true">${icon('globe')}</span><span class="lbl">Juego web</span></button>
          <button type="button" class="btn ghost compact hidden" id="studioGuide" data-focusable title="Guía interactiva para aprender editando" aria-label="Abrir la guía interactiva"><span class="ico" aria-hidden="true">${icon('book')}</span><span class="lbl">Guía</span></button>
          <button type="button" class="btn ghost compact" id="studioLoad" data-focusable title="Cargar proyecto"><span class="ico" aria-hidden="true">${icon('folder')}</span><span class="lbl">Cargar</span></button>
          <button type="button" class="btn ghost compact" id="studioImport" data-focusable title="Importar .probon"><span class="ico" aria-hidden="true">${icon('download')}</span><span class="lbl">Importar</span></button>
          <button type="button" class="btn ghost compact" id="studioShader" data-focusable title="Shader Graph 2D"><span class="ico" aria-hidden="true">${icon('layers')}</span><span class="lbl">Shader 2D</span></button>
          ${this.isBlankProject() ? `<button type="button" class="btn ghost compact" id="studioDialogues" data-focusable title="Editor de diálogos"><span class="ico" aria-hidden="true">${icon('chat')}</span><span class="lbl">Diálogos</span></button>` : ''}
          <button type="button" class="btn ghost compact" id="studioOptimize" data-focusable title="Optimizar 60 FPS"><span class="ico" aria-hidden="true">${icon('bolt')}</span><span class="lbl">Optimizar 60</span></button>
          <button type="button" class="btn accent" id="studioPlay" data-focusable title="Jugar"><span class="ico" aria-hidden="true">${icon('play')}</span><span class="lbl">Jugar</span></button>
          <input type="file" id="studioProjectFile" accept=".probon,.json,application/json" hidden>
        </div>
      </header>
      <nav id="studioTools" class="studio-tools" aria-label="Herramientas del editor">
        ${EDITOR_TABS.map(([id, name, glyph]) => `<button type="button" data-tool="${id}" data-focusable title="Editor: ${name}" aria-label="Editor: ${name}">${icon(glyph)}<span>${name}</span></button>`).join('')}
      </nav>
      <div class="studio-body">
        <aside class="studio-dock studio-left" aria-label="Escena y nodos">
          <div class="studio-dock-head">
            <div><strong>ESCENA</strong><span class="muted" id="studioGraphInfo">nodos en vivo</span></div>
            ${icon('sitemap')}
          </div>
          <div id="studioGraphHost" class="studio-graph-host"></div>
        </aside>
        <main class="studio-viewport" id="studioViewport">
          <div class="studio-viewport-tag"><span class="studio-live-dot"></span> En vivo</div>
          <div class="studio-viewport-corner" id="studioViewportInfo"></div>
        </main>
        <aside class="studio-dock studio-right" aria-label="Herramientas de Studio">
          <nav class="studio-right-tabs" id="studioRightTabs" aria-label="Paneles del Studio">
            <button type="button" data-mobile-graph data-focusable title="Alternar grafo de nodos" aria-label="Nodos">Nodos</button>
            ${this._rightTabs().map(([id, name]) => `<button type="button" data-right="${id}" data-focusable>${name}</button>`).join('')}
          </nav>
          <div id="studioRightBody" class="studio-right-body"></div>
        </aside>
      </div>
      <footer class="studio-bottom">
          <div class="studio-test-bar" id="studioTestBar" role="group" aria-label="Pruebas del juego">
            <select id="studioTestMode" data-focusable aria-label="Qué probar">
              ${this.isBlankProject()
                ? `<option value="${TEST_MODE_SCENE}"${this.testMode === TEST_MODE_SCENE ? ' selected' : ''}>Escena actual</option><option value="${TEST_MODE_GAME}"${this.testMode === TEST_MODE_GAME ? ' selected' : ''}>Juego completo</option>`
                : `<option value="${TEST_MODE_GAME}" selected>Juego completo</option>`}
            </select>
            <button type="button" class="btn accent small" id="studioTestPlay" data-focusable>${icon('play')}<span>Probar</span></button>
            <button type="button" class="btn ghost small" id="studioTestPause" data-focusable disabled aria-pressed="false">${icon('pause')}<span>Pausar</span></button>
            <button type="button" class="btn ghost small" id="studioTestStep" data-focusable title="Avanzar un paso" disabled>${icon('step')}<span>Paso</span></button>
            <button type="button" class="btn ghost small" id="studioTestStop" data-focusable disabled>${icon('square')}<span>Detener</span></button>
            <span class="studio-test-status" id="studioTestStatus" role="status" aria-live="polite">Editando</span>
          </div>
        <div class="studio-bottom-head">${icon('terminal')}<strong>Consola</strong></div>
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
    this.dialogueEditor.mount(root);
    this.graphHost = root.querySelector('#studioGraphHost');
    this.graph.mount(this.graphHost, { onSelect: (n) => this._onGraphSelect(n), onToast: (m) => this.onToast(m) });
    root.querySelector('#studioSave')?.addEventListener('click', () => this.saveAll());
    root.querySelector('#studioHome')?.addEventListener('click', () => this.onHome?.());
    root.querySelector('#studioUndo')?.addEventListener('click', () => this.undo());
    root.querySelector('#studioRedo')?.addEventListener('click', () => this.redo());
    root.querySelector('#studioExport')?.addEventListener('click', () => this.exportProject());
    root.querySelector('#studioExportGame')?.addEventListener('click', () => this.openWebGameExport());
    root.querySelector('#studioGuide')?.addEventListener('click', () => { this.onGuide?.(); });
    root.querySelector('#studioLoad')?.addEventListener('click', () => this.loadProject());
    root.querySelector('#studioImport')?.addEventListener('click', () => root.querySelector('#studioProjectFile')?.click());
    root.querySelector('#studioOptimize')?.addEventListener('click', () => { this.optimizeNow(); });
    root.querySelector('#studioShader')?.addEventListener('click', () => this.openShader());
    root.querySelector('#studioDialogues')?.addEventListener('click', () => this.openDialogues());
    root.querySelector('#studioPlay')?.addEventListener('click', () => {
      if (this.isBlankProject() && typeof this.onPlay === 'function') this.onPlay();
      else this.close();
    });
    const testModeSel = root.querySelector('#studioTestMode');
    if (testModeSel) {
      testModeSel.value = this.testMode;
      testModeSel.addEventListener('change', () => {
        this.testMode = testModeSel.value === TEST_MODE_SCENE && this.isBlankProject() ? TEST_MODE_SCENE : TEST_MODE_GAME;
        this._refreshTestBar();
      });
    }
    root.querySelector('#studioTestPlay')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.startTest();
    });
    root.querySelector('#studioTestPause')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.togglePauseTest();
    });
    root.querySelector('#studioTestStep')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.stepTest();
    });
    root.querySelector('#studioTestStop')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.stopTest();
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
        this.diagnostics?.capture(err, { source: 'proyecto', hint: 'Revisa que el archivo sea un .probon exportado por Void2D Studio.' });
      }
      file.value = '';
    });
    for (const b of root.querySelectorAll('#studioTools [data-tool]')) {
      b.addEventListener('click', () => this.openClassic(b.dataset.tool));
    }
    for (const b of root.querySelectorAll('.studio-top-actions button, .studio-test-bar button')) {
      if (!b.title) b.title = b.textContent.trim();
      if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', b.title);
    }
    root.querySelector('#studioProjectName')?.addEventListener('input', (e) => { this.projectName = e.target.value || 'Void2D'; });
    for (const b of root.querySelectorAll('[data-right]')) b.addEventListener('click', () => this.showRight(b.dataset.right));
    for (const b of root.querySelectorAll('[data-mobile-graph]')) b.addEventListener('click', () => this.showMobileGraph());
    this._refreshRightTabs();
    this._refreshTestBar();
  }

  open(options = {}) {
    if (this.openState) {
      if (this.shaderGraph?.isOpen()) this.closeShader();
      if (this.dialogueEditor?.isOpen()) this.closeDialogues();
      if (options.tab) this.showRight(options.tab);
      return;
    }
    this.openState = true;
    if (this.engine) this.engine.skipRender = false;
    this.shaderGraph?.close();
    this.dialogueEditor?.close();
    this.root?.classList.remove('shader-mode');
    this.root?.classList.remove('dialogue-mode');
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
    const visible = this.openState && !this.root.classList.contains('hidden')
      && !this.root.classList.contains('shader-mode') && !this.root.classList.contains('dialogue-mode');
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
      // Los mandos táctiles pertenecen al área de juego, no al panel de edición.
      const app = document.getElementById('app');
      app?.style.setProperty('--view-left', `${x}px`);
      app?.style.setProperty('--view-end', `${x + w}px`);
      app?.style.setProperty('--view-bottom', `${y + h}px`);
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
    if (this.testSession?.active) this.stopTest();
    this.openState = false;
    this.shaderGraph?.close();
    this.dialogueEditor?.close();
    this.root?.classList.remove('shader-mode');
    this.root?.classList.remove('dialogue-mode');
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
    if (this.dialogueEditor?.isOpen()) this.closeDialogues();
    this.root?.classList.add('shader-mode');
    this.shaderGraph.open();
    this._fitViewport();
    this.onToast('Shader Graph 2D abierto: nodos canvas_item y vista previa sobre sprite.');
    this.audio?.ui('open');
  }

  openDialogues() {
    if (!this.isBlankProject()) {
      this.onToast('El editor de diálogos está disponible en proyectos 2D vacíos.');
      return;
    }
    if (!this.openState) this.open();
    if (!this.openState) return;
    if (this.shaderGraph?.isOpen()) this.closeShader();
    this.root?.classList.add('dialogue-mode');
    this.dialogueEditor.open();
    this._fitViewport();
    this.onToast('Editor de diálogos abierto: ramas, retratos, condiciones y vista previa.');
    this.audio?.ui('open');
  }

  closeDialogues() {
    if (!this.dialogueEditor?.isOpen()) return;
    this.dialogueEditor.close();
    this.root?.classList.remove('dialogue-mode');
    this._fitViewport();
    this.onLive();
    this.audio?.ui('close');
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
      b.setAttribute('aria-pressed', String(!!this.mobileGraph));
      b.classList.toggle('active', !!this.mobileGraph);
    }
    this._q('.studio-body')?.classList.toggle('show-graph', !!this.mobileGraph);
  }

  showMobileGraph() {
    if (!this.openState) return;
    // El grafo comparte el panel lateral en pantallas pequeñas.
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
    else if (tab === 'resources') this._renderResources(body);
    else if (tab === 'extensions') this._renderExtensions(body);
    else if (tab === 'ia') this._renderAi(body);
    else if (tab === 'flow') this._renderAiFlow(body);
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

  _blankTreeEdited(message = '', historyLabel = '') {
    if (historyLabel) this._recordHistory(historyLabel, 'escena');
    if (message) this.onToast(message);
    this.audio?.ui('click');
    this.onLive();
    this.refreshBlankScene();
  }

  // ---------- Pruebas aisladas: Probar, Pausar, Avanzar un paso y Detener ----------
  canTestMode(mode = this.testMode) {
    if (!this.game) return false;
    if (typeof this.game.canTest === 'function') return !!this.game.canTest(mode);
    return true;
  }

  _snapshotTestUi() {
    const history = this.history;
    return {
      selectedObject: this.blankSelectedObject,
      editingPrefab: this.blankEditingPrefab,
      selectedPrefabPart: this.blankSelectedPrefabPart,
      frameChoice: this.blankFrameChoice,
      prefabNameDraft: this.blankPrefabNameDraft,
      historyIndex: history ? history.index : -1,
      historyEntries: history && Array.isArray(history.entries) ? history.entries.map((e) => ({ ...e })) : null,
      historyReplaying: history ? !!history.replaying : false,
      graphSelected: this.graph?.selected ?? null,
    };
  }

  _restoreTestUi(snapshot) {
    if (!snapshot) return;
    if (snapshot.selectedObject !== undefined) this.blankSelectedObject = snapshot.selectedObject;
    if (snapshot.editingPrefab !== undefined) this.blankEditingPrefab = snapshot.editingPrefab;
    if (snapshot.selectedPrefabPart !== undefined) this.blankSelectedPrefabPart = snapshot.selectedPrefabPart;
    if (snapshot.frameChoice !== undefined) this.blankFrameChoice = snapshot.frameChoice;
    if (snapshot.prefabNameDraft !== undefined) this.blankPrefabNameDraft = snapshot.prefabNameDraft;
    if (snapshot.graphSelected && this.graph?.select && this.graph.nodes?.has?.(snapshot.graphSelected)) {
      this.graph.select(snapshot.graphSelected);
    }
    const history = this.history;
    if (history && snapshot.historyEntries) {
      history.entries = snapshot.historyEntries.map((e) => ({ ...e }));
      history.index = snapshot.historyIndex;
      history.replaying = snapshot.historyReplaying;
      this._onHistoryChange?.();
    }
  }

  startTest(mode = this.testMode) {
    if (!this.game || !this.engine) return false;
    if (!this.testSession) {
      this.testSession = new GameTestSession({ engine: this.engine, game: this.game });
    }
    const session = this.testSession;
    if (session.active) return false;
    const testMode = this.isBlankProject() && mode === TEST_MODE_SCENE ? TEST_MODE_SCENE : TEST_MODE_GAME;
    if (!this.canTestMode(testMode)) {
      this.onToast?.(testMode === TEST_MODE_SCENE
        ? 'No hay objetos visibles en la escena actual para probar.'
        : 'No hay objetos visibles en la escena inicial para probar.');
      return false;
    }
    const ui = this._snapshotTestUi();
    if (!session.start(testMode)) {
      this.onToast?.(session.error || 'No se pudo iniciar la prueba del juego.');
      return false;
    }
    const ruleValidation = this.graph?.validateRules ? this.graph.validateRules() : null;
    if (ruleValidation && !ruleValidation.valid && ruleValidation.issues.length) {
      const count = ruleValidation.issues.length;
      const message = `Reglas: ${count} conexión${count === 1 ? '' : 'es'} inválida${count === 1 ? '' : 's'} antes de probar.`;
      this.log(message, 'warn');
      this.onToast?.(message);
    }
    this.testUi = ui;
    this.testMode = testMode;
    document.getElementById('app')?.classList.add('studio-testing');
    this._refreshTestBar();
    this.onLive?.();
    return true;
  }

  togglePauseTest() {
    const session = this.testSession;
    if (!session?.active) return false;
    if (session.paused) session.resume();
    else session.pause();
    this._refreshTestBar();
    this.onLive?.();
    return true;
  }

  stepTest(dt) {
    const session = this.testSession;
    if (!session?.active) return false;
    if (!session.step(dt)) return false;
    this._refreshTestBar();
    this.onLive?.();
    return true;
  }

  stopTest() {
    const session = this.testSession;
    if (!session?.active) {
      this._refreshTestBar();
      return false;
    }
    const ui = this.testUi;
    session.stop();
    this.testUi = null;
    const engine = this.engine;
    if (engine) {
      if (typeof engine.setPaused === 'function') engine.setPaused(false);
      else engine.paused = false;
      if (engine.input) {
        engine.input.blockGameInput = true;
        if (typeof engine.input.clearClicks === 'function') engine.input.clearClicks();
      }
    }
    if (this.game) this.game.studioMode = !!this.openState;
    document.getElementById('app')?.classList.remove('studio-testing');
    this._restoreTestUi(ui);
    if (this.isBlankProject() && this.openState && this.rightTab === 'escena' && typeof this.refreshBlankScene === 'function') {
      this.refreshBlankScene();
    }
    this._refreshTestBar();
    this.onLive?.();
    return true;
  }

  _refreshTestBar() {
    const bar = this._q('#studioTestBar');
    if (!bar) return;
    const session = this.testSession;
    const active = !!session?.active;
    const paused = active && session.paused;
    const play = this._q('#studioTestPlay');
    const pause = this._q('#studioTestPause');
    const step = this._q('#studioTestStep');
    const stop = this._q('#studioTestStop');
    const mode = this._q('#studioTestMode');
    const status = this._q('#studioTestStatus');
    if (play) play.disabled = active || !this.canTestMode(this.testMode);
    if (mode) {
      mode.disabled = active;
      mode.value = this.testMode;
    }
    if (pause) {
      pause.disabled = !active;
      const label = pause.querySelector('span');
      const action = paused ? 'Reanudar' : 'Pausar';
      if (label && label.textContent !== action) {
        pause.innerHTML = `${icon(paused ? 'play' : 'pause')}<span>${action}</span>`;
        pause.title = action;
        pause.setAttribute('aria-label', action);
      }
      pause.setAttribute('aria-pressed', paused ? 'true' : 'false');
    }
    if (step) step.disabled = !active;
    if (stop) stop.disabled = !active;
    bar.classList.toggle('testing', active);
    bar.classList.toggle('paused', paused);
    if (status) {
      if (!active) status.textContent = 'Editando';
      else {
        const steps = Number(session.steps) || 0;
        const seconds = (Number(session.elapsed) || 0).toFixed(1);
        status.textContent = `${paused ? 'En pausa' : 'Probando'} · ${session.modeLabel} · ${steps} paso${steps === 1 ? '' : 's'} · ${seconds} s`;
      }
    }
  }

  _renderBlankScene(body) {
    if (!this.isBlankProject() || !body) return;
    const game = this.game;
    const state = game.getScene ? game.getScene() : defaultBlankScene();
    const normalized = normalizeSceneLibrary(state);
    const atlas = this.engine?.atlas;
    const imported = this.editor?.getImportedFrameNames ? this.editor.getImportedFrameNames() : [];
    const frames = imported.filter((name) => atlas?.frames && atlas.frames[name]);
    if (!frames.includes(this.blankFrameChoice)) this.blankFrameChoice = frames[0] || '';
    const dialogueLib = typeof game.getDialogues === 'function' ? game.getDialogues() : { dialogues: [] };
    const dialogues = Array.isArray(dialogueLib.dialogues) ? dialogueLib.dialogues : [];
    const dialogueLabel = (ref) => {
      if (!ref) return '';
      const found = dialogues.find((d) => d.id === ref)
        || dialogues.find((d) => String(d.name || '').toLowerCase() === String(ref).toLowerCase());
      return found ? found.name : String(ref);
    };
    const frameOptionsFor = (current = '') => {
      const names = [...frames];
      if (current && !names.includes(current)) names.unshift(current);
      return names.map((name) => `<option value="${esc(name)}"${name === current ? ' selected' : ''}>${esc(name)}</option>`).join('');
    };
    const scenes = Array.isArray(normalized.scenes) ? normalized.scenes : [];
    const prefabs = Array.isArray(normalized.prefabs) ? normalized.prefabs : [];
    const prefabCycle = findPrefabCycle(prefabs);
    const prefabInstances = new Map();
    for (const scene of scenes) {
      for (const obj of scene.objects || []) {
        if (!obj.prefabId || !obj.prefabInstanceId) continue;
        if (!prefabInstances.has(obj.prefabId)) prefabInstances.set(obj.prefabId, new Set());
        prefabInstances.get(obj.prefabId).add(obj.prefabInstanceId);
      }
    }
    if (this.blankEditingPrefab && !prefabs.some((p) => p.id === this.blankEditingPrefab)) this.blankEditingPrefab = '';
    const editingPrefab = this.blankEditingPrefab ? prefabs.find((p) => p.id === this.blankEditingPrefab) : null;
    if (editingPrefab && !editingPrefab.objects.some((o) => o.id === this.blankSelectedPrefabPart)) {
      this.blankSelectedPrefabPart = prefabRootPart(editingPrefab)?.id || editingPrefab.objects[0]?.id || '';
    }
    if (!editingPrefab) this.blankSelectedPrefabPart = '';
    const activeId = normalized.activeSceneId;
    const initialId = normalized.initialSceneId;
    const active = scenes.find((s) => s.id === activeId) || scenes[0] || null;
    const activeObjects = Array.isArray(active?.objects) ? active.objects : [];
    const backgroundLayers = Array.isArray(active?.backgroundLayers) ? active.backgroundLayers : [];
    const tree = active ? buildSceneTree(active) : [];
    if (!activeObjects.some((o) => o.id === this.blankSelectedObject)) {
      this.blankSelectedObject = active?.controlledId || activeObjects[0]?.id || '';
    }
    const selected = activeObjects.find((o) => o.id === this.blankSelectedObject) || null;
    const controlled = active?.controlledId || '';
    const cam = active?.camera || normalized.camera || { x: 0, y: 0, zoom: 1.5 };
    const canTest = typeof game.canStartTest === 'function' ? game.canStartTest() : activeObjects.length > 0;
    const initialScene = scenes.find((s) => s.id === initialId) || null;

    const siblingInfo = new Map();
    const byParent = new Map();
    for (const obj of activeObjects) {
      const key = obj.parentId || '';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(obj);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.order - b.order);
      list.forEach((obj, index) => siblingInfo.set(obj.id, { index, count: list.length }));
    }

    const sceneRows = scenes.map((scene, index) => {
      const isActive = scene.id === activeId;
      const isInitial = scene.id === initialId;
      const count = scene.objects.length;
      return `
        <div class="blank-scene-row${isActive ? ' active' : ''}${isInitial ? ' initial' : ''}" data-blank-scene-row="${esc(scene.id)}">
          <div class="blank-scene-row-head">
            <button type="button" class="blank-tree-select" data-blank-scene-select="${esc(scene.id)}" data-focusable aria-pressed="${isActive ? 'true' : 'false'}" aria-label="Abrir escena ${esc(scene.name)}">
              <strong>${esc(scene.name)}</strong>
              <small>${count} objeto${count === 1 ? '' : 's'}${isActive ? ' · activa' : ''}</small>
            </button>
            ${isInitial ? '<span class="badge good">Inicial</span>' : ''}
          </div>
          <div class="blank-scene-fields">
            <label>Nombre<input type="text" maxlength="40" value="${esc(scene.name)}" data-blank-scene-rename="${esc(scene.id)}" data-focusable aria-label="Renombrar escena ${esc(scene.name)}"></label>
          </div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" data-blank-scene-initial="${esc(scene.id)}" data-focusable ${isInitial ? 'disabled' : ''}>${isInitial ? 'Es inicial' : 'Elegir inicial'}</button>
            <button type="button" class="btn ghost small" data-blank-scene-move="${esc(scene.id)}" data-dir="-1" data-focusable ${index === 0 ? 'disabled' : ''} aria-label="Subir escena ${esc(scene.name)}">Subir</button>
            <button type="button" class="btn ghost small" data-blank-scene-move="${esc(scene.id)}" data-dir="1" data-focusable ${index === scenes.length - 1 ? 'disabled' : ''} aria-label="Bajar escena ${esc(scene.name)}">Bajar</button>
            <button type="button" class="btn ghost small" data-blank-scene-duplicate="${esc(scene.id)}" data-focusable>Duplicar</button>
            <button type="button" class="btn ghost small" data-blank-scene-remove="${esc(scene.id)}" data-focusable aria-label="Borrar escena ${esc(scene.name)}" ${scenes.length <= 1 ? 'disabled' : ''}>${icon('trash')}<span>Borrar</span></button>
          </div>
        </div>`;
    }).join('');

    const objectRows = tree.map((obj) => {
      const isSelected = obj.id === this.blankSelectedObject;
      const isCtrl = obj.id === controlled;
      const info = siblingInfo.get(obj.id) || { index: 0, count: 1 };
      const hidden = obj.visible === false;
      const objPrefab = obj.prefabId ? prefabs.find((p) => p.id === obj.prefabId) : null;
      return `
        <div class="blank-tree-row${isSelected ? ' selected' : ''}${isCtrl ? ' controlled' : ''}${hidden ? ' hidden-object' : ''}" data-blank-object="${esc(obj.id)}" data-depth="${obj.depth || 0}" style="--depth:${obj.depth || 0}">
          <span class="blank-tree-branch" aria-hidden="true">${obj.depth ? '↳' : ''}</span>
          <button type="button" class="blank-tree-visibility" data-blank-visible="${esc(obj.id)}" data-focusable aria-pressed="${hidden ? 'false' : 'true'}" aria-label="${hidden ? 'Mostrar' : 'Ocultar'} ${esc(obj.name)}" title="${hidden ? 'Oculto' : 'Visible'}">${icon(hidden ? 'eyeOff' : 'eye')}</button>
          <button type="button" class="blank-tree-select" data-blank-select="${esc(obj.id)}" data-focusable aria-pressed="${isSelected ? 'true' : 'false'}">
            <strong>${esc(obj.name)}</strong>
            <small>${esc(obj.frame)} · x ${Number(obj.x).toFixed(2)} · y ${Number(obj.y).toFixed(2)}${isCtrl ? ' · controlado' : ''}${hidden ? ' · oculto' : ''}${obj.dialogue ? ` · diálogo ${esc(dialogueLabel(obj.dialogue))}` : ''}${objPrefab ? ` · prefab ${esc(objPrefab.name)}` : ''}</small>
          </button>
          <div class="blank-tree-actions">
            <button type="button" class="btn ghost small" data-blank-object-up="${esc(obj.id)}" data-focusable ${info.index <= 0 ? 'disabled' : ''} aria-label="Subir ${esc(obj.name)}">↑</button>
            <button type="button" class="btn ghost small" data-blank-object-down="${esc(obj.id)}" data-focusable ${info.index >= info.count - 1 ? 'disabled' : ''} aria-label="Bajar ${esc(obj.name)}">↓</button>
            <button type="button" class="btn ghost small" data-blank-duplicate="${esc(obj.id)}" data-focusable aria-label="Duplicar ${esc(obj.name)}">Duplicar</button>
            <button type="button" class="btn ghost small" data-blank-remove="${esc(obj.id)}" data-focusable aria-label="Borrar ${esc(obj.name)}">${icon('trash')}<span>Quitar</span></button>
          </div>
        </div>`;
    }).join('');

    const selectedPrefab = selected?.prefabId ? (prefabs.find((p) => p.id === selected.prefabId) || null) : null;
    const selectedPrefabTpl = selectedPrefab ? (selectedPrefab.objects.find((o) => o.id === selected.prefabPartId) || null) : null;
    const selectedOverrides = selected?.prefabOverrides || {};
    const modifiedProps = Object.keys(selectedOverrides).filter((k) => selectedOverrides[k]);
    const prefabPropRows = [['name', 'Nombre'], ['frame', 'Frame'], ['visible', 'Visible'], ['x', 'X'], ['y', 'Y'], ['rotation', 'Rotación'], ['dialogue', 'Diálogo']];
    const prefabValueText = (prop, value) => {
      if (prop === 'visible') return value === false ? 'no' : 'sí';
      if (prop === 'dialogue') return value ? dialogueLabel(value) : 'sin conversación';
      if (typeof value === 'number') return value.toFixed(2);
      return String(value ?? '');
    };
    const prefabRows = prefabs.map((prefab) => {
      const copies = prefabInstances.get(prefab.id)?.size || 0;
      const isEditing = editingPrefab && editingPrefab.id === prefab.id;
      const cyclic = prefabCycle && prefabCycle.includes(prefab.id);
      const partCount = prefab.objects.length;
      const deps = Array.isArray(prefab.dependencies) ? prefab.dependencies.length : 0;
      return `
        <div class="blank-scene-row blank-prefab-row${isEditing ? ' active' : ''}" data-blank-prefab-row="${esc(prefab.id)}">
          <div class="blank-scene-row-head">
            <button type="button" class="blank-tree-select" data-blank-prefab-edit="${esc(prefab.id)}" data-focusable aria-pressed="${isEditing ? 'true' : 'false'}" aria-label="Editar plantilla ${esc(prefab.name)}">
              <strong>${esc(prefab.name)}</strong>
              <small>${partCount} parte${partCount === 1 ? '' : 's'} · ${copies} copia${copies === 1 ? '' : 's'}${deps ? ` · usa ${deps} prefab${deps === 1 ? '' : 's'}` : ''}</small>
            </button>
            ${cyclic ? '<span class="badge warn">Ciclo</span>' : ''}
          </div>
          <div class="tool-row">
            <button type="button" class="btn accent small" data-blank-prefab-instantiate="${esc(prefab.id)}" data-focusable>Instanciar</button>
            <button type="button" class="btn ghost small" data-blank-prefab-edit="${esc(prefab.id)}" data-focusable>${isEditing ? 'Cerrar plantilla' : 'Editar plantilla'}</button>
            <button type="button" class="btn ghost small" data-blank-prefab-update="${esc(prefab.id)}" data-focusable ${selected ? '' : 'disabled'} title="Guardar la rama seleccionada como plantilla de este prefab">Usar selección</button>
          </div>
        </div>`;
    }).join('');
    const templateTree = editingPrefab ? buildSceneTree(editingPrefab) : [];
    const selectedTemplatePart = editingPrefab ? (editingPrefab.objects.find((o) => o.id === this.blankSelectedPrefabPart) || null) : null;
    const templateRows = templateTree.map((part) => {
      const isSel = part.id === this.blankSelectedPrefabPart;
      const hidden = part.visible === false;
      return `
        <div class="blank-tree-row${isSel ? ' selected' : ''}${hidden ? ' hidden-object' : ''}" data-blank-template-part="${esc(part.id)}" data-depth="${part.depth || 0}" style="--depth:${part.depth || 0}">
          <span class="blank-tree-branch" aria-hidden="true">${part.depth ? '↳' : ''}</span>
          <button type="button" class="blank-tree-select" data-blank-template-select="${esc(part.id)}" data-focusable aria-pressed="${isSel ? 'true' : 'false'}">
            <strong>${esc(part.name)}</strong>
            <small>${esc(part.frame)} · x ${Number(part.x).toFixed(2)} · y ${Number(part.y).toFixed(2)}${hidden ? ' · oculta' : ''}</small>
          </button>
        </div>`;
    }).join('');
    const templateEditorHtml = editingPrefab ? `
      <div class="studio-insp-section blank-scene-section" id="blankTemplateEditor">
        <h3>Plantilla «${esc(editingPrefab.name)}»</h3>
        <p class="muted">Editar la plantilla actualiza todas sus copias y conserva sus posiciones y excepciones locales.</p>
        <div class="blank-tree-list" id="blankTemplateTree">${templateRows || '<p class="muted">La plantilla no tiene partes.</p>'}</div>
        ${selectedTemplatePart ? `
          <h3>Parte seleccionada</h3>
          <div class="field-row"><label for="blankTplName">Nombre</label><input id="blankTplName" type="text" maxlength="40" value="${esc(selectedTemplatePart.name)}" data-focusable></div>
          <div class="field-row"><label for="blankTplFrame">Frame</label><select id="blankTplFrame" data-focusable>${frameOptionsFor(selectedTemplatePart.frame)}</select></div>
          <div class="blank-sprite-fields">
            <label>X<input id="blankTplX" type="number" step="0.25" value="${Number(selectedTemplatePart.x).toFixed(2)}" data-focusable aria-label="X de plantilla"></label>
            <label>Y<input id="blankTplY" type="number" step="0.25" value="${Number(selectedTemplatePart.y).toFixed(2)}" data-focusable aria-label="Y de plantilla"></label>
            <label>Rotación°<input id="blankTplRot" type="number" step="15" value="${Number(selectedTemplatePart.rotation || 0).toFixed(1)}" data-focusable aria-label="Rotación de plantilla"></label>
          </div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="blankTplVisible" data-focusable>${selectedTemplatePart.visible !== false ? 'Ocultar en copias' : 'Mostrar en copias'}</button>
            <button type="button" class="btn ghost small" id="blankTplClose" data-focusable>Cerrar plantilla</button>
          </div>
        ` : ''}
      </div>` : '';
    const draftPrefabName = this.blankPrefabNameDraft || (selected ? selected.name : '');
    const prefabSectionHtml = `
      <div class="studio-insp-section blank-scene-section" id="blankPrefabsSection">
        <h3>Prefabs (${prefabs.length})</h3>
        ${prefabCycle ? `<p class="muted blank-prefab-warning">Referencia circular entre prefabs: ${esc(prefabCycle.join(' → '))}</p>` : ''}
        <div class="blank-scene-list">${prefabRows || '<p class="muted">Aún no hay prefabs. Selecciona una rama y guárdala como prefab.</p>'}</div>
        <div class="field-row"><label for="blankPrefabName">Nombre</label><input id="blankPrefabName" type="text" maxlength="40" value="${esc(draftPrefabName)}" placeholder="Nombre del prefab" data-focusable></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="blankSavePrefab" data-focusable ${selected ? '' : 'disabled'}>Guardar rama como prefab</button>
        </div>
        <p class="muted">Selecciona un objeto o rama en el árbol y guárdala como prefab para instanciarla en varias escenas.</p>
      </div>`;
    const descendants = selected ? objectSubtreeIds(active, selected.id) : new Set();
    const parentOptions = selected
      ? activeObjects
        .filter((o) => !descendants.has(o.id))
        .map((o) => `<option value="${esc(o.id)}"${selected.parentId === o.id ? ' selected' : ''}>${esc(o.name)}</option>`)
        .join('')
      : '';
    const selectedHtml = selected ? (() => {
      const charCfg = selected.character || { mode: 'topdown', speed: 4.5, gravity: 24, jump: 8.5 };
      const colCfg = selected.collider || { enabled: true, solid: false, width: 1, height: 1 };
      const camFollowCfg = selected.cameraFollow || { enabled: true, smooth: 9, offsetX: 0, offsetY: 0 };
      const charModeOptions = CHARACTER_MODES.map((mode) => `<option value="${mode}"${charCfg.mode === mode ? ' selected' : ''}>${esc(CHARACTER_MODE_LABELS[mode] || mode)}</option>`).join('');
      const dialogueOptions = [
        `<option value=""${!selected.dialogue ? ' selected' : ''}>Sin conversación</option>`,
        ...dialogues.map((d) => `<option value="${esc(d.id)}"${selected.dialogue === d.id ? ' selected' : ''}>${esc(d.name)}</option>`),
      ];
      if (selected.dialogue && !dialogues.some((d) => d.id === selected.dialogue)) {
        dialogueOptions.push(`<option value="${esc(selected.dialogue)}" selected>${esc(dialogueLabel(selected.dialogue))}</option>`);
      }
      return `
      <div class="field-row"><label for="blankObjName">Nombre</label><input id="blankObjName" type="text" maxlength="40" value="${esc(selected.name)}" data-focusable></div>
      <div class="field-row"><label for="blankObjFrame">Frame</label><select id="blankObjFrame" data-focusable>${frameOptionsFor(selected.frame)}</select></div>
      <div class="field-row"><label for="blankObjParent">Padre</label><select id="blankObjParent" data-focusable><option value="">Sin padre (raíz)</option>${parentOptions}</select></div>
      <div class="field-row"><label for="blankObjDialogue">Conversación al interactuar</label><select id="blankObjDialogue" data-focusable>${dialogueOptions.join('')}</select></div>
      <p class="muted">Al pulsar interactuar a menos de dos tiles del objeto se abre esta conversación en el juego.</p>
      <div class="blank-sprite-fields">
        <label>X local<input id="blankObjX" type="number" step="0.25" value="${Number(selected.x).toFixed(2)}" data-focusable aria-label="X local de ${esc(selected.name)}"></label>
        <label>Y local<input id="blankObjY" type="number" step="0.25" value="${Number(selected.y).toFixed(2)}" data-focusable aria-label="Y local de ${esc(selected.name)}"></label>
        <label>Rotación°<input id="blankObjRot" type="number" step="15" value="${Number(selected.rotation || 0).toFixed(1)}" data-focusable aria-label="Rotación de ${esc(selected.name)}"></label>
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small${selected.id === controlled ? ' active' : ''}" id="blankObjControl" data-focusable aria-pressed="${selected.id === controlled ? 'true' : 'false'}" ${selected.visible ? '' : 'disabled'}>${selected.id === controlled ? 'Controlado' : 'Mover al probar'}</button>
        <button type="button" class="btn ghost small" id="blankObjVisible" data-focusable>${selected.visible ? 'Ocultar' : 'Mostrar'}</button>
        <button type="button" class="btn ghost small" id="blankObjAddChild" data-focusable ${frames.length ? '' : 'disabled'}>Añadir hijo</button>
      </div>
      <div class="blank-component-group" id="blankCharacterGroup">
        <h3>Personaje: movimiento</h3>
        <div class="field-row"><label for="blankCharMode">Modo</label><select id="blankCharMode" data-focusable>${charModeOptions}</select></div>
        <div class="blank-sprite-fields">
          <label>Velocidad<input id="blankCharSpeed" type="number" step="0.1" min="0.1" max="30" value="${Number(charCfg.speed).toFixed(2)}" data-focusable aria-label="Velocidad de ${esc(selected.name)}"></label>
          <label>Gravedad<input id="blankCharGravity" type="number" step="0.5" min="0" max="120" value="${Number(charCfg.gravity).toFixed(2)}" data-focusable aria-label="Gravedad de ${esc(selected.name)}"></label>
          <label>Salto<input id="blankCharJump" type="number" step="0.25" min="0" max="40" value="${Number(charCfg.jump).toFixed(2)}" data-focusable aria-label="Salto de ${esc(selected.name)}"></label>
        </div>
        <h3>Colisión</h3>
        <div class="field-row"><label for="blankColEnabled">Colisión activa</label><input id="blankColEnabled" type="checkbox" ${colCfg.enabled ? 'checked' : ''} data-focusable></div>
        <div class="field-row"><label for="blankColSolid">Sólido (bloquea personajes)</label><input id="blankColSolid" type="checkbox" ${colCfg.solid ? 'checked' : ''} data-focusable></div>
        <div class="blank-sprite-fields">
          <label>Ancho<input id="blankColWidth" type="number" step="0.1" min="0.1" max="8" value="${Number(colCfg.width).toFixed(2)}" data-focusable aria-label="Ancho de colisión"></label>
          <label>Alto<input id="blankColHeight" type="number" step="0.1" min="0.1" max="8" value="${Number(colCfg.height).toFixed(2)}" data-focusable aria-label="Alto de colisión"></label>
        </div>
        <h3>Cámara</h3>
        <div class="field-row"><label for="blankCamFollow">Seguir con la cámara</label><input id="blankCamFollow" type="checkbox" ${camFollowCfg.enabled ? 'checked' : ''} data-focusable></div>
        <div class="blank-sprite-fields">
          <label>Suavizado<input id="blankCamSmooth" type="number" step="0.5" min="0" max="40" value="${Number(camFollowCfg.smooth).toFixed(2)}" data-focusable aria-label="Suavizado de cámara"></label>
          <label>Desfase X<input id="blankCamOffsetX" type="number" step="0.25" min="-32" max="32" value="${Number(camFollowCfg.offsetX).toFixed(2)}" data-focusable aria-label="Desfase X de cámara"></label>
          <label>Desfase Y<input id="blankCamOffsetY" type="number" step="0.25" min="-32" max="32" value="${Number(camFollowCfg.offsetY).toFixed(2)}" data-focusable aria-label="Desfase Y de cámara"></label>
        </div>
        <p class="muted">Cenital mueve en 4 direcciones; Plataformas aplica gravedad y salto. Los objetos sólidos bloquean al personaje.</p>
      </div>
      ${selectedPrefab && selectedPrefabTpl ? `
      <div class="blank-prefab-inspector" id="blankPrefabInspector">
        <p class="muted blank-prefab-tag"><b>Prefab:</b> ${esc(selectedPrefab.name)} · parte ${esc(selected.prefabPartId)} · instancia ${esc(selected.prefabInstanceId || '')}${modifiedProps.length ? ` · ${modifiedProps.length} cambio${modifiedProps.length === 1 ? '' : 's'} local${modifiedProps.length === 1 ? '' : 'es'}` : ' · sin cambios locales'}</p>
        <div class="blank-prefab-props" id="blankPrefabProps">
          ${prefabPropRows.map(([prop, label]) => {
            const modified = !!selectedOverrides[prop];
            return `<div class="blank-prefab-prop${modified ? ' modified' : ''}" data-prefab-prop="${prop}" data-prefab-modified="${modified ? 'true' : 'false'}">
              <span>${label}</span>
              <small>Heredado: ${esc(prefabValueText(prop, selectedPrefabTpl[prop]))}</small>
              <b>Local: ${esc(prefabValueText(prop, selected[prop]))}${modified ? ' · modificado' : ''}</b>
            </div>`;
          }).join('')}
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="blankPrefabApply" data-focusable ${modifiedProps.length ? '' : 'disabled'}>Aplicar a plantilla</button>
          <button type="button" class="btn ghost small" id="blankPrefabRevert" data-focusable ${modifiedProps.length ? '' : 'disabled'}>Revertir</button>
        </div>
      </div>` : ''}
    `;
    })() : '<p class="muted">Selecciona un objeto del árbol para editar su nombre, padre y transformación local.</p>';

    const actionBindings = typeof game.getActionBindings === 'function' ? game.getActionBindings() : defaultProjectActions();
    const actionBindings2 = typeof game.getPlayer2Bindings === 'function' ? game.getPlayer2Bindings() : defaultProjectActions2();
    const coopEnabled = typeof game.isCoopEnabled === 'function' ? game.isCoopEnabled() : false;
    const actionRowsHtml = (bindings, attrPrefix) => PROJECT_ACTIONS.map((action) => {
      const def = bindings[action] || { keys: [], buttons: [], touch: '' };
      const label = PROJECT_ACTION_LABELS[action] || action;
      const keyText = def.keys && def.keys.length ? def.keys.map(actionKeyLabel).join(' + ') : 'Sin tecla';
      const padValue = def.buttons && def.buttons.length ? String(def.buttons[0]) : '';
      const padOptions = [
        `<option value=""${padValue === '' ? ' selected' : ''}>Sin mando</option>`,
        ...GAMEPAD_BUTTON_IDS.map((id) => `<option value="${id}"${padValue === String(id) ? ' selected' : ''}>${esc(gamepadButtonLabel(id))}</option>`),
      ].join('');
      const touchChoices = action === 'jump'
        ? [['button', 'Botón táctil'], ['', 'Sin control táctil']]
        : [['joystick', 'Joystick táctil'], ['', 'Sin control táctil']];
      const touchOptions = touchChoices.map(([value, text]) => `<option value="${value}"${(def.touch || '') === value ? ' selected' : ''}>${esc(text)}</option>`).join('');
      return `<div class="blank-scene-row blank-action-row" data-${attrPrefix}-row="${esc(action)}">
        <div class="blank-scene-row-head"><strong>${esc(label)}</strong></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" data-${attrPrefix}-key="${esc(action)}" data-focusable aria-label="Tecla para ${esc(label)}">${esc(keyText)}</button>
          <select data-${attrPrefix}-pad="${esc(action)}" data-focusable aria-label="Mando para ${esc(label)}">${padOptions}</select>
          <select data-${attrPrefix}-touch="${esc(action)}" data-focusable aria-label="Táctil para ${esc(label)}">${touchOptions}</select>
        </div>
      </div>`;
    }).join('');
    const actionRows = actionRowsHtml(actionBindings, 'blank-action');
    const action2Rows = actionRowsHtml(actionBindings2, 'blank-action2');
    const coopObjectOptions = activeObjects
      .filter((o) => o.id !== controlled)
      .map((o) => `<option value="${esc(o.id)}"${active?.controlled2Id === o.id ? ' selected' : ''}>${esc(o.name)}</option>`)
      .join('');
    const coopSectionHtml = `
      <div class="studio-insp-section blank-scene-section" id="blankCoopSection">
        <h3>Cooperativo local (2 jugadores)</h3>
        <p class="muted">El jugador 1 usa las acciones del proyecto. Activa aquí el segundo jugador con sus propias acciones de movimiento y salto: ambos aparecen en la escena, chocan con los objetos sólidos y comparten cámara.</p>
        <div class="field-row"><label for="blankCoopEnabled">Segundo jugador</label><input id="blankCoopEnabled" type="checkbox" ${coopEnabled ? 'checked' : ''} data-focusable></div>
        <div class="field-row"><label for="blankCoopObject">Objeto del jugador 2</label>
          <select id="blankCoopObject" data-focusable ${coopEnabled ? '' : 'disabled'}>
            <option value="">Automático (segundo objeto visible)</option>${coopObjectOptions}
          </select>
        </div>
        ${coopEnabled
          ? `<h3>Acciones del jugador 2</h3><div class="blank-scene-list">${action2Rows}</div>`
          : '<p class="muted">Activa el segundo jugador para editar sus teclas, mando y controles táctiles.</p>'}
      </div>`;
    const actionsSectionHtml = `
      <div class="studio-insp-section blank-scene-section" id="blankActionsSection">
        <h3>Acciones del proyecto</h3>
        <p class="muted">Teclado, mando y control táctil para mover al personaje y saltar.</p>
        <div class="blank-scene-list">${actionRows}</div>
      </div>`;

    const layerRows = backgroundLayers.map((layer, index) => `
      <div class="blank-scene-row blank-layer-row" data-blank-layer-row="${esc(layer.id)}">
        <div class="blank-scene-row-head">
          <strong>Capa ${index + 1}</strong>
          <small>${esc(layer.image)} · ${layer.repeat ? 'repetir' : 'única'} · opacidad ${Number(layer.opacity).toFixed(2)}</small>
        </div>
        <div class="field-row"><label for="blankLayerImage_${index}">Imagen</label>
          <select id="blankLayerImage_${index}" data-blank-layer-image="${esc(layer.id)}" data-focusable>${frameOptionsFor(layer.image)}</select>
        </div>
        <div class="blank-sprite-fields">
          <label>Vel. X<input type="number" step="0.05" min="${SCENE_LAYER_SPEED_MIN}" max="${SCENE_LAYER_SPEED_MAX}" value="${Number(layer.speedX).toFixed(2)}" data-blank-layer-speed-x="${esc(layer.id)}" data-focusable aria-label="Velocidad horizontal de la capa ${index + 1}"></label>
          <label>Vel. Y<input type="number" step="0.05" min="${SCENE_LAYER_SPEED_MIN}" max="${SCENE_LAYER_SPEED_MAX}" value="${Number(layer.speedY).toFixed(2)}" data-blank-layer-speed-y="${esc(layer.id)}" data-focusable aria-label="Velocidad vertical de la capa ${index + 1}"></label>
          <label>Opacidad<input type="number" step="0.05" min="0" max="1" value="${Number(layer.opacity).toFixed(2)}" data-blank-layer-opacity="${esc(layer.id)}" data-focusable aria-label="Opacidad de la capa ${index + 1}"></label>
        </div>
        <div class="tool-row">
          <label class="blank-layer-repeat"><input type="checkbox" data-blank-layer-repeat="${esc(layer.id)}" data-focusable ${layer.repeat ? 'checked' : ''}> Repetir</label>
          <button type="button" class="btn ghost small" data-blank-layer-up="${esc(layer.id)}" data-focusable ${index === 0 ? 'disabled' : ''} aria-label="Subir capa ${index + 1}">↑</button>
          <button type="button" class="btn ghost small" data-blank-layer-down="${esc(layer.id)}" data-focusable ${index === backgroundLayers.length - 1 ? 'disabled' : ''} aria-label="Bajar capa ${index + 1}">↓</button>
          <button type="button" class="btn ghost small" data-blank-layer-remove="${esc(layer.id)}" data-focusable aria-label="Quitar capa ${index + 1}">${icon('trash')}<span>Quitar</span></button>
        </div>
      </div>`).join('');

    const backgroundSectionHtml = `
      <div class="studio-insp-section blank-scene-section" id="blankBackgroundSection">
        <h3>Fondo por capas (${backgroundLayers.length})</h3>
        <p class="muted">Capas opcionales detrás de los objetos. Velocidad 0 = fija en pantalla; 1 = pegada al mundo. Sin capas se conserva el fondo plano.</p>
        <div class="blank-scene-list">${layerRows || '<p class="muted">Sin capas: la escena usa su fondo plano.</p>'}</div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="blankAddLayer" data-focusable ${frames.length ? '' : 'disabled'}>Añadir capa</button>
          <button type="button" class="btn ghost small" id="blankLayerImport" data-focusable>Importar PNG</button>
        </div>
        <p class="muted">${frames.length ? 'Elige la imagen de cada capa y ajusta su desplazamiento respecto a la cámara.' : 'Importa una hoja PNG para tener imágenes con las que crear capas.'}</p>
      </div>`;

    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>ESCENAS Y OBJETOS</strong><small>árbol jerárquico · escena inicial · transformaciones locales</small></div>
        <span class="badge">2D vacío</span>
      </div>
      <p class="muted blank-scene-meta">Activa <b>${esc(active?.name || '—')}</b> · Inicial <b>${esc(initialScene?.name || '—')}</b> · Fondo ${esc(active?.background || '#0b2033')} · cámara (${Number(cam.x || 0).toFixed(1)}, ${Number(cam.y || 0).toFixed(1)}) · zoom ${Number(cam.zoom || 1.5).toFixed(2)}×</p>
      <div class="studio-insp-section blank-scene-section">
        <h3>Escenas (${scenes.length})</h3>
        <div class="blank-scene-list">${sceneRows || '<p class="muted">Aún no hay escenas.</p>'}</div>
        <div class="field-row"><label for="blankNewSceneName">Nueva escena</label><input id="blankNewSceneName" type="text" maxlength="40" placeholder="Nombre de la escena" data-focusable></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="blankAddScene" data-focusable>Crear escena</button>
        </div>
      </div>
      <div class="studio-insp-section blank-scene-section">
        <h3>Objetos de «${esc(active?.name || '')}» (${activeObjects.length})</h3>
        <div class="blank-tree-list">${objectRows || '<p class="muted">Aún no hay objetos. Importa una hoja PNG y coloca un sprite.</p>'}</div>
      </div>
      ${backgroundSectionHtml}
      ${prefabSectionHtml}
      ${templateEditorHtml}
      <div class="studio-insp-section blank-scene-section">
        <h3>Colocar objeto</h3>
        <div class="field-row"><label for="blankFrameSel">Frame</label>
          <select id="blankFrameSel" data-focusable ${frames.length ? '' : 'disabled'}>
            ${frames.length ? frames.map((name) => `<option value="${esc(name)}"${name === this.blankFrameChoice ? ' selected' : ''}>${esc(name)}</option>`).join('') : '<option value="">Sin frames importados</option>'}
          </select>
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="blankAddSprite" data-focusable ${frames.length ? '' : 'disabled'}>Colocar objeto</button>
          <button type="button" class="btn ghost small" id="blankImportFrames" data-focusable>Importar PNG</button>
        </div>
        <p class="muted">${frames.length ? 'Elige un frame de la hoja PNG importada y colócalo en la escena activa.' : 'Importa una hoja PNG (cuadrícula, Aseprite o TexturePacker) para tener frames que colocar.'}</p>
      </div>
      <div class="studio-insp-section blank-scene-section" id="blankObjectEditor">
        <h3>Objeto seleccionado</h3>
        ${selectedHtml}
      </div>
      ${actionsSectionHtml}
      ${coopSectionHtml}
      <div class="studio-insp-section blank-scene-section">
        <div class="tool-row">
          <button type="button" class="btn accent" id="blankTestBtn" data-focusable ${canTest ? '' : 'disabled'}>${icon('play')}<span>Probar escena inicial</span></button>
        </div>
        <p class="muted">Al probar se usa la escena inicial; mueve el objeto controlado con las acciones del proyecto (teclado, mando o control táctil). Puedes cambiar de escena desde VoidScript con game.changeScene("Nombre") y volver sin duplicar entidades ni cámara.</p>
      </div>
    `;

    const sel = body.querySelector('#blankFrameSel');
    sel?.addEventListener('change', () => { this.blankFrameChoice = sel.value; });
    body.querySelector('#blankAddSprite')?.addEventListener('click', () => {
      const frame = this.blankFrameChoice || frames[0] || '';
      if (!frame) { this.onToast('Importa primero una hoja PNG.'); return; }
      const rec = game.addSceneSprite(frame);
      if (!rec) { this.onToast('No se pudo colocar el objeto en la escena.'); return; }
      this.blankSelectedObject = rec.id;
      this._blankTreeEdited(`Objeto «${rec.name}» colocado en la escena.`, 'Escena: colocar objeto');
    });
    body.querySelector('#blankImportFrames')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.openClassic('importar');
    });
    body.querySelector('#blankTestBtn')?.addEventListener('click', () => {
      if (this.isBlankProject() && typeof this.startTest === 'function') {
        this.startTest(TEST_MODE_GAME);
        return;
      }
      if (typeof this.onPlay === 'function') this.onPlay();
      else this.close();
    });

    for (const btn of body.querySelectorAll('[data-blank-scene-select]')) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.blankSceneSelect;
        if (!game.changeScene(id)) { this.onToast('No se pudo abrir la escena.'); return; }
        this.blankSelectedObject = '';
        this._blankTreeEdited();
      });
    }
    for (const input of body.querySelectorAll('[data-blank-scene-rename]')) {
      input.addEventListener('change', () => {
        const id = input.dataset.blankSceneRename;
        if (!game.renameScene(id, input.value)) { this.onToast('Escribe un nombre para la escena.'); this._blankTreeEdited(); return; }
        this._blankTreeEdited('Escena renombrada.', 'Escena: renombrar escena');
      });
    }
    body.querySelector('#blankAddScene')?.addEventListener('click', () => {
      const nameInput = body.querySelector('#blankNewSceneName');
      const created = game.addScene(nameInput?.value || '');
      if (!created) { this.onToast('No se pudo crear la escena.'); return; }
      this.blankSelectedObject = '';
      this._blankTreeEdited(`Escena «${created.name}» creada.`, 'Escena: crear escena');
    });
    for (const btn of body.querySelectorAll('[data-blank-scene-initial]')) {
      btn.addEventListener('click', () => {
        if (!game.setInitialScene(btn.dataset.blankSceneInitial)) return;
        this._blankTreeEdited('Escena inicial actualizada.', 'Escena: escena inicial');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-scene-move]')) {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.dir) || -1;
        if (!game.moveScene(btn.dataset.blankSceneMove, dir)) return;
        this._blankTreeEdited('', 'Escena: reordenar escenas');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-scene-duplicate]')) {
      btn.addEventListener('click', () => {
        const created = game.duplicateScene(btn.dataset.blankSceneDuplicate);
        if (!created) { this.onToast('No se pudo duplicar la escena.'); return; }
        this.blankSelectedObject = '';
        this._blankTreeEdited(`Escena «${created.name}» duplicada.`, 'Escena: duplicar escena');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-scene-remove]')) {
      btn.addEventListener('click', () => {
        if (!game.removeScene(btn.dataset.blankSceneRemove)) { this.onToast('Debe quedar al menos una escena.'); return; }
        this.blankSelectedObject = '';
        this._blankTreeEdited('Escena borrada.', 'Escena: borrar escena');
      });
    }
    const layerResourceId = (frame) => {
      try { return this.resourceLibrary?.findImageByFrame?.(frame)?.id || ''; } catch (err) { return ''; }
    };
    body.querySelector('#blankAddLayer')?.addEventListener('click', () => {
      const image = frames[0] || '';
      if (!image) { this.onToast('Importa primero una hoja PNG.'); return; }
      const created = game.addBackgroundLayer({ image, imageResourceId: layerResourceId(image) });
      if (!created) { this.onToast('No se pudo añadir la capa de fondo.'); return; }
      this._blankTreeEdited('Capa de fondo añadida.', 'Escena: añadir capa de fondo');
    });
    body.querySelector('#blankLayerImport')?.addEventListener('click', () => {
      this.audio?.ui('click');
      this.openClassic('importar');
    });
    for (const select of body.querySelectorAll('[data-blank-layer-image]')) {
      select.addEventListener('change', () => {
        const id = select.dataset.blankLayerImage;
        if (!game.updateBackgroundLayer(id, { image: select.value, imageResourceId: layerResourceId(select.value) })) {
          this.onToast('Esa imagen no está disponible en el atlas.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited('Imagen de la capa actualizada.', 'Escena: editar capa de fondo');
      });
    }
    const bindLayerNumber = (selectorAttr, field, label) => {
      for (const input of body.querySelectorAll(`[${selectorAttr}]`)) {
        input.addEventListener('change', () => {
          const id = input.getAttribute(selectorAttr);
          const value = parseFloat(input.value);
          if (!Number.isFinite(value)) { this.refreshBlankScene(); return; }
          if (!game.updateBackgroundLayer(id, { [field]: value })) { this.refreshBlankScene(); return; }
          this._blankTreeEdited('', label);
        });
      }
    };
    bindLayerNumber('data-blank-layer-speed-x', 'speedX', 'Escena: editar capa de fondo');
    bindLayerNumber('data-blank-layer-speed-y', 'speedY', 'Escena: editar capa de fondo');
    bindLayerNumber('data-blank-layer-opacity', 'opacity', 'Escena: editar capa de fondo');
    for (const check of body.querySelectorAll('[data-blank-layer-repeat]')) {
      check.addEventListener('change', () => {
        const id = check.dataset.blankLayerRepeat;
        if (!game.updateBackgroundLayer(id, { repeat: check.checked })) { this.refreshBlankScene(); return; }
        this._blankTreeEdited('', 'Escena: editar capa de fondo');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-layer-up]')) {
      btn.addEventListener('click', () => {
        if (!game.moveBackgroundLayer(btn.dataset.blankLayerUp, -1)) return;
        this._blankTreeEdited('', 'Escena: reordenar capa de fondo');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-layer-down]')) {
      btn.addEventListener('click', () => {
        if (!game.moveBackgroundLayer(btn.dataset.blankLayerDown, 1)) return;
        this._blankTreeEdited('', 'Escena: reordenar capa de fondo');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-layer-remove]')) {
      btn.addEventListener('click', () => {
        if (!game.removeBackgroundLayer(btn.dataset.blankLayerRemove)) return;
        this._blankTreeEdited('Capa de fondo quitada.', 'Escena: borrar capa de fondo');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-select]')) {
      btn.addEventListener('click', () => {
        this.blankSelectedObject = btn.dataset.blankSelect;
        this.audio?.ui('click');
        this.refreshBlankScene();
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-visible]')) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.blankVisible;
        const obj = activeObjects.find((o) => o.id === id);
        if (!obj) return;
        if (!game.setSceneObjectVisible(id, !obj.visible)) return;
        this._blankTreeEdited(obj.visible ? `«${obj.name}» oculto.` : `«${obj.name}» visible.`, 'Escena: visibilidad');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-object-up]')) {
      btn.addEventListener('click', () => {
        if (!game.moveSceneObject(btn.dataset.blankObjectUp, -1)) return;
        this._blankTreeEdited('', 'Escena: reordenar objeto');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-object-down]')) {
      btn.addEventListener('click', () => {
        if (!game.moveSceneObject(btn.dataset.blankObjectDown, 1)) return;
        this._blankTreeEdited('', 'Escena: reordenar objeto');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-duplicate]')) {
      btn.addEventListener('click', () => {
        const copy = game.duplicateSceneSprite(btn.dataset.blankDuplicate);
        if (!copy) { this.onToast('No se pudo duplicar el objeto.'); return; }
        this.blankSelectedObject = copy.id;
        this._blankTreeEdited(`Objeto «${copy.name}» duplicado.`, 'Escena: duplicar objeto');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-remove]')) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.blankRemove;
        if (!game.removeSceneSprite(id)) return;
        if (this.blankSelectedObject === id) this.blankSelectedObject = '';
        this._blankTreeEdited('Objeto quitado de la escena.', 'Escena: borrar objeto');
      });
    }

    // Prefabs: guardar rama, instanciar, editar plantilla, aplicar y revertir.
    const prefabNameInput = body.querySelector('#blankPrefabName');
    prefabNameInput?.addEventListener('input', () => { this.blankPrefabNameDraft = prefabNameInput.value; });
    body.querySelector('#blankSavePrefab')?.addEventListener('click', () => {
      if (!selected) { this.onToast('Selecciona un objeto o rama para guardar como prefab.'); return; }
      const saved = game.saveSceneBranchAsPrefab(selected.id, prefabNameInput?.value || '');
      if (!saved) {
        this.onToast(game.lastPrefabError || 'No se pudo guardar el prefab.');
        this.refreshBlankScene();
        return;
      }
      this.blankPrefabNameDraft = '';
      this._blankTreeEdited(`Prefab «${saved.name}» guardado.`, 'Escena: guardar prefab');
    });
    for (const btn of body.querySelectorAll('[data-blank-prefab-instantiate]')) {
      btn.addEventListener('click', () => {
        const created = game.instantiatePrefab(btn.dataset.blankPrefabInstantiate);
        if (!created) {
          this.onToast(game.lastPrefabError || 'No se pudo instanciar el prefab.');
          this.refreshBlankScene();
          return;
        }
        this.blankSelectedObject = created.id;
        this._blankTreeEdited('Prefab instanciado en la escena activa.', 'Escena: instanciar prefab');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-prefab-edit]')) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.blankPrefabEdit;
        this.blankEditingPrefab = this.blankEditingPrefab === id ? '' : id;
        this.blankSelectedPrefabPart = '';
        this.audio?.ui('click');
        this.refreshBlankScene();
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-prefab-update]')) {
      btn.addEventListener('click', () => {
        if (!selected) { this.onToast('Selecciona una rama de la escena para actualizar la plantilla.'); return; }
        if (!game.updatePrefabTemplateFromBranch(btn.dataset.blankPrefabUpdate, selected.id)) {
          this.onToast(game.lastPrefabError || 'No se pudo actualizar la plantilla.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited('Plantilla del prefab actualizada en todas sus copias.', 'Escena: actualizar plantilla');
      });
    }
    for (const btn of body.querySelectorAll('[data-blank-template-select]')) {
      btn.addEventListener('click', () => {
        this.blankSelectedPrefabPart = btn.dataset.blankTemplateSelect;
        this.audio?.ui('click');
        this.refreshBlankScene();
      });
    }
    if (editingPrefab && selectedTemplatePart) {
      const applyTemplatePart = (patch) => {
        const updated = game.updatePrefabPart(editingPrefab.id, selectedTemplatePart.id, patch);
        if (!updated) {
          this.onToast(game.lastPrefabError || 'No se pudo actualizar la plantilla.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited('Plantilla actualizada en todas las copias.', 'Escena: editar plantilla');
      };
      const tplName = body.querySelector('#blankTplName');
      tplName?.addEventListener('change', () => { applyTemplatePart({ name: tplName.value }); });
      const tplFrame = body.querySelector('#blankTplFrame');
      tplFrame?.addEventListener('change', () => { applyTemplatePart({ frame: tplFrame.value }); });
      const applyTemplateTransform = () => {
        const x = parseFloat(body.querySelector('#blankTplX')?.value);
        const y = parseFloat(body.querySelector('#blankTplY')?.value);
        const rotation = parseFloat(body.querySelector('#blankTplRot')?.value);
        const patch = {};
        if (Number.isFinite(x)) patch.x = x;
        if (Number.isFinite(y)) patch.y = y;
        if (Number.isFinite(rotation)) patch.rotation = rotation;
        if (Object.keys(patch).length) applyTemplatePart(patch);
      };
      for (const input of ['#blankTplX', '#blankTplY', '#blankTplRot']) {
        body.querySelector(input)?.addEventListener('change', applyTemplateTransform);
      }
      body.querySelector('#blankTplVisible')?.addEventListener('click', () => {
        applyTemplatePart({ visible: selectedTemplatePart.visible === false });
      });
      body.querySelector('#blankTplClose')?.addEventListener('click', () => {
        this.blankEditingPrefab = '';
        this.blankSelectedPrefabPart = '';
        this.audio?.ui('click');
        this.refreshBlankScene();
      });
    }

    if (selected) {
      const nameInput = body.querySelector('#blankObjName');
      nameInput?.addEventListener('change', () => {
        if (!game.updateSceneSprite(selected.id, { name: nameInput.value })) return;
        this._blankTreeEdited('Objeto renombrado.', 'Escena: editar objeto');
      });
      const frameInput = body.querySelector('#blankObjFrame');
      frameInput?.addEventListener('change', () => {
        if (!game.updateSceneSprite(selected.id, { frame: frameInput.value })) {
          this.onToast('Ese frame no está disponible en el atlas.');
          this._blankTreeEdited();
          return;
        }
        this._blankTreeEdited('Frame del objeto actualizado.', 'Escena: editar objeto');
      });
      const parentInput = body.querySelector('#blankObjParent');
      parentInput?.addEventListener('change', () => {
        if (!game.updateSceneSprite(selected.id, { parentId: parentInput.value })) {
          this.onToast('No se puede usar ese padre: crearía un ciclo.');
          this._blankTreeEdited();
          return;
        }
        this._blankTreeEdited('Padre del objeto actualizado.', 'Escena: editar objeto');
      });
      const dialogueInput = body.querySelector('#blankObjDialogue');
      dialogueInput?.addEventListener('change', () => {
        if (!game.updateSceneSprite(selected.id, { dialogue: dialogueInput.value })) {
          this.onToast('No se pudo guardar la conversación del objeto.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited(
          dialogueInput.value ? 'Conversación del objeto actualizada.' : 'Conversación del objeto quitada.',
          'Escena: conversación del objeto',
        );
      });
      const applyTransform = () => {
        const x = parseFloat(body.querySelector('#blankObjX')?.value);
        const y = parseFloat(body.querySelector('#blankObjY')?.value);
        const rotation = parseFloat(body.querySelector('#blankObjRot')?.value);
        const patch = {};
        if (Number.isFinite(x)) patch.x = x;
        if (Number.isFinite(y)) patch.y = y;
        if (Number.isFinite(rotation)) patch.rotation = rotation;
        if (!Object.keys(patch).length) return;
        if (!game.updateSceneSprite(selected.id, patch)) return;
        this._blankTreeEdited('', 'Escena: editar objeto');
      };
      for (const input of ['#blankObjX', '#blankObjY', '#blankObjRot']) {
        body.querySelector(input)?.addEventListener('change', applyTransform);
      }
      body.querySelector('#blankObjControl')?.addEventListener('click', () => {
        if (!game.setControlledSprite(selected.id)) {
          this.onToast('El objeto debe estar visible para controlarlo al probar.');
          return;
        }
        this._blankTreeEdited('Objeto controlado al probar.', 'Escena: objeto controlado');
      });
      body.querySelector('#blankObjVisible')?.addEventListener('click', () => {
        if (!game.setSceneObjectVisible(selected.id, !selected.visible)) return;
        this._blankTreeEdited(selected.visible ? `«${selected.name}» oculto.` : `«${selected.name}» visible.`, 'Escena: visibilidad');
      });
      body.querySelector('#blankObjAddChild')?.addEventListener('click', () => {
        const frame = this.blankFrameChoice || frames[0] || '';
        if (!frame) { this.onToast('Importa primero una hoja PNG.'); return; }
        const child = game.addSceneChild(selected.id, frame, {});
        if (!child) { this.onToast('No se pudo añadir el objeto hijo.'); return; }
        this.blankSelectedObject = child.id;
        this._blankTreeEdited(`Objeto «${child.name}» añadido como hijo de «${selected.name}».`, 'Escena: añadir hijo');
      });
      body.querySelector('#blankPrefabApply')?.addEventListener('click', () => {
        const res = game.applyPrefabOverrides(selected.id);
        if (!res) {
          this.onToast(game.lastPrefabError || 'No se pudieron aplicar los cambios.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited('Cambios locales aplicados a la plantilla.', 'Escena: aplicar cambios de prefab');
      });
      body.querySelector('#blankPrefabRevert')?.addEventListener('click', () => {
        const res = game.revertPrefabOverrides(selected.id);
        if (!res) {
          this.onToast(game.lastPrefabError || 'No se pudieron revertir los cambios.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited('Cambios locales revertidos a la plantilla.', 'Escena: revertir cambios de prefab');
      });
      const applyComponentPatch = (patch, label) => {
        if (!game.updateSceneSprite(selected.id, patch)) {
          this.onToast('No se pudo actualizar el componente del objeto.');
          this.refreshBlankScene();
          return;
        }
        this._blankTreeEdited('', label);
      };
      const bindComponentNumber = (inputId, section, field, label) => {
        const input = body.querySelector(inputId);
        input?.addEventListener('change', () => {
          const value = parseFloat(input.value);
          if (!Number.isFinite(value)) { this.refreshBlankScene(); return; }
          applyComponentPatch({ [section]: { [field]: value } }, label);
        });
      };
      const charModeInput = body.querySelector('#blankCharMode');
      charModeInput?.addEventListener('change', () => {
        applyComponentPatch({ character: { mode: charModeInput.value } }, 'Escena: movimiento');
      });
      bindComponentNumber('#blankCharSpeed', 'character', 'speed', 'Escena: movimiento');
      bindComponentNumber('#blankCharGravity', 'character', 'gravity', 'Escena: movimiento');
      bindComponentNumber('#blankCharJump', 'character', 'jump', 'Escena: movimiento');
      const colEnabledInput = body.querySelector('#blankColEnabled');
      colEnabledInput?.addEventListener('change', () => {
        applyComponentPatch({ collider: { enabled: colEnabledInput.checked } }, 'Escena: colisión');
      });
      const colSolidInput = body.querySelector('#blankColSolid');
      colSolidInput?.addEventListener('change', () => {
        applyComponentPatch({ collider: { solid: colSolidInput.checked } }, 'Escena: colisión');
      });
      bindComponentNumber('#blankColWidth', 'collider', 'width', 'Escena: colisión');
      bindComponentNumber('#blankColHeight', 'collider', 'height', 'Escena: colisión');
      const camFollowInput = body.querySelector('#blankCamFollow');
      camFollowInput?.addEventListener('change', () => {
        applyComponentPatch({ cameraFollow: { enabled: camFollowInput.checked } }, 'Escena: cámara');
      });
      bindComponentNumber('#blankCamSmooth', 'cameraFollow', 'smooth', 'Escena: cámara');
      bindComponentNumber('#blankCamOffsetX', 'cameraFollow', 'offsetX', 'Escena: cámara');
      bindComponentNumber('#blankCamOffsetY', 'cameraFollow', 'offsetY', 'Escena: cámara');
    }

    for (const btn of body.querySelectorAll('[data-blank-action-key]')) {
      btn.addEventListener('click', () => {
        const action = btn.dataset.blankActionKey;
        const input = this.engine?.input;
        if (!input || typeof input.captureKey !== 'function') {
          this.onToast('La captura de teclado no está disponible.');
          return;
        }
        const label = PROJECT_ACTION_LABELS[action] || action;
        btn.textContent = 'Pulsa una tecla…';
        input.captureKey((code) => {
          if (this.engine?.input) this.engine.input.blockGameInput = true;
          if (!code) { this.refreshBlankScene(); return; }
          const next = typeof game.updateActionBinding === 'function'
            ? game.updateActionBinding(action, { keys: [code] })
            : null;
          if (!next) {
            this.onToast('No se pudo actualizar la acción.');
            this.refreshBlankScene();
            return;
          }
          this._blankTreeEdited(`Tecla de ${label} actualizada.`, 'Escena: acción de teclado');
        });
      });
    }
    for (const select of body.querySelectorAll('[data-blank-action-pad]')) {
      select.addEventListener('change', () => {
        const action = select.dataset.blankActionPad;
        const buttons = select.value === '' ? [] : [Number(select.value)];
        const label = PROJECT_ACTION_LABELS[action] || action;
        const next = typeof game.updateActionBinding === 'function'
          ? game.updateActionBinding(action, { buttons })
          : null;
        if (!next) { this.refreshBlankScene(); return; }
        this._blankTreeEdited(`Mando de ${label} actualizado.`, 'Escena: acción de mando');
      });
    }
    for (const select of body.querySelectorAll('[data-blank-action-touch]')) {
      select.addEventListener('change', () => {
        const action = select.dataset.blankActionTouch;
        const label = PROJECT_ACTION_LABELS[action] || action;
        const next = typeof game.updateActionBinding === 'function'
          ? game.updateActionBinding(action, { touch: select.value })
          : null;
        if (!next) { this.refreshBlankScene(); return; }
        this._blankTreeEdited(`Control táctil de ${label} actualizado.`, 'Escena: acción táctil');
      });
    }

    // Cooperativo local: activar el segundo jugador, elegir su objeto y editar
    // sus propias acciones de movimiento y salto.
    body.querySelector('#blankCoopEnabled')?.addEventListener('change', () => {
      const check = body.querySelector('#blankCoopEnabled');
      if (!check || typeof game.setCoopEnabled !== 'function') return;
      game.setCoopEnabled(check.checked);
      this._blankTreeEdited(check.checked ? 'Segundo jugador activado.' : 'Segundo jugador desactivado.', 'Escena: cooperativo local');
    });
    body.querySelector('#blankCoopObject')?.addEventListener('change', () => {
      const select = body.querySelector('#blankCoopObject');
      if (!select) return;
      const ok = typeof game.setSecondControlledSprite === 'function' ? game.setSecondControlledSprite(select.value) : false;
      if (!ok && select.value) {
        this.onToast('Ese objeto no puede ser el jugador 2.');
        this.refreshBlankScene();
        return;
      }
      this._blankTreeEdited('Objeto del jugador 2 actualizado.', 'Escena: cooperativo local');
    });
    for (const btn of body.querySelectorAll('[data-blank-action2-key]')) {
      btn.addEventListener('click', () => {
        const action = btn.dataset.blankAction2Key;
        const input = this.engine?.input;
        if (!input || typeof input.captureKey !== 'function') {
          this.onToast('La captura de teclado no está disponible.');
          return;
        }
        const label = PROJECT_ACTION_LABELS[action] || action;
        btn.textContent = 'Pulsa una tecla…';
        input.captureKey((code) => {
          if (this.engine?.input) this.engine.input.blockGameInput = true;
          if (!code) { this.refreshBlankScene(); return; }
          const next = typeof game.updatePlayer2Binding === 'function'
            ? game.updatePlayer2Binding(action, { keys: [code] })
            : null;
          if (!next) {
            this.onToast('No se pudo actualizar la acción del jugador 2.');
            this.refreshBlankScene();
            return;
          }
          this._blankTreeEdited(`Tecla de ${label} del jugador 2 actualizada.`, 'Escena: acción del jugador 2');
        });
      });
    }
    for (const select of body.querySelectorAll('[data-blank-action2-pad]')) {
      select.addEventListener('change', () => {
        const action = select.dataset.blankAction2Pad;
        const buttons = select.value === '' ? [] : [Number(select.value)];
        const label = PROJECT_ACTION_LABELS[action] || action;
        const next = typeof game.updatePlayer2Binding === 'function'
          ? game.updatePlayer2Binding(action, { buttons })
          : null;
        if (!next) { this.refreshBlankScene(); return; }
        this._blankTreeEdited(`Mando de ${label} del jugador 2 actualizado.`, 'Escena: acción del jugador 2');
      });
    }
    for (const select of body.querySelectorAll('[data-blank-action2-touch]')) {
      select.addEventListener('change', () => {
        const action = select.dataset.blankAction2Touch;
        const label = PROJECT_ACTION_LABELS[action] || action;
        const next = typeof game.updatePlayer2Binding === 'function'
          ? game.updatePlayer2Binding(action, { touch: select.value })
          : null;
        if (!next) { this.refreshBlankScene(); return; }
        this._blankTreeEdited(`Control táctil de ${label} del jugador 2 actualizado.`, 'Escena: acción del jugador 2');
      });
    }
  }

  _onGraphSelect(node) {
    if (this.openState && this.rightTab === 'inspector') {
      const body = this._q('#studioRightBody');
      if (body) this._renderInspector(body);
    }
  }

  _onGraphEdited(label, key) {
    try { this.game?.setRuleGraph?.(this.graph.getState()); } catch (err) { /* reglas fuera del juego */ }
    this._recordHistory(label || 'Reglas: cambiar grafo', 'reglas', key || '');
    this.onLive?.();
  }

  _ruleValidationContext() {
    if (!this.isBlankProject() || typeof this.game?.getScene !== 'function') return {};
    let state = null;
    try { state = this.game.getScene(); } catch (err) { return {}; }
    if (!state || !Array.isArray(state.scenes)) return {};
    const active = state.scenes.find((s) => s.id === state.activeSceneId) || state.scenes[0] || null;
    const objects = [];
    for (const scene of state.scenes) {
      for (const obj of scene.objects || []) {
        objects.push({ id: obj.id, name: obj.name, sceneId: scene.id, sceneName: scene.name, visible: obj.visible !== false });
      }
    }
    return {
      sceneId: active?.id || '',
      sceneObjects: active ? active.objects.map((o) => ({ id: o.id, name: o.name, visible: o.visible !== false })) : [],
      allObjects: objects,
      objects,
      scenes: state.scenes.map((s) => ({ id: s.id, name: s.name })),
      prefabs: (state.prefabs || []).map((p) => ({ id: p.id, name: p.name })),
      controlledId: active?.controlledId || '',
    };
  }

  _ruleFieldsHtml(node) {
    const cfg = normalizeRuleConfig(node.kind, node.config);
    const field = (label, control) => `<div class="field-row studio-rule-field"><label>${esc(label)}</label>${control}</div>`;
    const numInput = (key, label, step = '0.1') => field(label, `<input type="number" step="${step}" data-rule-field="${key}" value="${esc(cfg[key])}" data-focusable>`);
    const textInput = (key, label, placeholder = '') => field(label, `<input type="text" maxlength="30" data-rule-field="${key}" value="${esc(cfg[key])}" placeholder="${esc(placeholder)}" data-focusable>`);
    const selectInput = (key, label, options, placeholder = '') => {
      const list = [];
      if (placeholder) list.push({ value: '', label: placeholder });
      for (const opt of options) list.push(opt);
      if (cfg[key] && !list.some((o) => o.value === cfg[key])) list.push({ value: cfg[key], label: `${cfg[key]} (actual)` });
      return field(label, `<select data-rule-field="${key}" data-focusable>${list.map((o) => `<option value="${esc(o.value)}"${o.value === cfg[key] ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`);
    };
    const ctx = this._ruleValidationContext();
    const objects = ctx.objects || [];
    const objectOptions = objects.map((o) => ({ value: o.id, label: `${o.name || o.id} · ${o.id}${o.sceneName ? ` (${o.sceneName})` : ''}` }));
    const prefabs = ctx.prefabs || [];
    const scenes = ctx.scenes || [];
    switch (node.kind) {
      case 'event_start':
        return '<p class="muted">Se ejecuta una vez al comenzar la escena o la prueba.</p>';
      case 'event_input':
        return selectInput('action', 'Acción', PROJECT_ACTIONS.map((a) => ({ value: a, label: PROJECT_ACTION_LABELS[a] || a })));
      case 'event_contact':
        return `${selectInput('target', 'Objeto objetivo', objectOptions, 'Elige un objeto')}
          ${objects.length ? '<p class="muted">Se activa al tocar ese objeto con el objeto controlado.</p>' : '<p class="muted">Crea antes un objeto en Escena para elegir el objetivo.</p>'}`;
      case 'event_timer':
        return `${numInput('seconds', 'Segundos', '0.1')}
          <label class="studio-rule-check"><input type="checkbox" data-rule-field="repeat"${cfg.repeat ? ' checked' : ''} data-focusable> Repetir cada vez</label>`;
      case 'condition_variable':
        return `${textInput('variable', 'Variable', 'puntos')}
          ${selectInput('op', 'Comparación', RULE_OPERATORS.map((op) => ({ value: op, label: `${op} (${RULE_OPERATOR_LABELS[op] || op})` })))}
          ${numInput('value', 'Valor', '1')}`;
      case 'action_move':
        return `${selectInput('target', 'Objeto', [{ value: '@controlled', label: 'Objeto controlado' }, ...objectOptions])}
          ${numInput('dx', 'Desplazamiento X')}
          ${numInput('dy', 'Desplazamiento Y')}`;
      case 'action_score':
        return `${textInput('variable', 'Variable', 'puntos')}
          ${numInput('amount', 'Cantidad', '1')}`;
      case 'action_spawn_prefab':
        return `${selectInput('prefab', 'Prefab', prefabs.map((p) => ({ value: p.id, label: `${p.name || p.id} · ${p.id}` })), 'Elige un prefab')}
          ${numInput('dx', 'Desfase X desde el controlado')}
          ${numInput('dy', 'Desfase Y desde el controlado')}
          ${prefabs.length ? '' : '<p class="muted">Crea antes un prefab en Escena → Prefabs.</p>'}`;
      case 'action_change_scene':
        return `${selectInput('scene', 'Escena de destino', scenes.map((s) => ({ value: s.id, label: `${s.name || s.id} · ${s.id}` })), 'Elige una escena')}`;
      default: {
        // Nodos visuales aportados por extensiones locales.
        const fields = ruleNodeFields(node.kind);
        if (!fields.length) return '';
        return fields.map((item) => {
          const label = item.label || item.name;
          if (item.type === 'number') {
            const min = item.min !== undefined ? ` min="${esc(item.min)}"` : '';
            const max = item.max !== undefined ? ` max="${esc(item.max)}"` : '';
            const step = item.step !== undefined ? item.step : 1;
            return field(label, `<input type="number" step="${esc(step)}"${min}${max} data-rule-field="${esc(item.name)}" value="${esc(cfg[item.name])}" data-focusable>`);
          }
          if (item.type === 'checkbox') {
            return `<label class="studio-rule-check"><input type="checkbox" data-rule-field="${esc(item.name)}"${cfg[item.name] ? ' checked' : ''} data-focusable> ${esc(label)}</label>`;
          }
          if (item.type === 'select') return selectInput(item.name, label, item.options || []);
          return textInput(item.name, label, item.placeholder || '');
        }).join('');
      }
    }
  }

  _bindRuleControls(body, node) {
    for (const el of body.querySelectorAll('[data-rule-field]')) {
      el.addEventListener('change', () => {
        const key = el.dataset.ruleField;
        const value = el.type === 'checkbox' ? !!el.checked : (el.type === 'number' ? Number(el.value) : el.value);
        const updated = this.graph?.updateRuleConfig?.(node.id, { [key]: value });
        if (!updated) return;
        this.onLive?.();
        if (this.openState && this.rightTab === 'inspector') this._renderInspector(body);
      });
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
      layers: serialized.layers || null,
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
      actions: this._cloneJson(() => (typeof this.game?.getActionBindings === 'function' ? this.game.getActionBindings() : null)),
      actions2: this._cloneJson(() => (typeof this.game?.getPlayer2Bindings === 'function' ? this.game.getPlayer2Bindings() : null)),
      coop: typeof this.game?.isCoopEnabled === 'function' ? this.game.isCoopEnabled() : false,
      resources: this._cloneJson(() => (this.resourceLibrary ? this.resourceLibrary.toJSON() : null)),
      blankScene: this._cloneJson(() => (this.isBlankProject() && typeof this.game?.getScene === 'function' ? this.game.getScene() : null)),
      dialogues: this._cloneJson(() => (this.isBlankProject() && typeof this.game?.getDialogues === 'function' ? this.game.getDialogues() : null)),
      dialogueLocale: this.isBlankProject() && typeof this.game?.getDialogueLocale === 'function' ? this.game.getDialogueLocale() : '',
      particlePresets: this._cloneJson(() => (typeof this.game?.getParticlePresets === 'function' ? this.game.getParticlePresets() : null)),
      animationMachines: this._cloneJson(() => (this.isBlankProject() && typeof this.game?.getAnimationMachines === 'function' ? this.game.getAnimationMachines() : null)),
      ui: this.editor ? {
        layout: this.editor.uiLayoutText,
        hudTargets: [...(this.editor.hudTargets || [])],
        theme: this.ui?.theme || null,
      } : null,
      shaderGraph: this._cloneJson(() => this.shaderGraph?.getState?.()),
      graph: this._cloneJson(() => this.graph?.getState?.()),
      rig: this._cloneJson(() => this.editor?.rigLab?.toProjectJSON?.()),
      extensions: this._cloneJson(() => normalizeProjectExtensions(this.extensionState)),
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
    if (typeof world.loadLayers === 'function') world.loadLayers(map.layers || null);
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
    const buildings = Array.isArray(map.buildings) && g.buildings ? map.buildings : null;
    if (buildings) {
      const wanted = new Set(buildings.map((b) => `${b.kind}@${b.tx | 0},${b.ty | 0}`));
      for (const [id, rec] of [...g.buildings]) {
        if (!wanted.has(`${rec.kind}@${rec.tx},${rec.ty}`)) {
          g._removeBuilding?.(id);
          resourcesDirty = true;
        }
      }
    }
    if (Array.isArray(map.removedResources) && g.removedResources) {
      const next = new Set(map.removedResources.map(String));
      let changed = next.size !== g.removedResources.size;
      if (!changed) for (const k of next) if (!g.removedResources.has(k)) { changed = true; break; }
      if (changed) {
        g.removedResources = next;
        resourcesDirty = true;
      }
    }
    if (resourcesDirty && g.ecs) {
      const r = g.ecs.component?.('resource');
      if (r) {
        for (const set of [...(g.chunkResources?.values?.() || [])]) {
          for (const id of set) {
            if (!g.ecs.alive[id]) continue;
            const tx = r.tx[id], ty = r.ty[id];
            g.occupancy?.delete?.(`${tx},${ty}`);
            g.claimedResources?.delete?.(id);
            g.ecs.destroy(id);
          }
        }
        g.chunkResources?.clear?.();
      }
    }
    if (buildings && typeof g._createBuilding === 'function') {
      const have = new Set([...g.buildings.values()].map((rec) => `${rec.kind}@${rec.tx},${rec.ty}`));
      for (const b of buildings) {
        const key = `${b.kind}@${b.tx | 0},${b.ty | 0}`;
        if (have.has(key) || !g.data.buildings[b.kind]) continue;
        g._createBuilding(b.kind, b.tx | 0, b.ty | 0, b.opened | 0, false);
        have.add(key);
      }
    }
    if (resourcesDirty && typeof g._spawnResourcesForChunk === 'function') {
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
    if (snapshot.extensions) {
      this.extensionState = normalizeProjectExtensions(snapshot.extensions);
      if (typeof this._applyExtensionRuntime === 'function') this._applyExtensionRuntime();
    }
    if (snapshot.map) this._applyHistoryMap(snapshot.map);
    if (snapshot.data) this._applyHistoryData(snapshot.data);
    if (snapshot.actions && typeof this.game?.setActionBindings === 'function') {
      try { this.game.setActionBindings(snapshot.actions); }
      catch (err) { this.log(`No se pudieron restaurar las acciones: ${err.message}`, 'err'); }
    }
    if (snapshot.actions2 && typeof this.game?.setPlayer2Bindings === 'function') {
      try { this.game.setPlayer2Bindings(snapshot.actions2); }
      catch (err) { this.log(`No se pudieron restaurar las acciones del jugador 2: ${err.message}`, 'err'); }
    }
    if (typeof snapshot.coop === 'boolean' && typeof this.game?.setCoopEnabled === 'function') {
      try { this.game.setCoopEnabled(snapshot.coop, { ensurePlayer: false }); }
      catch (err) { this.log(`No se pudo restaurar el cooperativo: ${err.message}`, 'err'); }
    }
    if (snapshot.resources && typeof snapshot.resources === 'object') {
      this.resourceLibrary = new ResourceLibrary(snapshot.resources);
      this._syncAudioLibrary();
      if (this.openState && this.rightTab === 'resources') {
        const body = this._q('#studioRightBody');
        if (body) this._renderResources(body);
      }
    }
    if (snapshot.blankScene && this.isBlankProject() && typeof this.game?.applyScene === 'function') {
      try { this.game.applyScene(snapshot.blankScene); }
      catch (err) { this.log(`No se pudo restaurar la escena 2D: ${err.message}`, 'err'); }
    }
    if (snapshot.dialogues && this.isBlankProject() && typeof this.game?.setDialogues === 'function') {
      try {
        this.game.setDialogues(snapshot.dialogues);
        if (this.dialogueEditor?.isOpen()) this.dialogueEditor.setState(snapshot.dialogues);
      } catch (err) {
        this.log(`No se pudieron restaurar los diálogos: ${err.message}`, 'err');
      }
    }
    if (this.isBlankProject() && typeof this.game?.setDialogueLocale === 'function' && snapshot.dialogueLocale !== undefined) {
      try { this.game.setDialogueLocale(snapshot.dialogueLocale || ''); }
      catch (err) { /* idioma opcional */ }
    }
    if (snapshot.particlePresets && typeof this.game?.setParticlePresets === 'function') {
      try { this.game.setParticlePresets(snapshot.particlePresets); }
      catch (err) { /* partículas opcionales */ }
    }
    if (snapshot.animationMachines && this.isBlankProject() && typeof this.game?.setAnimationMachines === 'function') {
      try { this.game.setAnimationMachines(snapshot.animationMachines); }
      catch (err) { this.log(`No se pudieron restaurar las máquinas de animación: ${err.message}`, 'err'); }
    }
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
    if (snapshot.graph) {
      try {
        this.graph?.setState(snapshot.graph);
        this.game?.setRuleGraph?.(this.graph?.getState ? this.graph.getState() : snapshot.graph);
      } catch (err) {
        this.log(`No se pudo restaurar el grafo de reglas: ${err.message}`, 'err');
      }
    }
    if (Object.prototype.hasOwnProperty.call(snapshot, 'rig') && this.editor?.rigLab) {
      try {
        if (snapshot.rig) this.editor.rigLab.fromProjectJSON(snapshot.rig);
        else this.editor.rigLab.resetProjectSkeleton();
      } catch (err) {
        this.log(`No se pudo restaurar el RigLab: ${err.message}`, 'err');
      }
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
    if (this.testSession?.active) this.stopTest();
    const done = this.history?.undo();
    if (!done) { this.onToast('Nada que deshacer.'); return false; }
    this.log(`Deshecho: ${done.label} (${done.domain}).`, 'warn');
    this.onToast(`Deshecho: ${done.label}.`);
    this.onApplied?.(`Deshecho: ${done.label}`, done.domain);
    if (this.openState) this.onLive();
    return true;
  }

  redo() {
    if (this.testSession?.active) this.stopTest();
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
        if (this.testSession?.active) this.stopTest();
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
    const ruleState = typeof this.game.getRuleState === 'function' ? this.game.getRuleState() : null;
    const hasRules = [...this.graph.nodes.values()].some((n) => isRuleNodeKind(n.kind));
    const ruleValidation = hasRules && this.graph?.validateRules ? this.graph.validateRules() : null;
    if (ruleState?.active && this.graph?.setActiveNodes) this.graph.setActiveNodes(ruleState.activeNodeIds || []);
    else if (this.graph?.setActiveNodes) this.graph.setActiveNodes([]);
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
    const ruleIssues = ruleValidation?.issues?.length || 0;
    set('studioGraphInfo', `${this.graph.nodes.size} nodos · ${this.graph.edges.length} conexiones${ruleIssues ? ` · ${ruleIssues} regla${ruleIssues === 1 ? '' : 's'} por corregir` : ''}${ruleState?.active ? ` · ${ruleState.activeNodeIds?.length || 0} activos` : ''}`);
    if (this.isBlankProject()) {
      const sprites = this.game.testing && this.game.testSandbox
        ? (this.game.testSandbox.scene?.sprites?.length || 0)
        : (this.game.scene?.sprites?.length || 0);
      const label = this.game.testing ? 'prueba 2D' : 'escena 2D';
      set('studioViewportInfo', `${label} · ${sprites} sprite${sprites === 1 ? '' : 's'} · ${Math.round(this.engine.fps || 60)} FPS · ${this.engine.renderer?.drawCalls || 0} draw calls`);
    } else {
      set('studioViewportInfo', `${Math.round(this.engine.fps || 60)} FPS · ${this.engine.renderer?.drawCalls || 0} draw calls · ${this.engine.stream?.stats.loaded || 0} chunks`);
    }
    if (this.rightTab === 'inspector' && this.openState) {
      // refresco ligero del inspector sin tocar el foco de los inputs
      const live = this._q('#studioInspectorLive');
      if (live) live.textContent = this._nodeLiveText(this.graph.selectedNode());
    }
    this._refreshTestBar();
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
    const extHtml = typeof this._extensionInspectorHtml === 'function' ? this._extensionInspectorHtml() : '';
    if (!node) {
      body.innerHTML = `<p class="muted">Selecciona un nodo del grafo de la izquierda.</p>${extHtml}`;
      if (typeof this._bindExtensionInspector === 'function') this._bindExtensionInspector(body);
      return;
    }
    const edges = this.graph.edges.filter((e) => e.a === node.id || e.b === node.id).length;
    const stats = this._nodeLiveText(node);
    const meta = isRuleNodeKind(node.kind) ? ruleNodeMeta(node.kind) : null;
    const ruleValidation = this.graph.validation || (this.graph.validateRules ? this.graph.validateRules() : null);
    const ruleIssues = ruleValidation?.issues || [];
    body.innerHTML = `
      <div class="studio-insp-head">
        <span class="studio-node-dot" style="background:${meta?.color || (node.kind === 'custom' ? '#b8e5cf' : 'var(--forest)')}"></span>
        <div><strong>${esc(node.title)}</strong><small>${esc(meta ? `${meta.label} · ${node.kind}` : node.kind)} · nodo ${esc(node.id)}</small></div>
      </div>
      <div class="studio-insp-section">
        <h3>En vivo</h3>
        <p id="studioInspectorLive" class="studio-live-value">${esc(stats)}</p>
        <div class="stat-line"><span>Conexiones</span><b>${edges}</b></div>
        <div class="stat-line"><span>Posición en grafo</span><b>${Math.round(node.x)}, ${Math.round(node.y)}</b></div>
      </div>
      ${ruleIssues.length ? `<div class="studio-insp-section" id="studioRuleValidation">
        <h3>Reglas · ${ruleIssues.length} aviso${ruleIssues.length === 1 ? '' : 's'}</h3>
        <ul class="studio-rule-issues">${ruleIssues.slice(0, 8).map((it) => `<li${it.nodeId === node.id ? ' class="current"' : ''}>${esc(it.message)}</li>`).join('')}</ul>
      </div>` : ''}
      ${meta ? `<div class="studio-insp-section" id="studioRuleConfig">
        <h3>${esc(meta.category === 'event' ? 'Evento' : meta.category === 'condition' ? 'Condición' : 'Acción')} · ${esc(meta.label)}</h3>
        <p class="muted">${esc(meta.description)}</p>
        ${this._ruleFieldsHtml(node)}
        <p class="muted">${esc(ruleNodeSummary(node))}</p>
      </div>` : ''}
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
      ${extHtml}
    `;
    if (meta) this._bindRuleControls(body, node);
    if (typeof this._bindExtensionInspector === 'function') this._bindExtensionInspector(body);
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
      const renamed = this.graph.renameNode ? this.graph.renameNode(node.id, title) : node;
      if (!this.graph.renameNode) {
        node.title = title;
        this.graph.refresh();
      }
      this.graph.select(node.id);
      this.onToast(`Nodo renombrado: ${renamed?.title || title}`);
      this.onLive();
    });
  }

  _syncEngineCodeUi() {
    const ta = this._q('#engineCode');
    if (ta && ta.value !== this.engineCode.code) {
      ta.value = this.engineCode.code;
      this._engineDebugPanel?.refreshGutter();
    }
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

  // Vincula un error del Código del motor con su línea exacta en el editor:
  // la selecciona y la muestra aunque el panel IA se haya vuelto a dibujar.
  _highlightEngineCodeLine(info) {
    const line = Number(info && info.line) || 0;
    if (!line) return;
    this._engineDebugPendingLine = line;
    if (!this.openState || this.rightTab !== 'ia' || !this._engineDebugPanel) return;
    this._engineDebugPanel.highlightLine(line);
    const status = this._q('#engineCodeStatus');
    if (status) {
      const file = info.file || ENGINE_CODE_FILE;
      status.textContent = `error ${file}:${line}${info.col ? ':' + info.col : ''} · ${info.message || 'fallo'}`;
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

  _aiFlowRequest(providerId, messages) {
    const flow = this.aiFlow;
    if (!flow || flow.connection !== 'manual') {
      const bridge = this.aiBridge;
      if (!bridge || typeof bridge.chat !== 'function') return Promise.reject(new Error('El puente /api/ai no está disponible.'));
      return bridge.chat(providerId, messages);
    }
    if (this._flowManualPending) {
      const prev = this._flowManualPending;
      this._flowManualPending = null;
      try { prev.reject(new Error('Petición manual reemplazada.')); } catch (err) { /* ignorar */ }
    }
    return new Promise((resolve, reject) => {
      const provider = this.aiBridge?.getProvider?.(providerId);
      this._flowManualPending = { resolve, reject, providerId, messages };
      this._flowManualPrompt = buildManualFlowPrompt(messages, provider?.name || 'FreeBuff');
      this._flowManualCopyStatus = '';
      this._refreshAiFlow();
    });
  }

  _cancelFlowManual(reason = 'Flujo detenido.') {
    const pending = this._flowManualPending;
    this._flowManualPending = null;
    this._flowManualPrompt = '';
    this._flowManualCopyStatus = '';
    if (pending) {
      try { pending.reject(new Error(reason)); } catch (err) { /* ignorar */ }
    }
  }

  _clearFlowManual() {
    this._cancelFlowManual('Petición manual cancelada.');
  }

  _submitFlowManualResponse() {
    const pending = this._flowManualPending;
    const ta = this._q('#flowManualResponse');
    const textValue = String(ta?.value ?? '').trim();
    if (!pending) {
      this.onToast('No hay ninguna petición pendiente de respuesta.');
      return false;
    }
    if (!textValue) {
      this.onToast('Pega primero la respuesta JSON de la IA.');
      ta?.focus();
      return false;
    }
    this._flowManualPending = null;
    this._flowManualPrompt = '';
    this._flowManualCopyStatus = '';
    if (ta) ta.value = '';
    pending.resolve(textValue);
    this._refreshAiFlow();
    return true;
  }

  _selectFlowPrompt(el) {
    if (!el) return;
    try { el.focus(); el.select(); } catch (err) { /* ignorar */ }
  }

  // Trabajos externos del planificador: la app los detecta y ejecuta sus
  // órdenes con el mismo ejecutor y bitácora que el Flujo IA.
  syncExternalJobs(jobs) {
    return syncExternalJobsState(this, jobs);
  }

  runExternalJobOrder(order) {
    const res = executeExternalJobOrder(this, order);
    return res.outcome;
  }

  _externalJobStatusLabel(status) {
    return { open: 'en curso', done: 'terminado', error: 'con error' }[status] || String(status || '');
  }

  _renderExternalJobsInto(container) {
    if (!container) return;
    container.innerHTML = '';
    if (!(this.externalJobs instanceof Map) || !this.externalJobs.size) return;
    const jobs = [...this.externalJobs.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    for (const job of jobs) {
      const card = document.createElement('div');
      card.className = `flow-step flow-external-job ${job.status === 'error' ? 'error' : job.status === 'done' ? 'ok' : 'ejecutando'}`;
      const head = document.createElement('div');
      head.className = 'flow-step-head';
      const title = document.createElement('strong');
      title.textContent = `Trabajo externo #${job.id}`;
      const state = document.createElement('span');
      state.className = `pill${job.status === 'done' ? ' good' : job.status === 'error' ? ' bad' : ''}`;
      state.textContent = this._externalJobStatusLabel(job.status);
      const time = document.createElement('small');
      time.textContent = fmtTime(job.finishedAt || job.createdAt);
      head.append(title, state, time);
      card.appendChild(head);
      const objective = document.createElement('p');
      objective.className = 'flow-step-reply';
      objective.textContent = `Objetivo: ${job.objective || '(sin objetivo)'}`;
      card.appendChild(objective);
      if (job.version?.name) {
        const ver = document.createElement('div');
        ver.className = 'flow-step-saved';
        ver.textContent = `Versión previa: ${job.version.name}`;
        card.appendChild(ver);
      }
      for (const ev of (job.events || []).slice(-4)) {
        const row = document.createElement('div');
        row.className = `flow-external-event ${ev.kind === 'ok' ? 'ok' : ev.kind === 'err' ? 'err' : ev.kind === 'warn' ? 'warn' : ''}`;
        row.textContent = `${fmtTime(ev.ts)} · ${ev.text}`;
        card.appendChild(row);
      }
      for (const step of job.steps || []) card.appendChild(this._flowStepEl(step));
      container.appendChild(card);
    }
  }

  _flowStateLabel(state) {
    return { idle: 'Listo', running: 'Ejecutando', paused: 'Pausado', done: 'Terminado', stopped: 'Detenido', error: 'Error' }[state] || String(state || 'Listo');
  }

  _flowStepStatusLabel(status) {
    return { pensando: 'consultando IA', ejecutando: 'ejecutando', ok: 'ok', parcial: 'con errores', error: 'error' }[status] || String(status || '');
  }

  _refreshFlowProviderStatus() {
    const el = this._q('#flowProviderStatus');
    if (!el || !this.aiFlow) return;
    const provider = this.aiBridge?.getProvider?.(this.aiFlow.provider);
    if (!provider) { el.textContent = ''; return; }
    if (this.aiFlow.connection === 'manual') {
      el.textContent = `Sin clave ni URL: ${provider.name} responde en su app. Copia el prompt, pégalo en ${provider.name} y trae aquí su respuesta JSON.`;
      return;
    }
    if (!this._flowAiStatus) { el.textContent = `Proveedor ${provider.name}: comprobando /api/ai…`; return; }
    const st = this._flowAiStatus;
    if (!st.ok || !st.providers) {
      el.textContent = `${provider.name}: sin respuesta de /api/ai. Configura ${provider.env} en el servidor o usa el modo manual sin clave ni URL.`;
      return;
    }
    const info = st.providers[provider.id];
    el.textContent = info?.configured
      ? `${provider.name}: listo en /api/ai.`
      : `${provider.name}: sin configurar en el servidor (${provider.env}). Puedes usar el modo manual sin clave ni URL.`;
  }

  _flowStepEl(step) {
    const card = document.createElement('div');
    card.className = `flow-step ${step.status || 'pensando'}`;
    const head = document.createElement('div');
    head.className = 'flow-step-head';
    const title = document.createElement('strong');
    title.textContent = `Paso ${step.n}`;
    const state = document.createElement('span');
    state.className = `pill${step.status === 'ok' ? ' good' : step.status === 'error' ? ' bad' : ''}`;
    state.textContent = this._flowStepStatusLabel(step.status);
    const time = document.createElement('small');
    time.textContent = fmtTime(step.finishedAt || step.startedAt);
    head.append(title, state, time);
    card.appendChild(head);
    if (step.status === 'pensando') {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = `Consultando a ${this.aiFlow.providerName(step.provider || this.aiFlow.provider)}…`;
      card.appendChild(p);
    }
    if (step.reply) {
      const p = document.createElement('p');
      p.className = 'flow-step-reply';
      p.textContent = step.reply;
      card.appendChild(p);
    }
    if (step.error) {
      const p = document.createElement('p');
      p.className = 'flow-step-error';
      p.textContent = step.error;
      card.appendChild(p);
    }
    if (Array.isArray(step.results) && step.results.length) {
      const list = document.createElement('div');
      list.className = 'flow-results';
      for (const r of step.results) {
        const row = document.createElement('div');
        row.className = `flow-result ${r.ok ? 'ok' : 'err'}`;
        const line = document.createElement('div');
        const cmd = document.createElement('code');
        cmd.textContent = r.command || 'orden';
        const status = document.createElement('b');
        status.textContent = r.ok ? ' OK' : ' ERROR';
        line.append(cmd, status);
        if (r.message) line.appendChild(document.createTextNode(` · ${r.message}`));
        row.appendChild(line);
        if (r.line) {
          const raw = document.createElement('div');
          raw.className = 'flow-result-line';
          raw.textContent = `> ${r.line}`;
          row.appendChild(raw);
        }
        const change = describeFlowChange(r.changed);
        if (change) {
          const changed = document.createElement('div');
          changed.className = 'flow-result-change';
          changed.textContent = `Cambió: ${change}`;
          row.appendChild(changed);
        }
        list.appendChild(row);
      }
      card.appendChild(list);
    }
    if (Array.isArray(step.changes) && step.changes.length) {
      const changes = document.createElement('div');
      changes.className = 'flow-step-changes';
      changes.textContent = `Cambios del paso: ${step.changes.join(' · ')}`;
      card.appendChild(changes);
    }
    if (step.saved) {
      const saved = document.createElement('div');
      saved.className = 'flow-step-saved';
      saved.textContent = 'Proyecto guardado tras este paso.';
      card.appendChild(saved);
    }
    return card;
  }

  _refreshAiFlow() {
    if (!this.openState || this.rightTab !== 'flow') return;
    const body = this._q('#studioRightBody');
    const flow = this.aiFlow;
    if (!body || !flow) return;
    const manual = flow.connection === 'manual';
    const pending = !!this._flowManualPending;
    const stateEl = body.querySelector('#flowState');
    if (stateEl) {
      stateEl.textContent = pending && flow.state === 'running' ? 'Esperando respuesta' : this._flowStateLabel(flow.state);
      stateEl.className = `pill${flow.state === 'running' || flow.state === 'done' || (pending && flow.state === 'running') ? ' good' : flow.state === 'error' ? ' bad' : ''}`;
    }
    const modeEl = body.querySelector('#flowMode');
    if (modeEl) {
      if (modeEl.value !== flow.connection) modeEl.value = flow.connection;
      modeEl.disabled = flow.active;
    }
    const providerEl = body.querySelector('#flowProvider');
    if (providerEl) {
      if (providerEl.value !== flow.provider) providerEl.value = flow.provider;
      providerEl.disabled = flow.active;
    }
    const startBtn = body.querySelector('#flowStart');
    const pauseBtn = body.querySelector('#flowPause');
    const resumeBtn = body.querySelector('#flowResume');
    const stopBtn = body.querySelector('#flowStop');
    if (startBtn) startBtn.disabled = flow.active;
    if (pauseBtn) pauseBtn.disabled = flow.state !== 'running';
    if (resumeBtn) resumeBtn.disabled = flow.state !== 'paused';
    if (stopBtn) stopBtn.disabled = !flow.active;
    const progress = body.querySelector('#flowProgress');
    if (progress) {
      const parts = [`${flow.steps.length} paso${flow.steps.length === 1 ? '' : 's'}`, this._flowStateLabel(flow.state), flow.providerName(flow.provider)];
      if (pending && flow.state === 'running') parts.push('esperando respuesta');
      if (flow.version?.name) parts.push(`versión: ${flow.version.name}`);
      progress.textContent = flow.state === 'idle' && !flow.steps.length ? 'Sin iniciar.' : parts.join(' · ');
    }
    const reasonEl = body.querySelector('#flowReason');
    if (reasonEl) {
      reasonEl.style.display = flow.reason ? '' : 'none';
      reasonEl.textContent = flow.reason ? `Estado: ${flow.reason}` : '';
    }
    const manualBox = body.querySelector('#flowManualBox');
    if (manualBox) manualBox.classList.toggle('hidden', !manual);
    if (manual) {
      const nameEl = body.querySelector('#flowManualProvider');
      if (nameEl) nameEl.textContent = flow.providerName(flow.provider);
      const promptEl = body.querySelector('#flowManualPrompt');
      const nextPrompt = this._flowManualPrompt || '';
      if (promptEl && promptEl.value !== nextPrompt) promptEl.value = nextPrompt;
      const hintEl = body.querySelector('#flowManualHint');
      if (hintEl) {
        let hint = 'Escribe el objetivo y pulsa Iniciar flujo: aquí aparecerá el primer prompt listo para copiar.';
        if (pending) hint = `Esperando respuesta de ${flow.providerName(flow.provider)}. Copia el prompt, pégalo en ${flow.providerName(flow.provider)} y pega aquí su respuesta JSON.`;
        else if (flow.state === 'running') hint = 'Preparando el siguiente prompt…';
        else if (flow.state === 'paused') hint = 'Flujo pausado. Reanuda para pedir el siguiente paso.';
        else if (flow.state === 'done') hint = 'Flujo terminado.';
        else if (flow.state === 'stopped') hint = 'Flujo detenido.';
        hintEl.textContent = hint;
      }
      const copyBtn = body.querySelector('#flowManualCopy');
      if (copyBtn) copyBtn.disabled = !nextPrompt;
      const copyStatus = body.querySelector('#flowManualCopyStatus');
      if (copyStatus) copyStatus.textContent = this._flowManualCopyStatus || '';
      const responseEl = body.querySelector('#flowManualResponse');
      if (responseEl) responseEl.disabled = !pending;
      const sendBtn = body.querySelector('#flowManualSend');
      if (sendBtn) sendBtn.disabled = !pending;
    }
    const eventsEl = body.querySelector('#flowEvents');
    if (eventsEl) {
      eventsEl.innerHTML = '';
      const events = flow.events.slice(-6);
      if (!events.length) {
        const p = document.createElement('div');
        p.className = 'muted';
        p.textContent = 'Sin eventos todavía.';
        eventsEl.appendChild(p);
      } else {
        for (const ev of events) {
          const row = document.createElement('div');
          row.className = ev.kind === 'ok' ? 'ok' : ev.kind === 'err' ? 'err' : ev.kind === 'warn' ? 'warn' : '';
          row.textContent = `${fmtTime(ev.ts)} · ${ev.text}`;
          eventsEl.appendChild(row);
        }
        eventsEl.scrollTop = eventsEl.scrollHeight;
      }
    }
    const extHost = body.querySelector('#flowExternalJobs');
    if (extHost) this._renderExternalJobsInto(extHost);
    const logEl = body.querySelector('#flowLog');
    if (logEl) {
      logEl.innerHTML = '';
      if (!flow.steps.length) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'La bitácora aparecerá aquí paso a paso, con estado, mensaje y qué cambió.';
        logEl.appendChild(p);
      } else {
        for (const step of flow.steps) logEl.appendChild(this._flowStepEl(step));
        logEl.scrollTop = logEl.scrollHeight;
      }
    }
    this._refreshFlowProviderStatus();
  }

  _renderAiFlow(body) {
    const flow = this.aiFlow;
    if (!flow) { body.innerHTML = '<p class="muted">Flujo IA no disponible.</p>'; return; }
    if (this._aiConnectCard?.dispose) this._aiConnectCard.dispose();
    this._aiConnectCard = null;
    const providers = this.aiBridge?.providers || [];
    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>FLUJO IA</strong><small>Objetivo completo sin estar pendiente</small></div>
        <span class="pill" id="flowState">${esc(this._flowStateLabel(flow.state))}</span>
      </div>
      <p class="muted">Escribe un objetivo y lánzalo: el motor crea una versión antes de empezar, envía el objetivo, el estado compacto del proyecto y el catálogo de la consola a la IA configurada, ejecuta cada orden en la consola o el puente de IA, le devuelve los resultados y repite hasta terminar o llegar al límite. Guarda el proyecto tras cada paso y se pausa si los errores se repiten. Con la conexión manual no necesitas clave ni URL: eliges FreeMilk o FreeBuff, copias el prompt en su app y pegas aquí su respuesta JSON.</p>
      <div class="field-row"><label>Objetivo</label><textarea id="flowObjective" class="json-editor" style="min-height:92px" spellcheck="false" placeholder="Ej.: Crea un nivel con una puerta, un objeto interactivo, un ítem nuevo y un script que lo use todo.">${esc(flow.draftObjective || flow.objective || '')}</textarea></div>
      <div class="field-row"><label>IA</label><select id="flowProvider" aria-label="IA del flujo">${providers.map((p) => `<option value="${esc(p.id)}"${p.id === flow.provider ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      <div class="field-row"><label>Conexión</label><select id="flowMode" aria-label="Modo de conexión del flujo">
        <option value="api"${flow.connection === 'api' ? ' selected' : ''}>Directa con /api/ai (URL y clave en el servidor)</option>
        <option value="manual"${flow.connection === 'manual' ? ' selected' : ''}>Manual sin clave ni URL (vincular FreeMilk o FreeBuff copiando y pegando)</option>
      </select></div>
      <p class="muted" id="flowProviderStatus">Proveedor: comprobando /api/ai…</p>
      <div id="flowManualBox" class="flow-manual hidden">
        <div class="studio-ai-title"><span class="studio-live-dot"></span> Vincular con <span id="flowManualProvider">FreeBuff</span> · sin clave ni URL</div>
        <p class="muted" id="flowManualHint">Escribe el objetivo y pulsa Iniciar flujo: aquí aparecerá el primer prompt listo para copiar.</p>
        <textarea id="flowManualPrompt" class="json-editor" readonly style="min-height:150px;font-size:9px" spellcheck="false" placeholder="Aquí aparecerá el prompt para pegar en FreeMilk o FreeBuff."></textarea>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="flowManualCopy" data-focusable>Copiar prompt</button>
          <span class="muted" id="flowManualCopyStatus"></span>
        </div>
        <div class="field-row"><label>Respuesta</label><textarea id="flowManualResponse" class="json-editor" style="min-height:96px;font-size:9px" spellcheck="false" placeholder='Pega aquí la respuesta JSON de la IA: {"reply":"...","commands":[...],"done":false}'></textarea></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="flowManualSend" data-focusable>Enviar respuesta</button>
          <span class="muted">El motor ejecuta las órdenes, guarda y pide el siguiente paso solo.</span>
        </div>
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="flowStart" data-focusable>Iniciar flujo</button>
        <button type="button" class="btn ghost small" id="flowPause" data-focusable>Pausar</button>
        <button type="button" class="btn ghost small" id="flowResume" data-focusable>Reanudar</button>
        <button type="button" class="btn ghost small" id="flowStop" data-focusable>Detener</button>
      </div>
      <div class="tool-row"><span class="muted" id="flowProgress">Sin iniciar.</span></div>
      <p class="muted flow-reason" id="flowReason" style="display:none"></p>
      <div id="flowEvents" class="log-list" style="max-height:110px" aria-live="polite"></div>
      <div id="flowExternalJobs" class="flow-external-jobs"></div>
      <div id="flowLog" class="flow-log" aria-live="polite"></div>
      <div id="flowAiConnect"></div>
    `;
    const objEl = body.querySelector('#flowObjective');
    objEl?.addEventListener('input', () => { flow.draftObjective = objEl.value; });
    const providerEl = body.querySelector('#flowProvider');
    providerEl?.addEventListener('change', () => {
      flow.provider = providerEl.value;
      this._refreshAiFlow();
    });
    const modeEl = body.querySelector('#flowMode');
    modeEl?.addEventListener('change', () => {
      if (!flow.setConnection(modeEl.value)) {
        modeEl.value = flow.connection;
        return;
      }
      this._refreshAiFlow();
    });
    body.querySelector('#flowStart')?.addEventListener('click', () => {
      if (objEl) flow.draftObjective = objEl.value;
      flow.setConnection(modeEl?.value || flow.connection);
      this._clearFlowManual();
      const res = flow.start(objEl?.value || '', providerEl?.value || flow.provider);
      if (!res.ok) this.onToast(res.message);
      this._refreshAiFlow();
    });
    body.querySelector('#flowPause')?.addEventListener('click', () => { flow.pause(); });
    body.querySelector('#flowResume')?.addEventListener('click', () => { flow.resume(); });
    body.querySelector('#flowStop')?.addEventListener('click', () => {
      flow.stop();
      this._cancelFlowManual();
      this._refreshAiFlow();
    });
    body.querySelector('#flowManualCopy')?.addEventListener('click', () => {
      const promptEl = body.querySelector('#flowManualPrompt');
      const textValue = this._flowManualPrompt || '';
      if (!textValue) {
        this._flowManualCopyStatus = 'No hay prompt todavía.';
        this._refreshAiFlow();
        return;
      }
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(textValue).then(() => {
          this._flowManualCopyStatus = `Prompt copiado. Pégalo en ${flow.providerName(flow.provider)} y trae su respuesta JSON.`;
          this._refreshAiFlow();
        }).catch(() => {
          this._selectFlowPrompt(promptEl);
          this._flowManualCopyStatus = 'Copia el prompt seleccionado del cuadro.';
          this._refreshAiFlow();
        });
      } else {
        this._selectFlowPrompt(promptEl);
        this._flowManualCopyStatus = 'Copia el prompt seleccionado del cuadro.';
        this._refreshAiFlow();
      }
    });
    body.querySelector('#flowManualSend')?.addEventListener('click', () => {
      this._submitFlowManualResponse();
    });
    this._flowAiStatus = null;
    const connectHost = body.querySelector('#flowAiConnect');
    if (connectHost) {
      this._aiConnectCard = mountAiConnectCard(connectHost, {
        origin: typeof location !== 'undefined' ? location.origin : '',
        storage: this.library?.storage || (typeof localStorage !== 'undefined' ? localStorage : null),
      });
    }
    this._refreshAiFlow();
    this.aiBridge?.serverStatus?.().then((st) => {
      this._flowAiStatus = st && typeof st === 'object' ? st : { ok: false };
      this._refreshFlowProviderStatus();
    }).catch(() => {
      this._flowAiStatus = { ok: false };
      this._refreshFlowProviderStatus();
    });
  }

  _renderAi(body) {
    if (!this.aiMessages.length) {
      this.aiMessages.push({ role: 'assistant', text: 'Soy el copiloto IA local de Void2D, conectado al grafo de nodos, al runtime y a la galería pixel. Puedo cambiar clima/hora, crear colonos o limos, dar ítems, añadir/conectar nodos, pintar sprites y optimizar para 60 FPS. Prueba: «pon tormenta», «pinta un árbol», «crea un colono», «optimiza 60 FPS».' });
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
        <div class="studio-ai-title"><span class="studio-live-dot"></span> Código del motor · VoidScript</div>
        <p class="muted">Escribe aquí el código que se ejecuta dentro del motor. FreeMilk y FreeBuff lo reciben dentro del prompt (rol «Programador del motor» o «Creador sin código») y pueden reemplazarlo con write_code o ejecutarlo con run_code; tú puedes hacerlo con «Ejecutar en el motor».</p>
      </div>
      <div class="code-debug-wrap">
        <div class="code-debug-gutter" id="engineCodeGutter" aria-label="Líneas del código: toca un número para marcar un punto de interrupción"></div>
        <textarea id="engineCode" class="code-editor" style="min-height:150px" spellcheck="false" placeholder="// VoidScript: game, engine, studio, on(&quot;tick&quot;, fn() { ... })"></textarea>
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="engineCodeRun" data-focusable>Ejecutar en el motor</button>
        <button type="button" class="btn ghost small" id="engineCodeStop" data-focusable>Detener on(…)</button>
        <button type="button" class="btn ghost small" id="engineCodeTpl" data-focusable>Plantilla</button>
        <span class="muted" id="engineCodeStatus">Sin ejecutar.</span>
      </div>
      <div id="engineCodeDebugger"></div>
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
    // Código del motor: VoidScript que corre dentro del motor real.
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
    // Depurador paso a paso del Código del motor: puntos de interrupción por
    // archivo y línea, pila, locales, paso a paso y continuación sin bloquear.
    if (this._engineDebugPanel) this._engineDebugPanel.dispose();
    this._engineDebugPanel = null;
    const debugHost = body.querySelector('#engineCodeDebugger');
    if (debugHost && codeTa) {
      this._engineDebugPanel = new ScriptDebugPanel({
        container: debugHost,
        textarea: codeTa,
        gutter: body.querySelector('#engineCodeGutter'),
        breakpoints: this.engineCode.breakpoints,
        getFile: () => ENGINE_CODE_FILE,
        start: () => {
          this.engineCode.setCode(codeTa.value, { notify: false });
          return this.engineCode.startDebug();
        },
        step: () => this.engineCode.debugStep(),
        continueRun: () => this.engineCode.debugContinue(),
        pause: () => this.engineCode.debugPause(),
        stop: () => this.engineCode.stopDebug(),
        onToast: (m) => this.onToast?.(m),
      });
      if (this.engineCode.lastDebugReport) this._engineDebugPanel.render(this.engineCode.lastDebugReport);
      if (this._engineDebugPendingLine) this._engineDebugPanel.highlightLine(this._engineDebugPendingLine);
    }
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

  // ---------- Recursos del proyecto: carpetas, referencias y archivos ----------
  _ensureResources() {
    if (!this.resourceLibrary) this.resourceLibrary = new ResourceLibrary();
    return this.resourceLibrary;
  }

  _refreshResourcesPanel() {
    if (this.openState && this.rightTab === 'resources') {
      const body = this._q('#studioRightBody');
      if (body) this._renderResources(body);
    }
  }

  _currentEngineCodeValue() {
    if (typeof this.engineCode?.getCode === 'function') {
      try { return String(this.engineCode.getCode() || ''); } catch (err) { return ''; }
    }
    return typeof this.game?.engineCode === 'string' ? this.game.engineCode : '';
  }

  _customModStorage() {
    if (this.library?.storage) return this.library.storage;
    try { if (typeof localStorage !== 'undefined') return localStorage; } catch (err) { /* sin almacenamiento */ }
    return null;
  }

  _getCustomModCode() {
    try {
      const storage = this._customModStorage();
      return String(storage?.getItem('probon.mod.custom') || '');
    } catch (err) { /* sin almacenamiento */ }
    return '';
  }

  _currentCustomModValue() {
    return this._getCustomModCode();
  }

  _setCustomModCode(code) {
    const text = typeof code === 'string' ? code : '';
    try {
      const storage = this._customModStorage();
      if (storage) {
        if (text) storage.setItem('probon.mod.custom', text);
        else storage.removeItem('probon.mod.custom');
      }
    } catch (err) { /* ignorar */ }
    if (!this.mods) return;
    if (text) {
      if (typeof this.mods.get === 'function' && this.mods.get('custom')) this.mods.reload?.('custom', text);
      else this.mods.addCustom?.(text, 'Mod personalizado');
    } else if (typeof this.mods.get === 'function' && this.mods.get('custom')) {
      this.mods.removeMod?.('custom');
    }
  }

  _loadProjectResources(project) {
    const lib = new ResourceLibrary(project?.resources || null);
    const hasImages = lib.items.some((item) => item.type === 'image');
    if (!hasImages && Array.isArray(project?.atlasImports)) {
      for (const rec of project.atlasImports) {
        if (!rec || typeof rec !== 'object') continue;
        if (typeof rec.imageDataURL === 'string' && typeof rec.jsonText === 'string') lib.upsertImageFromAtlas(rec);
      }
    }
    if (project?.sdfFonts && Array.isArray(project.sdfFonts.fonts)) {
      for (const def of project.sdfFonts.fonts) if (def && typeof def === 'object') lib.upsertFont(def);
    }
    if (typeof project?.engineCode === 'string') lib.syncScript('engine', project.engineCode, 'Código del motor');
    const projectMode = normalizeProjectMode(project?.mode ?? this.game?.mode);
    if (typeof project?.customMod === 'string' && (project.customMod || projectMode !== PROJECT_MODE_BLANK)) {
      lib.syncScript('custom', project.customMod, 'Mod personalizado');
    }
    this.resourceLibrary = lib;
    this.resourceFolderId = 'all';
    this.resourceSearch = '';
    this.resourceTypeFilter = 'all';
    this.resourceSelectedId = '';
    this.resourceDeleteId = '';
    this.resourceReplacementId = '';
    this._syncAudioLibrary(lib.items);
    return lib;
  }

  // Los sonidos de la biblioteca de recursos se cargan en el sistema de audio
  // (por id y por nombre) para poder reproducirlos con play/playAt/playMusicTrack.
  _syncAudioLibrary(items = this.resourceLibrary?.items) {
    if (!this.audio || typeof this.audio.setSoundLibrary !== 'function') return 0;
    try { return this.audio.setSoundLibrary(Array.isArray(items) ? items : []); } catch (err) { return 0; }
  }

  _atlasImportsForProject(project, lib) {
    const imageItems = lib ? lib.items.filter((item) => item.type === 'image') : [];
    if (project && project.resources && imageItems.length) return lib.toAtlasImports();
    return Array.isArray(project?.atlasImports) ? project.atlasImports : [];
  }

  _syncResourcesFromRuntime(lib = this._ensureResources()) {
    if (!lib) return lib;
    const editor = this.editor;
    const records = Array.isArray(editor?.atlasImports)
      ? editor.atlasImports
      : (typeof editor?.getAtlasImports === 'function' ? editor.getAtlasImports() : []);
    for (const rec of Array.isArray(records) ? records : []) {
      if (!rec || typeof rec !== 'object') continue;
      if (typeof rec.imageDataURL !== 'string' || typeof rec.jsonText !== 'string') continue;
      const item = lib.upsertImageFromAtlas(rec);
      if (item && rec.resourceId !== item.id) {
        try { rec.resourceId = item.id; } catch (err) { /* registro de solo lectura */ }
      }
    }
    if (this.ui && typeof this.ui.getFontsState === 'function') {
      const state = this.ui.getFontsState();
      for (const def of Array.isArray(state?.fonts) ? state.fonts : []) {
        if (def && typeof def === 'object') lib.upsertFont(def);
      }
    }
    const hasEngineCode = typeof this.engineCode?.getCode === 'function' || typeof this.game?.engineCode === 'string';
    if (hasEngineCode) lib.syncScript('engine', this._currentEngineCodeValue(), 'Código del motor');
    if (!this.isBlankProject()) lib.syncScript('custom', this._currentCustomModValue(), 'Mod personalizado');
    return lib;
  }

  _resourceContext() {
    const scene = this.isBlankProject() && typeof this.game?.getScene === 'function' ? this.game.getScene() : null;
    return {
      scene,
      uiLayoutText: this.editor?.uiLayoutText || '',
      uiDefaultFont: this.ui?.sdfDefault || '',
    };
  }

  resourceUsages(id) {
    const lib = this.resourceLibrary;
    if (!lib) return [];
    return collectResourceUsages(lib, id, this._resourceContext());
  }

  _applySceneResourceChange(mutator) {
    if (!this.isBlankProject() || typeof this.game?.getScene !== 'function' || typeof this.game?.applyScene !== 'function') return 0;
    const scene = this.game.getScene();
    let changed = 0;
    try { changed = mutator(scene) || 0; } catch (err) { return 0; }
    if (!changed) return 0;
    this.game.applyScene(scene);
    this.game._hudDirty = true;
    if (this.openState && this.rightTab === 'escena') this.refreshBlankScene?.();
    return changed;
  }

  _touchedResources(label = '') {
    if (label) this._recordHistory(label, 'recursos');
    this._syncAudioLibrary();
    this.onLive?.();
    this._refreshResourcesPanel();
  }

  addResourceFolder(name, parentId = '') {
    const lib = this._ensureResources();
    const folder = lib.addFolder(name, parentId);
    if (!folder) {
      this.onToast?.('No se pudo crear la carpeta: se alcanzó el límite o está vacía.');
      return null;
    }
    this._touchedResources(`Recursos: crear carpeta «${folder.name}»`);
    return folder;
  }

  renameResourceFolder(id, name) {
    const lib = this._ensureResources();
    if (!lib.renameFolder(id, name)) return false;
    this._touchedResources('Recursos: renombrar carpeta');
    return true;
  }

  moveResourceFolder(id, parentId = '') {
    const lib = this._ensureResources();
    if (!lib.moveFolder(id, parentId)) {
      this.onToast?.('No se puede mover la carpeta dentro de sí misma.');
      return false;
    }
    this._touchedResources('Recursos: mover carpeta');
    return true;
  }

  deleteResourceFolder(id) {
    const lib = this._ensureResources();
    if (!lib.deleteFolder(id)) return false;
    if (this.resourceFolderId === id) this.resourceFolderId = 'all';
    this._touchedResources('Recursos: borrar carpeta');
    return true;
  }

  addResource(raw) {
    const lib = this._ensureResources();
    const item = lib.addItem(raw);
    if (!item) {
      this.onToast?.('No se pudo añadir el recurso.');
      return null;
    }
    this.resourceSelectedId = item.id;
    if (item.type === 'font') this._ensureUiFont(item);
    if (item.type === 'script') this._syncScriptResourceRuntime(item);
    if (item.type === 'image' && item.dataUrl && item.jsonText) this._registerImageResourceInEditor(item);
    this._touchedResources(`Recursos: añadir ${RESOURCE_TYPE_LABELS[item.type]} «${item.name}»`);
    return item;
  }

  renameResource(id, name) {
    const lib = this._ensureResources();
    const old = lib.getItem(id);
    if (!old) return null;
    const oldName = old.name;
    const item = lib.renameItem(id, name);
    if (!item) return null;
    if (item.name !== oldName && item.type !== 'image') {
      this._applySceneResourceChange((scene) => renameObjectResourceRefs(scene, item, oldName, item.name));
    }
    this._touchedResources(`Recursos: renombrar «${item.name}»`);
    return item;
  }

  moveResource(id, folderId = '') {
    const lib = this._ensureResources();
    const item = lib.moveItem(id, folderId);
    if (!item) return null;
    this._touchedResources(`Recursos: mover «${item.name}»`);
    return item;
  }

  updateResourceCode(id, code) {
    const lib = this._ensureResources();
    const item = lib.getItem(id);
    if (!item || item.type !== 'script') return null;
    const updated = lib.updateItem(id, { code: String(code ?? '') });
    if (!updated) return null;
    this._syncScriptResourceRuntime(updated);
    this._touchedResources(`Recursos: editar script «${updated.name}»`);
    return updated;
  }

  _syncScriptResourceRuntime(item) {
    if (!item || item.type !== 'script') return;
    if (item.scriptId === 'engine') {
      this.engineCode?.setCode?.(item.code);
      if (this.game && typeof this.game === 'object') this.game.engineCode = item.code;
    } else if (item.scriptId === 'custom') {
      this._setCustomModCode(item.code);
    }
  }

  _ensureUiFont(item) {
    if (!item || item.type !== 'font' || !this.ui || !item.fontId || !item.fontData) return false;
    try {
      const list = typeof this.ui.listSDFFonts === 'function' ? this.ui.listSDFFonts() : [];
      if (Array.isArray(list) && list.some((f) => f.id === item.fontId)) return false;
      const font = SDFFont.fromJSON(item.fontData);
      font.id = item.fontId;
      this.ui.registerSDFFont?.(item.fontId, font, { auto: false });
      return true;
    } catch (err) {
      this.log(`Fuente «${item.name}»: ${err.message}`, 'err');
      return false;
    }
  }

  _removeUiFont(fontId, preferredDefault = '') {
    const ui = this.ui;
    if (!ui || !fontId) return;
    const hasFont = typeof ui.sdfFonts?.has === 'function' && ui.sdfFonts.has(fontId);
    if (!hasFont) return;
    const wasDefault = ui.sdfDefault === fontId;
    ui.removeSDFFont?.(fontId);
    const wantDefault = preferredDefault && typeof ui.sdfFonts?.has === 'function' && ui.sdfFonts.has(preferredDefault)
      ? preferredDefault
      : '';
    if ((wasDefault || (wantDefault && ui.sdfDefault !== wantDefault)) && wantDefault) {
      ui.setDefaultSDFFont?.(wantDefault);
    }
  }

  _removeEditorAtlasResource(item) {
    const editor = this.editor;
    if (!editor || !Array.isArray(editor.atlasImports) || !item) return;
    const before = editor.atlasImports.length;
    editor.atlasImports = editor.atlasImports.filter((rec) => {
      if (!rec || typeof rec !== 'object') return true;
      if (rec.resourceId === item.id) return false;
      if (!rec.resourceId && item.atlasName && rec.name === item.atlasName) return false;
      return true;
    });
    if (editor.atlasImports.length !== before) editor._refreshImportAtlasUi?.();
  }

  _registerImageResourceInEditor(item) {
    const editor = this.editor;
    if (!editor || !item || item.type !== 'image' || !item.dataUrl || !item.jsonText) return;
    if (typeof editor._registerAtlasRecord === 'function' && typeof editor._rememberAtlasImport === 'function' && typeof Image !== 'undefined') {
      const rec = {
        resourceId: item.id,
        name: item.atlasName || item.name,
        kind: item.kind || 'aseprite',
        jsonName: item.jsonName || '',
        jsonText: item.jsonText,
        imageDataURL: item.dataUrl,
        frameNames: item.frameNames.slice(),
      };
      const img = new Image();
      img.onload = () => {
        try {
          const res = editor._registerAtlasRecord(rec, img);
          if (Array.isArray(res?.names)) rec.frameNames = res.names;
          editor._rememberAtlasImport(rec);
          editor._refreshImportAtlasUi?.();
          this._refreshResourcesPanel?.();
        } catch (err) {
          this.log(`No se pudo registrar la imagen «${item.name}»: ${err.message}`, 'err');
        }
      };
      img.onerror = () => this.log(`No se pudo decodificar la imagen «${item.name}».`, 'err');
      img.src = item.dataUrl;
      return;
    }
    if (typeof editor.applyAtlasImports === 'function' && this.resourceLibrary) {
      try {
        const res = editor.applyAtlasImports(this.resourceLibrary.toAtlasImports());
        if (res && typeof res.catch === 'function') res.catch((err) => this.log(`Atlas de recursos: ${err.message}`, 'err'));
      } catch (err) { this.log(`Atlas de recursos: ${err.message}`, 'err'); }
    }
  }

  deleteResource(id, replacementId = '') {
    const lib = this._ensureResources();
    const old = lib.getItem(id);
    if (!old) return false;
    let replacement = null;
    if (replacementId) {
      replacement = lib.getItem(replacementId);
      if (!replacement || replacement.id === id || replacement.type !== old.type) {
        this.onToast?.('Elige otro recurso del mismo tipo para sustituirlo.');
        return false;
      }
    }
    const label = old.name;
    const oldForReplace = JSON.parse(JSON.stringify(old));
    if (old.type === 'script' && replacement && (old.scriptId === 'engine' || old.scriptId === 'custom')) {
      const updated = lib.updateItem(replacement.id, { scriptId: old.scriptId });
      if (updated) replacement = updated;
    }
    const newForReplace = replacement ? JSON.parse(JSON.stringify(replacement)) : null;
    this._applySceneResourceChange((scene) => replaceSceneResourceReferences(scene, oldForReplace, newForReplace));
    if (old.type === 'font') {
      if (replacement) this._ensureUiFont(replacement);
      const newFontId = replacement ? (replacement.fontId || '') : '';
      if (this.editor) {
        const nextLayout = replaceFontInUiLayout(this.editor.uiLayoutText || '', old.fontId, newFontId);
        if (nextLayout !== this.editor.uiLayoutText) {
          this.editor.uiLayoutText = nextLayout;
          this.editor.refreshUiTab?.();
          this.editor.applyUiHud?.();
        }
      }
      this._removeUiFont(old.fontId, newFontId);
    }
    if (old.type === 'script') {
      if (old.scriptId === 'engine') {
        const code = replacement ? replacement.code : '';
        this.engineCode?.setCode?.(code);
        if (this.game && typeof this.game === 'object') this.game.engineCode = code;
      } else if (old.scriptId === 'custom') {
        const code = replacement ? replacement.code : '';
        this._setCustomModCode(code);
      }
    }
    if (old.type === 'image') this._removeEditorAtlasResource(old);
    lib.removeItem(id);
    if (this.resourceSelectedId === id) this.resourceSelectedId = replacement ? replacement.id : '';
    if (this.resourceDeleteId === id) {
      this.resourceDeleteId = '';
      this.resourceReplacementId = '';
    }
    this._touchedResources(`Recursos: borrar «${label}»${replacement ? ` y sustituir por «${replacement.name}»` : ''}`);
    this.onToast?.(replacement ? `Recurso «${label}» sustituido por «${replacement.name}».` : `Recurso «${label}» borrado.`);
    return true;
  }

  _resourceThumbHtml(item) {
    if (item.type === 'image' && item.dataUrl) return `<img class="resource-thumb-img" src="${esc(item.dataUrl)}" alt="" loading="lazy">`;
    if (item.type === 'image') return `<span class="resource-thumb-ico">${icon('image')}</span>`;
    if (item.type === 'sound') return `<span class="resource-thumb-ico">${icon('mic')}</span>`;
    if (item.type === 'font') return `<span class="resource-thumb-font">Aa</span>`;
    return `<span class="resource-thumb-ico">${icon('code')}</span>`;
  }

  _resourceSummary(item) {
    if (item.type === 'image') {
      const frames = item.frameNames?.length || 0;
      const size = item.width && item.height ? ` · ${item.width}×${item.height}` : '';
      return `${frames} frame${frames === 1 ? '' : 's'}${size}`;
    }
    if (item.type === 'sound') {
      const sizeText = item.size ? ` · ${Math.max(1, Math.round(item.size / 1024))} KB` : '';
      return `Audio${sizeText}`;
    }
    if (item.type === 'font') return `${item.glyphs || 0} glifos${item.fontId ? ` · ${item.fontId}` : ''}`;
    const lines = String(item.code || '').split('\n').length;
    return `${lines} línea${lines === 1 ? '' : 's'}${item.scriptId ? ` · ${item.scriptId}` : ''}`;
  }

  _readResourceFileDataUrl(file) {
    return new Promise((resolve, reject) => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(file);
      } catch (err) { reject(err); }
    });
  }

  _readResourceFileText(file) {
    if (file && typeof file.text === 'function') return file.text();
    return new Promise((resolve, reject) => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsText(file);
      } catch (err) { reject(err); }
    });
  }

  _measureResourceImage(dataUrl) {
    return new Promise((resolve, reject) => {
      if (typeof Image === 'undefined') { reject(new Error('No hay decodificador de imágenes.')); return; }
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || img.width || 0, height: img.naturalHeight || img.height || 0, image: img });
      img.onerror = () => reject(new Error('La imagen no se pudo decodificar.'));
      img.src = dataUrl;
    });
  }

  _uniqueResourceFramePrefix(fileName, lib) {
    let base = String(fileName || 'imagen').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (!base) base = 'imagen';
    if (!/^[a-zA-Z]/.test(base)) base = `img_${base}`;
    const used = new Set();
    for (const item of lib?.items || []) {
      for (const frame of item.frameNames || []) used.add(frame);
    }
    let prefix = base;
    let n = 2;
    while ([...used].some((f) => f === `${prefix}_01` || f.startsWith(`${prefix}_`))) {
      prefix = `${base}_${n}`;
      n++;
    }
    return prefix.slice(0, 40);
  }

  _resourceCurrentFolderId() {
    return this.resourceFolderId !== 'all' && this.resourceFolderId !== '' && this.resourceLibrary?.getFolder(this.resourceFolderId)
      ? this.resourceFolderId
      : '';
  }

  _renderResources(body) {
    if (!body) return;
    const lib = this._ensureResources();
    this._syncResourcesFromRuntime(lib);
    if (this.resourceSelectedId && !lib.getItem(this.resourceSelectedId)) this.resourceSelectedId = '';
    if (this.resourceDeleteId && !lib.getItem(this.resourceDeleteId)) {
      this.resourceDeleteId = '';
      this.resourceReplacementId = '';
    }
    if (this.resourceFolderId !== 'all' && this.resourceFolderId !== '' && !lib.getFolder(this.resourceFolderId)) this.resourceFolderId = 'all';
    if (!RESOURCE_TYPES.includes(this.resourceTypeFilter) && this.resourceTypeFilter !== 'all') this.resourceTypeFilter = 'all';
    const folders = lib.folders.slice().sort((a, b) => a.name.localeCompare(b.name));
    const folderName = (id) => (id ? (lib.getFolder(id)?.name || '—') : 'Raíz');
    const folderCount = (id) => lib.items.filter((item) => (id === 'all' ? true : item.folderId === id)).length;
    const items = lib.listItems({ search: this.resourceSearch, type: this.resourceTypeFilter, folderId: this.resourceFolderId });
    const selected = this.resourceSelectedId ? lib.getItem(this.resourceSelectedId) : null;
    const deleting = this.resourceDeleteId ? lib.getItem(this.resourceDeleteId) : null;
    const usages = deleting ? collectResourceUsages(lib, deleting.id, this._resourceContext()) : [];
    const replacements = deleting ? lib.items.filter((item) => item.id !== deleting.id && item.type === deleting.type) : [];

    const folderChips = [
      `<button type="button" class="resource-folder-chip${this.resourceFolderId === 'all' ? ' active' : ''}" data-resource-folder="all" data-focusable>Todos (${lib.items.length})</button>`,
      `<button type="button" class="resource-folder-chip${this.resourceFolderId === '' ? ' active' : ''}" data-resource-folder="" data-focusable>Raíz (${folderCount('')})</button>`,
      ...folders.map((folder) => `<button type="button" class="resource-folder-chip${this.resourceFolderId === folder.id ? ' active' : ''}" data-resource-folder="${esc(folder.id)}" data-focusable>${esc(folder.name)} (${folderCount(folder.id)})</button>`),
    ].join('');

    const folderRows = folders.map((folder) => {
      const parentOptions = [
        `<option value=""${!folder.parentId ? ' selected' : ''}>Sin carpeta (raíz)</option>`,
        ...folders.filter((other) => other.id !== folder.id).map((other) => `<option value="${esc(other.id)}"${folder.parentId === other.id ? ' selected' : ''}>${esc(other.name)}</option>`),
      ].join('');
      return `<div class="resource-folder-row" data-resource-folder-row="${esc(folder.id)}">
        <input type="text" maxlength="40" value="${esc(folder.name)}" data-resource-folder-rename="${esc(folder.id)}" data-focusable aria-label="Nombre de carpeta">
        <select data-resource-folder-parent="${esc(folder.id)}" data-focusable aria-label="Carpeta padre de ${esc(folder.name)}">${parentOptions}</select>
        <button type="button" class="btn ghost small" data-resource-folder-delete="${esc(folder.id)}" data-focusable>Quitar</button>
      </div>`;
    }).join('');

    const itemRows = items.map((item) => `<button type="button" class="resource-card${this.resourceSelectedId === item.id ? ' selected' : ''}" data-resource-item="${esc(item.id)}" data-focusable aria-pressed="${this.resourceSelectedId === item.id ? 'true' : 'false'}">
      <span class="resource-thumb" data-resource-thumb="${esc(item.id)}">${this._resourceThumbHtml(item)}</span>
      <span class="resource-card-copy">
        <strong>${esc(item.name)}</strong>
        <small>${esc(RESOURCE_TYPE_LABELS[item.type] || item.type)} · ${esc(this._resourceSummary(item))}</small>
        <small>${esc(item.folderId ? folderName(item.folderId) : 'Raíz')} · ${esc(item.id)}</small>
      </span>
    </button>`).join('');

    let detailHtml = '<p class="muted">Selecciona un recurso para ver sus datos, moverlo o renombrarlo.</p>';
    if (selected) {
      const folderOptions = [
        `<option value=""${!selected.folderId ? ' selected' : ''}>Raíz</option>`,
        ...folders.map((folder) => `<option value="${esc(folder.id)}"${selected.folderId === folder.id ? ' selected' : ''}>${esc(folder.name)}</option>`),
      ].join('');
      let extra = '';
      if (selected.type === 'image') {
        extra = `${selected.dataUrl ? `<img class="resource-detail-img" src="${esc(selected.dataUrl)}" alt="">` : ''}
          <p class="muted">${esc(this._resourceSummary(selected))}${selected.frameNames.length ? ` · ${esc(selected.frameNames.slice(0, 6).join(', '))}${selected.frameNames.length > 6 ? '…' : ''}` : ''}</p>`;
      } else if (selected.type === 'sound') {
        extra = `${selected.dataUrl ? `<audio controls preload="none" src="${esc(selected.dataUrl)}"></audio>` : ''}
          <p class="muted">${esc(this._resourceSummary(selected))}${selected.mime ? ` · ${esc(selected.mime)}` : ''}</p>`;
      } else if (selected.type === 'font') {
        extra = `<p class="muted">${esc(this._resourceSummary(selected))}${selected.atlasWidth ? ` · atlas ${selected.atlasWidth}×${selected.atlasHeight}` : ''}</p>`;
      } else if (selected.type === 'script') {
        extra = `<div class="field-row"><label for="resourceScriptCode">Código</label></div>
          <textarea id="resourceScriptCode" class="code-editor" rows="6" spellcheck="false" data-focusable>${esc(selected.code || '')}</textarea>
          <p class="muted">${esc(this._resourceSummary(selected))}${selected.fileName ? ` · ${esc(selected.fileName)}` : ''}</p>`;
      }
      detailHtml = `<div class="resource-detail" id="resourceDetail" data-resource-detail="${esc(selected.id)}">
        <h3>Recurso seleccionado</h3>
        <div class="field-row"><label for="resourceItemName">Nombre</label><input id="resourceItemName" type="text" maxlength="60" value="${esc(selected.name)}" data-focusable></div>
        <div class="field-row"><label for="resourceItemFolder">Carpeta</label><select id="resourceItemFolder" data-focusable>${folderOptions}</select></div>
        ${extra}
        <div class="tool-row"><button type="button" class="btn ghost small" id="resourceDelete" data-focusable>${icon('trash')}<span>Borrar recurso</span></button></div>
      </div>`;
    }

    let deleteHtml = '';
    if (deleting) {
      const replacementOptions = [
        `<option value=""${!this.resourceReplacementId ? ' selected' : ''}>Sin sustituir</option>`,
        ...replacements.map((item) => `<option value="${esc(item.id)}"${this.resourceReplacementId === item.id ? ' selected' : ''}>${esc(item.name)} (${esc(item.id)})</option>`),
      ].join('');
      deleteHtml = `<div class="resource-delete-dialog" id="resourceDeleteDialog">
        <h3>Borrar «${esc(deleting.name)}»</h3>
        <p class="muted">Objetos y referencias que usan este recurso:</p>
        ${usages.length ? `<ul class="resource-usage-list">${usages.map((u) => `<li>${esc(u.label)}</li>`).join('')}</ul>` : '<p class="muted">Ningún objeto usa este recurso.</p>'}
        <div class="field-row"><label for="resourceReplacement">Sustituir por</label><select id="resourceReplacement" data-focusable ${replacements.length ? '' : 'disabled'}>${replacementOptions}</select></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="resourceConfirmDelete" data-focusable>${this.resourceReplacementId ? 'Sustituir y borrar' : 'Borrar'}</button>
          <button type="button" class="btn ghost small" id="resourceCancelDelete" data-focusable>Cancelar</button>
        </div>
      </div>`;
    }

    const atlasStats = this.engine?.atlas?.stats?.();
    let atlasUsage = '';
    if (atlasStats) {
      const pages = Number(atlasStats.occupiedPages ?? atlasStats.pages ?? 0) || 0;
      const memoryMB = Number(atlasStats.memoryMB ?? ((atlasStats.memoryBytes || 0) / (1024 * 1024))) || 0;
      atlasUsage = ` · atlas: ${pages} página${pages === 1 ? '' : 's'} ocupada${pages === 1 ? '' : 's'} · ${memoryMB.toFixed(1)} MB de memoria`;
    }

    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>RECURSOS DEL PROYECTO</strong><small>carpetas · búsqueda · referencias y sustituciones${esc(atlasUsage)}</small></div>
        <span class="badge">${lib.items.length} recurso${lib.items.length === 1 ? '' : 's'}</span>
      </div>
      <div class="studio-insp-section blank-scene-section">
        <div class="field-row"><label for="resourceSearch">Buscar</label><input id="resourceSearch" type="search" value="${esc(this.resourceSearch)}" placeholder="nombre, id, frame…" data-focusable></div>
        <div class="field-row"><label for="resourceTypeFilter">Tipo</label><select id="resourceTypeFilter" data-focusable>
          <option value="all"${this.resourceTypeFilter === 'all' ? ' selected' : ''}>Todos</option>
          ${RESOURCE_TYPES.map((type) => `<option value="${type}"${this.resourceTypeFilter === type ? ' selected' : ''}>${esc(RESOURCE_TYPE_LABELS[type])}</option>`).join('')}
        </select></div>
        <div class="field-row"><label for="resourceFolderName">Nueva carpeta</label><input id="resourceFolderName" type="text" maxlength="40" placeholder="Nombre de la carpeta" data-focusable></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="resourceAddFolder" data-focusable>Crear carpeta</button>
          <button type="button" class="btn ghost small" id="resourceAddScript" data-focusable>Nuevo script</button>
          <button type="button" class="btn ghost small" id="resourceImportImage" data-focusable>Importar imagen</button>
          <button type="button" class="btn ghost small" id="resourceImportSound" data-focusable>Importar sonido</button>
          <button type="button" class="btn ghost small" id="resourceImportFont" data-focusable>Importar fuente</button>
          <button type="button" class="btn ghost small" id="resourceImportScript" data-focusable>Importar script</button>
        </div>
        <input type="file" id="resourceImageFile" accept="image/*" hidden>
        <input type="file" id="resourceSoundFile" accept="audio/*" hidden>
        <input type="file" id="resourceFontFile" accept=".json,application/json" hidden>
        <input type="file" id="resourceScriptFile" accept=".js,.txt,text/plain" hidden>
      </div>
      <div class="studio-insp-section blank-scene-section">
        <h3>Carpetas</h3>
        <div class="resource-folder-chips">${folderChips}</div>
        ${folders.length ? `<div class="resource-folder-list">${folderRows}</div>` : '<p class="muted">Sin carpetas todavía.</p>'}
      </div>
      <div class="studio-insp-section blank-scene-section">
        <h3>Recursos (${items.length})</h3>
        <div class="resource-list" id="resourceList">${itemRows || '<p class="muted">No hay recursos que coincidan.</p>'}</div>
      </div>
      <div class="studio-insp-section blank-scene-section">${detailHtml}${deleteHtml}</div>
    `;

    const searchInput = body.querySelector('#resourceSearch');
    searchInput?.addEventListener('input', () => {
      const pos = searchInput.selectionStart;
      this.resourceSearch = searchInput.value;
      this._renderResources(body);
      const next = body.querySelector('#resourceSearch');
      if (next) {
        next.focus();
        try { next.setSelectionRange(pos, pos); } catch (err) { /* sin selección */ }
      }
    });
    const typeSelect = body.querySelector('#resourceTypeFilter');
    typeSelect?.addEventListener('change', () => {
      this.resourceTypeFilter = typeSelect.value;
      this._renderResources(body);
    });
    body.querySelector('#resourceAddFolder')?.addEventListener('click', () => {
      const nameInput = body.querySelector('#resourceFolderName');
      const folder = this.addResourceFolder(nameInput?.value || '', this._resourceCurrentFolderId());
      if (!folder) this._renderResources(body);
    });
    for (const chip of body.querySelectorAll('[data-resource-folder]')) {
      chip.addEventListener('click', () => {
        this.resourceFolderId = chip.dataset.resourceFolder ?? 'all';
        this._renderResources(body);
      });
    }
    for (const input of body.querySelectorAll('[data-resource-folder-rename]')) {
      input.addEventListener('change', () => {
        if (!this.renameResourceFolder(input.dataset.resourceFolderRename, input.value)) this._renderResources(body);
      });
    }
    for (const select of body.querySelectorAll('[data-resource-folder-parent]')) {
      select.addEventListener('change', () => {
        if (!this.moveResourceFolder(select.dataset.resourceFolderParent, select.value)) this._renderResources(body);
      });
    }
    for (const btn of body.querySelectorAll('[data-resource-folder-delete]')) {
      btn.addEventListener('click', () => { this.deleteResourceFolder(btn.dataset.resourceFolderDelete); });
    }
    body.querySelector('#resourceAddScript')?.addEventListener('click', () => {
      const count = lib.items.filter((item) => item.type === 'script').length + 1;
      this.addResource({ type: 'script', name: `Script ${count}`, folderId: this._resourceCurrentFolderId(), scriptId: '', code: '// Script del proyecto\n', fileName: '' });
    });
    const imageFile = body.querySelector('#resourceImageFile');
    const soundFile = body.querySelector('#resourceSoundFile');
    const fontFile = body.querySelector('#resourceFontFile');
    const scriptFile = body.querySelector('#resourceScriptFile');
    body.querySelector('#resourceImportImage')?.addEventListener('click', () => imageFile?.click());
    body.querySelector('#resourceImportSound')?.addEventListener('click', () => soundFile?.click());
    body.querySelector('#resourceImportFont')?.addEventListener('click', () => fontFile?.click());
    body.querySelector('#resourceImportScript')?.addEventListener('click', () => scriptFile?.click());
    imageFile?.addEventListener('change', async () => {
      const file = imageFile.files && imageFile.files[0];
      imageFile.value = '';
      if (!file) return;
      try {
        const dataUrl = await this._readResourceFileDataUrl(file);
        const measured = await this._measureResourceImage(dataUrl);
        if (!(measured.width > 0) || !(measured.height > 0)) throw new Error('La imagen no tiene dimensiones válidas.');
        const prefix = this._uniqueResourceFramePrefix(file.name, lib);
        const grid = gridAtlas({ naturalWidth: measured.width, naturalHeight: measured.height }, { prefix, columns: 1, rows: 1, margin: 0, spacing: 0 });
        const jsonText = JSON.stringify(grid);
        const frameNames = grid.frames.map((entry) => entry.filename);
        this.addResource({
          type: 'image',
          name: cleanResourceName(String(file.name || 'imagen').replace(/\.[^.]+$/, ''), 'Imagen'),
          folderId: this._resourceCurrentFolderId(),
          kind: 'grid',
          dataUrl,
          jsonText,
          jsonName: `${prefix}.json`,
          atlasName: `grid:${prefix}`,
          width: measured.width,
          height: measured.height,
          frameNames,
        });
      } catch (err) {
        this.onToast?.(`No se pudo importar la imagen: ${err.message}`);
      }
    });
    soundFile?.addEventListener('change', async () => {
      const file = soundFile.files && soundFile.files[0];
      soundFile.value = '';
      if (!file) return;
      try {
        const dataUrl = await this._readResourceFileDataUrl(file);
        this.addResource({
          type: 'sound',
          name: cleanResourceName(String(file.name || 'sonido').replace(/\.[^.]+$/, ''), 'Sonido'),
          folderId: this._resourceCurrentFolderId(),
          dataUrl,
          mime: file.type || '',
          fileName: file.name || '',
          size: file.size || 0,
          duration: 0,
        });
      } catch (err) {
        this.onToast?.(`No se pudo importar el sonido: ${err.message}`);
      }
    });
    fontFile?.addEventListener('change', async () => {
      const file = fontFile.files && fontFile.files[0];
      fontFile.value = '';
      if (!file) return;
      try {
        const text = await this._readResourceFileText(file);
        const parsed = JSON.parse(text);
        const font = SDFFont.fromJSON(parsed);
        const def = font.toJSON();
        def.id = font.id;
        def.name = font.name || font.id;
        if (this.ui?.registerSDFFont) this.ui.registerSDFFont(font.id, font, { auto: false });
        const had = lib.findFontByFontId(font.id);
        const item = lib.upsertFont(def);
        if (item) {
          if (item.folderId === '' && this._resourceCurrentFolderId()) item.folderId = this._resourceCurrentFolderId();
          this.resourceSelectedId = item.id;
          this._touchedResources(had ? `Recursos: actualizar fuente «${item.name}»` : `Recursos: añadir Fuente «${item.name}»`);
          this.onToast?.(`Fuente «${item.name}» importada como recurso.`);
        }
      } catch (err) {
        this.onToast?.(`No se pudo importar la fuente: ${err.message}`);
      }
    });
    scriptFile?.addEventListener('change', async () => {
      const file = scriptFile.files && scriptFile.files[0];
      scriptFile.value = '';
      if (!file) return;
      try {
        const code = await this._readResourceFileText(file);
        this.addResource({
          type: 'script',
          name: cleanResourceName(String(file.name || 'script'), 'Script'),
          folderId: this._resourceCurrentFolderId(),
          scriptId: '',
          code,
          fileName: file.name || '',
        });
      } catch (err) {
        this.onToast?.(`No se pudo importar el script: ${err.message}`);
      }
    });
    for (const card of body.querySelectorAll('[data-resource-item]')) {
      card.addEventListener('click', () => {
        this.resourceSelectedId = card.dataset.resourceItem;
        this.resourceDeleteId = '';
        this.resourceReplacementId = '';
        this.audio?.ui('click');
        this._renderResources(body);
      });
    }
    if (selected) {
      const nameInput = body.querySelector('#resourceItemName');
      nameInput?.addEventListener('change', () => {
        if (!this.renameResource(selected.id, nameInput.value)) this._renderResources(body);
      });
      const folderSelect = body.querySelector('#resourceItemFolder');
      folderSelect?.addEventListener('change', () => {
        if (!this.moveResource(selected.id, folderSelect.value)) this._renderResources(body);
      });
      const codeArea = body.querySelector('#resourceScriptCode');
      codeArea?.addEventListener('change', () => {
        if (!this.updateResourceCode(selected.id, codeArea.value)) this._renderResources(body);
      });
      body.querySelector('#resourceDelete')?.addEventListener('click', () => {
        this.resourceDeleteId = selected.id;
        this.resourceReplacementId = '';
        this._renderResources(body);
      });
    }
    if (deleting) {
      const replacementSelect = body.querySelector('#resourceReplacement');
      replacementSelect?.addEventListener('change', () => {
        this.resourceReplacementId = replacementSelect.value;
        this._renderResources(body);
      });
      body.querySelector('#resourceCancelDelete')?.addEventListener('click', () => {
        this.resourceDeleteId = '';
        this.resourceReplacementId = '';
        this._renderResources(body);
      });
      body.querySelector('#resourceConfirmDelete')?.addEventListener('click', () => {
        if (!this.deleteResource(deleting.id, this.resourceReplacementId || '')) this._renderResources(body);
      });
    }
  }

  // ---------- Extensiones locales: gestor, inspector y puntos de extensión ----------
  _refreshExtensionsPanel() {
    if (!this.openState || this.rightTab !== 'extensions') return;
    const body = this._q ? this._q('#studioRightBody') : null;
    if (body) this._renderExtensions(body);
  }

  installExtensionExample() {
    const storage = this.library?.storage || null;
    const result = installLocalExtension(COUNTER_EXTENSION_MANIFEST, storage);
    if (!result.ok) {
      this.extensionImportError = result.errors.join(' ');
      this._refreshExtensionsPanel();
      this.onToast?.(`No se pudo instalar el ejemplo Contador: ${result.errors[0] || 'manifiesto inválido'}`);
      return null;
    }
    this.extensionImportError = '';
    const activated = this.setExtensionActive('contador', true, { silent: true });
    this.onToast?.(activated
      ? 'Extensión «Contador» instalada y activada en el proyecto.'
      : 'Extensión «Contador» instalada; actívala cuando quieras en este proyecto.');
    this._refreshExtensionsPanel();
    return result.manifest;
  }

  installExtensionManifestText(text) {
    let raw = text;
    if (typeof text === 'string') {
      try { raw = JSON.parse(text); }
      catch (err) {
        this.extensionImportError = 'El archivo no es JSON válido.';
        this.extensionPendingImport = null;
        this._refreshExtensionsPanel();
        this.onToast?.(`Extensión no válida: ${this.extensionImportError}`);
        return null;
      }
    }
    const isFile = raw && typeof raw === 'object' && !Array.isArray(raw)
      && (raw.format === EXTENSION_FILE_FORMAT || ('manifest' in raw && 'checksum' in raw));
    if (isFile) return this.importExtensionFile(raw);
    const parsed = parseExtensionManifest(raw);
    if (!parsed.ok) {
      this.extensionImportError = parsed.errors.join(' ');
      this.extensionPendingImport = null;
      this._refreshExtensionsPanel();
      this.onToast?.(`Extensión no válida: ${parsed.errors[0] || 'revisa el manifiesto'}`);
      return null;
    }
    const compat = checkExtensionCompatibility(parsed.manifest, { appVersion: APP_VERSION, apiVersion: EXTENSION_API_VERSION });
    if (!compat.compatible) {
      this.extensionImportError = `No compatible: ${compat.reasons.join(' ')}`;
      this.extensionPendingImport = null;
      this._refreshExtensionsPanel();
      this.onToast?.(`Extensión no compatible: ${compat.reasons[0] || 'revisa su manifiesto'}`);
      return null;
    }
    return this._stageExtensionImport(parsed.manifest);
  }

  importExtensionFile(raw) {
    const parsed = parseExtensionFile(raw, { appVersion: APP_VERSION, apiVersion: EXTENSION_API_VERSION });
    if (!parsed.ok) {
      this.extensionImportError = parsed.errors.join(' ');
      this.extensionPendingImport = null;
      this._refreshExtensionsPanel();
      this.onToast?.(`Extensión no válida: ${parsed.errors[0] || 'revisa el archivo .probon-ext'}`);
      return null;
    }
    return this._stageExtensionImport(parsed.manifest);
  }

  _stageExtensionImport(manifest) {
    const storage = this.library?.storage || null;
    const existing = loadInstalledExtensions(storage).find((item) => item.id === manifest.id) || null;
    this.extensionImportError = '';
    if (!existing) return this._commitExtensionImport(manifest, { replaced: null });
    if (existing.version === manifest.version && JSON.stringify(existing) === JSON.stringify(manifest)) {
      return this._commitExtensionImport(manifest, { replaced: null });
    }
    this.extensionPendingImport = {
      manifest,
      existingVersion: existing.version,
      existingName: existing.name || existing.id,
      newVersion: manifest.version,
    };
    this._refreshExtensionsPanel();
    this.onToast?.(`«${manifest.name}» ya existe como v${existing.version}. Confirma si quieres reemplazarla por v${manifest.version}.`);
    return null;
  }

  confirmExtensionImport() {
    const pending = this.extensionPendingImport;
    if (!pending || !pending.manifest) {
      this.extensionPendingImport = null;
      return null;
    }
    return this._commitExtensionImport(pending.manifest, {
      replaced: { id: pending.manifest.id, version: pending.existingVersion },
    });
  }

  cancelExtensionImport() {
    this.extensionPendingImport = null;
    this._refreshExtensionsPanel();
  }

  _commitExtensionImport(manifest, options = {}) {
    const storage = this.library?.storage || null;
    const result = installLocalExtension(manifest, storage);
    if (!result.ok) {
      this.extensionImportError = result.errors.join(' ');
      this.extensionPendingImport = null;
      this._refreshExtensionsPanel();
      this.onToast?.(`No se pudo instalar la extensión: ${result.errors[0] || 'manifiesto inválido'}`);
      return null;
    }
    this.extensionImportError = '';
    this.extensionPendingImport = null;
    this.extensionState = updateProjectExtensionManifest(this.extensionState, manifest);
    if (typeof this._applyExtensionRuntime === 'function') this._applyExtensionRuntime();
    if (typeof this._recordHistory === 'function') {
      this._recordHistory(`Extensiones: importar «${manifest.name}» v${manifest.version}`, 'extensiones');
    }
    this.onToast?.(options.replaced
      ? `Extensión «${manifest.name}» reemplazada por v${manifest.version}; el proyecto conserva sus datos.`
      : `Extensión «${manifest.name}» v${manifest.version} instalada en este dispositivo. Actívala para este proyecto.`);
    this.onLive?.();
    this._refreshExtensionsPanel();
    this._refreshInspectorPanel();
    return manifest;
  }

  exportLocalExtension(id) {
    const extId = String(id ?? '').trim().toLowerCase();
    if (!extId) return null;
    const manifest = loadInstalledExtensions(this.library?.storage || null).find((item) => item.id === extId) || null;
    if (!manifest) {
      this.onToast?.('Esa extensión local no está instalada.');
      return null;
    }
    const built = buildExtensionFile(manifest);
    if (!built.ok) {
      this.onToast?.(`No se pudo exportar la extensión: ${built.errors[0] || 'manifiesto inválido'}`);
      return null;
    }
    const filename = extensionFileName(manifest);
    this._downloadTextFile(filename, extensionFileText(manifest));
    this.onToast?.(`Extensión «${manifest.name}» v${manifest.version} exportada como ${filename} · suma ${built.file.checksum.slice(0, 8)}…`);
    return built.file;
  }

  _downloadTextFile(filename, text, mime = 'application/json') {
    try {
      if (typeof document === 'undefined' || typeof Blob === 'undefined') return false;
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body?.appendChild?.(a);
      a.click?.();
      a.remove?.();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (err) { /* ignorar */ } }, 1500);
      return true;
    } catch (err) {
      return false;
    }
  }

  setExtensionActive(id, enabled, options = {}) {
    const extId = String(id ?? '').trim().toLowerCase();
    if (!extId) return false;
    const storage = this.library?.storage || null;
    const installed = loadInstalledExtensions(storage);
    const manifest = installed.find((item) => item.id === extId)
      || (this.extensionState?.manifests ? this.extensionState.manifests[extId] : null)
      || null;
    if (!manifest) {
      if (!options.silent) this.onToast?.(`La extensión «${extId}» no está instalada en este dispositivo.`);
      return false;
    }
    if (enabled) {
      const compat = checkExtensionCompatibility(manifest, { appVersion: APP_VERSION, apiVersion: EXTENSION_API_VERSION });
      if (!compat.compatible) {
        if (!options.silent) this.onToast?.(`Extensión «${manifest.name}» no compatible: ${compat.reasons[0] || 'revisa su manifiesto'}`);
        return false;
      }
      this.extensionState = enableProjectExtension(this.extensionState, manifest);
    } else {
      this.extensionState = disableProjectExtension(this.extensionState, extId);
    }
    if (typeof this._applyExtensionRuntime === 'function') this._applyExtensionRuntime();
    if (typeof this._recordHistory === 'function') {
      this._recordHistory(`Extensiones: ${enabled ? 'activar' : 'desactivar'} «${manifest.name}»`, 'extensiones');
    }
    if (!options.silent) {
      this.onToast?.(enabled
        ? `Extensión «${manifest.name}» activada en el proyecto.`
        : `Extensión «${manifest.name}» desactivada; sus datos y referencias pendientes se conservan.`);
    }
    this.onLive?.();
    this._refreshExtensionsPanel();
    this._refreshInspectorPanel();
    return true;
  }

  removeLocalExtension(id) {
    const extId = String(id ?? '').trim().toLowerCase();
    const state = normalizeProjectExtensions(this.extensionState);
    if (state.active.includes(extId)) {
      this.onToast?.('Desactiva la extensión en este proyecto antes de quitarla del dispositivo.');
      return false;
    }
    const result = uninstallLocalExtension(extId, this.library?.storage || null);
    if (!result.ok) {
      this.onToast?.('Esa extensión local no está instalada.');
      return false;
    }
    this.onToast?.(`Extensión local «${extId}» quitada del dispositivo.`);
    this._refreshExtensionsPanel();
    return true;
  }

  _refreshInspectorPanel() {
    if (!this.openState || this.rightTab !== 'inspector') return;
    const body = this._q ? this._q('#studioRightBody') : null;
    if (body && typeof this._renderInspector === 'function') this._renderInspector(body);
  }

  _extensionInspectorHtml() {
    const manifests = activeExtensionManifests(this.extensionState);
    if (!manifests.length) return '';
    const state = normalizeProjectExtensions(this.extensionState);
    const sections = [];
    for (const manifest of manifests) {
      const data = state.data[manifest.id] || extensionDataDefaults(manifest);
      for (const section of manifest.inspector || []) {
        const fields = (section.fields || []).map((field) => {
          const value = data[field.name] !== undefined ? data[field.name] : field.default;
          const attrs = `data-ext-id="${esc(manifest.id)}" data-ext-field="${esc(field.name)}" data-focusable`;
          const label = field.label || field.name;
          if (field.type === 'checkbox') {
            return `<label class="studio-rule-check"><input type="checkbox" ${attrs}${value ? ' checked' : ''}> ${esc(label)}</label>`;
          }
          if (field.type === 'select') {
            const options = (field.options || []).map((opt) => `<option value="${esc(opt.value)}"${String(opt.value) === String(value) ? ' selected' : ''}>${esc(opt.label)}</option>`).join('');
            return `<div class="field-row studio-rule-field"><label>${esc(label)}</label><select ${attrs}>${options}</select></div>`;
          }
          if (field.type === 'number') {
            const min = field.min !== undefined ? ` min="${esc(field.min)}"` : '';
            const max = field.max !== undefined ? ` max="${esc(field.max)}"` : '';
            const step = field.step !== undefined ? field.step : 1;
            return `<div class="field-row studio-rule-field"><label>${esc(label)}</label><input type="number" step="${esc(step)}"${min}${max} ${attrs} value="${esc(value)}"></div>`;
          }
          return `<div class="field-row studio-rule-field"><label>${esc(label)}</label><input type="text" maxlength="80" ${attrs} value="${esc(value)}"></div>`;
        }).join('');
        sections.push(`<div class="studio-insp-section ext-inspector" data-ext-inspector="${esc(manifest.id)}:${esc(section.id)}">
          <h3>Extensión · ${esc(section.title)}</h3>
          <p class="muted">Componente «${esc(section.component || '—')}» de la extensión «${esc(manifest.name)}» v${esc(manifest.version)}.</p>
          ${fields}
        </div>`);
      }
    }
    return sections.join('');
  }

  _bindExtensionInspector(body) {
    for (const input of body.querySelectorAll('[data-ext-id][data-ext-field]')) {
      input.addEventListener('change', () => {
        const id = input.dataset.extId;
        const field = input.dataset.extField;
        const value = input.type === 'checkbox' ? !!input.checked : (input.type === 'number' ? Number(input.value) : input.value);
        this.extensionState = setProjectExtensionData(this.extensionState, id, field, value);
        if (typeof this._applyExtensionRuntime === 'function') this._applyExtensionRuntime();
        if (typeof this._recordHistory === 'function') this._recordHistory(`Extensión: cambiar ${field}`, 'extensiones');
        this.onLive?.();
      });
    }
  }

  _renderExtensions(body) {
    if (!body) return;
    const installed = loadInstalledExtensions(this.library?.storage || null);
    const state = normalizeProjectExtensions(this.extensionState);
    const activeSet = new Set(state.active);
    const diagnostics = extensionDiagnostics(state, {
      graph: this.graph && typeof this.graph.getState === 'function' ? this.graph.getState() : null,
      blankScene: this.game && typeof this.game.getScene === 'function' ? this.game.getScene() : null,
    });
    const cardHtml = (manifest) => {
      const compat = checkExtensionCompatibility(manifest, { appVersion: APP_VERSION, apiVersion: EXTENSION_API_VERSION });
      const active = activeSet.has(manifest.id) && !!state.manifests[manifest.id];
      const snapshot = state.manifests[manifest.id] || null;
      const components = (manifest.components || []).map((comp) => comp.name);
      const inspector = (manifest.inspector || []).map((section) => section.title);
      const nodes = (manifest.nodes || []).map((node) => `${node.title} (${node.kind})`);
      const points = [
        components.length ? `componentes: ${components.join(', ')}` : '',
        inspector.length ? `inspector: ${inspector.join(', ')}` : '',
        nodes.length ? `nodos: ${nodes.join(', ')}` : '',
      ].filter(Boolean).join(' · ') || 'sin puntos de extensión';
      const compatText = compat.compatible
        ? `Compatible con Void2D ${manifest.compatibility.probon} (app ${APP_VERSION})`
        : `No compatible: ${compat.reasons.join(' ')}`;
      return `<div class="ext-card${active ? ' active' : ''}" data-extension-card="${esc(manifest.id)}">
        <div class="ext-card-head"><strong>${esc(manifest.name)}</strong><span class="badge ${active ? 'good' : ''}">${active ? 'Activada' : 'Desactivada'}</span></div>
        <p class="muted">id ${esc(manifest.id)} · v${esc(manifest.version)} · manifiesto ${esc(manifest.manifestVersion)} · API ${esc(manifest.apiVersion)}${snapshot && snapshot.version !== manifest.version ? ` · proyecto v${esc(snapshot.version)}` : ''}</p>
        <p class="muted">${esc(compatText)}</p>
        <p>${esc(manifest.description || 'Sin descripción.')}</p>
        <p class="muted">${esc(points)}</p>
        <div class="tool-row">
          ${active
            ? `<button type="button" class="btn ghost small" data-ext-toggle="${esc(manifest.id)}" data-ext-enable="0" data-focusable>Desactivar en el proyecto</button>`
            : `<button type="button" class="btn ${compat.compatible ? 'accent' : 'ghost'} small" data-ext-toggle="${esc(manifest.id)}" data-ext-enable="1" data-focusable${compat.compatible ? '' : ' disabled'}>Activar en el proyecto</button>`}
          ${!active ? `<button type="button" class="btn ghost small" data-ext-remove="${esc(manifest.id)}" data-focusable>Quitar del dispositivo</button>` : ''}
          <button type="button" class="btn ghost small" data-ext-export="${esc(manifest.id)}" data-focusable>Exportar</button>
        </div>
      </div>`;
    };
    const pendingImport = this.extensionPendingImport && this.extensionPendingImport.manifest ? this.extensionPendingImport : null;
    const replaceHtml = pendingImport
      ? `<div class="ext-confirm" id="extReplacePrompt">
          <p><strong>«${esc(pendingImport.manifest.name)}» v${esc(pendingImport.newVersion)} ya existe en este dispositivo como v${esc(pendingImport.existingVersion)}.</strong> ¿Reemplazar la versión instalada? El proyecto conserva sus datos y sus referencias pendientes.</p>
          <div class="tool-row">
            <button type="button" class="btn accent small" id="extReplaceConfirm" data-focusable>Reemplazar por v${esc(pendingImport.newVersion)}</button>
            <button type="button" class="btn ghost small" id="extReplaceCancel" data-focusable>Cancelar</button>
          </div>
        </div>`
      : '';
    const pendingHtml = diagnostics.pendingReferences.length
      ? `<ul class="ext-ref-list">${diagnostics.pendingReferences.map((ref) => `<li>${esc(ref.message)}</li>`).join('')}</ul>`
      : '<p class="muted">Sin referencias pendientes: todas las extensiones usadas por el proyecto están activas.</p>';
    const preservedHtml = diagnostics.preservedData.length
      ? `<ul class="ext-ref-list">${diagnostics.preservedData.map((item) => `<li>Se conservan los datos de «${esc(item.name)}» (${esc(item.fields.join(', ') || 'sin campos')}): ${esc(JSON.stringify(item.values))}.</li>`).join('')}</ul>`
      : '';
    body.innerHTML = `
      <div class="studio-panel-head">
        <div><strong>EXTENSIONES LOCALES</strong><small>manifiesto versionado · compatibilidad declarada · activación por proyecto</small></div>
        <span class="badge">${installed.length} instalada${installed.length === 1 ? '' : 's'}</span>
      </div>
      <p class="muted">Las extensiones se instalan en este dispositivo y se activan por proyecto. Puntos de extensión: <b>componentes</b> (componentes ECS con datos en los objetos), <b>inspector</b> (campos en el panel Inspector) y <b>nodos</b> (nodos visuales del grafo de reglas). Manifiesto: format «${esc(EXTENSION_FORMAT)}», manifestVersion ${EXTENSION_MANIFEST_VERSION}, apiVersion ${EXTENSION_API_VERSION}, version x.y.z y compatibility.probon.</p>
      <div class="studio-insp-section" id="extInstallSection">
        <h3>Instalar</h3>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="extInstallExample" data-focusable>Instalar ejemplo: Contador</button>
          <button type="button" class="btn ghost small" id="extImportButton" data-focusable>Importar archivo .probon-ext</button>
          <input type="file" id="extImportFile" accept=".probon-ext,application/json,.json" hidden>
        </div>
        <p class="muted">El ejemplo Contador añade un componente, campos en el Inspector y el nodo visual «Sumar al contador». Cada extensión instalada se exporta como archivo .probon-ext (manifiesto, versión y suma de comprobación) para instalarla en otro dispositivo.</p>
        ${replaceHtml}
        ${this.extensionImportError ? `<p class="muted err" id="extImportError">${esc(this.extensionImportError)}</p>` : ''}
      </div>
      <div class="studio-insp-section" id="extInstalledSection">
        <h3>Instaladas en el dispositivo (${installed.length})</h3>
        ${installed.length ? installed.map(cardHtml).join('') : '<p class="muted">Aún no hay extensiones locales. Instala el ejemplo Contador o importa un manifiesto JSON.</p>'}
      </div>
      <div class="studio-insp-section" id="extPendingSection">
        <h3>Referencias pendientes</h3>
        ${pendingHtml}
        ${preservedHtml}
      </div>
    `;
    body.querySelector('#extInstallExample')?.addEventListener('click', () => this.installExtensionExample());
    const fileInput = body.querySelector('#extImportFile');
    body.querySelector('#extImportButton')?.addEventListener('click', () => fileInput?.click());
    body.querySelector('#extReplaceConfirm')?.addEventListener('click', () => this.confirmExtensionImport());
    body.querySelector('#extReplaceCancel')?.addEventListener('click', () => this.cancelExtensionImport());
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const read = typeof file.text === 'function'
        ? file.text()
        : new Promise((resolve, reject) => {
          try {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
            reader.readAsText(file);
          } catch (err) { reject(err); }
        });
      read.then((text) => this.installExtensionManifestText(text))
        .catch((err) => {
          this.extensionImportError = `No se pudo leer el archivo de extensión: ${err?.message || err}`;
          this._refreshExtensionsPanel();
        });
      fileInput.value = '';
    });
    for (const btn of body.querySelectorAll('[data-ext-toggle]')) {
      btn.addEventListener('click', () => {
        this.setExtensionActive(btn.dataset.extToggle, btn.dataset.extEnable === '1');
      });
    }
    for (const btn of body.querySelectorAll('[data-ext-remove]')) {
      btn.addEventListener('click', () => this.removeLocalExtension(btn.dataset.extRemove));
    }
    for (const btn of body.querySelectorAll('[data-ext-export]')) {
      btn.addEventListener('click', () => this.exportLocalExtension(btn.dataset.extExport));
    }
  }

  buildProject() {
    let data = null;
    try { data = JSON.parse(JSON.stringify(this.game.data)); } catch (err) { data = null; }
    let customMod = '';
    try { customMod = this._getCustomModCode(); } catch (err) { customMod = ''; }
    const mode = normalizeProjectMode(this.game?.mode);
    let resourcesJson = defaultResourceLibrary();
    let atlasImports = this.editor?.getAtlasImports?.() || [];
    if (this.resourceLibrary) {
      this._syncResourcesFromRuntime(this.resourceLibrary);
      resourcesJson = this.resourceLibrary.toJSON();
      const imageItems = this.resourceLibrary.items.filter((item) => item.type === 'image');
      if (imageItems.length) atlasImports = this.resourceLibrary.toAtlasImports();
    }
    let extensions = normalizeProjectExtensions(this.extensionState);
    if (this.game && typeof this.game.getExtensionData === 'function') {
      const liveData = this.game.getExtensionData();
      if (liveData && typeof liveData === 'object' && Object.keys(liveData).length) {
        extensions = normalizeProjectExtensions({ ...extensions, data: { ...(extensions.data || {}), ...liveData } });
      }
    }
    const project = {
      name: this.projectName || 'Void2D',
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
      atlasImports,
      autotile: JSON.parse(JSON.stringify(this.game.world.autotileRules)),
      wang: JSON.parse(JSON.stringify(this.game.world.wangRules || defaultWangRules())),
      mapPhysics: this.editor?.getMapPhysicsState?.() || { version: 1, colliders: [], joints: [] },
      actions: typeof this.game?.getActionBindings === 'function' ? this.game.getActionBindings() : defaultProjectActions(),
      actions2: typeof this.game?.getPlayer2Bindings === 'function' ? this.game.getPlayer2Bindings() : defaultProjectActions2(),
      coop: typeof this.game?.isCoopEnabled === 'function' ? this.game.isCoopEnabled() : false,
      resources: resourcesJson,
      rig: this.editor?.rigLab?.toProjectJSON?.() || null,
      particlePresets: typeof this.game?.getParticlePresets === 'function' ? this.game.getParticlePresets() : null,
      learnGame: this.learnGame || '',
      extensions,
    };
    // Mapa del proyecto (tiles editados, capas decorado/techo/colisión y
    // física ya incluida en map physics): se guarda con el .probon y se
    // recupera al abrirlo, también en los proyectos 2D vacíos.
    if (this.game?.world && typeof this.game.world.serialize === 'function' && typeof this._captureHistoryMap === 'function') {
      try { project.map = this._captureHistoryMap(); } catch (err) { /* mapa opcional */ }
    }
    if (mode === PROJECT_MODE_BLANK) {
      project.blankScene = this.game.getScene ? this.game.getScene() : defaultBlankScene();
      project.dialogues = typeof this.game.getDialogues === 'function' ? this.game.getDialogues() : emptyDialogueLibrary();
      project.dialogueLocale = typeof this.game.getDialogueLocale === 'function' ? this.game.getDialogueLocale() : '';
      project.animationMachines = typeof this.game.getAnimationMachines === 'function' ? this.game.getAnimationMachines() : {};
      project.customMod = '';
    }
    return project;
  }

  saveAll(options = {}) {
    const quiet = !!options.quiet;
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
      if (!quiet) this.log(`Proyecto «${project.name}» guardado en este dispositivo (assets, atlas externos, grafo, galería, datos, UI, shader, mods y versiones).`, 'ok');
      if (!quiet) this.onToast(worldOk ? `Proyecto «${project.name}» y partida guardados.` : `Proyecto «${project.name}» guardado; la partida no se pudo guardar.`);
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

  _webExportDialogEl() {
    if (typeof document === 'undefined') return null;
    if (this._webExportDialog && this._webExportDialog.isConnected) return this._webExportDialog;
    const dialog = document.createElement('section');
    dialog.id = 'studioWebExportDialog';
    dialog.className = 'web-export-dialog hidden';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'webExportTitle');
    dialog.innerHTML = `
      <div class="web-export-backdrop" data-web-export-close></div>
      <section class="web-export-panel">
        <header class="web-export-head">
          <div><strong id="webExportTitle">Exportar juego web</strong><small>Paquete estático independiente</small></div>
          <button type="button" class="icon-btn" id="webExportClose" aria-label="Cerrar">✕</button>
        </header>
        <div class="web-export-body">
          <p class="muted">Genera un ZIP con página de inicio, ejecución del juego, escenas y recursos necesarios. No incluye Studio, claves de IA ni partidas guardadas de otros proyectos.</p>
          <div id="webExportSummary"></div>
          <div id="webExportMissing"></div>
          <div id="webExportWarnings"></div>
          <p class="muted" id="webExportStatus"></p>
        </div>
        <footer class="web-export-actions">
          <div class="web-export-actions-left">
            <button type="button" class="btn ghost" id="webExportAndroid" data-focusable title="Exportar juego para Android (proyecto, APK de prueba y AAB)">Proyecto Android…</button>
            <button type="button" class="btn ghost" id="webExportIos" data-focusable title="Exportar juego para iOS (proyecto Xcode y simulador iPhone/iPad)">Proyecto iOS…</button>
            <button type="button" class="btn ghost" id="webExportDesktop" data-focusable title="Exportar juego para escritorio (Windows, macOS y Linux)">Escritorio…</button>
          </div>
          <button type="button" class="btn ghost" id="webExportCancel" data-focusable>Cancelar</button>
          <button type="button" class="btn accent" id="webExportDownload" data-focusable>Descargar juego web</button>
        </footer>
      </section>
    `;
    const host = this.root || document.getElementById('app') || document.body;
    host.appendChild(dialog);
    this._webExportDialog = dialog;
    return dialog;
  }

  closeWebGameExport() {
    if (this._webExportDialog) this._webExportDialog.classList.add('hidden');
  }

  // Abre el diálogo de exportación web: antes de descargar muestra el resumen
  // del paquete y las referencias faltantes del proyecto.
  openWebGameExport() {
    const dialog = this._webExportDialogEl();
    if (!dialog) return null;
    const project = this.buildProject();
    const report = analyzeWebGameExport(project);
    this._webExportProject = project;
    this._webExportReport = report;
    const summary = dialog.querySelector('#webExportSummary');
    const missingBox = dialog.querySelector('#webExportMissing');
    const warnBox = dialog.querySelector('#webExportWarnings');
    const status = dialog.querySelector('#webExportStatus');
    const download = dialog.querySelector('#webExportDownload');
    const s = report.summary;
    const rows = [];
    rows.push(`<div class="stat-line"><span>Proyecto</span><b>${esc(report.name)}</b></div>`);
    rows.push(`<div class="stat-line"><span>Tipo</span><b>${report.mode === PROJECT_MODE_COLONY ? 'Colonia' : '2D con escenas'}</b></div>`);
    if (report.mode === PROJECT_MODE_COLONY) {
      rows.push(`<div class="stat-line"><span>Datos</span><b>${s.items} ítems · ${s.recipes} recetas</b></div>`);
    } else {
      rows.push(`<div class="stat-line"><span>Escenas incluidas</span><b>${s.scenes} de ${s.totalScenes}</b></div>`);
      rows.push(`<div class="stat-line"><span>Escena inicial</span><b>${esc(s.initialScene || '—')}</b></div>`);
      rows.push(`<div class="stat-line"><span>Reglas</span><b>${s.rules}</b></div>`);
      rows.push(`<div class="stat-line"><span>Diálogos</span><b>${s.dialogues || 0}</b></div>`);
    }
    rows.push(`<div class="stat-line"><span>Recursos</span><b>${s.images} imagen(es) · ${s.frames} cuadros · ${s.scripts} script(s)</b></div>`);
    if (summary) summary.innerHTML = rows.join('');
    if (missingBox) {
      missingBox.innerHTML = report.missing.length
        ? `<h3>Referencias faltantes (${report.missing.length})</h3><ul class="web-export-list">${report.missing.map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul><p class="muted">Corrige estas referencias antes de exportar el juego.</p>`
        : '<p class="web-export-ok">Sin referencias faltantes.</p>';
    }
    if (warnBox) {
      warnBox.innerHTML = report.warnings.length
        ? `<h3>Avisos</h3><ul class="web-export-list">${report.warnings.map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul>`
        : '';
    }
    if (status) {
      status.textContent = report.ok
        ? `Listo: ${report.mode === PROJECT_MODE_COLONY ? 'colonia' : `${s.scenes} escena(s)`} · el paquete se descarga como ZIP.`
        : 'Resuelve las referencias faltantes para poder descargar el juego.';
    }
    if (download) download.disabled = !report.ok || !!this._webExportBusy;
    const close = () => this.closeWebGameExport();
    for (const node of dialog.querySelectorAll('[data-web-export-close], #webExportClose, #webExportCancel')) {
      node.onclick = close;
    }
    if (download) download.onclick = () => { this._downloadWebGameExport().catch(() => {}); };
    const androidBtn = dialog.querySelector('#webExportAndroid');
    if (androidBtn) androidBtn.onclick = () => { this.closeWebGameExport(); this.openAndroidGameExport(); };
    const iosBtn = dialog.querySelector('#webExportIos');
    if (iosBtn) iosBtn.onclick = () => { this.closeWebGameExport(); this.openIosGameExport(); };
    const desktopBtn = dialog.querySelector('#webExportDesktop');
    if (desktopBtn) desktopBtn.onclick = () => { this.closeWebGameExport(); this.openDesktopGameExport(); };
    dialog.classList.remove('hidden');
    return report;
  }

  async _downloadWebGameExport() {
    if (this._webExportBusy) return false;
    const dialog = this._webExportDialog;
    const project = this._webExportProject;
    const report = this._webExportReport;
    if (!project || !report || !report.ok) return false;
    const status = dialog?.querySelector('#webExportStatus');
    const button = dialog?.querySelector('#webExportDownload');
    this._webExportBusy = true;
    if (button) button.disabled = true;
    if (status) status.textContent = 'Cargando el runtime y generando el paquete…';
    try {
      const moduleSources = await loadWebGameRuntimeSources(report.mode);
      const built = buildWebGameExport(project, { moduleSources });
      if (!built.ok) {
        if (status) status.textContent = 'Hay referencias faltantes; corrígelas y vuelve a intentarlo.';
        return false;
      }
      if (!downloadWebGamePackage(built)) throw new Error('el navegador no permitió descargar el archivo');
      if (status) status.textContent = `Descargado ${built.filename}.`;
      this.onToast?.(`Juego web exportado: ${built.filename} (${exportSizeLabel(built.size)})`);
      this.log?.(`Juego web exportado: ${built.filename} · ${built.files.length} archivo(s) · ${exportSizeLabel(built.size)}.`, 'ok');
      this.onApplied?.('Juego web exportado', 'exportar');
      try { this.onWebGameExported?.(built, project); } catch (err) { /* aviso opcional */ }
      this.closeWebGameExport();
      return true;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (status) status.textContent = `No se pudo exportar: ${message}`;
      this.onToast?.(`No se pudo exportar el juego web: ${message}`);
      this.log?.(`Exportación web fallida: ${message}`, 'err');
      return false;
    } finally {
      this._webExportBusy = false;
      if (button) button.disabled = false;
    }
  }

  _androidExportDialogEl() {
    if (typeof document === 'undefined') return null;
    if (this._androidExportDialog && this._androidExportDialog.isConnected) return this._androidExportDialog;
    const dialog = document.createElement('section');
    dialog.id = 'studioAndroidExportDialog';
    dialog.className = 'web-export-dialog android-export-dialog hidden';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'androidExportTitle');
    dialog.innerHTML = `
      <div class="web-export-backdrop" data-android-export-close></div>
      <section class="web-export-panel">
        <header class="web-export-head">
          <div><strong id="androidExportTitle">Exportar juego para Android</strong><small>Proyecto Android · APK de prueba y AAB firmada</small></div>
          <button type="button" class="icon-btn" id="androidExportClose" aria-label="Cerrar">✕</button>
        </header>
        <div class="web-export-body">
          <p class="muted android-export-note">Genera un proyecto Android autónomo con el juego dentro de <code>assets/www</code>, sin Studio ni servidor. Incluye guion de compilación para una APK de prueba y una AAB de distribución firmada con tu keystore externo.</p>
          <div id="androidExportSummary"></div>
          <div class="android-export-form">
            <label class="android-export-field"><span>Nombre de la app</span><input id="androidExportAppName" type="text" maxlength="60" spellcheck="false" autocomplete="off"></label>
            <label class="android-export-field"><span>Identificador (applicationId)</span><input id="androidExportApplicationId" type="text" maxlength="150" spellcheck="false" autocomplete="off" placeholder="com.probon.game.mijuego"></label>
            <label class="android-export-field"><span>Orientación</span><select id="androidExportOrientation">${ANDROID_ORIENTATIONS.map((entry) => `<option value="${entry.id}">${esc(entry.label)}</option>`).join('')}</select></label>
            <label class="android-export-field"><span>Versión (versionName)</span><input id="androidExportVersionName" type="text" maxlength="40" spellcheck="false" autocomplete="off" placeholder="1.0.0"></label>
            <label class="android-export-field"><span>Código de versión (versionCode)</span><input id="androidExportVersionCode" type="number" min="1" step="1" inputmode="numeric"></label>
          </div>
          <p class="muted android-export-note">Firma externa: el keystore se entrega al compilar mediante variables de entorno o secretos de GitHub Actions; el proyecto no guarda claves. El APK de prueba instala el juego directamente, sin conexión y sin ser la app del editor.</p>
          <div id="androidExportMissing"></div>
          <div id="androidExportErrors"></div>
          <p class="muted" id="androidExportStatus"></p>
        </div>
        <footer class="web-export-actions">
          <button type="button" class="btn ghost" id="androidExportCancel" data-focusable>Cancelar</button>
          <button type="button" class="btn accent" id="androidExportDownload" data-focusable>Descargar proyecto Android</button>
        </footer>
      </section>
    `;
    const host = this.root || document.getElementById('app') || document.body;
    host.appendChild(dialog);
    this._androidExportDialog = dialog;
    dialog.addEventListener('input', () => this._refreshAndroidExportDialog());
    dialog.addEventListener('change', () => this._refreshAndroidExportDialog());
    for (const node of dialog.querySelectorAll('[data-android-export-close], #androidExportClose, #androidExportCancel')) {
      node.onclick = () => this.closeAndroidGameExport();
    }
    const download = dialog.querySelector('#androidExportDownload');
    if (download) download.onclick = () => { this._downloadAndroidGameExport().catch(() => {}); };
    return dialog;
  }

  closeAndroidGameExport() {
    if (this._androidExportDialog) this._androidExportDialog.classList.add('hidden');
  }

  openAndroidGameExport() {
    const dialog = this._androidExportDialogEl();
    if (!dialog) return null;
    const project = this.buildProject();
    const report = analyzeWebGameExport(project);
    this._androidExportProject = project;
    this._androidExportReport = report;
    const defaults = defaultAndroidConfig({ name: report.name, slug: report.slug });
    const setValue = (selector, value) => {
      const input = dialog.querySelector(selector);
      if (input) input.value = String(value ?? '');
    };
    setValue('#androidExportAppName', defaults.appName);
    setValue('#androidExportApplicationId', defaults.applicationId);
    setValue('#androidExportOrientation', defaults.orientation);
    setValue('#androidExportVersionName', defaults.versionName);
    setValue('#androidExportVersionCode', defaults.versionCode);
    const summary = dialog.querySelector('#androidExportSummary');
    const s = report.summary;
    const rows = [];
    if (report.mode === PROJECT_MODE_COLONY) {
      rows.push(`<div class="stat-line"><span>Juego</span><b>Colonia · ${s.items} ítems · ${s.recipes} recetas</b></div>`);
    } else {
      rows.push(`<div class="stat-line"><span>Juego</span><b>2D con escenas · ${s.scenes} de ${s.totalScenes} escenas</b></div>`);
    }
    rows.push(`<div class="stat-line"><span>Recursos</span><b>${s.images} imagen(es) · ${s.frames} cuadros · ${s.scripts} script(s)</b></div>`);
    rows.push('<div class="stat-line"><span>APK de prueba</span><b>Firma de prueba · instalable sin conexión</b></div>');
    rows.push('<div class="stat-line"><span>AAB de distribución</span><b>Firma externa con tu keystore</b></div>');
    if (summary) summary.innerHTML = rows.join('');
    dialog.classList.remove('hidden');
    this._refreshAndroidExportDialog();
    return report;
  }

  _refreshAndroidExportDialog() {
    const dialog = this._androidExportDialog;
    if (!dialog) return null;
    const report = this._androidExportReport || { name: '', slug: '', missing: [], ok: false, summary: null };
    const defaults = defaultAndroidConfig({ name: report.name, slug: report.slug });
    const raw = {
      appName: dialog.querySelector('#androidExportAppName')?.value ?? '',
      applicationId: dialog.querySelector('#androidExportApplicationId')?.value ?? '',
      orientation: dialog.querySelector('#androidExportOrientation')?.value ?? defaults.orientation,
      versionName: dialog.querySelector('#androidExportVersionName')?.value ?? '',
      versionCode: dialog.querySelector('#androidExportVersionCode')?.value ?? '',
    };
    const normalized = normalizeAndroidConfig(raw, defaults);
    const missing = Array.isArray(report.missing) ? report.missing : [];
    const missingBox = dialog.querySelector('#androidExportMissing');
    if (missingBox) {
      missingBox.innerHTML = missing.length
        ? `<h3>Referencias faltantes (${missing.length})</h3><ul class="web-export-list">${missing.map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul><p class="muted">Corrige estas referencias antes de exportar el proyecto Android.</p>`
        : '<p class="web-export-ok">Sin referencias faltantes.</p>';
    }
    const errorsBox = dialog.querySelector('#androidExportErrors');
    if (errorsBox) {
      errorsBox.innerHTML = normalized.errors.length
        ? `<h3>Revisa la configuración</h3><ul class="web-export-list">${normalized.errors.map((message) => `<li>${esc(message)}</li>`).join('')}</ul>`
        : '';
    }
    const valid = normalized.ok && !!report.ok && !missing.length;
    const download = dialog.querySelector('#androidExportDownload');
    if (download) download.disabled = !valid || !!this._androidExportBusy;
    const status = dialog.querySelector('#androidExportStatus');
    if (status) {
      status.textContent = valid
        ? `Listo: ${normalized.config.applicationId} · versión ${normalized.config.versionName} (${normalized.config.versionCode}) · APK de prueba y AAB con firma externa.`
        : 'Corrige la configuración o las referencias faltantes para descargar.';
    }
    this._androidExportConfig = normalized.config;
    this._androidExportValid = valid;
    return normalized;
  }

  async _downloadAndroidGameExport() {
    if (this._androidExportBusy) return false;
    const dialog = this._androidExportDialog;
    const project = this._androidExportProject;
    const report = this._androidExportReport;
    if (!dialog || !project || !report || !report.ok) return false;
    const normalized = this._refreshAndroidExportDialog();
    if (!normalized || !normalized.ok) return false;
    const status = dialog.querySelector('#androidExportStatus');
    const button = dialog.querySelector('#androidExportDownload');
    this._androidExportBusy = true;
    if (button) button.disabled = true;
    if (status) status.textContent = 'Cargando el runtime y generando el proyecto Android…';
    try {
      const moduleSources = await loadWebGameRuntimeSources(report.mode);
      const webGame = buildWebGameExport(project, { moduleSources, persist: true });
      if (!webGame.ok) {
        if (status) status.textContent = 'Hay referencias faltantes; corrígelas y vuelve a intentarlo.';
        return false;
      }
      const built = buildGameAndroidProject(webGame, normalized.config);
      if (!built.ok) {
        if (status) status.textContent = `No se pudo generar el proyecto Android: ${built.errors[0] || 'error'}`;
        return false;
      }
      if (!downloadAndroidProject(built)) throw new Error('el navegador no permitió descargar el archivo');
      if (status) status.textContent = `Descargado ${built.filename}.`;
      this.onToast?.(`Proyecto Android exportado: ${built.filename} (${exportSizeLabel(built.size)})`);
      this.log?.(`Proyecto Android exportado: ${built.filename} · ${built.files.length} archivo(s) · ${exportSizeLabel(built.size)} · ${built.config.applicationId} ${built.config.versionName} (${built.config.versionCode}).`, 'ok');
      this.onApplied?.('Proyecto Android exportado', 'exportar');
      this.closeAndroidGameExport();
      return true;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (status) status.textContent = `No se pudo exportar: ${message}`;
      this.onToast?.(`No se pudo exportar el proyecto Android: ${message}`);
      this.log?.(`Exportación Android fallida: ${message}`, 'err');
      return false;
    } finally {
      this._androidExportBusy = false;
      if (button && this._androidExportDialog && !this._androidExportDialog.classList.contains('hidden')) {
        button.disabled = !this._androidExportValid;
      }
    }
  }

  _iosExportDialogEl() {
    if (typeof document === 'undefined') return null;
    if (this._iosExportDialog && this._iosExportDialog.isConnected) return this._iosExportDialog;
    const dialog = document.createElement('section');
    dialog.id = 'studioIosExportDialog';
    dialog.className = 'web-export-dialog android-export-dialog ios-export-dialog hidden';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'iosExportTitle');
    dialog.innerHTML = `
      <div class="web-export-backdrop" data-ios-export-close></div>
      <section class="web-export-panel">
        <header class="web-export-head">
          <div><strong id="iosExportTitle">Exportar juego para iOS</strong><small>Proyecto Xcode · Simulador iPhone/iPad</small></div>
          <button type="button" class="icon-btn" id="iosExportClose" aria-label="Cerrar">✕</button>
        </header>
        <div class="web-export-body">
          <p class="muted android-export-note">Genera un proyecto Xcode autónomo con el juego dentro de <code>ios/…/www</code>, sin Studio ni servidor. Incluye compilación reproducible para el Simulador y los ajustes para firmar la distribución con tu cuenta de Apple.</p>
          <div id="iosExportSummary"></div>
          <div class="android-export-form">
            <label class="android-export-field"><span>Nombre de la app</span><input id="iosExportAppName" type="text" maxlength="60" spellcheck="false" autocomplete="off"></label>
            <label class="android-export-field"><span>Identificador (bundle ID)</span><input id="iosExportBundleId" type="text" maxlength="155" spellcheck="false" autocomplete="off" placeholder="com.probon.game.mijuego"></label>
            <label class="android-export-field"><span>Orientación</span><select id="iosExportOrientation">${IOS_ORIENTATIONS.map((entry) => `<option value="${entry.id}">${esc(entry.label)}</option>`).join('')}</select></label>
            <label class="android-export-field"><span>Zonas seguras</span><select id="iosExportSafeAreas">${IOS_SAFE_AREAS.map((entry) => `<option value="${entry.id}">${esc(entry.label)}</option>`).join('')}</select></label>
            <label class="android-export-field"><span>Versión (CFBundleShortVersionString)</span><input id="iosExportVersionName" type="text" maxlength="40" spellcheck="false" autocomplete="off" placeholder="1.0.0"></label>
            <label class="android-export-field"><span>Compilación (CFBundleVersion)</span><input id="iosExportBuildNumber" type="number" min="1" step="1" inputmode="numeric"></label>
            <label class="android-export-field"><span>Equipo de desarrollo (Team ID)</span><input id="iosExportTeamId" type="text" maxlength="10" spellcheck="false" autocomplete="off" placeholder="ABCDE12345"></label>
            <label class="android-export-field"><span>Estilo de firma</span><select id="iosExportSigningStyle">${IOS_SIGNING_STYLES.map((entry) => `<option value="${entry.id}">${esc(entry.label)}</option>`).join('')}</select></label>
            <label class="android-export-field"><span>Perfil de aprovisionamiento</span><input id="iosExportProvisioningProfile" type="text" maxlength="120" spellcheck="false" autocomplete="off"></label>
            <label class="android-export-field"><span>Identidad de firma</span><input id="iosExportSigningIdentity" type="text" maxlength="80" spellcheck="false" autocomplete="off" placeholder="Apple Development / Apple Distribution"></label>
          </div>
          <p class="muted android-export-note">Compilación para Simulador: macOS con Xcode (o flujo de Actions en macOS). La distribución firmada (IPA/App Store) necesita cuenta Apple Developer, Team ID, certificado y perfil de aprovisionamiento; el proyecto guarda los ajustes sin claves.</p>
          <div id="iosExportMissing"></div>
          <div id="iosExportErrors"></div>
          <p class="muted" id="iosExportStatus"></p>
        </div>
        <footer class="web-export-actions">
          <button type="button" class="btn ghost" id="iosExportCancel" data-focusable>Cancelar</button>
          <button type="button" class="btn accent" id="iosExportDownload" data-focusable>Descargar proyecto iOS</button>
        </footer>
      </section>
    `;
    const host = this.root || document.getElementById('app') || document.body;
    host.appendChild(dialog);
    this._iosExportDialog = dialog;
    dialog.addEventListener('input', () => this._refreshIosExportDialog());
    dialog.addEventListener('change', () => this._refreshIosExportDialog());
    for (const node of dialog.querySelectorAll('[data-ios-export-close], #iosExportClose, #iosExportCancel')) {
      node.onclick = () => this.closeIosGameExport();
    }
    const download = dialog.querySelector('#iosExportDownload');
    if (download) download.onclick = () => { this._downloadIosGameExport().catch(() => {}); };
    return dialog;
  }

  closeIosGameExport() {
    if (this._iosExportDialog) this._iosExportDialog.classList.add('hidden');
  }

  openIosGameExport() {
    const dialog = this._iosExportDialogEl();
    if (!dialog) return null;
    const project = this.buildProject();
    const report = analyzeWebGameExport(project);
    this._iosExportProject = project;
    this._iosExportReport = report;
    const defaults = defaultIosConfig({ name: report.name, slug: report.slug });
    const setValue = (selector, value) => {
      const input = dialog.querySelector(selector);
      if (input) input.value = String(value ?? '');
    };
    setValue('#iosExportAppName', defaults.appName);
    setValue('#iosExportBundleId', defaults.bundleId);
    setValue('#iosExportOrientation', defaults.orientation);
    setValue('#iosExportSafeAreas', defaults.safeAreas);
    setValue('#iosExportVersionName', defaults.versionName);
    setValue('#iosExportBuildNumber', defaults.buildNumber);
    setValue('#iosExportTeamId', defaults.teamId);
    setValue('#iosExportSigningStyle', defaults.signingStyle);
    setValue('#iosExportProvisioningProfile', defaults.provisioningProfile);
    setValue('#iosExportSigningIdentity', defaults.signingIdentity);
    const summary = dialog.querySelector('#iosExportSummary');
    const s = report.summary;
    const rows = [];
    if (report.mode === PROJECT_MODE_COLONY) {
      rows.push(`<div class="stat-line"><span>Juego</span><b>Colonia · ${s.items} ítems · ${s.recipes} recetas</b></div>`);
    } else {
      rows.push(`<div class="stat-line"><span>Juego</span><b>2D con escenas · ${s.scenes} de ${s.totalScenes} escenas</b></div>`);
    }
    rows.push(`<div class="stat-line"><span>Recursos</span><b>${s.images} imagen(es) · ${s.frames} cuadros · ${s.scripts} script(s)</b></div>`);
    rows.push('<div class="stat-line"><span>Simulador</span><b>App sin firmar · Xcode en macOS</b></div>');
    rows.push('<div class="stat-line"><span>Distribución firmada</span><b>Requiere cuenta Apple Developer, certificado y perfil</b></div>');
    if (summary) summary.innerHTML = rows.join('');
    dialog.classList.remove('hidden');
    this._refreshIosExportDialog();
    return report;
  }

  _refreshIosExportDialog() {
    const dialog = this._iosExportDialog;
    if (!dialog) return null;
    const report = this._iosExportReport || { name: '', slug: '', missing: [], ok: false, summary: null };
    const defaults = defaultIosConfig({ name: report.name, slug: report.slug });
    const raw = {
      appName: dialog.querySelector('#iosExportAppName')?.value ?? '',
      bundleId: dialog.querySelector('#iosExportBundleId')?.value ?? '',
      orientation: dialog.querySelector('#iosExportOrientation')?.value ?? defaults.orientation,
      safeAreas: dialog.querySelector('#iosExportSafeAreas')?.value ?? defaults.safeAreas,
      versionName: dialog.querySelector('#iosExportVersionName')?.value ?? '',
      buildNumber: dialog.querySelector('#iosExportBuildNumber')?.value ?? '',
      teamId: dialog.querySelector('#iosExportTeamId')?.value ?? defaults.teamId,
      signingStyle: dialog.querySelector('#iosExportSigningStyle')?.value ?? defaults.signingStyle,
      provisioningProfile: dialog.querySelector('#iosExportProvisioningProfile')?.value ?? '',
      signingIdentity: dialog.querySelector('#iosExportSigningIdentity')?.value ?? '',
    };
    const normalized = normalizeIosConfig(raw, defaults);
    const missing = Array.isArray(report.missing) ? report.missing : [];
    const missingBox = dialog.querySelector('#iosExportMissing');
    if (missingBox) {
      missingBox.innerHTML = missing.length
        ? `<h3>Referencias faltantes (${missing.length})</h3><ul class="web-export-list">${missing.map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul><p class="muted">Corrige estas referencias antes de exportar el proyecto iOS.</p>`
        : '<p class="web-export-ok">Sin referencias faltantes.</p>';
    }
    const errorsBox = dialog.querySelector('#iosExportErrors');
    if (errorsBox) {
      errorsBox.innerHTML = normalized.errors.length
        ? `<h3>Revisa la configuración</h3><ul class="web-export-list">${normalized.errors.map((message) => `<li>${esc(message)}</li>`).join('')}</ul>`
        : '';
    }
    const valid = normalized.ok && !!report.ok && !missing.length;
    const download = dialog.querySelector('#iosExportDownload');
    if (download) download.disabled = !valid || !!this._iosExportBusy;
    const status = dialog.querySelector('#iosExportStatus');
    if (status) {
      status.textContent = valid
        ? `Listo: ${normalized.config.bundleId} · versión ${normalized.config.versionName} (${normalized.config.buildNumber}) · simulador en macOS y ajustes de firma.`
        : 'Corrige la configuración o las referencias faltantes para descargar.';
    }
    this._iosExportConfig = normalized.config;
    this._iosExportValid = valid;
    return normalized;
  }

  async _downloadIosGameExport() {
    if (this._iosExportBusy) return false;
    const dialog = this._iosExportDialog;
    const project = this._iosExportProject;
    const report = this._iosExportReport;
    if (!dialog || !project || !report || !report.ok) return false;
    const normalized = this._refreshIosExportDialog();
    if (!normalized || !normalized.ok) return false;
    const status = dialog.querySelector('#iosExportStatus');
    const button = dialog.querySelector('#iosExportDownload');
    this._iosExportBusy = true;
    if (button) button.disabled = true;
    if (status) status.textContent = 'Cargando el runtime y generando el proyecto iOS…';
    try {
      const moduleSources = await loadWebGameRuntimeSources(report.mode);
      const webGame = buildWebGameExport(project, { moduleSources, persist: true });
      if (!webGame.ok) {
        if (status) status.textContent = 'Hay referencias faltantes; corrígelas y vuelve a intentarlo.';
        return false;
      }
      const built = buildGameIosProject(webGame, normalized.config);
      if (!built.ok) {
        if (status) status.textContent = `No se pudo generar el proyecto iOS: ${built.errors[0] || 'error'}`;
        return false;
      }
      if (!downloadIosProject(built)) throw new Error('el navegador no permitió descargar el archivo');
      if (status) status.textContent = `Descargado ${built.filename}.`;
      this.onToast?.(`Proyecto iOS exportado: ${built.filename} (${exportSizeLabel(built.size)})`);
      this.log?.(`Proyecto iOS exportado: ${built.filename} · ${built.files.length} archivo(s) · ${exportSizeLabel(built.size)} · ${built.config.bundleId} ${built.config.versionName} (${built.config.buildNumber}).`, 'ok');
      this.onApplied?.('Proyecto iOS exportado', 'exportar');
      this.closeIosGameExport();
      return true;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (status) status.textContent = `No se pudo exportar: ${message}`;
      this.onToast?.(`No se pudo exportar el proyecto iOS: ${message}`);
      this.log?.(`Exportación iOS fallida: ${message}`, 'err');
      return false;
    } finally {
      this._iosExportBusy = false;
      if (button && this._iosExportDialog && !this._iosExportDialog.classList.contains('hidden')) {
        button.disabled = !this._iosExportValid;
      }
    }
  }

  _desktopExportDialogEl() {
    if (typeof document === 'undefined') return null;
    if (this._desktopExportDialog && this._desktopExportDialog.isConnected) return this._desktopExportDialog;
    const dialog = document.createElement('section');
    dialog.id = 'studioDesktopExportDialog';
    dialog.className = 'web-export-dialog android-export-dialog desktop-export-dialog hidden';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'desktopExportTitle');
    dialog.innerHTML = `
      <div class="web-export-backdrop" data-desktop-export-close></div>
      <section class="web-export-panel">
        <header class="web-export-head">
          <div><strong id="desktopExportTitle">Exportar juego para escritorio</strong><small>Windows, macOS y Linux · ventana propia</small></div>
          <button type="button" class="icon-btn" id="desktopExportClose" aria-label="Cerrar">✕</button>
        </header>
        <div class="web-export-body">
          <p class="muted android-export-note">Genera un proyecto Electron autónomo con el juego dentro de <code>desktop/app</code>, ventana propia, protocolo local sin red y perfiles para Windows, macOS y Linux. Incluye compilaciones de prueba y firmadas con errores claros de empaquetado.</p>
          <div id="desktopExportSummary"></div>
          <div class="android-export-form">
            <label class="android-export-field"><span>Nombre de la app</span><input id="desktopExportAppName" type="text" maxlength="60" spellcheck="false" autocomplete="off"></label>
            <label class="android-export-field"><span>Identificador (appId)</span><input id="desktopExportAppId" type="text" maxlength="155" spellcheck="false" autocomplete="off" placeholder="com.probon.game.mijuego"></label>
            <label class="android-export-field"><span>Versión</span><input id="desktopExportVersionName" type="text" maxlength="40" spellcheck="false" autocomplete="off" placeholder="1.0.0"></label>
            <label class="android-export-field"><span>Ancho de ventana</span><input id="desktopExportWindowWidth" type="number" min="320" max="7680" step="1" inputmode="numeric"></label>
            <label class="android-export-field"><span>Alto de ventana</span><input id="desktopExportWindowHeight" type="number" min="240" max="4320" step="1" inputmode="numeric"></label>
          </div>
          <p class="muted android-export-note">Perfiles: Windows (ZIP / NSIS firmado), macOS (ZIP / DMG firmado y notarizado) y Linux (tar.gz / AppImage y firma GPG). Las credenciales de firma se pasan por variables de entorno o secretos de Actions; el proyecto no guarda claves. Guarda la partida en la carpeta de usuario.</p>
          <div id="desktopExportMissing"></div>
          <div id="desktopExportErrors"></div>
          <p class="muted" id="desktopExportStatus"></p>
        </div>
        <footer class="web-export-actions">
          <button type="button" class="btn ghost" id="desktopExportCancel" data-focusable>Cancelar</button>
          <button type="button" class="btn accent" id="desktopExportDownload" data-focusable>Descargar proyecto de escritorio</button>
        </footer>
      </section>
    `;
    const host = this.root || document.getElementById('app') || document.body;
    host.appendChild(dialog);
    this._desktopExportDialog = dialog;
    dialog.addEventListener('input', () => this._refreshDesktopExportDialog());
    dialog.addEventListener('change', () => this._refreshDesktopExportDialog());
    for (const node of dialog.querySelectorAll('[data-desktop-export-close], #desktopExportClose, #desktopExportCancel')) {
      node.onclick = () => this.closeDesktopGameExport();
    }
    const download = dialog.querySelector('#desktopExportDownload');
    if (download) download.onclick = () => { this._downloadDesktopGameExport().catch(() => {}); };
    return dialog;
  }

  closeDesktopGameExport() {
    if (this._desktopExportDialog) this._desktopExportDialog.classList.add('hidden');
  }

  openDesktopGameExport() {
    const dialog = this._desktopExportDialogEl();
    if (!dialog) return null;
    const project = this.buildProject();
    const report = analyzeWebGameExport(project);
    this._desktopExportProject = project;
    this._desktopExportReport = report;
    const defaults = defaultDesktopConfig({ name: report.name, slug: report.slug });
    const setValue = (selector, value) => {
      const input = dialog.querySelector(selector);
      if (input) input.value = String(value ?? '');
    };
    setValue('#desktopExportAppName', defaults.appName);
    setValue('#desktopExportAppId', defaults.appId);
    setValue('#desktopExportVersionName', defaults.versionName);
    setValue('#desktopExportWindowWidth', defaults.windowWidth);
    setValue('#desktopExportWindowHeight', defaults.windowHeight);
    const summary = dialog.querySelector('#desktopExportSummary');
    const s = report.summary;
    const rows = [];
    if (report.mode === PROJECT_MODE_COLONY) {
      rows.push(`<div class="stat-line"><span>Juego</span><b>Colonia · ${s.items} ítems · ${s.recipes} recetas</b></div>`);
    } else {
      rows.push(`<div class="stat-line"><span>Juego</span><b>2D con escenas · ${s.scenes} de ${s.totalScenes} escenas</b></div>`);
    }
    rows.push(`<div class="stat-line"><span>Recursos</span><b>${s.images} imagen(es) · ${s.frames} cuadros · ${s.scripts} script(s)</b></div>`);
    rows.push('<div class="stat-line"><span>Perfiles</span><b>Windows · macOS · Linux</b></div>');
    rows.push(`<div class="stat-line"><span>Ventana</span><b>${defaults.windowWidth} × ${defaults.windowHeight} · título «${esc(defaults.appName)}»</b></div>`);
    rows.push('<div class="stat-line"><span>Compilaciones</span><b>Test sin firma y firmadas con credenciales externas</b></div>');
    if (summary) summary.innerHTML = rows.join('');
    dialog.classList.remove('hidden');
    this._refreshDesktopExportDialog();
    return report;
  }

  _refreshDesktopExportDialog() {
    const dialog = this._desktopExportDialog;
    if (!dialog) return null;
    const report = this._desktopExportReport || { name: '', slug: '', missing: [], ok: false, summary: null };
    const defaults = defaultDesktopConfig({ name: report.name, slug: report.slug });
    const raw = {
      appName: dialog.querySelector('#desktopExportAppName')?.value ?? '',
      appId: dialog.querySelector('#desktopExportAppId')?.value ?? '',
      versionName: dialog.querySelector('#desktopExportVersionName')?.value ?? '',
      windowWidth: dialog.querySelector('#desktopExportWindowWidth')?.value ?? '',
      windowHeight: dialog.querySelector('#desktopExportWindowHeight')?.value ?? '',
    };
    const normalized = normalizeDesktopConfig(raw, defaults);
    const missing = Array.isArray(report.missing) ? report.missing : [];
    const missingBox = dialog.querySelector('#desktopExportMissing');
    if (missingBox) {
      missingBox.innerHTML = missing.length
        ? `<h3>Referencias faltantes (${missing.length})</h3><ul class="web-export-list">${missing.map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul><p class="muted">Corrige estas referencias antes de exportar el proyecto de escritorio.</p>`
        : '<p class="web-export-ok">Sin referencias faltantes.</p>';
    }
    const errorsBox = dialog.querySelector('#desktopExportErrors');
    if (errorsBox) {
      errorsBox.innerHTML = normalized.errors.length
        ? `<h3>Revisa la configuración</h3><ul class="web-export-list">${normalized.errors.map((message) => `<li>${esc(message)}</li>`).join('')}</ul>`
        : '';
    }
    const valid = normalized.ok && !!report.ok && !missing.length;
    const download = dialog.querySelector('#desktopExportDownload');
    if (download) download.disabled = !valid || !!this._desktopExportBusy;
    const status = dialog.querySelector('#desktopExportStatus');
    if (status) {
      status.textContent = valid
        ? `Listo: ${normalized.config.appId} · versión ${normalized.config.versionName} · perfiles Windows, macOS y Linux · ventana ${normalized.config.windowWidth}×${normalized.config.windowHeight}.`
        : 'Corrige la configuración o las referencias faltantes para descargar.';
    }
    this._desktopExportConfig = normalized.config;
    this._desktopExportValid = valid;
    return normalized;
  }

  async _downloadDesktopGameExport() {
    if (this._desktopExportBusy) return false;
    const dialog = this._desktopExportDialog;
    const project = this._desktopExportProject;
    const report = this._desktopExportReport;
    if (!dialog || !project || !report || !report.ok) return false;
    const normalized = this._refreshDesktopExportDialog();
    if (!normalized || !normalized.ok) return false;
    const status = dialog.querySelector('#desktopExportStatus');
    const button = dialog.querySelector('#desktopExportDownload');
    this._desktopExportBusy = true;
    if (button) button.disabled = true;
    if (status) status.textContent = 'Cargando el runtime y generando el proyecto de escritorio…';
    try {
      const moduleSources = await loadWebGameRuntimeSources(report.mode);
      const webGame = buildWebGameExport(project, { moduleSources, persist: true });
      if (!webGame.ok) {
        if (status) status.textContent = 'Hay referencias faltantes; corrígelas y vuelve a intentarlo.';
        return false;
      }
      const built = buildGameDesktopProject(webGame, normalized.config);
      if (!built.ok) {
        if (status) status.textContent = `No se pudo generar el proyecto de escritorio: ${built.errors[0] || 'error'}`;
        return false;
      }
      if (!downloadDesktopProject(built)) throw new Error('el navegador no permitió descargar el archivo');
      if (status) status.textContent = `Descargado ${built.filename}.`;
      this.onToast?.(`Proyecto de escritorio exportado: ${built.filename} (${exportSizeLabel(built.size)})`);
      this.log?.(`Proyecto de escritorio exportado: ${built.filename} · ${built.files.length} archivo(s) · ${exportSizeLabel(built.size)} · ${built.config.appId} ${built.config.versionName}.`, 'ok');
      this.onApplied?.('Proyecto de escritorio exportado', 'exportar');
      this.closeDesktopGameExport();
      return true;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (status) status.textContent = `No se pudo exportar: ${message}`;
      this.onToast?.(`No se pudo exportar el proyecto de escritorio: ${message}`);
      this.log?.(`Exportación de escritorio fallida: ${message}`, 'err');
      return false;
    } finally {
      this._desktopExportBusy = false;
      if (button && this._desktopExportDialog && !this._desktopExportDialog.classList.contains('hidden')) {
        button.disabled = !this._desktopExportValid;
      }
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

  _resetAtlasPagesForProjectChange() {
    const atlas = this.engine?.atlas;
    if (!atlas || typeof atlas.resetExternalPages !== 'function') return false;
    let result = null;
    try { result = atlas.resetExternalPages(); } catch (err) { return false; }
    const changed = !!(result && (result.removedFrames || result.removedPages));
    if (changed && typeof this.engine?.renderer?.refreshAtlas === 'function') {
      this.engine.renderer.refreshAtlas();
    }
    return changed;
  }

  applyProject(project, options = {}) {
    if (!project || typeof project !== 'object') return;
    if (this.testSession?.active) this.stopTest();
    this.learnGame = typeof project.learnGame === 'string' ? project.learnGame : '';
    try {
      const resourceLib = this._loadProjectResources(project);
      this.extensionState = normalizeProjectExtensions(project.extensions);
      if (typeof this._applyExtensionRuntime === 'function') {
        try { this._applyExtensionRuntime(); }
        catch (err) { this.log(`Extensiones: ${err.message}`, 'err'); }
      }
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
      for (const item of resourceLib.items) {
        if (item.type === 'font') this._ensureUiFont(item);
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
      if (this.editor?.rigLab) {
        try {
          if (project.rig) {
            this.editor.rigLab.fromProjectJSON(project.rig);
          } else {
            this.editor.rigLab.resetProjectSkeleton();
          }
        } catch (err) {
          this.log(`No se pudo restaurar el RigLab: ${err.message}`, 'err');
        }
      }
      if (this.mods) {
        const customMod = typeof project.customMod === 'string' ? project.customMod : '';
        try {
          const storage = this._customModStorage();
          if (storage) {
            if (customMod) storage.setItem('probon.mod.custom', customMod);
            else storage.removeItem('probon.mod.custom');
          }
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
      if (project.actions && typeof project.actions === 'object' && typeof this.game?.setActionBindings === 'function') {
        try { this.game.setActionBindings(project.actions); }
        catch (err) { this.log(`No se pudieron aplicar las acciones del proyecto: ${err.message}`, 'err'); }
      }
      if (project.actions2 && typeof this.game?.setPlayer2Bindings === 'function') {
        try { this.game.setPlayer2Bindings(project.actions2); }
        catch (err) { this.log(`No se pudieron aplicar las acciones del jugador 2: ${err.message}`, 'err'); }
      }
      if (blank && typeof this.game.applyScene === 'function') {
        const scene = project.blankScene || project.scene;
        this.game.applyScene(scene || defaultBlankScene());
      }
      if (blank && typeof this.game?.setDialogues === 'function') {
        try { this.game.setDialogues(project.dialogues || emptyDialogueLibrary()); }
        catch (err) { this.log(`No se pudieron aplicar los diálogos del proyecto: ${err.message}`, 'err'); }
      }
      if (blank && typeof this.game?.setDialogueLocale === 'function') {
        try { this.game.setDialogueLocale(project.dialogueLocale || ''); }
        catch (err) { /* idioma opcional */ }
      }
      if (blank && typeof this.game?.setAnimationMachines === 'function') {
        try { this.game.setAnimationMachines(project.animationMachines || {}); }
        catch (err) { this.log(`No se pudieron aplicar las máquinas de animación: ${err.message}`, 'err'); }
      }
      if (blank && this.dialogueEditor) {
        try { this.dialogueEditor.setState(project.dialogues || emptyDialogueLibrary()); }
        catch (err) { this.log(`No se pudo cargar el editor de diálogos: ${err.message}`, 'err'); }
      }
      if (blank && typeof this.game?.setCoopEnabled === 'function') {
        try { this.game.setCoopEnabled(!!project.coop, { ensurePlayer: false }); }
        catch (err) { this.log(`No se pudo aplicar el cooperativo local: ${err.message}`, 'err'); }
      }
      if (project.mapPhysics && this.editor?.applyMapPhysicsState) {
        this.editor.applyMapPhysicsState(project.mapPhysics);
      }
      if (project.map && this.game?.world) {
        try { this._applyHistoryMap(project.map); }
        catch (err) { this.log(`No se pudo aplicar el mapa del proyecto: ${err.message}`, 'err'); }
      }
      if (project.particlePresets && typeof this.game?.setParticlePresets === 'function') {
        try { this.game.setParticlePresets(project.particlePresets); }
        catch (err) { this.log(`No se pudieron aplicar los preajustes de partículas: ${err.message}`, 'err'); }
      }
      if (project.graph) {
        this.graph.setState(project.graph);
      } else {
        this.graph.setState(createDefaultGraph());
      }
      this.game?.setRuleGraph?.(this.graph.getState());
      // Sin shader guardado el proyecto vuelve a la plantilla de fábrica.
      this.shaderGraph?.setState(project.shaderGraph || null);
      this._resetAtlasPagesForProjectChange();
      if (this.editor?.applyAtlasImports) {
        const atlasList = this._atlasImportsForProject(project, resourceLib);
        this.editor.applyAtlasImports(atlasList).catch((err) => {
          this.log(`No se pudieron restaurar los atlas externos: ${err.message}`, 'err');
          this.diagnostics?.capture(err, { source: 'proyecto', hint: 'Reimporta el PNG + JSON desde Editor → Importar.' });
        });
      }
      if (project.aiBridge) this.aiBridge?.applyState?.(project.aiBridge);
      if (typeof project.engineCode === 'string') {
        this.engineCode?.setCode(project.engineCode);
      } else {
        const engineScript = resourceLib.findScriptByScriptId('engine');
        if (engineScript?.code) {
          this.engineCode?.setCode(engineScript.code);
          if (this.game && typeof this.game === 'object') this.game.engineCode = engineScript.code;
        }
      }
      if (!project.customMod) {
        const customScript = resourceLib.findScriptByScriptId('custom');
        if (customScript?.code && this.mods) this._setCustomModCode(customScript.code);
      }
      this.game._hudDirty = true;
      this._syncGuideButton?.();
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
