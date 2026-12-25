// Editor integrado de Void2D: escenas, datos, rigging, animación, UI,
// partículas, física, scripting/mods, importación, consola, perfil e inspector.
import { TILE_DEFS, Tile, isSolidTile } from '../core/worldgen.js';
import {
  AUTOTILE_GROUPS, AUTOTILE_NAMES, autotileFrameName, canonicalAutotileMask,
  defaultAutotileRules, normalizeAutotileRules, parseConnectsText,
} from '../core/autotile.js';
import { defaultWangRules, wangFrameName } from '../core/wang.js';
import { BUILDING_ORDER, WEATHER_NAMES } from '../game/data.js';
import { FP } from '../core/fixed.js';
import { ParticleSystem } from '../render/particles.js';
import {
  defaultParticlePreset, normalizeParticlePresets, particlePresetBurstOptions,
  PARTICLE_PRESET_FRAMES, parseHexColorRgba,
} from '../core/particle-presets.js';
import { RigLab } from './rig-lab.js';
import { PhysicsLab } from './physics-lab.js';
import { MapPhysics } from './map-physics.js';
import { importJsonByKind, importAtlasSheet, gridAtlas, validateExternalAtlas } from './importers.js';
import { wandDataURL, WAND_DEFAULT_TOLERANCE } from '../core/image-tools.js';
import { getAppStorage } from '../core/app-storage.js';
import { renderSpriteCells } from '../ui/sprite-cells.js';
import { runTests } from '../tests/tests.js';
import { BUILTIN_MOD_ID } from '../mods/mods.js';
import { ScriptRuntime } from '../scripting/probon-script.js';
import { ScriptDebugSession, ScriptBreakpoints } from '../scripting/script-debugger.js';
import { ScriptDebugPanel } from '../scripting/script-debug-ui.js';
import { SDFFont, SDFFontError, DEFAULT_SDF_CHARSET, DEFAULT_SDF_FAMILY } from '../ui/sdf-font.js';
import { icon } from '../ui/icons.js';
import { localPointer, localDelta } from '../ui/orientation.js';
import { captureViewportPng, parseCaptureCommand, captureFileName, dataUrlSize, formatFileSize } from '../ui/viewport-capture.js';
import { createDefaultDialogue, createDialogueNode, cleanDialogueId } from '../core/dialogues.js';
import { runNetSimCommand } from '../net/client.js';
import { loadTestResultLine, parseLoadTestCommand } from '../net/load-test.js';
import { runLoadTest as runLoadTestHttp } from '../net/load-test-client.js';
import { normalizeSessionStats, formatStatValue } from '../core/session-stats.js';
import {
  PerfSession, PERF_SESSION_SEED, PERF_SESSION_WARMUP_S, PERF_SESSION_DURATION_S,
  PERF_FPS_TARGET, PERF_DRAW_CALL_BUDGET,
  comparePerfReports, perfCompareRows, perfReportToLines, perfSpriteBudget,
  parsePerfReports, downloadPerfReport, formatPerfValue, perfReportKey,
} from '../core/perf-session.js';
import {
  AUDIO_CHANNEL_LABELS, CONSOLE_TAB_IDS, TILE_SUGGESTIONS, commandUsage,
  completeConsoleInput, consoleSuggestions, helpLines, loadConsoleHistory, parseTileName,
  pushConsoleHistory, resolveAudioChannel, saveConsoleHistory, splitConsoleArgs,
} from './console-commands.js';

import { EDITOR_TABS } from './tabs.js';
import {
  animAction, codeAction, colliderAction, colonistAction, dataAction, diagnoseAction,
  extensionAction, importAction, inspectorAction, jointAction, mapAutotile, mapBuilding,
  mapInfo, mapWang, modAction, particleAction, rigAction, statsAction, themeAction,
  uiAction, versionAction,
} from './console-actions.js';

const UI_ANCHORS = [
  ['top-left', 'Arriba izquierda'],
  ['top-right', 'Arriba derecha'],
  ['bottom-left', 'Abajo izquierda'],
  ['bottom-right', 'Abajo derecha'],
  ['center', 'Centro'],
];

export const UI_LAYOUT_DEFAULT = JSON.stringify({
  type: 'image',
  anchor: 'bottom-right',
  offsetX: 0,
  offsetY: 0,
  nineSlice: { top: 16, right: 16, bottom: 16, left: 16 },
  props: { width: 220, height: 168 },
  children: [
    { type: 'label', text: 'Panel 9-slice de Void2D', bold: true, size: 12, font: true },
    { type: 'label', text: 'Arrastra este panel en la vista previa.', dim: true, font: true, maxWidth: 170 },
    { type: 'progress', label: 'Energía del motor', value: 0.78 },
    {
      type: 'row',
      children: [
        { type: 'button', text: 'Probar', accent: true, action: 'hello', font: true },
        { type: 'button', text: 'Cerrar', action: 'close', font: true },
      ],
    },
  ],
}, null, 2);

const CUSTOM_MOD_TEMPLATE = `// Mod personalizado de Void2D · capa 1
// Este script añade una pequeña lógica de juego sin tocar el núcleo.
on("tick", fn() {
  if (game.weather.kind == "storm") {
    game.playerEnergy = min(100, game.playerEnergy + 0.01);
  }
});
`;

const PROFILE_TABS = {
  mapa: 'Editor de escenas: pincel de tiles, autotiling por 8 vecinos con 47 variantes, transiciones Wang de dos terrenos, colocación de objetos y cursor con snapping.',
  datos: 'Editor de datos: ítems, recetas, edificios, enemigos y biomas en JSON versionado.',
  rig: 'Editor de rigging: huesos, pesos de malla, IK y rest pose.',
  anim: 'Editor de animación: timeline, curvas Bézier, eventos, onion skin y poses.',
  ui: 'Editor de UI declarativa: layouts, anclajes, fuentes SDF y temas del motor.',
  particulas: 'Editor de partículas: estallidos, colisiones y fuerzas.',
  fisica: 'Laboratorio de física: joints, motores, tela, cuerda y fluido.',
  script: 'Scripting y mods por capas con VoidScript, hot-reload y validación.',
  importar: 'Integración con Tiled, LDtk, reimportación real de PNG/atlas de Aseprite y TexturePacker, Spine y DragonBones.',
  consola: 'Consola en runtime y REPL del lenguaje de scripting.',
  perfil: 'Perfilador por sistema, memoria, sesión de rendimiento reproducible por dispositivo, estadísticas de sesión y récord.',
  inspector: 'Inspector de entidades ECS en tiempo real.',
};

function parseHexColor(hex) {
  const s = String(hex || '#ffd27d').replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
  if (!Number.isFinite(n)) return [1, 0.8, 0.45, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
}

function fmt(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return '—';
  return JSON.stringify(v);
}

// Lee un PNG o SVG soltado en la vista previa de UI como data URL y mide su
// tamaño natural para colocar el nodo con un tamaño inicial razonable.
function readImageFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') { reject(new Error('No se puede leer el archivo.')); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) { reject(new Error('La imagen está vacía.')); return; }
      resolve(dataUrl);
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

function measureImageDataUrl(dataUrl) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') { resolve({ width: 160, height: 120 }); return; }
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || img.width || 160, height: img.naturalHeight || img.height || 120 });
    img.onerror = () => resolve({ width: 160, height: 120 });
    img.src = dataUrl;
  });
}

export class Editor {
  constructor(options = {}) {
    this.engine = options.engine;
    this.game = options.game;
    this.mods = options.mods;
    this.audio = options.audio || null;
    this.ui = options.ui;
    this.focus = options.focus;
    this.diagnostics = options.diagnostics || null;
    this.onToast = options.onToast || (() => {});
    this.onApplied = options.onApplied || (() => {});
    this.onSubtitle = options.onSubtitle || (() => {});
    this.onClose = options.onClose || (() => {});
    this.onHome = options.onHome || null;
    // Cliente multijugador para los comandos de red simulada de la consola.
    this.getNet = typeof options.getNet === 'function' ? options.getNet : null;
    // Studio y biblioteca de proyectos para los comandos de proyecto e historial.
    this.getStudio = typeof options.getStudio === 'function' ? options.getStudio : null;
    this.getLibrary = typeof options.getLibrary === 'function' ? options.getLibrary : null;
    // Estadísticas de sesión por proyecto y su puesta a cero desde Perfil.
    this.getStats = typeof options.getStats === 'function' ? options.getStats : null;
    this.onResetStats = typeof options.onResetStats === 'function' ? options.onResetStats : null;
    this.statsResetPending = false;
    this.statsResetTimer = null;
    // Resultados de la consola que se muestran también en el panel Multijugador.
    this.onConsoleResult = typeof options.onConsoleResult === 'function' ? options.onConsoleResult : null;
    // Ejecutor de la prueba de carga y aviso al panel Multijugador con su resultado.
    this.loadTestRunner = typeof options.loadTestRunner === 'function' ? options.loadTestRunner : null;
    this.onLoadTestResult = typeof options.onLoadTestResult === 'function' ? options.onLoadTestResult : null;
    // Ejecutor de pruebas de la consola; se puede sustituir en las pruebas.
    this.testRunner = typeof options.testRunner === 'function' ? options.testRunner : runTests;
    // Ejecutor de la captura del viewport; se puede sustituir en las pruebas.
    this.captureRunner = typeof options.captureRunner === 'function' ? options.captureRunner : captureViewportPng;
    this.root = document.getElementById('editorDrawer');
    this.tabsEl = document.getElementById('editorTabs');
    this.bodyEl = document.getElementById('editorBody');
    this.subtitleEl = document.getElementById('editorSubtitle');
    this.openState = false;
    this.tab = 'mapa';
    this.tabButtons = [];
    this.originalPaused = false;
    this.originalBlock = false;
    this.rigLab = new RigLab({
      audio: this.audio,
      onToast: (m) => this.onToast(m),
      onSubtitle: (m, s) => this.onSubtitle(m, s),
      onEvent: (name) => { this.onToast(`Evento de animación: ${name}`); this.onSubtitle(`Evento de animación: ${name}`, 1.5); },
      onBakeSheet: (sheet) => this._applyRigSheet(sheet),
    });
    this.physicsLab = new PhysicsLab();
    this.mapPhysics = new MapPhysics({
      engine: this.engine,
      game: this.game,
      onToast: (m) => this.onToast(m),
      onChange: (label) => {
        this.onMapPhysicsEdit?.(label);
        this._syncMapPhysicsRuntime();
      },
      onUI: () => this._refreshMapPhysicsUi(),
    });
    this.peek = false;
    this.consoleLog = [];
    this.consoleHistory = loadConsoleHistory(this._consoleStorage());
    this.consoleIndex = null;
    this.consoleConfirm = null;
    this.lastConsoleResult = null;
    this.consoleResults = [];
    this.consoleMuted = false;
    this.consoleMuteVolume = null;
    this.fpsMeasure = null;
    this.currentModId = BUILTIN_MOD_ID;
    this.scriptBreakpoints = new ScriptBreakpoints();
    this.scriptDebug = null;
    this.scriptDebugReport = null;
    this._scriptDebugPanel = null;
    this.stressIds = [];
    // Sesión de rendimiento reproducible e informes comparables por dispositivo.
    this.perfSession = null;
    this.perfLastReport = null;
    this.perfReports = [];
    this.perfImportError = '';
    this.inspectedId = this.game.playerId;
    this.particlePreview = null;
    this.profileTimer = 0;
    this.mapPointerDown = false;
    this.mapHover = false;
    this.lastPainted = '';
    this.mapTool = {
      tool: 'paint', tile: Tile.Grass, brush: 1, building: 'workbench',
      layer: 'base', collisionSolid: 1,
    };
    this.autotileGroup = 'path';
    this.uiLayoutText = UI_LAYOUT_DEFAULT;
    this.hudTargets = new Set();
    this.atlasImports = [];
    this.readyGridSheets = new WeakSet();
    this.sdfPngImage = null;
    this.sdfPngName = '';
    this._createMapCursor();
    this._bindRoot();
    this._bindMapCanvas();
    this.buildTabs();
  }

  isOpen() { return this.openState; }

  _bindRoot() {
    if (!this.root) return;
    const close = this.root.querySelector('#editorClose');
    if (close) close.addEventListener('click', () => this.close());
    const peek = this.root.querySelector('#editorPeek');
    if (peek) peek.addEventListener('click', () => this.setPeek(!this.peek));
    const home = this.root.querySelector('#editorHome');
    if (home) home.addEventListener('click', () => this.onHome?.());
    const pause = this.root.querySelector('#editorPauseSim');
    if (pause) pause.addEventListener('click', () => {
      this.engine.setPaused(!this.engine.paused);
      this._syncPauseButton();
      this.onToast(this.engine.paused ? 'Simulación pausada.' : 'Simulación reanudada.');
    });
  }

  _syncPeekButton() {
    const btn = this.root?.querySelector('#editorPeek');
    if (!btn) return;
    btn.innerHTML = this.peek
      ? `${icon('sidebar')}<span class="btn-label">Ampliar</span>`
      : `${icon('eye')}<span class="btn-label">Ver mapa</span>`;
    btn.title = this.peek ? 'Ampliar el panel del editor (oculta el proyecto)' : 'Ver el proyecto mientras editas';
    btn.setAttribute('aria-label', btn.title);
  }

  _syncPauseButton() {
    const btn = this.root?.querySelector('#editorPauseSim');
    if (!btn) return;
    const paused = !!this.engine?.paused;
    btn.title = paused ? 'Reanudar' : 'Pausa';
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = paused
      ? `${icon('play')}<span class="btn-label">Seguir</span>`
      : `${icon('pause')}<span class="btn-label">Pausa</span>`;
  }

  _createMapCursor() {
    const el = document.createElement('div');
    el.style.position = 'fixed';
    el.style.zIndex = '7';
    el.style.pointerEvents = 'none';
    el.style.display = 'none';
    el.style.border = '2px solid rgba(255,255,255,.9)';
    el.style.boxShadow = '0 0 0 1px rgba(0,0,0,.55), inset 0 0 12px rgba(255,255,255,.18)';
    el.style.borderRadius = '3px';
    el.style.background = 'rgba(255,255,255,.08)';
    document.getElementById('app')?.appendChild(el);
    this.mapCursor = el;
  }

  _mapPhysicsActive() {
    return !!this.mapPhysics && this.openState && this.tab === 'mapa' && this.mapPhysics.tool !== 'off';
  }

  _bindMapCanvas() {
    const canvas = this.engine.canvas;
    if (!canvas) return;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.openState || this.tab !== 'mapa' || e.button !== 0) return;
      if (this._mapPhysicsActive()) {
        this._hideMapCursor();
        this.mapPhysics.pointerDown(e);
        this._refreshMapPhysicsUi();
        return;
      }
      this.mapPointerDown = true;
      this.lastPainted = '';
      this._applyMapAtEvent(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.openState || this.tab !== 'mapa') { this._hideMapCursor(); return; }
      this.mapHover = true;
      if (this._mapPhysicsActive()) {
        this._hideMapCursor();
        this.mapPhysics.pointerMove(e);
        return;
      }
      this._updateMapCursor(e);
      if (this.mapPointerDown && (e.buttons & 1)) this._applyMapAtEvent(e);
    });
    const end = () => {
      if (this._mapPhysicsActive()) {
        this.mapPhysics.pointerUp();
        this._refreshMapPhysicsUi();
      }
      this.mapPointerDown = false;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', () => {
      if (this._mapPhysicsActive()) {
        this.mapPhysics.pointerLeave();
        this._refreshMapPhysicsUi();
      }
      this.mapPointerDown = false;
    });
    canvas.addEventListener('pointerleave', () => {
      this.mapHover = false;
      this.mapPointerDown = false;
      this._hideMapCursor();
      if (this._mapPhysicsActive()) this.mapPhysics.pointerLeave();
    });
  }

  _hideMapCursor() {
    if (this.mapCursor) this.mapCursor.style.display = 'none';
  }

  _worldFromEvent(e) {
    const p = localPointer(this.engine.canvas, e.clientX, e.clientY);
    return this.engine.renderer.screenToWorld(p.x, p.y);
  }

  _updateMapCursor(e) {
    if (!this.mapCursor || !this.openState || this.tab !== 'mapa') return;
    const w = this._worldFromEvent(e);
    const tx = Math.floor(w.x), ty = Math.floor(w.y);
    const p = this.engine.renderer.worldToScreen(tx, ty);
    const z = this.engine.camera.zoom;
    const size = 32 * z;
    const tool = this.mapTool.tool;
    let ok = true;
    if (tool === 'build') ok = this.game._canPlaceAt(tx, ty, false);
    if (tool === 'paint') ok = true;
    // El cursor vive dentro de #app: coordenadas locales (también si está girada).
    this.mapCursor.style.display = 'block';
    this.mapCursor.style.left = `${p.x}px`;
    this.mapCursor.style.top = `${p.y}px`;
    this.mapCursor.style.width = `${size}px`;
    this.mapCursor.style.height = `${size}px`;
    const color = tool === 'delete' ? '255,154,154' : ok ? '159,255,194' : '255,120,120';
    this.mapCursor.style.borderColor = `rgba(${color},.95)`;
    this.mapCursor.style.background = `rgba(${color},.10)`;
    this.mapCursor.style.boxShadow = `0 0 0 1px rgba(0,0,0,.55), inset 0 0 12px rgba(${color},.18)`;
  }

  _applyMapAtEvent(e) {
    const w = this._worldFromEvent(e);
    const tx = Math.floor(w.x), ty = Math.floor(w.y);
    const key = `${tx},${ty}`;
    if (this.lastPainted === key) return;
    this.lastPainted = key;
    this._applyMapAt(tx, ty);
  }

  _applyMapAt(tx, ty) {
    const t = this.mapTool;
    const layer = ['base', 'decor', 'roof', 'collision'].includes(t.layer) ? t.layer : 'base';
    if (t.tool === 'delete' && layer !== 'base' && this.game.world.setLayerTile) {
      const ok = this.game.world.setLayerTile(layer, tx, ty, null);
      this.onToast(ok ? `Casilla borrada de la capa ${layer === 'decor' ? 'decorado' : layer === 'roof' ? 'techo' : 'colisión'}.` : 'No se pudo borrar la casilla de la capa.');
      this.game._hudDirty = true;
      this.game._worldChanged?.();
      this.onMapEdit?.({ tool: t.tool, layer, tx, ty });
      return;
    }
    if (t.tool === 'paint' || t.tool === 'autotile') {
      let paintTile = t.tile;
      if (t.tool === 'autotile') {
        const rule = this._autotileRules()[this.autotileGroup];
        if (!rule) { this.onToast('No hay regla de autotiling para este grupo.'); return; }
        paintTile = rule.tile;
      }
      const r = Math.max(0, Math.floor(t.brush / 2));
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r + r) continue;
          if (layer === 'collision') {
            if (this.game.world.setLayerTile) this.game.world.setLayerTile('collision', tx + dx, ty + dy, t.collisionSolid ? 1 : 0);
          } else if (layer === 'decor' || layer === 'roof') {
            if (this.game.world.setLayerTile) this.game.world.setLayerTile(layer, tx + dx, ty + dy, paintTile);
          } else {
            this.game.world.setTile(tx + dx, ty + dy, paintTile);
          }
        }
      }
      this.game._hudDirty = true;
    } else if (t.tool === 'build') {
      if (!this.game._canPlaceAt(tx, ty, false)) {
        this.onToast('No se puede construir en esa casilla.');
        return;
      }
      const ent = this.game._createBuilding(t.building, tx, ty, 0);
      if (!ent) { this.onToast('No se pudo colocar el objeto.'); return; }
      this.audio?.play('place');
      this.game.updateQuests();
      this.onToast(`${this.game.data.buildings[t.building]?.name || t.building} colocada por el editor.`);
    } else if (t.tool === 'delete') {
      let removed = false;
      for (const [id, rec] of [...this.game.buildings]) {
        if (rec.tx === tx && rec.ty === ty) {
          this.game._removeBuilding(id);
          removed = true;
          break;
        }
      }
      if (!removed) {
        const ids = this.game.ecs.query(['resource']);
        const r = this.game.ecs.component('resource');
        for (let i = 0; i < ids.length; i++) {
          if (r.tx[ids[i]] === tx && r.ty[ids[i]] === ty) {
            this.game._removeResourceEntity(ids[i]);
            removed = true;
            break;
          }
        }
      }
      if (removed) this.audio?.play('break');
      else this.onToast('No hay objeto que borrar en esa casilla.');
    }
    this.game._hudDirty = true;
    this.game._worldChanged?.();
    this.onMapEdit?.({ tool: t.tool, tx, ty });
  }

  open(tab = null) {
    if (this.openState) {
      if (tab) this.showTab(tab);
      return;
    }
    this.openState = true;
    if (this.engine) this.engine.skipRender = false;
    this.originalPaused = this.engine.paused;
    this.originalBlock = this.engine.input.blockGameInput;
    this.engine.setPaused(true);
    this.engine.input.blockGameInput = true;
    this.engine.input.clearClicks();
    this.root?.classList.remove('hidden');
    document.getElementById('app')?.classList.add('editor-open');
    this.mapPointerDown = false;
    // Abre en taller: el proyecto (viewport) queda visible y las herramientas
    // (pestañas, paneles y huesos) se usan al mismo tiempo en tiempo real.
    this.setPeek(true, true);
    this._syncPauseButton();
    this.showTab(tab || this.tab || 'mapa');
    this.onToast('Editor abierto en taller. Pulsa «Listo» para volver al juego.');
    this.audio?.ui('open');
  }

  // Modo taller: deja visible el viewport del proyecto (arriba en vertical,
  // a la izquierda en horizontal) mientras se usan las herramientas, los
  // huesos del Rig y los cambios se ven en tiempo real. «Ampliar» lo oculta
  // para trabajar con el panel a pantalla completa.
  setPeek(on, silent = false) {
    this.peek = !!on;
    this.root?.classList.toggle('peek', this.peek);
    document.getElementById('app')?.classList.toggle('editor-split', this.peek);
    this._syncPeekButton();
    this.mapPointerDown = false;
    this.mapPhysics?.pointerLeave();
    this._hideMapCursor();
    try { this.engine.resize(); } catch (err) { /* ignorar */ }
    this.mapPhysics?.frame(0, this.openState && this.tab === 'mapa');
    if (!silent && this.peek) {
      this.onToast('Proyecto visible: cambia de herramienta con las pestañas y dibuja sobre el mapa en tiempo real.');
    }
  }

  close() {
    if (!this.openState) return;
    this._teardownTab();
    const perf = this.perfSession;
    this.perfSession = null;
    if (perf && typeof perf.cancel === 'function') perf.cancel();
    this.openState = false;
    this.root?.classList.add('hidden');
    document.getElementById('app')?.classList.remove('editor-open');
    this.setPeek(false, true);
    this._hideMapCursor();
    this.mapPointerDown = false;
    this.engine.input.clearClicks();
    this.engine.setPaused(this.originalPaused);
    this.engine.input.blockGameInput = this.originalBlock;
    this._syncPauseButton();
    this.onToast('¡Listo! Vuelves al juego.');
    this.audio?.ui('close');
    this.onClose();
  }

  buildTabs() {
    if (!this.tabsEl) return;
    this.tabsEl.innerHTML = '';
    this.tabButtons = EDITOR_TABS.map(([id, label, ico]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.tab = id;
      b.dataset.focusable = '';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.innerHTML = `<span class="tab-ico" aria-hidden="true">${icon(ico)}</span><span class="tab-lbl">${label}</span>`;
      b.addEventListener('click', () => this.showTab(id));
      this.tabsEl.appendChild(b);
      return b;
    });
  }

  _teardownTab() {
    if (this.rigLab.active) this.rigLab.unmount();
    if (this.physicsLab.active) this.physicsLab.unmount();
    this.mapPhysics?.onTabHidden();
    this.particlePreview = null;
    this._hideMapCursor();
    if (this.tab === 'script') {
      if (this.scriptDebug) {
        const session = this.scriptDebug;
        this.scriptDebug = null;
        session.stop();
      }
      this._scriptDebugPanel = null;
    }
  }

  showTab(id) {
    if (!EDITOR_TABS.some(([tid]) => tid === id)) return;
    if (this.openState && this.tab !== id) this._teardownTab();
    this.tab = id;
    for (const b of this.tabButtons) b.classList.toggle('active', b.dataset.tab === id);
    if (this.subtitleEl) this.subtitleEl.textContent = PROFILE_TABS[id] || '';
    if (!this.bodyEl) return;
    this.bodyEl.innerHTML = '';
    this.bodyEl.scrollTop = 0;
    switch (id) {
      case 'mapa': this._buildMapTab(); break;
      case 'datos': this._buildDataTab(); break;
      case 'rig': this.rigLab.mount(this.bodyEl, 'rig'); break;
      case 'anim': this.rigLab.mount(this.bodyEl, 'anim'); break;
      case 'ui': this._buildUiTab(); break;
      case 'particulas': this._buildParticlesTab(); break;
      case 'fisica': this.physicsLab.mount(this.bodyEl); break;
      case 'script': this._buildScriptTab(); break;
      case 'importar': this._buildImportTab(); break;
      case 'consola': this._buildConsoleTab(); break;
      case 'perfil': this._buildProfileTab(); break;
      case 'inspector': this._buildInspectorTab(); break;
    }
  }

  // ---------- Mapa ----------
  _buildMapTab() {
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Pincel de escena</h3>
        <div class="field-row"><label>Herramienta</label><select id="mapTool">
          <option value="paint">Pintar tile</option>
          <option value="autotile">Autotiling (grupo)</option>
          <option value="build">Colocar objeto</option>
          <option value="delete">Borrar objeto</option>
        </select></div>
        <div class="field-row"><label>Tile</label><select id="mapTile">${TILE_DEFS.map((t) => `<option value="${t.id}"${t.id === this.mapTool.tile ? ' selected' : ''}>${t.name}${t.solid ? ' · sólido' : ''}</option>`).join('')}</select></div>
        <div class="field-row"><label>Pincel</label><select id="mapBrush"><option value="1">1 × 1</option><option value="3">3 × 3</option><option value="5">5 × 5</option></select></div>
        <div class="field-row"><label>Objeto</label><select id="mapBuilding">${BUILDING_ORDER.map((id) => `<option value="${id}">${this.game.data.buildings[id]?.name || id}</option>`).join('')}</select></div>
        <h3>Capas del mapa</h3>
        <div class="field-row"><label>Capa</label><select id="mapLayer">
          <option value="base">Fondo (tiles base)</option>
          <option value="decor">Decorado (sobre el fondo)</option>
          <option value="roof">Techo (sobre personajes)</option>
          <option value="collision">Colisión pintable</option>
        </select></div>
        <div class="field-row" id="mapCollisionRow" hidden><label>Colisión</label><select id="mapCollisionSolid">
          <option value="1">Bloquear (sólido)</option>
          <option value="0">Desbloquear (libre)</option>
        </select></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="mapLayerClear" data-focusable>Limpiar capa actual</button>
          <span class="muted" id="mapLayerStatus">Capa: fondo</span>
        </div>
        <div class="tool-row"><span class="muted">Clic o arrastra sobre el mundo. Rejilla y snapping de 1 tile. El cursor se muestra en verde si la colocación es válida.</span></div>
      </div>
      <div class="editor-section" id="autotileSection">
        <h3>Autotiling 2D por vecinos</h3>
        <p class="muted">47 variantes por grupo según los 8 vecinos: lados, esquinas y esquinas interiores. El render elige la variante al vuelo; pintar un tile conecta con los vecinos existentes.</p>
        <div class="field-row"><label>Grupo</label><select id="autoGroup">${AUTOTILE_GROUPS.map((id) => `<option value="${id}"${id === this.autotileGroup ? ' selected' : ''}>${AUTOTILE_NAMES[id]}</option>`).join('')}</select></div>
        <div class="field-row"><label>Regla activa</label><input type="checkbox" id="autoEnabled"></div>
        <div class="field-row"><label>Tile base</label><select id="autoTile">${TILE_DEFS.map((t) => `<option value="${t.id}">${t.name} · ${t.id}</option>`).join('')}</select></div>
        <div class="field-row"><label>Conecta con</label><input type="text" id="autoConnects" placeholder="7, 8..." autocomplete="off" spellcheck="false"></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="autoReset" data-focusable>Restaurar reglas por defecto</button><span class="muted" id="autoStatus"></span></div>
        <div class="tool-row" style="align-items:flex-start;gap:10px">
          <canvas id="autoPreview" width="168" height="168" style="width:168px;height:168px;border:1px solid var(--border);border-radius:8px;background:repeating-conic-gradient(rgba(255,255,255,.04) 0% 25%, transparent 0% 50%) 50% / 14px 14px;image-rendering:pixelated;display:block"></canvas>
          <span class="muted" style="max-width:150px">Vista previa de una forma en cruz y una pieza aislada. Cambia el tile o los vecinos y observa bordes, esquinas y cortes interiores.</span>
        </div>
      </div>
      <div class="editor-section" id="wangSection">
        <h3>Wang de dos bordes (biomas)</h3>
        <p class="muted">Elige dos terrenos: el terreno de borde entra en el terreno base por los lados N/E/S/W donde hay vecino de borde. Las 16 piezas (lados, esquinas y transiciones) se resuelven en el render en tiempo real; el autotiling de 8 vecinos sigue disponible para el resto de casos.</p>
        <div class="field-row"><label>Regla activa</label><input type="checkbox" id="wangEnabled"></div>
        <div class="field-row"><label>Terreno base</label><select id="wangBase">${TILE_DEFS.map((t) => `<option value="${t.id}">${t.name} · ${t.id}</option>`).join('')}</select></div>
        <div class="field-row"><label>Terreno borde</label><select id="wangEdge">${TILE_DEFS.map((t) => `<option value="${t.id}">${t.name} · ${t.id}</option>`).join('')}</select></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="wangBrushBase" data-focusable>Pincel con base</button>
          <button type="button" class="btn ghost small" id="wangBrushEdge" data-focusable>Pincel con borde</button>
          <button type="button" class="btn ghost small" id="wangReset" data-focusable>Restaurar</button>
          <span class="muted" id="wangStatus"></span>
        </div>
        <div class="tool-row" style="align-items:flex-start;gap:10px">
          <canvas id="wangPreview" width="136" height="136" style="width:136px;height:136px;border:1px solid var(--border);border-radius:8px;background:repeating-conic-gradient(rgba(255,255,255,.04) 0% 25%, transparent 0% 50%) 50% / 14px 14px;image-rendering:pixelated;display:block"></canvas>
          <span class="muted" style="max-width:158px">16 piezas: 0 = todo base; 15 = base rodeada de borde. N=1, E=2, S=4, W=8. Cambia los terrenos y observa las transiciones; los botones preparan el pincel con cada terreno.</span>
        </div>
      </div>
      <div class="editor-section" id="mapPhysicsSection">
        <h3>Colliders y joints dibujables</h3>
        <p class="muted">Dibuja colliders (círculo, caja, polígono) y joints (revolute, prismático, distancia) sobre entidades y edificios. Se superponen en el viewport, se prueban con movimiento y se guardan en el proyecto. El proyecto queda visible arriba: dibuja directamente sobre él y pulsa «Ampliar» solo si quieres más espacio para el panel.</p>
        <div class="field-row"><label>Herramienta</label><select id="phyTool">
          <option value="off">Ninguna (pincel de escena)</option>
          <option value="circle">Collider · círculo</option>
          <option value="box">Collider · caja</option>
          <option value="polygon">Collider · polígono</option>
          <option value="revolute">Joint · revolute</option>
          <option value="prismatic">Joint · prismático</option>
          <option value="distance">Joint · distance</option>
          <option value="select">Seleccionar</option>
          <option value="erase">Borrar</option>
        </select></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="phyOverlay" data-focusable>${icon('eyeOff')} Ocultar overlay</button>
          <button type="button" class="btn accent small" id="phyTest" data-focusable>${icon('play')} Probar movimiento</button>
          <button type="button" class="btn ghost small" id="phyPolyClose" data-focusable>${icon('check')} Cerrar polígono</button>
        </div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="phyMotorMinus" data-phymotor="-1" data-focusable>${icon('arrowLeft')} Motor −</button>
          <button type="button" class="btn ghost small" id="phyMotorStop" data-phymotor="0" data-focusable>${icon('square')} Parar</button>
          <button type="button" class="btn ghost small" id="phyMotorPlus" data-phymotor="1" data-focusable>${icon('arrowRight')} Motor +</button>
          <button type="button" class="btn ghost small" id="phyDelete" data-focusable>${icon('trash')} Eliminar</button>
        </div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="phyClear" data-focusable>${icon('x')} Limpiar colliders y joints</button>
          <span class="muted" id="phyStatus"></span>
        </div>
        <p class="muted" id="phyInfo"></p>
        <div class="log-list hidden" id="phyTestLog" aria-live="polite"></div>
        <div class="editor-section phy-props hidden" id="phyProps">
          <h3>Propiedades</h3>
          <p class="muted" id="phyPropsHead"></p>
          <div id="phyPropsBody"></div>
        </div>
      </div>
      <div class="editor-section">
        <h3>Escena actual</h3>
        <div class="stat-line"><span>Semilla</span><b>${this.engine.seed}</b></div>
        <div class="stat-line"><span>Chunks cargados</span><b>${this.engine.stream.stats.loaded}</b></div>
        <div class="stat-line"><span>Habitaciones</span><b>${this.game.buildings.size}</b></div>
        <div class="stat-line"><span>Recursos en chunks</span><b>${this.game.chunkResources.size}</b></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="mapCamera" data-focusable>Centrar cámara en el jugador</button></div>
      </div>
    `;
    const tool = this.bodyEl.querySelector('#mapTool');
    const tile = this.bodyEl.querySelector('#mapTile');
    const brush = this.bodyEl.querySelector('#mapBrush');
    const building = this.bodyEl.querySelector('#mapBuilding');
    if (tool) tool.addEventListener('change', () => { this.mapTool.tool = tool.value; });
    if (tile) tile.addEventListener('change', () => { this.mapTool.tile = Number(tile.value); });
    if (brush) brush.addEventListener('change', () => { this.mapTool.brush = Number(brush.value); });
    if (building) building.addEventListener('change', () => { this.mapTool.building = building.value; });
    const layerSel = this.bodyEl.querySelector('#mapLayer');
    const layerCollisionRow = this.bodyEl.querySelector('#mapCollisionRow');
    const layerCollisionSel = this.bodyEl.querySelector('#mapCollisionSolid');
    const layerStatus = this.bodyEl.querySelector('#mapLayerStatus');
    const refreshLayerUi = () => {
      const layer = ['base', 'decor', 'roof', 'collision'].includes(this.mapTool.layer) ? this.mapTool.layer : 'base';
      this.mapTool.layer = layer;
      if (layerSel) layerSel.value = layer;
      if (layerCollisionRow) layerCollisionRow.hidden = layer !== 'collision';
      if (layerCollisionSel) layerCollisionSel.value = this.mapTool.collisionSolid ? '1' : '0';
      const counts = {
        decor: this.game.world.getLayerTile ? this.game.world.layerEntries?.('decor').length || 0 : 0,
        roof: this.game.world.layerEntries?.('roof').length || 0,
        collision: this.game.world.layerEntries?.('collision').length || 0,
      };
      if (layerStatus) {
        const labels = { base: 'fondo', decor: 'decorado', roof: 'techo', collision: 'colisión' };
        layerStatus.textContent = `Capa: ${labels[layer]}${layer !== 'base' ? ` · ${counts[layer] || 0} casilla(s)` : ''}`;
      }
    };
    layerSel?.addEventListener('change', () => { this.mapTool.layer = layerSel.value; refreshLayerUi(); });
    layerCollisionSel?.addEventListener('change', () => { this.mapTool.collisionSolid = layerCollisionSel.value === '0' ? 0 : 1; });
    this.bodyEl.querySelector('#mapLayerClear')?.addEventListener('click', () => {
      const layer = this.mapTool.layer;
      if (layer === 'base') { this.onToast('Elige decorado, techo o colisión para limpiar esa capa.'); return; }
      const count = this.game.world.clearLayer?.(layer) || 0;
      this.game._hudDirty = true;
      this.game._worldChanged?.();
      refreshLayerUi();
      this.onToast(`Capa ${layer === 'decor' ? 'decorado' : layer === 'roof' ? 'techo' : 'colisión'} limpia (${count} casillas).`);
      this.onMapRulesEdit?.('Capas del mapa', 'layers');
    });
    refreshLayerUi();
    const cam = this.bodyEl.querySelector('#mapCamera');
    if (cam) cam.addEventListener('click', () => {
      const p = this.game._entityTile(this.game.playerId);
      this.engine.camera.x = p.tx + 0.5; this.engine.camera.y = p.ty + 0.5;
    });
    this._bindAutotileSection();
    this._bindWangSection();
    this._bindMapPhysicsSection();
  }

  _autotileRules() {
    if (!this.game.world.autotileRules) {
      this.game.world.autotileRules = defaultAutotileRules();
    }
    return this.game.world.autotileRules;
  }

  _loadAutotileFields() {
    if (!this.bodyEl) return;
    const rules = this._autotileRules();
    const group = AUTOTILE_GROUPS.includes(this.autotileGroup) ? this.autotileGroup : 'path';
    this.autotileGroup = group;
    const rule = rules[group];
    const gs = this.bodyEl.querySelector('#autoGroup');
    const en = this.bodyEl.querySelector('#autoEnabled');
    const ts = this.bodyEl.querySelector('#autoTile');
    const cs = this.bodyEl.querySelector('#autoConnects');
    const st = this.bodyEl.querySelector('#autoStatus');
    if (gs) gs.value = group;
    if (en) en.checked = !!rule.enabled;
    if (ts) ts.value = String(rule.tile);
    if (cs) cs.value = rule.connects.join(', ');
    if (st) st.textContent = `${rule.name} · tile ${rule.tile} · conecta ${rule.connects.join(', ') || 'nada'} · ${rule.enabled ? 'activa' : 'inactiva'}`;
    this._refreshAutotilePreview();
  }

  _bindAutotileSection() {
    const gs = this.bodyEl?.querySelector('#autoGroup');
    const en = this.bodyEl?.querySelector('#autoEnabled');
    const ts = this.bodyEl?.querySelector('#autoTile');
    const cs = this.bodyEl?.querySelector('#autoConnects');
    const reset = this.bodyEl?.querySelector('#autoReset');
    const mark = () => {
      this.game._hudDirty = true;
      this._loadAutotileFields();
      this.onMapRulesEdit?.('Autotiling', 'autotile');
    };
    if (gs) gs.addEventListener('change', () => { this.autotileGroup = gs.value; this._loadAutotileFields(); });
    if (en) en.addEventListener('change', () => {
      const rule = this._autotileRules()[this.autotileGroup];
      if (rule) rule.enabled = en.checked;
      mark();
    });
    if (ts) ts.addEventListener('change', () => {
      const rule = this._autotileRules()[this.autotileGroup];
      if (rule) rule.tile = Number(ts.value) | 0;
      mark();
    });
    if (cs) cs.addEventListener('input', () => {
      const rule = this._autotileRules()[this.autotileGroup];
      if (rule) rule.connects = parseConnectsText(cs.value);
      const st = this.bodyEl?.querySelector('#autoStatus');
      if (st && rule) st.textContent = `${rule.name} · tile ${rule.tile} · conecta ${rule.connects.join(', ') || 'nada'} · ${rule.enabled ? 'activa' : 'inactiva'}`;
      this._refreshAutotilePreview();
      this.game._hudDirty = true;
      this.onMapRulesEdit?.('Autotiling', 'autotile');
    });
    if (reset) reset.addEventListener('click', () => {
      this.game.world.autotileRules = defaultAutotileRules();
      this._loadAutotileFields();
      this.onMapRulesEdit?.('Autotiling', 'autotile');
      this.onToast('Reglas de autotiling restauradas.');
    });
    this._loadAutotileFields();
  }

  _refreshAutotilePreview() {
    const canvas = this.bodyEl?.querySelector('#autoPreview');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cell = 24, size = 7;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const cells = new Set();
    for (let y = 0; y < size; y++) cells.add(`3,${y}`);
    for (let x = 0; x < size; x++) cells.add(`${x},3`);
    cells.add('5,5');
    const group = this.autotileGroup;
    const rules = this._autotileRules();
    const rule = rules[group];
    const connected = new Set(rule ? rule.connects : []);
    const selfConnects = !!(rule && connected.has(rule.tile));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const inside = cells.has(`${x},${y}`);
        if (!inside) continue;
        let mask = 0;
        if (selfConnects) {
          if (x > 0 && cells.has(`${x - 1},${y}`)) mask |= 8;
          if (x < size - 1 && cells.has(`${x + 1},${y}`)) mask |= 2;
          if (y > 0 && cells.has(`${x},${y - 1}`)) mask |= 1;
          if (y < size - 1 && cells.has(`${x},${y + 1}`)) mask |= 4;
          if (x < size - 1 && y > 0 && cells.has(`${x + 1},${y - 1}`)) mask |= 16;
          if (x < size - 1 && y < size - 1 && cells.has(`${x + 1},${y + 1}`)) mask |= 32;
          if (x > 0 && y < size - 1 && cells.has(`${x - 1},${y + 1}`)) mask |= 64;
          if (x > 0 && y > 0 && cells.has(`${x - 1},${y - 1}`)) mask |= 128;
        }
        mask = canonicalAutotileMask(mask);
        const frameName = autotileFrameName(group, mask);
        const atlas = this.engine.atlas;
        const frame = atlas.frames[frameName] || atlas.frame('missing');
        const source = typeof atlas.frameCanvas === 'function' ? atlas.frameCanvas(frame) : atlas.canvas;
        if (source) ctx.drawImage(source, frame.x, frame.y, frame.w, frame.h, x * cell, y * cell, cell, cell);
      }
    }
    if (rule && !rule.enabled) {
      ctx.fillStyle = 'rgba(5,16,12,.55)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ffd391';
      ctx.font = '9px monospace';
      ctx.fillText('regla inactiva', 8, 16);
    }
    void connected;
  }

  refreshAutotilePanel() {
    if (this.openState && this.tab === 'mapa') this._loadAutotileFields();
  }

  // ---------- Wang de dos bordes (transiciones de biomas) ----------
  _wangRules() {
    if (!this.game.world.wangRules) this.game.world.wangRules = defaultWangRules();
    return this.game.world.wangRules;
  }

  refreshWangPanel() {
    if (this.openState && this.tab === 'mapa') this._loadWangFields();
  }

  _loadWangFields() {
    if (!this.bodyEl) return;
    const rule = this._wangRules();
    const en = this.bodyEl.querySelector('#wangEnabled');
    const base = this.bodyEl.querySelector('#wangBase');
    const edge = this.bodyEl.querySelector('#wangEdge');
    const status = this.bodyEl.querySelector('#wangStatus');
    if (en) en.checked = !!rule.enabled;
    if (base && base.options && [...base.options].some((o) => Number(o.value) === Number(rule.baseTile))) base.value = String(rule.baseTile);
    if (edge && edge.options && [...edge.options].some((o) => Number(o.value) === Number(rule.edgeTile))) edge.value = String(rule.edgeTile);
    if (status) {
      const baseName = TILE_DEFS[rule.baseTile]?.name || `Tile ${rule.baseTile}`;
      const edgeName = TILE_DEFS[rule.edgeTile]?.name || `Tile ${rule.edgeTile}`;
      status.textContent = `${rule.enabled ? 'Activa' : 'Inactiva'} · ${baseName} ← borde ${edgeName}`;
    }
    this._refreshWangPreview();
  }

  _useWangBrush(tileId) {
    const id = Number(tileId) | 0;
    this.mapTool.tool = 'paint';
    this.mapTool.tile = id;
    const tool = this.bodyEl?.querySelector('#mapTool');
    if (tool) tool.value = 'paint';
    const tile = this.bodyEl?.querySelector('#mapTile');
    if (tile) tile.value = String(id);
    this.onToast(`Pincel listo: ${TILE_DEFS[id]?.name || id}. Pinta con este terreno para resolver las transiciones Wang.`);
  }

  _refreshWangPreview() {
    const canvas = this.bodyEl?.querySelector('#wangPreview');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rule = this._wangRules();
    const base = Number.isInteger(Number(rule.baseTile)) ? Number(rule.baseTile) : 0;
    const edge = Number.isInteger(Number(rule.edgeTile)) ? Number(rule.edgeTile) : 1;
    let ensured = { ok: true, added: 0 };
    if (this.engine?.atlas && typeof this.engine.atlas.ensureWangFrames === 'function') {
      ensured = this.engine.atlas.ensureWangFrames(base, edge);
      if (ensured && ensured.added) this.engine.renderer?.refreshAtlas?.();
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const cell = 28, gap = 4, margin = 4;
    for (let mask = 0; mask < 16; mask++) {
      const col = mask % 4, row = Math.floor(mask / 4);
      const x = margin + col * (cell + gap);
      const y = margin + row * (cell + gap);
      let frame = this.engine?.atlas?.frames?.[wangFrameName(base, edge, mask)];
      if (!frame && this.engine?.atlas) {
        const fallbackName = this.engine.atlas.frameForTile ? this.engine.atlas.frameForTile(base, 0, 0, 0) : 'missing';
        frame = this.engine.atlas.frame ? this.engine.atlas.frame(fallbackName) : null;
      }
      if (frame) {
        const atlas = this.engine?.atlas;
        const source = typeof atlas?.frameCanvas === 'function' ? atlas.frameCanvas(frame) : atlas?.canvas;
        if (source) ctx.drawImage(source, frame.x, frame.y, frame.w, frame.h, x, y, cell, cell);
      }
      ctx.strokeStyle = mask === 0 ? 'rgba(143,229,191,.45)' : 'rgba(153,202,177,.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
    const st = this.bodyEl?.querySelector('#wangStatus');
    if (st && ensured && ensured.ok === false) {
      st.textContent = 'No caben las 16 piezas Wang en el atlas; el render usará el tile base.';
    }
  }

  _bindWangSection() {
    const en = this.bodyEl?.querySelector('#wangEnabled');
    const baseSel = this.bodyEl?.querySelector('#wangBase');
    const edgeSel = this.bodyEl?.querySelector('#wangEdge');
    const reset = this.bodyEl?.querySelector('#wangReset');
    const brushBase = this.bodyEl?.querySelector('#wangBrushBase');
    const brushEdge = this.bodyEl?.querySelector('#wangBrushEdge');
    const apply = (toastMsg) => {
      this.game._hudDirty = true;
      this._loadWangFields();
      this.onMapRulesEdit?.('Wang de dos bordes', 'wang');
      if (toastMsg) this.onToast(toastMsg);
    };
    if (en) en.addEventListener('change', () => {
      const rule = this._wangRules();
      rule.enabled = en.checked;
      apply(rule.enabled ? 'Reglas Wang activadas.' : 'Reglas Wang desactivadas.');
    });
    if (baseSel) baseSel.addEventListener('change', () => {
      const rule = this._wangRules();
      let b = Number(baseSel.value);
      if (!Number.isInteger(b) || !TILE_DEFS[b]) b = rule.baseTile;
      let e = Number(edgeSel?.value);
      if (!Number.isInteger(e) || !TILE_DEFS[e]) e = rule.edgeTile;
      if (b === e) {
        const alt = TILE_DEFS.find((t) => t.id !== b);
        e = alt ? alt.id : e;
      }
      rule.baseTile = b;
      rule.edgeTile = e;
      apply();
    });
    if (edgeSel) edgeSel.addEventListener('change', () => {
      const rule = this._wangRules();
      let e = Number(edgeSel.value);
      if (!Number.isInteger(e) || !TILE_DEFS[e]) e = rule.edgeTile;
      let b = Number(baseSel?.value);
      if (!Number.isInteger(b) || !TILE_DEFS[b]) b = rule.baseTile;
      if (b === e) {
        const alt = TILE_DEFS.find((t) => t.id !== e);
        b = alt ? alt.id : b;
      }
      rule.baseTile = b;
      rule.edgeTile = e;
      apply();
    });
    if (reset) reset.addEventListener('click', () => {
      this.game.world.wangRules = defaultWangRules();
      apply('Reglas Wang restauradas.');
    });
    if (brushBase) brushBase.addEventListener('click', () => {
      const rule = this._wangRules();
      this._useWangBrush(rule.baseTile);
    });
    if (brushEdge) brushEdge.addEventListener('click', () => {
      const rule = this._wangRules();
      this._useWangBrush(rule.edgeTile);
    });
    this._loadWangFields();
  }

  // ---------- Colliders y joints dibujables (física del mapa) ----------
  _bindMapPhysicsSection() {
    const mp = this.mapPhysics;
    if (!mp) return;
    this._propsKey = '';
    const tool = this.bodyEl.querySelector('#phyTool');
    if (tool) {
      tool.value = mp.tool;
      tool.addEventListener('change', () => {
        mp.setTool(tool.value);
        this._hideMapCursor();
        this._refreshMapPhysicsUi();
      });
    }
    this.bodyEl.querySelector('#phyOverlay')?.addEventListener('click', () => {
      mp.setShow(!mp.show);
      this._refreshMapPhysicsUi();
    });
    this.bodyEl.querySelector('#phyTest')?.addEventListener('click', () => {
      mp.toggleTest();
      this._refreshMapPhysicsUi();
    });
    this.bodyEl.querySelector('#phyPolyClose')?.addEventListener('click', () => {
      mp.closePolygon();
      this._refreshMapPhysicsUi();
    });
    this.bodyEl.querySelector('#phyDelete')?.addEventListener('click', () => {
      mp.deleteSelected();
      this._refreshMapPhysicsUi();
    });
    this.bodyEl.querySelector('#phyClear')?.addEventListener('click', () => {
      mp.clear();
      this._refreshMapPhysicsUi();
    });
    for (const b of this.bodyEl.querySelectorAll('[data-phymotor]')) {
      b.addEventListener('click', () => {
        mp.setMotor(Number(b.dataset.phymotor));
        this._refreshMapPhysicsUi();
      });
    }
    this._refreshMapPhysicsUi();
  }

  _refreshMapPhysicsUi() {
    if (!this.openState || this.tab !== 'mapa' || !this.bodyEl) return;
    const mp = this.mapPhysics;
    if (!mp) return;
    const sel = this.bodyEl.querySelector('#phyTool');
    if (sel && sel.value !== mp.tool) sel.value = mp.tool;
    const overlay = this.bodyEl.querySelector('#phyOverlay');
    if (overlay) overlay.innerHTML = `${icon(mp.show ? 'eyeOff' : 'eye')} ${mp.show ? 'Ocultar overlay' : 'Mostrar overlay'}`;
    const test = this.bodyEl.querySelector('#phyTest');
    if (test) {
      test.innerHTML = `${icon(mp.testing ? 'square' : 'play')} ${mp.testing ? 'Detener prueba' : 'Probar movimiento'}`;
      test.classList.toggle('accent', !mp.testing);
    }
    const status = this.bodyEl.querySelector('#phyStatus');
    if (status) status.textContent = mp.statusText();
    const info = this.bodyEl.querySelector('#phyInfo');
    if (info) info.textContent = mp.selectionText();
    const clear = this.bodyEl.querySelector('#phyClear');
    if (clear) clear.disabled = !(mp.colliders.length || mp.joints.length);
    const del = this.bodyEl.querySelector('#phyDelete');
    if (del) del.disabled = !mp.selected;
    const polyClose = this.bodyEl.querySelector('#phyPolyClose');
    if (polyClose) polyClose.disabled = !(mp.draft && mp.draft.shape === 'polygon' && mp.draft.points.length >= 3);
    for (const b of this.bodyEl.querySelectorAll('[data-phymotor]')) b.disabled = !mp.testing;
    this._refreshMapPhysicsTestLog(mp);
    this._refreshMapPhysicsProps(mp);
  }

  // Eventos de la prueba en el viewport: entradas y salidas de sensores,
  // impulso, freno, daño y curación de las zonas.
  _refreshMapPhysicsTestLog(mp) {
    const log = this.bodyEl.querySelector('#phyTestLog');
    if (!log) return;
    const show = !!mp.testing && mp.testEvents.length > 0;
    log.classList.toggle('hidden', !show);
    if (!show) return;
    log.innerHTML = '';
    for (const ev of mp.testEvents.slice(-8)) {
      const d = document.createElement('div');
      const name = String(ev.name || '');
      d.className = name.endsWith(':enter') || name === 'zone:heal' ? 'ok'
        : (name.endsWith(':exit') || name === 'zone:damage' || name === 'zone:brake' ? 'warn' : '');
      d.textContent = `[${Number(ev.time || 0).toFixed(1)} s] ${ev.label || ''} · ${name} · ${ev.text || ''}`;
      log.appendChild(d);
    }
  }

  // Panel de propiedades del collider o joint seleccionado: muestra y cambia
  // radio, ancho/alto, ángulo, límites, motor, amortiguación, rigidez, impulso
  // y activado; cada cambio se aplica al instante en overlay, proyecto e historial.
  _refreshMapPhysicsProps(mp) {
    const panel = this.bodyEl.querySelector('#phyProps');
    const body = this.bodyEl.querySelector('#phyPropsBody');
    const head = this.bodyEl.querySelector('#phyPropsHead');
    if (!panel || !body) return;
    const item = mp.selectedItem();
    if (!item) {
      panel.classList.add('hidden');
      this._propsKey = '';
      return;
    }
    panel.classList.remove('hidden');
    const sel = mp.selected;
    const key = `${sel.kind}:${sel.id}:${item.shape || item.type}:${item.use || 'solid'}`;
    if (this._propsKey !== key) {
      this._propsKey = key;
      body.innerHTML = this._mapPhysicsPropsHtml(mp, item, sel);
      this._bindMapPhysicsProps(mp);
    }
    if (head) {
      const vtx = sel.kind === 'collider' && item.shape === 'polygon' && mp.selectedVertex >= 0
        ? ` · vértice ${mp.selectedVertex + 1} de ${(item.points || []).length}`
        : '';
      head.textContent = `${mp.selectionText().replace(/^Seleccionado:\s*/, '')}${vtx}`;
    }
    this._syncMapPhysicsProps(mp);
  }

  _mapPhysicsPropsHtml(mp, item, sel) {
    const specs = mp.propSpecs();
    const rows = specs.map((spec) => {
      const id = `phyProp_${spec.prop}`;
      if (spec.kind === 'check') {
        return `<div class="field-row"><label for="${id}">${spec.label}</label><input type="checkbox" id="${id}" data-phyprop="${spec.prop}"></div>`;
      }
      if (spec.kind === 'select') {
        const opts = (spec.options || []).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
        return `<div class="field-row"><label for="${id}">${spec.label}</label><select id="${id}" data-phyprop="${spec.prop}">${opts}</select></div>`;
      }
      if (spec.kind === 'text') {
        return `<div class="field-row"><label for="${id}">${spec.label}</label><input type="text" id="${id}" data-phyprop="${spec.prop}" maxlength="${spec.maxLength || 24}" autocomplete="off" spellcheck="false"></div>`;
      }
      return `<div class="field-row"><label for="${id}">${spec.label}</label><input type="number" id="${id}" data-phyprop="${spec.prop}" inputmode="decimal" min="${spec.min}" max="${spec.max}" step="${spec.step}"></div>`;
    }).join('');
    const extra = sel.kind === 'collider' && item.shape === 'polygon'
      ? `<div class="tool-row"><button type="button" class="btn ghost small" id="phyPropDelVertex" data-focusable>${icon('trash')} Borrar vértice</button><span class="muted">Toca un vértice o un «+» para añadir.</span></div>`
      : '';
    return rows + extra;
  }

  _bindMapPhysicsProps(mp) {
    const body = this.bodyEl.querySelector('#phyPropsBody');
    if (!body) return;
    for (const el of body.querySelectorAll('[data-phyprop]')) {
      const prop = el.dataset.phyprop;
      if (el.type === 'checkbox') {
        el.addEventListener('change', () => {
          if (mp.applyProp(prop, el.checked)) {
            this.audio?.ui('click');
            this._refreshMapPhysicsUi();
          }
        });
        continue;
      }
      if (el.tagName === 'SELECT') {
        el.addEventListener('change', () => {
          if (mp.applyProp(prop, el.value)) {
            this.audio?.ui('click');
            this._refreshMapPhysicsUi();
          }
        });
        continue;
      }
      if (el.type === 'text') {
        el.addEventListener('input', () => {
          if (mp.applyProp(prop, el.value)) this._refreshMapPhysicsUi();
        });
        el.addEventListener('change', () => {
          const v = mp.propDisplay(prop);
          if (v !== null) el.value = String(v);
          this._refreshMapPhysicsUi();
        });
        continue;
      }
      el.addEventListener('input', () => {
        const raw = el.value.trim();
        if (raw === '' || raw === '-' || raw === '.' || raw === '-.') return;
        const n = Number(raw);
        if (!Number.isFinite(n)) return;
        if (mp.applyProp(prop, n)) this._refreshMapPhysicsUi();
      });
      el.addEventListener('change', () => {
        const v = mp.propDisplay(prop);
        if (v !== null) el.value = String(v);
        this._refreshMapPhysicsUi();
      });
    }
    body.querySelector('#phyPropDelVertex')?.addEventListener('click', () => {
      if (mp.deleteSelectedVertex()) this._refreshMapPhysicsUi();
    });
  }

  _syncMapPhysicsProps(mp) {
    const body = this.bodyEl.querySelector('#phyPropsBody');
    if (!body) return;
    for (const el of body.querySelectorAll('[data-phyprop]')) {
      const prop = el.dataset.phyprop;
      const v = mp.propDisplay(prop);
      if (el.type === 'checkbox') {
        el.checked = !!v;
      } else if (el.tagName === 'SELECT') {
        if (v !== null && el.value !== String(v)) el.value = String(v);
      } else if (el.type === 'text') {
        if (document.activeElement !== el && v !== null && el.value !== String(v)) el.value = String(v);
      } else if (document.activeElement !== el) {
        if (v !== null) el.value = String(v);
      }
    }
    const del = body.querySelector('#phyPropDelVertex');
    if (del) {
      const item = mp.selectedItem();
      const has = item && item.shape === 'polygon' && mp.selectedVertex >= 0;
      del.disabled = !has || (item.points || []).length <= 3;
    }
  }

  getMapPhysicsState() {
    return this.mapPhysics?.getState?.() || { version: 1, colliders: [], joints: [] };
  }

  applyMapPhysicsState(state) {
    if (!this.mapPhysics) return;
    this.mapPhysics.setState(state);
    this._refreshMapPhysicsUi();
    this._syncMapPhysicsRuntime();
  }

  // El proyecto decide qué colliders y joints están activos en la partida:
  // las definiciones del mapa se aplican al juego en marcha al momento.
  _syncMapPhysicsRuntime() {
    const g = this.game;
    if (g && typeof g.setMapPhysics === 'function') g.setMapPhysics(this.getMapPhysicsState());
  }

  // ---------- Datos ----------
  _buildDataTab() {
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Datos del juego</h3>
        <p class="muted">JSON versionado de ítems, recetas, edificios, enemigos y biomas. Aplica para recargar el registro en runtime.</p>
        <textarea id="dataJson" class="json-editor" style="min-height:260px" spellcheck="false"></textarea>
      </div>
      <div class="tool-row">
        <button type="button" class="btn accent small" id="dataApply" data-focusable>Validar y aplicar</button>
        <button type="button" class="btn ghost small" id="dataReload" data-focusable>Restaurar desde el juego</button>
        <span class="muted" id="dataStatus"></span>
      </div>
    `;
    const ta = this.bodyEl.querySelector('#dataJson');
    const status = this.bodyEl.querySelector('#dataStatus');
    if (ta) ta.value = JSON.stringify(this.game.data, null, 2);
    this.bodyEl.querySelector('#dataApply')?.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(ta.value);
        this._validateData(parsed);
        this.game.data.items = parsed.items;
        this.game.data.recipes = parsed.recipes;
        this.game.data.buildings = parsed.buildings;
        this.game.data.enemies = parsed.enemies;
        if (parsed.biomes) this.game.data.biomes = parsed.biomes;
        for (const id of Object.keys(parsed.items)) this.game._registerItemId(id);
        this.game._ensureHotbar();
        this.game._hudDirty = true;
        if (status) status.textContent = 'Datos aplicados en caliente.';
        this.onToast('Datos aplicados en runtime.');
        this.onDataEdit?.('Aplicar JSON');
        this.audio?.ui('click');
      } catch (err) {
        if (status) status.textContent = `Error: ${err.message}`;
        this.onToast(`Datos inválidos: ${err.message}`);
      }
    });
    this.bodyEl.querySelector('#dataReload')?.addEventListener('click', () => {
      ta.value = JSON.stringify(this.game.data, null, 2);
      if (status) status.textContent = 'JSON actualizado.';
    });
  }

  _validateData(data) {
    if (!data || typeof data !== 'object') throw new Error('El JSON debe ser un objeto.');
    for (const key of ['items', 'recipes', 'buildings', 'enemies']) {
      if (!data[key] || typeof data[key] !== 'object') throw new Error(`Falta el bloque "${key}".`);
    }
    for (const [id, item] of Object.entries(data.items)) {
      if (!item || typeof item !== 'object' || !item.name) throw new Error(`Ítem inválido: ${id}`);
      if (!item.frame) item.frame = `item_${id}`;
      if (!(item.stack > 0)) item.stack = 99;
    }
    for (const [id, recipe] of Object.entries(data.recipes)) {
      if (!recipe || !recipe.output || !recipe.inputs) throw new Error(`Receta inválida: ${id}`);
      if (!data.items[recipe.output]) throw new Error(`Receta ${id}: salida desconocida "${recipe.output}".`);
      for (const [inp, n] of Object.entries(recipe.inputs)) {
        if (!data.items[inp]) throw new Error(`Receta ${id}: ingrediente desconocido "${inp}".`);
        if (!(n > 0)) throw new Error(`Receta ${id}: cantidad inválida para ${inp}.`);
      }
    }
    for (const [id, b] of Object.entries(data.buildings)) {
      if (!b || !b.frame) throw new Error(`Edificio inválido: ${id}`);
      if (!b.collider) throw new Error(`Edificio ${id}: falta collider.`);
    }
  }

  // ---------- UI ----------
  applyUiHud() {
    if (!this.hudTargets || !this.hudTargets.size) return 0;
    let applied = 0;
    for (const id of this.hudTargets) {
      if (this.ui.applyHudLayout(this.uiLayoutText, [id])) applied++;
    }
    return applied;
  }

  refreshUiTab() {
    if (this.openState && this.tab === 'ui') this._buildUiTab();
  }

  resizeUiPreviews() {
    if (!this.openState || this.tab !== 'ui') return;
    if (typeof this._renderSdfPreview === 'function') this._renderSdfPreview();
  }

  // Lee un PNG/SVG soltado en la vista previa como data URL y devuelve su
  // nombre y tamaño natural; se puede sustituir en las pruebas.
  _readUiImageFile(file) {
    if (!this.ui || !this.ui.isImageFile(file)) return Promise.reject(new Error('Suelta un archivo PNG o SVG.'));
    const name = String(file.name || 'Imagen');
    return readImageFileAsDataUrl(file).then((dataUrl) => measureImageDataUrl(dataUrl).then((size) => ({
      dataUrl, name, width: size.width, height: size.height,
    })));
  }

  _buildUiTab() {
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>UI declarativa</h3>
        <div class="field-row"><label>Tema</label><select id="uiTheme">${this.ui.getThemes().map((t) => `<option value="${t}"${t === this.ui.theme ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="uiThemeApply" data-focusable>Aplicar tema al motor</button><span class="muted">Cambia variables globales y el marco 9-slice del panel.</span></div>
      </div>
      ${this._sdfSectionHtml()}
      <div class="editor-section">
        <h3>Nodos UI y panel 9-slice</h3>
        <p class="muted">Arrastra cualquier nodo (panel, etiqueta, botón, barra o fila) en la vista previa para recolocarlo. Suelta un PNG o SVG sobre la vista previa para añadirlo como imagen con márgenes 9-slice editables. Los márgenes ajustan las esquinas del marco sin escribir código.</p>
        <div class="field-row"><label>Ancla</label><select id="uiAnchor">${UI_ANCHORS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></div>
        <div class="editor-grid">
          <div class="field-row"><label>Ancho</label><input type="number" id="uiWidth" min="64" max="640" step="1"></div>
          <div class="field-row"><label>Alto</label><input type="number" id="uiHeight" min="48" max="640" step="1"></div>
          <div class="field-row"><label>Offset X</label><input type="number" id="uiOffsetX" step="1"></div>
          <div class="field-row"><label>Offset Y</label><input type="number" id="uiOffsetY" step="1"></div>
        </div>
        <div class="editor-grid">
          <div class="field-row"><label>Margen ↑</label><input type="number" id="uiSliceTop" min="0" max="32" step="1"></div>
          <div class="field-row"><label>Margen →</label><input type="number" id="uiSliceRight" min="0" max="32" step="1"></div>
          <div class="field-row"><label>Margen ↓</label><input type="number" id="uiSliceBottom" min="0" max="32" step="1"></div>
          <div class="field-row"><label>Margen ←</label><input type="number" id="uiSliceLeft" min="0" max="32" step="1"></div>
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="uiApplyPanel" data-focusable>Aplicar cambios del nodo</button>
          <button type="button" class="btn ghost small" id="uiHudQuest" data-focusable>Usar en el diario</button>
          <button type="button" class="btn ghost small" id="uiHudCraft" data-focusable>Usar en el crafteo</button>
        </div>
      </div>
      <div class="editor-section">
        <h3>Layout JSON</h3>
        <textarea id="uiLayout" class="json-editor" style="min-height:180px" spellcheck="false"></textarea>
        <div class="tool-row"><button type="button" class="btn accent small" id="uiApply" data-focusable>Aplicar layout</button><span class="muted" id="uiStatus"></span></div>
      </div>
      <div class="editor-section"><h3>Vista previa</h3><p class="muted">Arrastra un nodo para moverlo o suelta aquí un PNG/SVG.</p><div id="uiPreview" class="ui-preview" style="min-height:240px;position:relative;overflow:hidden"></div></div>
    `;
    const ta = this.bodyEl.querySelector('#uiLayout');
    const preview = this.bodyEl.querySelector('#uiPreview');
    const status = this.bodyEl.querySelector('#uiStatus');
    if (ta) ta.value = this.uiLayoutText;
    const field = (sel) => this.bodyEl.querySelector(sel);
    let currentLayout = null;
    let selectedPath = '';
    const syncControls = (node) => {
      if (!node) return;
      const anchor = field('#uiAnchor');
      if (anchor) {
        const a = String(node.anchor || 'top-left');
        anchor.value = [...anchor.options].some((o) => o.value === a) ? a : 'top-left';
      }
      const props = node.props || {};
      const w = field('#uiWidth');
      const h = field('#uiHeight');
      if (w && (props.width !== undefined || this.ui.isContainerNode(node))) w.value = String(Number(props.width) || 220);
      if (h && (props.height !== undefined || this.ui.isContainerNode(node))) h.value = String(Number(props.height) || 168);
      const ox = field('#uiOffsetX');
      const oy = field('#uiOffsetY');
      if (ox) ox.value = String(Number(node.offsetX) || 0);
      if (oy) oy.value = String(Number(node.offsetY) || 0);
      const setSlice = (sel, v) => { const el = field(sel); if (el) el.value = String(v); };
      if (node.nineSlice || node.slice || node.type === 'image') {
        const ns = this.ui.normalizeNineSlice(node.nineSlice || node.slice, 16);
        setSlice('#uiSliceTop', ns.top);
        setSlice('#uiSliceRight', ns.right);
        setSlice('#uiSliceBottom', ns.bottom);
        setSlice('#uiSliceLeft', ns.left);
      }
    };
    const highlightSelected = () => {
      if (!preview) return;
      for (const el of preview.querySelectorAll('[data-ui-selected]')) el.removeAttribute('data-ui-selected');
      if (!selectedPath) return;
      const el = preview.querySelector(`[data-ui-path="${selectedPath}"]`);
      if (el) el.setAttribute('data-ui-selected', '1');
    };
    const selectNode = (path, opts = {}) => {
      selectedPath = path || '';
      const node = currentLayout ? this.ui.nodeAtPath(currentLayout, path) : null;
      highlightSelected();
      if (opts.sync !== false) syncControls(node);
      return node;
    };
    const renderPreview = () => {
      if (!preview || !ta) return null;
      let layout;
      try {
        layout = JSON.parse(ta.value);
        if (!layout || typeof layout !== 'object') throw new Error('el layout debe ser un objeto');
      } catch (err) {
        currentLayout = null;
        preview.textContent = `Error de layout: ${err.message}`;
        if (status) status.textContent = 'Error de JSON.';
        return null;
      }
      currentLayout = layout;
      this.uiLayoutText = ta.value;
      this.ui.mount(preview, layout, {
        hello: () => { this.onToast('Botón declarativo pulsado: hello.'); this.audio?.ui('click'); },
        close: () => { this.onToast('Botón declarativo pulsado: close.'); this.audio?.ui('close'); },
      });
      if (!selectedPath || !this.ui.nodeAtPath(layout, selectedPath)) {
        selectedPath = this.ui.findNineSlicePath(layout) || '0';
      }
      const selected = this.ui.nodeAtPath(layout, selectedPath);
      highlightSelected();
      syncControls(selected);
      const node = this.ui.findNineSliceNode(layout);
      if (status) status.textContent = node
        ? 'Layout válido y montado. Arrastra cualquier nodo para recolocarlo o suelta un PNG/SVG en la vista previa.'
        : 'Layout montado sin panel 9-slice. Arrastra cualquier nodo o suelta un PNG/SVG.';
      return { layout, node, selected };
    };
    const applyControls = () => {
      if (!ta) return null;
      let layout;
      try {
        layout = JSON.parse(ta.value);
        if (!layout || typeof layout !== 'object') throw new Error('el layout debe ser un objeto');
      } catch (err) {
        if (status) status.textContent = `Error de JSON: ${err.message}`;
        this.onToast(`Layout inválido: ${err.message}`);
        return null;
      }
      const node = (selectedPath && this.ui.nodeAtPath(layout, selectedPath)) || this.ui.findNineSliceNode(layout);
      if (!node) {
        if (status) status.textContent = 'No hay nodo seleccionado ni panel 9-slice en el layout.';
        this.onToast('Selecciona un nodo o añade un nodo image con nineSlice.');
        return null;
      }
      if (node.type === 'image' || node.nineSlice || node.slice) {
        const slice = (sel) => Math.max(0, Math.min(32, Math.round(Number(field(sel)?.value) || 0)));
        node.nineSlice = {
          top: slice('#uiSliceTop'),
          right: slice('#uiSliceRight'),
          bottom: slice('#uiSliceBottom'),
          left: slice('#uiSliceLeft'),
        };
        if ('slice' in node) delete node.slice;
      }
      node.anchor = field('#uiAnchor')?.value || node.anchor || 'bottom-right';
      node.offsetX = Math.round(Number(field('#uiOffsetX')?.value) || 0);
      node.offsetY = Math.round(Number(field('#uiOffsetY')?.value) || 0);
      if (this.ui.isContainerNode(node)) {
        node.props = { ...(node.props || {}) };
        node.props.width = Math.max(64, Math.round(Number(field('#uiWidth')?.value) || 220));
        node.props.height = Math.max(48, Math.round(Number(field('#uiHeight')?.value) || 168));
      }
      currentLayout = layout;
      this.uiLayoutText = JSON.stringify(layout, null, 2);
      ta.value = this.uiLayoutText;
      renderPreview();
      this.applyUiHud();
      if (status) status.textContent = node.type === 'image' ? 'Imagen 9-slice actualizada en la vista previa.' : 'Nodo UI actualizado en la vista previa.';
      this.onToast(node.type === 'image' ? 'Imagen 9-slice actualizada.' : 'Nodo UI actualizado.');
      this.onUiEdit?.(node.type === 'image' ? 'Panel 9-slice' : `Nodo ${node.type || 'panel'}`);
      return node;
    };
    if (preview) {
      preview.style.touchAction = 'none';
      let suppressClickUntil = 0;
      preview.addEventListener('pointerdown', (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        const target = ev.target && ev.target.closest ? ev.target.closest('[data-ui-path]') : null;
        if (!target || !preview.contains(target) || !currentLayout) return;
        const path = target.dataset.uiPath || '0';
        const node = this.ui.nodeAtPath(currentLayout, path);
        if (!node) return;
        selectNode(path, { sync: false });
        syncControls(node);
        ev.preventDefault();
        ev.stopPropagation();
        try { target.setPointerCapture?.(ev.pointerId); } catch (err) { /* ignorar */ }
        const startX = Number(ev.clientX) || 0;
        const startY = Number(ev.clientY) || 0;
        let baseOffX = Number(node.offsetX) || 0;
        let baseOffY = Number(node.offsetY) || 0;
        let moved = false;
        target.style.cursor = 'grabbing';
        const move = (e) => {
          const d = localDelta((Number(e.clientX) || 0) - startX, (Number(e.clientY) || 0) - startY, target);
          const dist = Math.abs(d.x) + Math.abs(d.y);
          if (!moved && dist > 0) {
            moved = true;
            if (!node.anchor) {
              node.anchor = 'top-left';
              const curLeft = Number(target.offsetLeft) || 0;
              const curTop = Number(target.offsetTop) || 0;
              baseOffX = Math.round(curLeft - 10);
              baseOffY = Math.round(curTop - 10);
              this.ui.applyAnchor(target, node);
              syncControls(node);
            }
          }
          if (!moved) return;
          node.offsetX = Math.round(baseOffX + d.x);
          node.offsetY = Math.round(baseOffY + d.y);
          this.ui.positionElement(target, node);
          const ox = field('#uiOffsetX');
          const oy = field('#uiOffsetY');
          if (ox) ox.value = String(node.offsetX);
          if (oy) oy.value = String(node.offsetY);
          if (status) status.textContent = `Moviendo ${node.type || 'panel'} a (${node.offsetX}, ${node.offsetY}). Suéltalo para fijarlo.`;
        };
        const end = (e) => {
          target.removeEventListener('pointermove', move);
          target.removeEventListener('pointerup', end);
          target.removeEventListener('pointercancel', end);
          target.style.cursor = '';
          try { if (e && e.pointerId !== undefined) target.releasePointerCapture?.(e.pointerId); } catch (err) { /* ignorar */ }
          if (!moved) {
            if (status) status.textContent = `Nodo ${node.type || 'panel'} seleccionado.`;
            return;
          }
          suppressClickUntil = Date.now() + 150;
          if (ta) {
            this.uiLayoutText = JSON.stringify(currentLayout, null, 2);
            ta.value = this.uiLayoutText;
          }
          renderPreview();
          this.applyUiHud();
          if (status) status.textContent = `Nodo ${node.type || 'panel'} colocado en (${Number(node.offsetX) || 0}, ${Number(node.offsetY) || 0}).`;
          this.onToast('Posición guardada en el layout.');
          this.onUiEdit?.(`Mover ${node.type || 'panel'}`);
        };
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', end);
        target.addEventListener('pointercancel', end);
      });
      preview.addEventListener('click', (ev) => {
        if (Date.now() > suppressClickUntil) return;
        suppressClickUntil = 0;
        ev.preventDefault();
        ev.stopPropagation();
      }, true);
      const dropError = (msg) => {
        if (status) status.textContent = msg;
        this.onToast(msg);
      };
      const insertDroppedImage = (info, point) => {
        if (!info || !info.dataUrl) { dropError('No se pudo leer la imagen.'); return; }
        let layout;
        try {
          layout = JSON.parse(ta?.value || this.uiLayoutText);
          if (!layout || typeof layout !== 'object') throw new Error('el layout debe ser un objeto');
        } catch (err) {
          dropError(`Layout inválido: ${err.message}`);
          return;
        }
        const rootEl = preview.querySelector('[data-ui-path="0"]') || preview;
        const local = localPointer(rootEl, Number(point.clientX) || 0, Number(point.clientY) || 0);
        const x = Number.isFinite(local.x) ? local.x : 0;
        const y = Number.isFinite(local.y) ? local.y : 0;
        const node = this.ui.imageNodeFromDrop({
          name: info.name, dataUrl: info.dataUrl, width: info.width, height: info.height,
          offsetX: Math.round(x - 10), offsetY: Math.round(y - 10),
        });
        const res = this.ui.appendImageNode(layout, node);
        if (!res || !res.layout) { dropError('No se pudo añadir la imagen al layout.'); return; }
        currentLayout = res.layout;
        selectedPath = res.path;
        this.uiLayoutText = JSON.stringify(currentLayout, null, 2);
        if (ta) ta.value = this.uiLayoutText;
        renderPreview();
        this.applyUiHud();
        if (status) status.textContent = `Imagen «${node.name || 'imagen'}» añadida. Ajusta sus márgenes 9-slice y su posición.`;
        this.onToast('Imagen añadida a la vista previa.');
        this.onUiEdit?.('Imagen soltada');
      };
      const handleDrop = (ev) => {
        if (!ev.dataTransfer) return;
        ev.preventDefault();
        preview.classList.remove('ui-drop-hover');
        const files = ev.dataTransfer.files ? [...ev.dataTransfer.files] : [];
        const file = files.find((f) => this.ui.isImageFile(f));
        if (!file) { dropError('Suelta un archivo PNG o SVG en la vista previa.'); return; }
        const point = { clientX: Number(ev.clientX) || 0, clientY: Number(ev.clientY) || 0 };
        let pending;
        try { pending = this._readUiImageFile(file); } catch (err) { dropError(err?.message || 'No se pudo leer la imagen.'); return; }
        const fail = (err) => dropError(err?.message || 'No se pudo leer la imagen.');
        if (pending && typeof pending.then === 'function') pending.then((info) => insertDroppedImage(info, point), fail);
        else insertDroppedImage(pending, point);
      };
      preview.addEventListener('dragover', (ev) => {
        if (!ev.dataTransfer) return;
        ev.preventDefault();
        try { ev.dataTransfer.dropEffect = 'copy'; } catch (err) { /* ignorar */ }
        preview.classList.add('ui-drop-hover');
      });
      preview.addEventListener('dragleave', (ev) => {
        if (ev.relatedTarget && preview.contains(ev.relatedTarget)) return;
        preview.classList.remove('ui-drop-hover');
      });
      preview.addEventListener('drop', handleDrop);
    }
    if (ta) ta.addEventListener('input', () => { this.uiLayoutText = ta.value; });
    field('#uiApply')?.addEventListener('click', () => {
      const res = renderPreview();
      if (!res) return;
      const applied = res.node ? this.applyUiHud() : 0;
      if (!status) return;
      if (!res.node) status.textContent = 'Layout aplicado a la vista previa (sin panel 9-slice).';
      else status.textContent = applied ? 'Layout aplicado a la vista previa y al HUD.' : 'Layout aplicado a la vista previa.';
      this.onUiEdit?.('Aplicar layout');
    });
    field('#uiApplyPanel')?.addEventListener('click', applyControls);
    field('#uiThemeApply')?.addEventListener('click', () => {
      const name = field('#uiTheme')?.value || 'void';
      this.ui.applyTheme(name);
      this.onToast(`Tema aplicado: ${name}`);
      renderPreview();
      this.applyUiHud();
      if (status) status.textContent = `Tema aplicado: ${name}.`;
      this.onUiEdit?.(`Tema ${name}`);
    });
    const applyHudTarget = (id, label) => {
      if (ta) this.uiLayoutText = ta.value;
      const applied = this.ui.applyHudLayout(this.uiLayoutText, [id]);
      if (!applied) {
        if (status) status.textContent = 'El layout necesita un nodo image con nineSlice.';
        this.onToast(`No se pudo aplicar el panel al ${label}.`);
        return;
      }
      this.hudTargets.add(id);
      if (status) status.textContent = `Panel 9-slice aplicado al ${label}.`;
      this.onToast(`Panel 9-slice aplicado al ${label}.`);
      this.onUiEdit?.(`Panel al ${label}`);
    };
    field('#uiHudQuest')?.addEventListener('click', () => applyHudTarget('questPanel', 'diario'));
    field('#uiHudCraft')?.addEventListener('click', () => applyHudTarget('craftPanel', 'crafteo'));
    this._bindSdfSection(renderPreview);
    renderPreview();
  }

  // ---------- Fuentes SDF ----------
  _sdfSectionHtml() {
    return `
      <div class="editor-section" id="sdfSection">
        <h3>Fuentes SDF · texto nítido</h3>
        <p class="muted">Genera un atlas SDF desde una tipografía o desde un PNG de glifos. Los nodos <code>label</code> y <code>button</code> con <code>"font": true</code> o <code>"font": "id"</code> usan la fuente activa y se rasterizan a cualquier tamaño sin pixelarse en HUD, hotbar y paneles.</p>
        <div class="field-row"><label>Nombre</label><input type="text" id="sdfId" value="probon" maxlength="24" spellcheck="false" autocomplete="off"></div>
        <div class="editor-grid">
          <div class="field-row"><label>Tamaño base</label><input type="number" id="sdfBaseSize" min="16" max="72" step="1" value="32"></div>
          <div class="field-row"><label>Nitidez SDF</label><input type="number" id="sdfSpread" min="2" max="16" step="1" value="6"></div>
        </div>
        <div class="field-row"><label>Tipografía</label><input type="text" id="sdfFamily" value="${DEFAULT_SDF_FAMILY.replace(/"/g, '&quot;')}" spellcheck="false" autocomplete="off"></div>
        <div class="field-row"><label>Charset</label><textarea id="sdfCharset" class="json-editor" style="min-height:58px" spellcheck="false"></textarea></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="sdfGenType" data-focusable>Generar desde tipografía</button>
          <button type="button" class="btn ghost small" id="sdfUseDefault" data-focusable>Activar fuente</button>
          <button type="button" class="btn ghost small" id="sdfRemove" data-focusable>Quitar fuente</button>
        </div>
        <div class="field-row"><label>Fuente activa</label><select id="sdfFontSelect" aria-label="Fuente SDF activa"></select></div>
        <h3 style="margin-top:12px">PNG de glifos</h3>
        <p class="muted">Un PNG en rejilla: un glifo por celda (transparente o claro sobre oscuro), en el orden del charset (de izquierda a derecha y de arriba abajo).</p>
        <div class="tool-row">
          <input type="file" id="sdfPngFile" accept="image/png" hidden>
          <button type="button" class="btn ghost small" id="sdfPickPng" data-focusable>Elegir PNG…</button>
          <span class="muted" id="sdfPngName">Sin PNG</span>
        </div>
        <div class="editor-grid">
          <div class="field-row"><label>Columnas</label><input type="number" id="sdfCols" min="1" max="64" step="1" value="8"></div>
          <div class="field-row"><label>Filas</label><input type="number" id="sdfRows" min="1" max="64" step="1" value="4"></div>
          <div class="field-row"><label>Avance</label><input type="number" id="sdfAdvance" min="1" max="256" step="1" placeholder="auto"></div>
          <div class="field-row"><label>Línea base</label><input type="number" id="sdfBaseline" min="0" max="256" step="1" placeholder="auto"></div>
        </div>
        <div class="field-row"><label>Charset PNG</label><input type="text" id="sdfPngCharset" placeholder="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789" spellcheck="false" autocomplete="off"></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="sdfGenPng" data-focusable>Generar desde PNG</button>
        </div>
        <div class="tool-row">
          <label for="sdfScale" class="muted">Escala de muestra</label>
          <input type="range" id="sdfScale" min="10" max="72" step="1" value="16" style="flex:1">
          <span class="muted" id="sdfScaleVal">16 px</span>
        </div>
        <div class="field-row"><label>Muestra</label><input type="text" id="sdfSample" value="Void2D · texto nítido 0123456789" spellcheck="false" autocomplete="off"></div>
        <canvas id="sdfPreview" class="sdf-preview"></canvas>
        <div id="sdfFontInfo" class="log-list" style="min-height:52px"></div>
        <p class="muted" id="sdfStatus"></p>
      </div>
    `;
  }

  _bindSdfSection(renderPreview) {
    const q = (sel) => this.bodyEl?.querySelector(sel);
    const status = q('#sdfStatus');
    const info = q('#sdfFontInfo');
    const preview = q('#sdfPreview');
    const scaleInput = q('#sdfScale');
    const scaleVal = q('#sdfScaleVal');
    const sampleInput = q('#sdfSample');
    const fontSelect = q('#sdfFontSelect');
    const charsetInput = q('#sdfCharset');
    const pngName = q('#sdfPngName');
    if (charsetInput && !charsetInput.value) charsetInput.value = DEFAULT_SDF_CHARSET;
    const setStatus = (msg, isError = false) => {
      if (!status) return;
      status.textContent = String(msg || '');
      status.style.color = isError ? '#ffb0b0' : '';
    };
    const reportError = (err, hint = 'Revisa la tipografía, el charset y la rejilla del PNG en Editor → UI.') => {
      const msg = err && err.message ? err.message : String(err);
      setStatus(msg, true);
      this.onToast(`Fuente SDF: ${msg}`);
      this.diagnostics?.capture(err instanceof Error ? err : new Error(msg), { source: 'fuente sdf', hint });
      this.audio?.ui('error');
    };
    const renderSdfPreview = () => {
      if (!preview) return;
      const size = Math.max(10, Math.min(72, Number(scaleInput?.value) || 16));
      if (scaleVal) scaleVal.textContent = `${size} px`;
      const dpr = this.ui.getDpr();
      const cssW = Math.max(240, Math.round(preview.clientWidth || 320));
      const font = this.ui.getSDFFont();
      const text = sampleInput?.value || 'Void2D · texto nítido 0123456789';
      if (!font) {
        preview.width = Math.round(cssW * dpr);
        preview.height = Math.round(52 * dpr);
        preview.style.height = '52px';
        const ctx = preview.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, preview.width, preview.height);
          ctx.fillStyle = '#8fa89b';
          ctx.font = `${12 * dpr}px monospace`;
          ctx.textBaseline = 'middle';
          ctx.fillText('Sin fuente SDF: genera una o activa una.', 10 * dpr, preview.height / 2);
        }
        return;
      }
      try {
        const rendered = font.renderText(text, { size, color: '#e9f5ee', dpr, fallback: true });
        const cssH = Math.max(56, Math.ceil(rendered.cssHeight) + 20);
        preview.width = Math.round(cssW * dpr);
        preview.height = Math.round(cssH * dpr);
        preview.style.height = `${cssH}px`;
        const ctx = preview.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#071c16';
        ctx.fillRect(0, 0, preview.width, preview.height);
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        const step = Math.max(4, Math.round(8 * dpr));
        for (let y = 0; y < preview.height; y += step) ctx.fillRect(0, y, preview.width, 1);
        ctx.drawImage(rendered.canvas, 10 * dpr, 10 * dpr);
        if (rendered.missing && rendered.missing.length) {
          const list = rendered.missing.map((ch) => `"${ch}" (U+${(ch.codePointAt(0) || 0).toString(16).toUpperCase().padStart(4, '0')})`).join(', ');
          setStatus(`Glifos ausentes en "${font.id}": ${list} · agrégalos al charset y regenera la fuente.`, true);
        } else {
          setStatus(`Vista previa SDF "${font.id}" a ${size}px · borde reconstruido por distancia, sin pixelarse.`);
        }
      } catch (err) { reportError(err); }
    };
    const renderInfo = () => {
      const list = this.ui.listSDFFonts();
      if (fontSelect) {
        fontSelect.innerHTML = list.length
          ? list.map((f) => `<option value="${f.id}"${f.active ? ' selected' : ''}>${f.id} · ${f.source} · ${f.glyphs} glifos · ${f.atlasWidth}×${f.atlasHeight}${f.active ? ' · activa' : ''}</option>`).join('')
          : '<option value="">Sin fuentes SDF</option>';
      }
      if (info) {
        info.innerHTML = '';
        if (!list.length) {
          const p = document.createElement('div');
          p.className = 'muted';
          p.textContent = 'Sin fuentes SDF. Genera una desde tipografía o desde un PNG de glifos.';
          info.appendChild(p);
        } else {
          for (const f of list) {
            const d = document.createElement('div');
            d.className = f.active ? 'ok' : '';
            d.textContent = `${f.id} · ${f.source} · ${f.glyphs} glifos · base ${f.baseSize}px · atlas ${f.atlasWidth}×${f.atlasHeight}${f.active ? ' · activa' : ''}`;
            info.appendChild(d);
          }
        }
      }
      renderSdfPreview();
    };
    const refreshViews = () => {
      renderInfo();
      if (typeof renderPreview === 'function') renderPreview();
      this.applyUiHud();
    };
    q('#sdfGenType')?.addEventListener('click', () => {
      const id = q('#sdfId')?.value.trim() || 'probon';
      const family = q('#sdfFamily')?.value.trim() || DEFAULT_SDF_FAMILY;
      const baseSize = Number(q('#sdfBaseSize')?.value) || 32;
      const spread = Number(q('#sdfSpread')?.value) || 6;
      const rawCharset = q('#sdfCharset')?.value ?? '';
      const charset = rawCharset.length ? rawCharset : DEFAULT_SDF_CHARSET;
      try {
        const font = SDFFont.fromTypeface({ id, name: `${id} (tipografía)`, family, baseSize, spread, charset });
        this.ui.registerSDFFont(font.id, font, { auto: false });
        this.ui.setDefaultSDFFont(font.id);
        refreshViews();
        setStatus(`Fuente SDF "${font.id}" generada desde ${family}: ${font.glyphList.length} glifos · atlas ${font.atlasWidth}×${font.atlasHeight} · base ${font.baseSize}px.`);
        this.onToast(`Fuente SDF "${font.id}" lista (${font.glyphList.length} glifos).`);
        this.audio?.ui('click');
      } catch (err) { reportError(err); }
    });
    q('#sdfPickPng')?.addEventListener('click', () => q('#sdfPngFile')?.click());
    q('#sdfPngFile')?.addEventListener('change', () => {
      const input = q('#sdfPngFile');
      const file = input?.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          this.sdfPngImage = img;
          this.sdfPngName = file.name;
          if (pngName) pngName.textContent = `${file.name} · ${img.naturalWidth}×${img.naturalHeight}`;
          setStatus(`PNG cargado: ${file.name} (${img.naturalWidth}×${img.naturalHeight}). Ajusta columnas, filas y charset y pulsa Generar desde PNG.`);
        };
        img.onerror = () => reportError(new Error('No se pudo leer el PNG de glifos.'), 'Elige un PNG válido (RGBA o glifos claros sobre fondo oscuro).');
        img.src = String(reader.result || '');
      };
      reader.onerror = () => reportError(new Error('No se pudo abrir el archivo PNG.'));
      reader.readAsDataURL(file);
      if (input) input.value = '';
    });
    q('#sdfGenPng')?.addEventListener('click', () => {
      const img = this.sdfPngImage;
      if (!img) { setStatus('Elige primero un PNG de glifos.', true); return; }
      const id = q('#sdfId')?.value.trim() || 'probon_png';
      const columns = Number(q('#sdfCols')?.value) || 8;
      const rows = Number(q('#sdfRows')?.value) || 4;
      const charset = (q('#sdfPngCharset')?.value || '').trim();
      const advRaw = (q('#sdfAdvance')?.value || '').trim();
      const baseRaw = (q('#sdfBaseline')?.value || '').trim();
      try {
        const font = SDFFont.fromGlyphPNG(img, {
          id, name: `${id} (PNG)`, columns, rows, charset,
          advance: advRaw ? Number(advRaw) : undefined,
          baseline: baseRaw ? Number(baseRaw) : undefined,
        });
        this.ui.registerSDFFont(font.id, font, { auto: false });
        this.ui.setDefaultSDFFont(font.id);
        refreshViews();
        setStatus(`Fuente SDF "${font.id}" generada desde PNG: ${font.glyphList.length} glifos · atlas ${font.atlasWidth}×${font.atlasHeight}.`);
        this.onToast(`Fuente SDF "${font.id}" lista desde PNG.`);
        this.audio?.ui('click');
      } catch (err) { reportError(err, 'Revisa el charset, las columnas/filas y que cada celda tenga un glifo dibujado.'); }
    });
    q('#sdfUseDefault')?.addEventListener('click', () => {
      const id = fontSelect?.value || this.ui.sdfDefault;
      if (!id || !this.ui.setDefaultSDFFont(id)) { setStatus('No hay fuentes SDF para activar.', true); return; }
      refreshViews();
      setStatus(`Fuente SDF activa: "${id}". Los nodos label/button con font y el HUD la usan.`);
      this.onToast(`Fuente SDF activa: ${id}.`);
      this.audio?.ui('click');
    });
    fontSelect?.addEventListener('change', () => {
      const id = fontSelect.value;
      if (!id) return;
      if (this.ui.setDefaultSDFFont(id)) {
        refreshViews();
        setStatus(`Fuente SDF activa: "${id}".`);
      }
    });
    q('#sdfRemove')?.addEventListener('click', () => {
      const id = fontSelect?.value || this.ui.sdfDefault;
      if (!id || !this.ui.removeSDFFont(id)) { setStatus('No hay fuente SDF que quitar.', true); return; }
      refreshViews();
      setStatus(`Fuente SDF "${id}" eliminada.`);
      this.onToast(`Fuente SDF eliminada: ${id}.`);
    });
    scaleInput?.addEventListener('input', () => renderSdfPreview());
    sampleInput?.addEventListener('input', () => renderSdfPreview());
    this._renderSdfPreview = renderSdfPreview;
    renderInfo();
  }

  // ---------- Partículas ----------
  _particlePresets() {
    if (typeof this.game?.getParticlePresets === 'function') {
      const list = normalizeParticlePresets(this.game.getParticlePresets());
      if (!this.particlePresetId || !list.some((p) => p.id === this.particlePresetId)) this.particlePresetId = list[0].id;
      return list;
    }
    if (!Array.isArray(this._particlePresetsDraft) || !this._particlePresetsDraft.length) {
      this._particlePresetsDraft = [defaultParticlePreset(0)];
    }
    if (!this.particlePresetId || !this._particlePresetsDraft.some((p) => p.id === this.particlePresetId)) {
      this.particlePresetId = this._particlePresetsDraft[0].id;
    }
    return this._particlePresetsDraft;
  }

  _storeParticlePresets(list) {
    const clean = normalizeParticlePresets(list);
    this._particlePresetsDraft = clean;
    if (typeof this.game?.setParticlePresets === 'function') {
      try { this.game.setParticlePresets(clean); } catch (err) { /* preajustes locales */ }
    }
    if (this.game) this.game._hudDirty = true;
    this.onMapRulesEdit?.('Preajustes de partículas', 'particlePresets');
    return clean;
  }

  _buildParticlesTab() {
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const presets = this._particlePresets();
    const current = presets.find((p) => p.id === this.particlePresetId) || presets[0];
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Editor visual de partículas</h3>
        <div class="field-row"><label>Preajuste</label><select id="pPreset">${presets.map((p) => `<option value="${esc(p.id)}"${p.id === current.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div class="field-row"><label>Nombre</label><input type="text" id="pPresetName" maxlength="40" value="${esc(current.name)}"></div>
        <div class="editor-grid">
          <div class="field-row"><label>Cantidad</label><input type="number" id="pCount" min="1" max="240" value="${current.count}"></div>
          <div class="field-row"><label>Velocidad</label><input type="number" id="pSpeed" min="0.1" max="16" step="0.1" value="${current.speed}"></div>
          <div class="field-row"><label>Vida</label><input type="number" id="pLife" min="0.05" max="8" step="0.05" value="${current.life}"></div>
          <div class="field-row"><label>Gravedad</label><input type="number" id="pGravity" min="-12" max="16" step="0.1" value="${current.gravity}"></div>
          <div class="field-row"><label>Tamaño</label><input type="number" id="pSize" min="1" max="48" step="1" value="${current.size}"></div>
          <div class="field-row"><label>Dispersión°</label><input type="number" id="pSpread" min="0" max="360" step="5" value="${current.spread}"></div>
          <div class="field-row"><label>Frecuencia s</label><input type="number" id="pFreq" min="0.02" max="5" step="0.02" value="${current.frequency}"></div>
          <div class="field-row"><label>Brillo</label><input type="number" id="pGlow" min="0" max="4" step="0.1" value="${current.glow}"></div>
          <div class="field-row"><label>Color</label><input type="color" id="pColor" value="${esc(current.color)}"></div>
          <div class="field-row"><label>Frame</label><select id="pFrame">${PARTICLE_PRESET_FRAMES.map((f) => `<option value="${f}"${f === current.frame ? ' selected' : ''}>${f}</option>`).join('')}</select></div>
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="pLaunch" data-focusable>Lanzar estallido</button>
          <button type="button" class="btn ghost small" id="pToWorld" data-focusable>Aplicar al mundo</button>
          <button type="button" class="btn ghost small" id="pClear" data-focusable>Limpiar</button>
        </div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="pPresetNew" data-focusable>Nuevo</button>
          <button type="button" class="btn ghost small" id="pPresetDup" data-focusable>Duplicar</button>
          <button type="button" class="btn accent small" id="pPresetSave" data-focusable>Guardar en proyecto</button>
          <button type="button" class="btn ghost small" id="pPresetDel" data-focusable>Eliminar</button>
        </div>
        <p class="muted">La vista previa emite sin parar según la frecuencia. Guarda el preajuste en el proyecto para lanzarlo en el juego con <b>emitParticlePreset()</b>.</p>
      </div>
      <canvas class="particle-stage" id="particleStage" width="360" height="160"></canvas>
    `;
    const canvas = this.bodyEl.querySelector('#particleStage');
    const ctx = canvas ? canvas.getContext('2d') : null;
    const system = new ParticleSystem(0x77aa11);
    system.maxParticles = 380;
    const $ = (id) => this.bodyEl.querySelector(id);
    const params = () => {
      const p = normalizeParticlePresets([{
        id: this.particlePresetId,
        name: $('pPresetName')?.value || 'Partículas',
        count: $('pCount')?.value, speed: $('pSpeed')?.value, life: $('pLife')?.value,
        gravity: $('pGravity')?.value, size: $('pSize')?.value, spread: $('pSpread')?.value,
        frequency: $('pFreq')?.value, glow: $('pGlow')?.value,
        color: $('pColor')?.value, frame: $('pFrame')?.value,
      }])[0];
      p.rgba = parseHexColorRgba(p.color);
      return p;
    };
    this.particlePreview = { system, canvas, ctx, active: true, getParams: params, acc: 0 };
    const launch = () => {
      const p = params();
      system.clear();
      system.burst(0, 0, particlePresetBurstOptions(p));
      this.renderParticlePreview();
    };
    $('#pLaunch')?.addEventListener('click', launch);
    $('#pClear')?.addEventListener('click', () => { system.clear(); this.renderParticlePreview(); });
    $('#pToWorld')?.addEventListener('click', () => {
      const p = params();
      const cam = this.engine.camera;
      this.engine.particles.burst(cam.x, cam.y, particlePresetBurstOptions(p));
      this.onToast(`Preajuste «${p.name}» lanzado en el mundo.`);
    });
    $('#pPreset')?.addEventListener('change', (e) => {
      this.particlePresetId = e.target.value;
      this._buildParticlesTab();
    });
    $('#pPresetSave')?.addEventListener('click', () => {
      const p = params();
      const list = this._particlePresets().map((item) => (item.id === this.particlePresetId ? { ...item, ...p } : item));
      if (!list.some((item) => item.id === this.particlePresetId)) list.push(p);
      const clean = this._storeParticlePresets(list);
      const saved = clean.find((item) => item.id === p.id) || p;
      this.particlePresetId = saved.id;
      this.onToast(`Preajuste «${saved.name}» guardado en el proyecto.`);
      this._buildParticlesTab();
    });
    $('#pPresetNew')?.addEventListener('click', () => {
      const list = this._particlePresets();
      const preset = defaultParticlePreset(list.length, `particula_${Date.now().toString(36)}`);
      preset.name = `Partículas ${list.length + 1}`;
      this.particlePresetId = preset.id;
      this._storeParticlePresets([...list, preset]);
      this.onToast(`Preajuste «${preset.name}» creado.`);
      this._buildParticlesTab();
    });
    $('#pPresetDup')?.addEventListener('click', () => {
      const list = this._particlePresets();
      const src = list.find((item) => item.id === this.particlePresetId) || params();
      const copy = { ...src, id: `particula_${Date.now().toString(36)}`, name: `${src.name} copia`.slice(0, 40) };
      this.particlePresetId = copy.id;
      this._storeParticlePresets([...list, copy]);
      this.onToast(`Preajuste duplicado como «${copy.name}».`);
      this._buildParticlesTab();
    });
    $('#pPresetDel')?.addEventListener('click', () => {
      const list = this._particlePresets();
      if (list.length <= 1) { this.onToast('Debe quedar al menos un preajuste.'); return; }
      const next = list.filter((item) => item.id !== this.particlePresetId);
      this.particlePresetId = next[0].id;
      this._storeParticlePresets(next);
      this.onToast('Preajuste eliminado del proyecto.');
      this._buildParticlesTab();
    });
    launch();
  }

  // Emisión continua de la vista previa según la frecuencia del preajuste.
  _emitParticleStream(dt) {
    const pp = this.particlePreview;
    if (!pp || typeof pp.getParams !== 'function') return;
    const p = pp.getParams();
    const every = Math.max(0.02, Number(p.frequency) || 0.12);
    pp.acc = Math.max(0, (Number(pp.acc) || 0) + Math.max(0, Math.min(0.25, dt)));
    let guard = 0;
    while (pp.acc >= every && guard < 12) {
      pp.acc -= every;
      guard++;
      const spreadRad = Math.min(360, Math.max(0, p.spread)) * Math.PI / 180;
      const angle = -Math.PI / 2 + (pp.system.rng.next() - 0.5) * spreadRad;
      const speed = p.speed * (0.35 + pp.system.rng.next() * 0.65);
      pp.system.emit({
        x: (pp.system.rng.next() - 0.5) * 0.12, y: 0,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: p.life, size: p.size, gravity: p.gravity, drag: 2.4,
        color: p.rgba || parseHexColorRgba(p.color), frame: p.frame, glow: p.glow,
      });
    }
  }

  renderParticlePreview() {
    const pp = this.particlePreview;
    if (!pp || !pp.ctx || !pp.canvas) return;
    const ctx = pp.ctx, W = pp.canvas.width, H = pp.canvas.height;
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#09221c'); g.addColorStop(1, '#05120f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(153,202,177,0.1)';
    for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
    const scale = 26;
    for (let i = 0; i < pp.system.particles.length; i++) {
      const p = pp.system.particles[i];
      const x = W / 2 + p.x * scale;
      const y = H * 0.45 + p.y * scale;
      const a = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.globalAlpha = a * (p.alpha ?? 1);
      ctx.fillStyle = `rgb(${Math.round(p.color[0] * 255)},${Math.round(p.color[1] * 255)},${Math.round(p.color[2] * 255)})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, p.size * 0.42), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(233,245,238,.55)';
    ctx.font = '9px monospace';
    ctx.fillText('partículas: ' + pp.system.particles.length, 8, 14);
  }

  // ---------- Script / Mods ----------
  _buildScriptTab() {
    if (!this.mods) {
      this.bodyEl.innerHTML = `
        <div class="editor-section">
          <h3>Script / Mods</h3>
          <p class="muted">Este proyecto 2D vacío no carga mods ni el mundo de la colonia. Crea un proyecto «Colonia de ejemplo» para programar mods por capas.</p>
        </div>`;
      this._updateScriptSuggestions = () => {};
      return;
    }
    const mods = this.mods.list();
    if (!mods.some((m) => m.id === this.currentModId)) this.currentModId = mods[0]?.id || '';
    const mod = this.mods.get(this.currentModId);
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Mods por capas</h3>
        <div class="field-row"><label>Mod</label><select id="modSel">${mods.map((m) => `<option value="${m.id}"${m.id === this.currentModId ? ' selected' : ''}>${m.name} · capa ${m.layer}</option>`).join('')}</select></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="modNew" data-focusable>Nuevo mod personalizado</button>
          <span class="muted" id="modInfo">${mod ? `${mod.file} · ${mod.enabled ? 'activo' : 'inactivo'} · VoidScript` : 'Sin mods'}</span>
        </div>
      </div>
      <div class="editor-section">
        <h3>VoidScript</h3>
        <div class="code-debug-wrap">
          <div class="code-debug-gutter" id="scriptGutter" aria-label="Líneas del script: toca un número para marcar un punto de interrupción"></div>
          <textarea id="scriptCode" class="code-editor" style="min-height:230px" spellcheck="false" placeholder="// Edita el mod y aplica..."></textarea>
        </div>
        <div id="scriptSuggest" class="tool-row" style="margin-top:6px"></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="scriptApply" data-focusable>Validar y aplicar · hot reload</button>
          <button type="button" class="btn ghost small" id="scriptReset" data-focusable>Descartar cambios</button>
          <button type="button" class="btn ghost small" id="scriptSample" data-focusable>Ver ejemplo</button>
        </div>
        <p class="muted" id="scriptStatus"></p>
      </div>
      <div class="editor-section">
        <h3>Depurar paso a paso</h3>
        <div id="scriptDebugger"></div>
      </div>
    `;
    const sel = this.bodyEl.querySelector('#modSel');
    const ta = this.bodyEl.querySelector('#scriptCode');
    const status = this.bodyEl.querySelector('#scriptStatus');
    const info = this.bodyEl.querySelector('#modInfo');
    const suggestions = this.bodyEl.querySelector('#scriptSuggest');
    const setMod = (id) => {
      this.currentModId = id;
      const m = this.mods.get(id);
      this._stopScriptDebug();
      this.scriptDebugReport = null;
      if (ta) ta.value = m ? m.source : '';
      const storedErr = m && this.mods.errors && typeof this.mods.errors.get === 'function' ? this.mods.errors.get(id) : null;
      const errText = m?.error || (storedErr ? storedErr.message : '');
      if (status) status.textContent = errText ? `Error: ${errText}` : '';
      if (info) info.textContent = m ? `${m.file} · capa ${m.layer} · ${m.enabled ? 'activo' : 'inactivo'}` : 'Sin mods';
      this._updateScriptSuggestions();
      this._scriptDebugPanel?.refresh();
      this._scriptDebugPanel?.render(null);
      if (errText) {
        const line = Number(storedErr?.line) || this._scriptErrorLine(errText);
        if (line) this._scriptDebugPanel?.highlightLine(line);
      }
    };
    const insertSuggestion = (text) => {
      if (!ta) return;
      const start = ta.selectionStart || ta.value.length;
      const end = ta.selectionEnd || ta.value.length;
      ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
      const pos = start + text.length;
      ta.focus();
      ta.setSelectionRange(pos, pos);
      this._updateScriptSuggestions();
      this._scriptDebugPanel?.refreshGutter();
    };
    this._updateScriptSuggestions = () => {
      if (!suggestions || !ta) return;
      const before = ta.value.slice(0, ta.selectionStart || ta.value.length);
      const m = before.match(/[A-Za-z0-9_.]*$/);
      const prefix = m ? m[0] : '';
      const list = this.mods.getCompletions(prefix);
      suggestions.innerHTML = '';
      for (const c of list.slice(0, 10)) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn ghost small'; b.textContent = c; b.dataset.focusable = '';
        b.addEventListener('click', () => insertSuggestion(c));
        suggestions.appendChild(b);
      }
    };
    if (sel) sel.addEventListener('change', () => setMod(sel.value));
    if (ta) {
      ta.addEventListener('input', () => this._updateScriptSuggestions());
      ta.addEventListener('click', () => this._updateScriptSuggestions());
      ta.addEventListener('keyup', () => this._updateScriptSuggestions());
    }
    if (this._scriptDebugPanel) this._scriptDebugPanel.dispose();
    this._scriptDebugPanel = null;
    const debugHost = this.bodyEl.querySelector('#scriptDebugger');
    if (debugHost && ta) {
      this._scriptDebugPanel = new ScriptDebugPanel({
        container: debugHost,
        textarea: ta,
        gutter: this.bodyEl.querySelector('#scriptGutter'),
        breakpoints: this.scriptBreakpoints,
        getFile: () => this._currentScriptFile(),
        start: () => this._startScriptDebug(),
        step: () => this._stepScriptDebug(),
        continueRun: () => this._continueScriptDebug(),
        pause: () => this._pauseScriptDebug(),
        stop: () => this._stopScriptDebug(),
        onToast: (m) => this.onToast(m),
        onReport: (report) => this._recordScriptDebugReport(report),
      });
    }
    setMod(this.currentModId);
    this.bodyEl.querySelector('#scriptApply')?.addEventListener('click', () => {
      const m = this.mods.get(this.currentModId);
      if (!m || !ta) return;
      const ok = this.mods.reload(m.id, ta.value);
      const updated = this.mods.get(m.id);
      if (ok) {
        try {
          const storage = this.getStudio?.()?.library?.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
          if (m.id === 'custom' && storage) storage.setItem('probon.mod.custom', ta.value);
        } catch (err) { /* almacenamiento no disponible */ }
      }
      if (status) status.textContent = ok ? 'Aplicado en caliente. El mod está activo.' : `Error: ${updated?.error || 'no se pudo cargar'}`;
      if (ok) {
        // El script corregido queda listo para volver a depurar con los mismos puntos.
        if (this.scriptDebug) this._resetScriptDebug();
      } else {
        const err = this.mods.errors && typeof this.mods.errors.get === 'function' ? this.mods.errors.get(m.id) : null;
        const line = Number(err?.line) || this._scriptErrorLine(updated?.error);
        if (line) this._scriptDebugPanel?.highlightLine(line);
      }
      this.onToast(ok ? `Mod recargado: ${m.name}` : `Error en ${m.name}: ${updated?.error}`);
      if (ok) this.onApplied?.(`Mod recargado: ${m.name}`);
      if (info) info.textContent = `${updated.file} · capa ${updated.layer} · ${updated.enabled ? 'activo' : 'inactivo'}`;
      this.audio?.ui(ok ? 'click' : 'error');
    });
    this.bodyEl.querySelector('#scriptReset')?.addEventListener('click', () => {
      const m = this.mods.get(this.currentModId);
      if (m && ta) { ta.value = m.source; this.onToast('Cambios descartados.'); }
      this._updateScriptSuggestions();
      this._scriptDebugPanel?.refreshGutter();
    });
    this.bodyEl.querySelector('#scriptSample')?.addEventListener('click', () => {
      const m = this.mods.get(this.currentModId);
      if (m && ta) { ta.value = m.source; this.onToast('Source actual mostrado.'); }
      this._scriptDebugPanel?.refreshGutter();
    });
    this.bodyEl.querySelector('#modNew')?.addEventListener('click', () => {
      if (this.mods.get('custom')) {
        if (sel) sel.value = 'custom';
        setMod('custom');
        this.onToast('Mod personalizado seleccionado.');
        return;
      }
      const ok = this.mods.addCustom(CUSTOM_MOD_TEMPLATE, 'Mod personalizado');
      if (ok) {
        this.onToast('Mod personalizado creado en capa 1.');
        this.currentModId = 'custom';
        this.showTab('script');
      } else {
        this.onToast(`No se pudo crear el mod: ${this.mods.get('custom')?.error || 'error'}`);
      }
    });
  }

  _currentScriptFile() {
    const mod = this.mods && typeof this.mods.get === 'function' ? this.mods.get(this.currentModId) : null;
    return mod?.file || `mods/${this.currentModId || 'mod'}.pbs`;
  }

  _scriptErrorLine(text) {
    const m = String(text || '').match(/:(\d+)(?::\d+)?/);
    const n = m ? Number(m[1]) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  _startScriptDebug() {
    const mod = this.mods && typeof this.mods.get === 'function' ? this.mods.get(this.currentModId) : null;
    const ta = this.bodyEl?.querySelector('#scriptCode');
    if (!mod || !ta) {
      this.onToast('No hay mod para depurar.');
      return null;
    }
    this._stopScriptDebug();
    const runtime = typeof this.mods.createDebugRuntime === 'function'
      ? this.mods.createDebugRuntime(mod.id)
      : new ScriptRuntime({ filename: mod.file, game: this.game });
    if (!runtime) return null;
    const session = new ScriptDebugSession(runtime, {
      source: ta.value,
      file: mod.file,
      breakpoints: this.scriptBreakpoints,
    });
    this.scriptDebug = session;
    const report = session.begin({ pauseOnEntry: true });
    return this._recordScriptDebugReport(report);
  }

  _stepScriptDebug() {
    if (!this.scriptDebug) return null;
    return this._recordScriptDebugReport(this.scriptDebug.step());
  }

  _continueScriptDebug() {
    if (!this.scriptDebug) return null;
    const session = this.scriptDebug;
    const pending = session.continueAsync();
    if (pending && typeof pending.then === 'function') {
      return pending.then((report) => {
        if (this.scriptDebug !== session) return report;
        return this._recordScriptDebugReport(report);
      });
    }
    return this._recordScriptDebugReport(pending);
  }

  _pauseScriptDebug() {
    if (!this.scriptDebug) return null;
    return this._recordScriptDebugReport(this.scriptDebug.pause());
  }

  _stopScriptDebug() {
    const session = this.scriptDebug;
    this.scriptDebug = null;
    if (!session) return null;
    return session.stop();
  }

  _resetScriptDebug() {
    this._stopScriptDebug();
    this.scriptDebugReport = null;
    this._scriptDebugPanel?.reset();
  }

  _recordScriptDebugReport(report) {
    if (!report) return report;
    this.scriptDebugReport = report;
    const status = this.bodyEl?.querySelector('#scriptStatus');
    if (status) {
      if (report.state === 'error' && report.error) {
        status.textContent = `Error en ${report.error.file || this._currentScriptFile()}:${report.error.line || 0} · ${report.error.message}`;
      } else if (report.state === 'done') {
        status.textContent = 'Depuración completada sin errores.';
      }
    }
    return report;
  }

  _updateScriptSuggestions() {}

  // ---------- Importar ----------
  _rememberAtlasImport(record) {
    if (!record) return;
    const idx = this.atlasImports.findIndex((r) => r.name === record.name);
    if (idx >= 0) this.atlasImports[idx] = record;
    else this.atlasImports.push(record);
  }

  getAtlasImports() {
    try { return JSON.parse(JSON.stringify(this.atlasImports || [])); } catch (err) { return []; }
  }

  // Nombres de los frames importados que ya están en el atlas en vivo: los usa
  // la escena 2D vacía para ofrecer los sprites que se pueden colocar.
  getImportedFrameNames() {
    const names = [];
    const seen = new Set();
    const frames = this.engine?.atlas?.frames || null;
    const sheets = (this.atlasImports || []).filter((rec) => rec.kind !== 'grid' || this.readyGridSheets.has(rec));
    for (const rec of sheets) {
      for (const name of rec.frameNames || []) {
        if (seen.has(name)) continue;
        if (frames && !frames[name]) continue;
        seen.add(name);
        names.push(name);
      }
    }
    return names;
  }

  _registerAtlasRecord(record, image) {
    const res = importAtlasSheet(record.kind || 'aseprite', record.jsonText, image, this.engine, this.game);
    record.frameNames = res.names;
    if (res.meta && res.meta.animation && typeof res.meta.animation === 'object') {
      record.animation = res.meta.animation;
    }
    if (record.kind === 'grid') {
      record.grid = res.meta.grid;
      this.readyGridSheets.add(record);
    }
    this._syncSpriteAnimations();
    // Un sprite de la escena que esperaba este frame deja de mostrar el marco
    // de reserva en cuanto la hoja queda registrada.
    if (this.game && typeof this.game._syncEntities === 'function') {
      try { this.game._syncEntities(); } catch (err) { /* escena aún no lista */ }
    }
    return res;
  }

  _recordAnimation(record) {
    if (!record || typeof record !== 'object') return null;
    if (record.animation && typeof record.animation === 'object') return record.animation;
    if (typeof record.jsonText !== 'string' || !record.jsonText.trim()) return null;
    try {
      const json = JSON.parse(record.jsonText);
      const anim = json && json.meta && json.meta.animation;
      return anim && typeof anim === 'object' ? anim : null;
    } catch (err) {
      return null;
    }
  }

  getSpriteAnimations() {
    const out = [];
    const seen = new Set();
    for (const rec of this.atlasImports || []) {
      const anim = this._recordAnimation(rec);
      if (!anim) continue;
      const frames = Array.isArray(rec.frameNames) ? rec.frameNames : [];
      if (!frames.length) continue;
      const per = Math.max(1, Math.trunc(Number(anim.framesPerDirection ?? anim.columns ?? frames.length) || frames.length));
      const rows = Math.max(1, Math.trunc(Number(anim.rows ?? anim.directionCount ?? 1) || 1));
      const fps = Math.max(1, Math.min(60, Number(anim.fps) || 12));
      const dirs = Array.isArray(anim.directions) ? anim.directions.map((d) => String(d || '')) : [];
      const baseName = String(anim.name || rec.name || 'animacion');
      for (let row = 0; row < rows; row++) {
        const seq = frames.slice(row * per, row * per + per);
        if (!seq.length) continue;
        const direction = rows > 1 ? (dirs[row] || `dir_${row + 1}`) : '';
        const name = rows > 1 ? `${baseName}_${direction}` : baseName;
        const key = `${name}|${seq[0]}|${seq.length}|${fps}|${anim.loop === false ? 'once' : 'loop'}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          name,
          frames: seq.slice(),
          fps,
          loop: anim.loop !== false,
          direction,
          source: String(rec.name || ''),
        });
      }
    }
    return out;
  }

  _syncSpriteAnimations() {
    if (!this.game || typeof this.game.setSpriteAnimations !== 'function') return;
    try { this.game.setSpriteAnimations(this.getSpriteAnimations()); } catch (err) { /* animaciones opcionales */ }
  }

  _applyRigSheet(sheet) {
    if (!sheet || !sheet.canvas || !sheet.jsonText) return null;
    let grid = sheet.grid || null;
    if (!grid) {
      try { grid = JSON.parse(sheet.jsonText)?.meta?.grid || null; } catch (err) { grid = null; }
    }
    if (!grid) return null;
    const rec = {
      name: `grid:${grid.prefix}`,
      kind: 'grid',
      jsonName: `${grid.prefix}.json`,
      jsonText: sheet.jsonText,
      imageDataURL: sheet.imageDataURL || sheet.dataUrl || sheet.canvas.toDataURL('image/png'),
      frameNames: Array.isArray(sheet.frameNames) ? sheet.frameNames.slice() : [],
      animation: sheet.animation ? JSON.parse(JSON.stringify(sheet.animation)) : null,
    };
    const res = this._registerAtlasRecord(rec, sheet.canvas);
    this._rememberAtlasImport(rec);
    this._refreshImportAtlasUi();
    this.onAtlasEdit?.('Hornear rig a hoja');
    const studio = this.getStudio?.();
    if (studio?.resourceLibrary && typeof studio.resourceLibrary.upsertImageFromAtlas === 'function') {
      try {
        studio.resourceLibrary.upsertImageFromAtlas(rec);
        studio._refreshResourcesPanel?.();
      } catch (err) { /* se sincroniza al guardar */ }
    }
    this.onToast?.(`Hoja horneada e importada: ${grid.prefix} · ${res.frameCount} cuadros (${grid.columns}×${grid.rows}) a ${sheet.fps} FPS.`);
    return rec;
  }

  _atlasUsageLabel() {
    try {
      const stats = this.engine?.atlas?.stats?.();
      if (!stats) return '';
      const pages = Number(stats.occupiedPages ?? stats.pages ?? 0) || 0;
      const memoryMB = Number(stats.memoryMB ?? ((stats.memoryBytes || 0) / (1024 * 1024))) || 0;
      return `${pages} página${pages === 1 ? '' : 's'} ocupada${pages === 1 ? '' : 's'} · ${memoryMB.toFixed(1)} MB de memoria`;
    } catch (err) {
      return '';
    }
  }

  _resetExternalAtlasPages() {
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

  _refreshImportAtlasUi() {
    this._syncSpriteAnimations();
    const sheets = (this.atlasImports || []).filter((rec) => rec.kind !== 'grid' || this.readyGridSheets.has(rec));
    this.getStudio?.()?.gallery?.setGridSheets(this.engine.atlas, sheets.filter((rec) => rec.kind === 'grid'),
      (name) => this._spawnImportedSprite(name));
    this.getStudio?.()?.refreshBlankScene?.();
    const select = this.bodyEl?.querySelector('#importFrameSelect');
    const summary = this.bodyEl?.querySelector('#importAtlasSummary');
    const spawn = this.bodyEl?.querySelector('#importSpawn');
    const names = [];
    const seen = new Set();
    for (const rec of sheets) {
      for (const name of rec.frameNames || []) {
        if (seen.has(name)) continue;
        seen.add(name);
        names.push(name);
      }
    }
    if (select) {
      const prev = select.value;
      select.innerHTML = '';
      if (!names.length) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Sin frames importados';
        select.appendChild(opt);
        select.disabled = true;
      } else {
        for (const name of names) {
          const opt = document.createElement('option');
          opt.value = name;
          opt.textContent = name;
          select.appendChild(opt);
        }
        select.disabled = false;
        if (names.includes(prev)) select.value = prev;
      }
      if (spawn) spawn.disabled = !names.length;
    }
    if (summary) {
      const total = (this.atlasImports || []).length;
      const usage = this._atlasUsageLabel();
      const base = total
        ? `${total} hoja${total === 1 ? '' : 's'} · ${names.length} frame${names.length === 1 ? '' : 's'} en el proyecto`
        : 'Sin atlas externos importados';
      summary.textContent = usage ? `${base} · ${usage}.` : `${base}.`;
    }
  }

  _spawnImportedSprite(frameName) {
    if (!frameName) { this.onToast('Elige un frame importado.'); return false; }
    if (!this.engine || !this.game || !this.engine.atlas) return false;
    if (!this.engine.atlas.frames || !this.engine.atlas.frames[frameName]) {
      this.onToast(`El frame "${frameName}" aún no está en el atlas; reimporta el PNG.`);
      return false;
    }
    // En un proyecto 2D vacío el sprite se coloca en la escena editable.
    if (this.game.mode === 'blank' && typeof this.game.addSceneSprite === 'function') {
      const rec = this.game.addSceneSprite(frameName);
      if (!rec) {
        this.onToast(`No se pudo colocar "${frameName}" en la escena 2D.`);
        return false;
      }
      this.game._hudDirty = true;
      this.getStudio?.()?.refreshBlankScene?.();
      this.onToast(`Sprite "${frameName}" colocado en la escena 2D.`);
      return true;
    }
    let pt = { tx: 0, ty: 0 };
    try {
      if (this.game._entityTile && this.game.playerId !== undefined) pt = this.game._entityTile(this.game.playerId) || pt;
    } catch (err) { /* usar origen */ }
    const id = this.engine.spawnSprite({
      x: pt.tx + 1.5, y: pt.ty + 0.5, frame: frameName, layer: 1, outline: 1, shadow: 50,
    });
    if (id === undefined || id === null || id < 0) {
      this.onToast(`No se pudo crear el sprite con "${frameName}".`);
      return false;
    }
    this.game._hudDirty = true;
    this.onToast(`Sprite creado con el frame importado "${frameName}" (entidad ${id}), sin reiniciar.`);
    return true;
  }

  applyAtlasImports(records, options = {}) {
    const list = Array.isArray(records)
      ? records.filter((r) => r && typeof r === 'object' && typeof r.imageDataURL === 'string' && typeof r.jsonText === 'string')
      : [];
    this.atlasImports = list.map((r) => ({
      ...r,
      frameNames: Array.isArray(r.frameNames) ? r.frameNames.slice() : [],
    }));
    this._resetExternalAtlasPages();
    this._refreshImportAtlasUi();
    if (!this.atlasImports.length) return Promise.resolve({ ok: 0, failed: 0 });
    let ok = 0, failed = 0;
    const jobs = this.atlasImports.map((rec) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          // El proyecto o la hoja pueden haber cambiado durante la decodificación.
          if (!this.atlasImports.includes(rec)) { resolve(); return; }
          this._registerAtlasRecord(rec, img);
          ok++;
        } catch (err) {
          failed++;
          this.onToast(`Atlas externo "${rec.name || 'atlas'}": ${err.message}`);
        }
        resolve();
      };
      img.onerror = () => {
        failed++;
        this.onToast(`Atlas externo "${rec.name || 'atlas'}": no se pudo decodificar el PNG guardado.`);
        resolve();
      };
      img.src = rec.imageDataURL;
    }));
    return Promise.all(jobs).then(() => {
      this._refreshImportAtlasUi();
      if (ok) {
        this.game._hudDirty = true;
        if (this.game && typeof this.game._syncEntities === 'function') {
          try { this.game._syncEntities(); } catch (err) { /* escena aún no lista */ }
        }
        if (!options.silent) this.onToast(`Atlas externos restaurados al cargar el proyecto: ${ok} hoja${ok === 1 ? '' : 's'}.`);
      }
      return { ok, failed };
    });
  }

  _buildImportTab() {
    this.bodyEl.innerHTML = `
      <div class="editor-section sheet-import">
        <h3>Importar hoja PNG</h3>
        <div class="field-row"><label for="importAtlasKind">Formato</label><select id="importAtlasKind">
          <option value="grid">Cuadrícula</option>
          <option value="aseprite">Aseprite JSON</option>
          <option value="texturepacker">TexturePacker JSON</option>
        </select></div>
        <div class="field-row"><label for="importPng">Hoja PNG</label><input type="file" id="importPng" accept=".png,image/png"></div>
        <div id="gridOptions">
          <div class="field-row"><label for="gridPrefix">Nombre base</label><input type="text" id="gridPrefix" placeholder="Nombre de la hoja"></div>
          <div class="sheet-settings">
            <label>Columnas<input id="gridColumns" type="number" min="1" value="4" inputmode="numeric"></label>
            <label>Filas<input id="gridRows" type="number" min="1" value="4" inputmode="numeric"></label>
            <label>Margen (px)<input id="gridMargin" type="number" min="0" value="0" inputmode="numeric"></label>
            <label>Separación (px)<input id="gridSpacing" type="number" min="0" value="0" inputmode="numeric"></label>
          </div>
          <p class="muted">El margen se aplica a los cuatro bordes y la separación entre celdas. Toca un frame para elegirlo.</p>
          <p class="sheet-info" id="gridInfo"></p>
          <div class="sheet-cells" id="gridPreview" aria-label="Vista previa de los frames"></div>
        </div>
        <div class="field-row" id="atlasJsonRow" hidden><label for="importAtlasJsonFile">JSON frames</label><input type="file" id="importAtlasJsonFile" accept=".json,application/json"></div>
        <div class="sheet-settings">
          <label>Tolerancia varita<input id="wandTolerance" type="number" min="0" max="255" value="${WAND_DEFAULT_TOLERANCE}" inputmode="numeric"></label>
          <label>Modo<select id="wandMode"><option value="contiguous">Zona conectada</option><option value="global">Todo el color</option></select></label>
          <label>Zona<select id="wandScope"><option value="sheet">Toda la hoja</option><option value="frame">Frame elegido</option></select></label>
        </div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="wandApply" data-focusable>Varita: quitar fondo</button>
          <span class="muted" id="wandInfo">Toma el color de la esquina del área y borra lo parecido.</span>
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="importAtlasApply" data-focusable disabled>Importar cuadrícula</button>
          <span class="muted" role="status" id="importAtlasMsg">Sin PNG seleccionado.</span>
        </div>
      </div>
      <div class="editor-section">
        <h3>Frames importados en el proyecto</h3>
        <div class="field-row"><label>Frame</label><select id="importFrameSelect"></select></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="importSpawn" data-focusable>Crear sprite en el juego</button>
          <span class="muted" id="importAtlasSummary">Sin atlas externos importados.</span>
        </div>
        <p class="muted">El sprite se crea junto al jugador con el frame elegido; el render lo muestra al instante, sin reiniciar.</p>
      </div>
      <div class="editor-section">
        <h3>Importar contenido</h3>
        <div class="field-row"><label>Formato</label><select id="importKind">
          <option value="tiled">Tiled JSON (mapa)</option>
          <option value="ldtk">LDtk JSON (mapa)</option>
          <option value="aseprite">Aseprite JSON (frames)</option>
          <option value="texturepacker">TexturePacker JSON (atlas)</option>
          <option value="spine">Spine JSON (esqueleto)</option>
          <option value="dragonbones">DragonBones JSON (esqueleto)</option>
        </select></div>
        <div class="field-row"><label>Archivo</label><input type="file" id="importFile" accept=".json,application/json"></div>
        <textarea id="importJson" class="json-editor" style="min-height:140px" spellcheck="false" placeholder="Pega aquí el JSON..."></textarea>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="importApply" data-focusable>Importar</button>
          <span class="muted" id="importStatus"></span>
        </div>
        <p class="muted">Tiled/LDtk aplican la rejilla alrededor del jugador. Aseprite/TexturePacker sin PNG leen solo metadatos; para reimportarlos de verdad usa la sección PNG + atlas de arriba. Spine/DragonBones cargan un esqueleto en RigLab.</p>
      </div>
    `;
    const kind = this.bodyEl.querySelector('#importKind');
    const ta = this.bodyEl.querySelector('#importJson');
    const status = this.bodyEl.querySelector('#importStatus');
    const file = this.bodyEl.querySelector('#importFile');
    if (file && ta) file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { ta.value = String(reader.result || ''); if (status) status.textContent = `Archivo cargado: ${f.name}`; };
      reader.readAsText(f);
    });
    this.bodyEl.querySelector('#importApply')?.addEventListener('click', () => {
      const k = kind?.value || 'tiled';
      const text = ta?.value || '';
      try {
        let msg;
        if (k === 'spine') { this.rigLab.importSpine(text); msg = 'Spine importado en RigLab.'; }
        else if (k === 'dragonbones') { this.rigLab.importDragonBones(text); msg = 'DragonBones importado en RigLab.'; }
        else msg = importJsonByKind(k, text, this.game);
        if (status) status.textContent = msg;
        this.onToast(msg);
        this.audio?.ui('click');
      } catch (err) {
        if (status) status.textContent = `Error: ${err.message}`;
        this.onToast(`Importación fallida: ${err.message}`);
        this.audio?.ui('error');
      }
    });

    const q = (selector) => this.bodyEl.querySelector(selector);
    const atlasMsg = q('#importAtlasMsg');
    const wandInfo = q('#wandInfo');
    const format = q('#importAtlasKind');
    const apply = q('#importAtlasApply');
    const prefix = q('#gridPrefix');
    const options = q('#gridOptions');
    const preview = q('#gridPreview');
    const info = q('#gridInfo');
    const frameSelect = q('#importFrameSelect');
    let pngPending = null;
    let atlasJson = { text: '', name: '' };
    let grid = null, selected = '', imported = null;
    const refreshPreview = () => {
      const isGrid = format.value === 'grid';
      options.hidden = !isGrid;
      q('#atlasJsonRow').hidden = isGrid;
      const scopeSel = q('#wandScope');
      if (scopeSel) { scopeSel.disabled = !isGrid; if (!isGrid) scopeSel.value = 'sheet'; }
      apply.textContent = isGrid ? 'Importar cuadrícula' : 'Reimportar en el atlas';
      apply.disabled = isGrid;
      grid = imported = null;
      preview.replaceChildren();
      info.textContent = '';
      atlasMsg.classList.remove('invalid');
      atlasMsg.textContent = pngPending ? `PNG: ${pngPending.name}` : 'Sin PNG seleccionado.';
      if (!isGrid || !pngPending) return;
      try {
        const { image } = pngPending;
        grid = gridAtlas(image, {
          prefix: prefix.value, columns: q('#gridColumns').valueAsNumber, rows: q('#gridRows').valueAsNumber,
          margin: q('#gridMargin').valueAsNumber, spacing: q('#gridSpacing').valueAsNumber,
        });
        const { frames, width, height } = validateExternalAtlas('grid', grid, image);
        const { w, h } = frames[0];
        info.textContent = `${width}×${height} px · ${frames.length} frames de ${w}×${h} px`;
        renderSpriteCells(preview, image, frames, grid.meta.grid.columns, (name) => {
          selected = name;
          if (imported && this.atlasImports.includes(imported)) frameSelect.value = name;
        });
        apply.textContent = `Importar ${frames.length} ${frames.length === 1 ? 'frame' : 'frames'}`;
        apply.disabled = false;
      } catch (err) {
        grid = null;
        atlasMsg.classList.add('invalid');
        atlasMsg.textContent = err.message;
      }
    };
    q('#wandApply')?.addEventListener('click', async () => {
      const pending = pngPending;
      if (!pending || !pending.image || !pending.dataURL) {
        if (atlasMsg) atlasMsg.textContent = 'Error: carga primero un PNG válido.';
        this.onToast('Carga un PNG para usar la varita.');
        return;
      }
      const tolerance = Math.max(0, Math.min(255, Number(q('#wandTolerance').value) || 0));
      const contiguous = q('#wandMode').value !== 'global';
      const wantFrame = format.value === 'grid' && q('#wandScope').value === 'frame';
      let rect = null;
      if (wantFrame) {
        if (!grid) { if (wandInfo) wandInfo.textContent = 'Ajusta la cuadrícula antes de usar la varita.'; return; }
        let frames = [];
        try { frames = validateExternalAtlas('grid', grid, pending.image).frames; } catch (err) { frames = []; }
        const frame = frames.find((f) => f.name === selected) || null;
        if (!frame) { if (wandInfo) wandInfo.textContent = 'Toca un frame de la vista previa para elegirlo.'; return; }
        rect = { x: frame.x, y: frame.y, w: frame.w, h: frame.h };
      }
      const button = q('#wandApply');
      if (button) button.disabled = true;
      if (wandInfo) wandInfo.textContent = 'Quitando el fondo…';
      try {
        const res = await wandDataURL(pending.dataURL, { tolerance, contiguous, rect });
        if (pngPending !== pending) return;
        if (!res.removed) {
          if (wandInfo) wandInfo.textContent = 'No hay píxeles de ese color dentro de la tolerancia.';
          return;
        }
        const img = new Image();
        img.onload = () => {
          if (pngPending !== pending) return;
          pngPending = { ...pending, dataURL: res.dataURL, image: img };
          refreshPreview();
          if (wandInfo) wandInfo.textContent = `Quitados ${res.removed} píxeles de fondo (tolerancia ${tolerance}).`;
          this.onToast(`Varita: ${res.removed} píxeles de fondo quitados.`);
        };
        img.onerror = () => { if (wandInfo) wandInfo.textContent = 'No se pudo decodificar el PNG procesado.'; };
        img.src = res.dataURL;
      } catch (err) {
        if (wandInfo) wandInfo.textContent = `Error de la varita: ${err.message}`;
        this.onToast(`Varita: ${err.message}`);
      } finally {
        const btn = q('#wandApply');
        if (btn) btn.disabled = false;
      }
    });
    format.addEventListener('change', refreshPreview);
    options.addEventListener('input', refreshPreview);
    q('#importPng').addEventListener('change', (event) => {
      const input = event.target;
      const f = input.files?.[0];
      pngPending = null;
      refreshPreview();
      if (!f) {
        if (atlasMsg) atlasMsg.textContent = 'Sin PNG seleccionado.';
        return;
      }
      if (!/^image\/png$/i.test(f.type || '') && !/\.png$/i.test(f.name || '')) {
        if (atlasMsg) atlasMsg.textContent = `Error: "${f.name}" no es un PNG.`;
        this.onToast('Selecciona un archivo PNG (.png).');
        if (input) input.value = '';
        return;
      }
      if (atlasMsg) atlasMsg.textContent = `Leyendo ${f.name}…`;
      const reader = new FileReader();
      reader.onload = () => {
        if (input.files?.[0] !== f) return;
        const dataURL = String(reader.result || '');
        if (!dataURL.includes(';base64,iVBORw0KGgo')) {
          atlasMsg.textContent = `El archivo ${f.name} no contiene una imagen PNG válida.`;
          atlasMsg.classList.add('invalid');
          return;
        }
        const img = new Image();
        img.onload = () => {
          if (input.files?.[0] !== f || q('#importPng') !== input) return;
          pngPending = { name: f.name, dataURL, image: img };
          prefix.value = f.name.replace(/\.png$/i, '').trim() || 'sprite';
          refreshPreview();
        };
        img.onerror = () => {
          if (input.files?.[0] !== f) return;
          pngPending = null;
          if (atlasMsg) atlasMsg.textContent = `Error: no se pudo decodificar el PNG ${f.name}.`;
          this.onToast(`PNG inválido: ${f.name}`);
        };
        img.src = dataURL;
      };
      reader.onerror = () => {
        pngPending = null;
        if (atlasMsg) atlasMsg.textContent = `Error al leer el PNG ${f.name}.`;
      };
      reader.readAsDataURL(f);
    });
    this.bodyEl.querySelector('#importAtlasJsonFile')?.addEventListener('change', () => {
      const input = this.bodyEl.querySelector('#importAtlasJsonFile');
      const f = input?.files && input.files[0];
      if (!f) { atlasJson = { text: '', name: '' }; return; }
      const reader = new FileReader();
      reader.onload = () => {
        atlasJson = { text: String(reader.result || ''), name: f.name };
        if (atlasMsg) atlasMsg.textContent = `JSON cargado: ${f.name}.`;
      };
      reader.onerror = () => { if (atlasMsg) atlasMsg.textContent = `Error al leer el JSON ${f.name}.`; };
      reader.readAsText(f);
    });
    this.bodyEl.querySelector('#importAtlasApply')?.addEventListener('click', () => {
      if (!pngPending || !pngPending.image) {
        if (atlasMsg) atlasMsg.textContent = 'Error: carga primero un PNG válido.';
        this.onToast('Carga un PNG para reimportar el atlas.');
        return;
      }
      const atlasKind = format.value;
      const isGrid = atlasKind === 'grid';
      if (isGrid && !grid) return;
      if (!isGrid && !atlasJson.text) {
        atlasMsg.textContent = 'Error: carga el JSON de frames (Aseprite o TexturePacker).';
        this.onToast('Carga el JSON de frames.');
        return;
      }
      try {
        const rec = {
          name: isGrid ? `grid:${grid.meta.grid.prefix}` : pngPending.name || 'atlas.png',
          kind: atlasKind,
          jsonName: isGrid ? '' : atlasJson.name || 'frames.json',
          jsonText: isGrid ? JSON.stringify(grid) : atlasJson.text,
          imageDataURL: pngPending.dataURL,
        };
        const res = this._registerAtlasRecord(rec, pngPending.image);
        this._rememberAtlasImport(rec);
        this._refreshImportAtlasUi();
        if (isGrid) {
          imported = rec;
          frameSelect.value = selected;
        }
        const message = isGrid ? `${res.frameCount} frames en el atlas y la galería pixel.` : res.message;
        atlasMsg.textContent = message;
        this.onToast(message);
        this.onAtlasEdit?.('Importar hoja');
        this.audio?.ui('click');
      } catch (err) {
        if (atlasMsg) atlasMsg.textContent = `Error: ${err.message}`;
        this.onToast(`Atlas externo: ${err.message}`);
        this.audio?.ui('error');
      }
    });
    this.bodyEl.querySelector('#importSpawn')?.addEventListener('click', () => {
      const sel = this.bodyEl.querySelector('#importFrameSelect');
      this._spawnImportedSprite(sel?.value || '');
      this.audio?.ui('click');
    });
    this._refreshImportAtlasUi();
  }

  // ---------- Consola ----------
  _consoleStorage() {
    try {
      const shared = this.getStudio?.()?.library?.storage;
      if (shared) return shared;
      return getAppStorage();
    } catch (err) { /* sin almacenamiento */ }
    return null;
  }

  _buildConsoleTab() {
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Consola en runtime</h3>
        <div class="log-list" id="consoleLog" role="log" aria-live="polite"></div>
        <div class="tool-row" style="margin-top:7px">
          <input type="text" id="consoleInput" list="consoleSuggest" placeholder="help · map tile 4 6 agua · ent spawn colono · project list" autocomplete="off" spellcheck="false" style="flex:1">
          <button type="button" class="btn accent small" id="consoleRun" data-focusable>Ejecutar</button>
          <datalist id="consoleSuggest"></datalist>
        </div>
        <p class="muted">Ayuda con <b>help [búsqueda]</b>, autocompletado con <b>Tab</b> e historial con <b>↑</b>/<b>↓</b> (se guarda en este dispositivo). REPL: escribe <b>=</b> o usa <b>eval</b>; el punto y coma final es opcional (<b>= 2 + 3 * 4</b> da 14). Ejemplos: <b>project list</b>, <b>ent spawn limo 3 4</b>, <b>map tile 4 6 agua</b>, <b>player exp 50</b>, <b>volume musica 0.5</b>.</p>
      </div>
    `;
    this.consoleIndex = null;
    this._renderConsoleLog();
    const input = this.bodyEl.querySelector('#consoleInput');
    const run = () => {
      if (!input) return;
      const line = input.value.trim();
      if (!line) return;
      input.value = '';
      pushConsoleHistory(this.consoleHistory, line);
      this.consoleIndex = null;
      saveConsoleHistory(this._consoleStorage(), this.consoleHistory);
      this.executeCommand(line);
      this._updateConsoleSuggest();
      input.focus();
    };
    this.bodyEl.querySelector('#consoleRun')?.addEventListener('click', run);
    input?.addEventListener('input', () => this._updateConsoleSuggest());
    input?.addEventListener('focus', () => this._updateConsoleSuggest());
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); run(); return; }
      if (e.key === 'Tab') {
        e.preventDefault();
        this.completeConsole();
        return;
      }
      if (e.key === 'ArrowUp') {
        if (!this.consoleHistory.length) return;
        e.preventDefault();
        if (this.consoleIndex === null || this.consoleIndex === undefined) this.consoleIndex = this.consoleHistory.length;
        this.consoleIndex = Math.max(0, this.consoleIndex - 1);
        input.value = this.consoleHistory[this.consoleIndex] || '';
        this._updateConsoleSuggest();
        return;
      }
      if (e.key === 'ArrowDown') {
        if (!this.consoleHistory.length || this.consoleIndex === null || this.consoleIndex === undefined) return;
        e.preventDefault();
        this.consoleIndex++;
        if (this.consoleIndex >= this.consoleHistory.length) {
          this.consoleIndex = null;
          input.value = '';
        } else {
          input.value = this.consoleHistory[this.consoleIndex] || '';
        }
        this._updateConsoleSuggest();
      }
    });
    this._updateConsoleSuggest();
  }

  // Datos para el autocompletado: ítems, salas, jugadores, sensores, pruebas,
  // proyectos guardados y entidades vivas.
  _consoleContext() {
    const net = this.getNet ? this.getNet() : null;
    let projects = [];
    try {
      const library = this.getLibrary ? this.getLibrary() : null;
      if (library && typeof library.list === 'function') projects = library.list().map((p) => p.name);
    } catch (err) { projects = []; }
    const entities = [];
    const ecs = this.game && this.game.ecs;
    if (ecs && ecs.alive) {
      for (let id = 1; id <= (ecs.maxEntities || 0) && entities.length < 40; id++) if (ecs.alive[id]) entities.push(String(id));
    }
    return {
      items: Object.keys(this.game?.data?.items || {}),
      rooms: (net?.rooms || []).map((r) => String(r.id)),
      players: (net?.roster?.players || []).map((p) => p.name),
      blocked: (net?.roster?.blocked || []).map((b) => (typeof b === 'string' ? b : b?.name || '')).filter(Boolean),
      sensors: ((this.mapPhysics?.colliders) || []).filter((c) => c.use === 'sensor').map((c) => c.event),
      tests: [],
      projects,
      entities,
    };
  }

  _updateConsoleSuggest() {
    const list = this.bodyEl?.querySelector('#consoleSuggest');
    const input = this.bodyEl?.querySelector('#consoleInput');
    if (!list || !input) return;
    list.innerHTML = '';
    for (const s of consoleSuggestions(input.value, this._consoleContext())) {
      const opt = document.createElement('option');
      opt.value = s;
      list.appendChild(opt);
    }
  }

  completeConsole() {
    const input = this.bodyEl?.querySelector('#consoleInput');
    if (!input) return '';
    const next = completeConsoleInput(input.value, this._consoleContext());
    if (next !== input.value) input.value = next;
    this._updateConsoleSuggest();
    return input.value;
  }

  _log(text, type = '') {
    const time = new Date().toLocaleTimeString('es-ES', { hour12: false });
    const line = String(text);
    this.consoleLog.push({ text: line, type, time });
    if (this.consoleLog.length > 240) this.consoleLog.shift();
    // Los resultados (ok y err) salen también en el panel Multijugador.
    if (this.onConsoleResult && (type === 'ok' || type === 'err')) {
      try { this.onConsoleResult(line, type); } catch (err) { /* un panel roto no rompe la consola */ }
    }
    this._renderConsoleLog();
  }

  _renderConsoleLog() {
    const el = this.bodyEl?.querySelector('#consoleLog');
    if (!el) return;
    el.innerHTML = '';
    for (const line of this.consoleLog) {
      const d = document.createElement('div');
      d.className = line.type;
      d.textContent = `[${line.time}] ${line.text}`;
      el.appendChild(d);
    }
    el.scrollTop = el.scrollHeight;
  }

  // Resultado de red u orden al panel Multijugador (estado y último aviso).
  _notifyNet(text, kind = 'ok') {
    const net = this.getNet ? this.getNet() : null;
    if (net && typeof net.onStatus === 'function') {
      try { net.onStatus(String(text), kind); } catch (err) { /* ignorar */ }
    }
  }

  // Medición de FPS: muestrea los FPS del motor durante unos segundos y al
  // terminar muestra medio, mínimo, máximo y frame p95 en la consola.
  _startFpsMeasure(seconds) {
    if (this.fpsMeasure?.timer) clearInterval(this.fpsMeasure.timer);
    const samples = [];
    const end = Date.now() + seconds * 1000;
    const push = () => {
      const fps = Number(this.engine?.fps);
      if (Number.isFinite(fps) && fps > 0) samples.push(fps);
    };
    push();
    const timer = setInterval(() => {
      push();
      if (Date.now() < end) return;
      this._finishFpsMeasure(samples);
    }, 200);
    this.fpsMeasure = { end, samples, timer };
    return true;
  }

  _finishFpsMeasure(samples = null) {
    const m = this.fpsMeasure;
    this.fpsMeasure = null;
    if (m && m.timer) clearInterval(m.timer);
    const list = Array.isArray(samples) ? samples : ((m && m.samples) || []);
    const fpsList = list.filter((v) => Number.isFinite(v) && v > 0);
    if (!fpsList.length) {
      const cur = Number(this.engine?.fps) || 0;
      this._log(`FPS: sin muestras; FPS actuales ${cur.toFixed(1)}.`, 'ok');
      return null;
    }
    const avg = fpsList.reduce((a, b) => a + b, 0) / fpsList.length;
    const min = Math.min(...fpsList);
    const max = Math.max(...fpsList);
    const p = this.engine?.profiler?.report
      ? this.engine.profiler.report({ fps: avg, drawCalls: this.engine.renderer?.drawCalls || 0 })
      : null;
    const frame = p ? ` · frame p95 ${Number(p.frameP95).toFixed(2)} ms` : '';
    const dc = p ? ` · drawCalls ${p.drawCalls || 0}` : '';
    this._log(`FPS medidos (${fpsList.length} muestras): medio ${avg.toFixed(1)} · mínimo ${min.toFixed(1)} · máximo ${max.toFixed(1)}${frame}${dc}.`, 'ok');
    return { avg, min, max, samples: fpsList.length };
  }

  // Comandos de sala, expulsión y bloqueo: hablan con el cliente multijugador
  // y muestran el resultado en la consola y en el panel Multijugador.
  _consoleRoom(words, ok, err) {
    const net = this.getNet ? this.getNet() : null;
    if (!net) { err('No hay cliente multijugador: abre Amigos (panel Multijugador) e inténtalo de nuevo.'); return; }
    const sub = String(words[1] || '').toLowerCase();
    if (!sub || sub === 'list') {
      if (!net.connected) { err('Conéctate primero: connect [url] [nombre].'); return; }
      net.requestRooms();
      const rooms = Array.isArray(net.rooms) ? net.rooms : [];
      const text = rooms.length
        ? `Salas (${rooms.length}): ${rooms.map((r) => `${r.id} ${r.name} ${r.players}/${r.maxPlayers}${r.locked ? ' con contraseña' : ''}`).join(' · ')}`
        : 'Lista de salas pedida al servidor.';
      ok(text);
      this._notifyNet(text, 'ok');
      return;
    }
    if (sub === 'create') {
      const roomName = String(words[2] || '').trim().slice(0, 24);
      if (!roomName) { err('Uso: room create <nombre> [máx] [contraseña]'); return; }
      if (!net.connected) { err('Conéctate primero: connect [url] [nombre].'); return; }
      const maxPlayers = words[3] !== undefined ? words[3] : '';
      const password = words.slice(4).join(' ') || '';
      if (typeof net.createRoom !== 'function' || !net.createRoom({ roomName, maxPlayers, password })) {
        err('No se pudo crear la sala.');
        this._notifyNet('No se pudo crear la sala.', 'err');
        return;
      }
      const text = `Sala «${roomName}» creada; esperando la bienvenida…`;
      ok(text);
      this._notifyNet(text, 'ok');
      return;
    }
    if (sub === 'join') {
      const id = parseInt(String(words[2] || ''), 10);
      if (!Number.isFinite(id) || id <= 0) { err('Uso: room join <id> [contraseña]'); return; }
      if (!net.connected) { err('Conéctate primero: connect [url] [nombre].'); return; }
      const password = words.slice(3).join(' ') || '';
      if (typeof net.joinRoom !== 'function' || !net.joinRoom(id, password)) {
        err('No se pudo entrar en la sala.');
        this._notifyNet('No se pudo entrar en la sala.', 'err');
        return;
      }
      const text = `Entrando en la sala ${id}…`;
      ok(text);
      this._notifyNet(text, 'ok');
      return;
    }
    if (sub === 'leave') {
      if (!net.room) { err('No estás en una sala.'); return; }
      if (typeof net.leaveRoom !== 'function' || !net.leaveRoom()) { err('No se pudo salir de la sala.'); return; }
      ok('Has salido de la sala.');
      this._notifyNet('Has salido de la sala.', 'warn');
      return;
    }
    if (sub === 'unblock') {
      const name = words.slice(2).join(' ').trim();
      if (!name) { err('Uso: room unblock <nombre>'); return; }
      if (!net.connected || !net.room) { err('Conéctate y entra en una sala para desbloquear.'); return; }
      if (typeof net.isRoomOwner === 'function' && !net.isRoomOwner()) {
        const text = 'Solo el creador de la sala puede desbloquear.';
        err(text);
        this._notifyNet(text, 'err');
        return;
      }
      if (typeof net.unblockPlayer !== 'function' || !net.unblockPlayer(name)) {
        const text = `No se pudo desbloquear a ${name}: no está en la lista de bloqueados.`;
        err(text);
        this._notifyNet(text, 'err');
        return;
      }
      const text = `Desbloqueando a ${name}…`;
      ok(text);
      this._notifyNet(text, 'ok');
      return;
    }
    err(`Uso: ${commandUsage('room')}`);
  }

  _consoleKickBan(cmd, words, ok, err) {
    const usage = commandUsage(cmd);
    const net = this.getNet ? this.getNet() : null;
    if (!net) { err('No hay cliente multijugador: abre Amigos (panel Multijugador).'); return; }
    if (!net.connected || !net.room) {
      err(`Entra en una sala para ${cmd === 'kick' ? 'expulsar' : 'bloquear'}. Uso: ${usage}`);
      return;
    }
    const targetArg = String(words[1] || '').trim();
    if (!targetArg) { err(`Falta el jugador. Uso: ${usage}`); return; }
    const players = net.roster && Array.isArray(net.roster.players) ? net.roster.players : [];
    if (!players.length) { err('La lista de jugadores aún no ha llegado; espera un momento o abre Amigos.'); return; }
    const key = targetArg.replace(/^@/, '').toLowerCase();
    const target = players.find((p) => String(p.id) === key)
      || players.find((p) => String(p.name || '').toLowerCase() === key);
    if (!target) { err(`Jugador no encontrado: ${targetArg}. En la sala: ${players.map((p) => `${p.id} ${p.name}`).join(', ')}.`); return; }
    if (target.id === net.id) { err(`No puedes ${cmd === 'kick' ? 'expulsarte' : 'bloquearte'} a ti mismo.`); return; }
    const sent = cmd === 'kick' ? net.kickPlayer(target.id) : net.banPlayer(target.id);
    if (!sent) {
      const text = 'Solo el creador de la sala puede expulsar o bloquear.';
      err(text);
      this._notifyNet(text, 'err');
      return;
    }
    const text = `${cmd === 'kick' ? 'Expulsando' : 'Bloqueando'} a ${target.name} (${target.id})…`;
    ok(text);
    this._notifyNet(text, 'ok');
  }

  _consoleSensor(arg, ok, err) {
    const mp = this.mapPhysics;
    if (!mp || !Array.isArray(mp.colliders)) { err('El editor Mapa no está listo para sensores.'); return; }
    const sensors = mp.colliders.filter((c) => c.use === 'sensor');
    const sub = arg(1).toLowerCase();
    if (!sub || sub === 'list') {
      if (!sensors.length) ok('No hay sensores en el mapa: crea un collider con uso sensor en Mapa.');
      else for (const c of sensors) ok(`${c.id} · «${c.event}» · ${c.enabled === false ? 'desactivado' : 'activado'} · ${c.name} (${c.target?.tx ?? 0},${c.target?.ty ?? 0})`);
      return;
    }
    if (sub !== 'on' && sub !== 'off') { err(`Uso: ${commandUsage('sensor')}`); return; }
    const want = sub === 'on';
    const target = arg(2).toLowerCase();
    if (!target) { err(`Falta el sensor. Uso: sensor ${sub} <id|evento|all>`); return; }
    const chosen = target === 'all' || target === 'todos'
      ? sensors
      : sensors.filter((c) => String(c.id).toLowerCase() === target || String(c.event || '').toLowerCase() === target);
    if (!chosen.length) { err(`No hay sensores con «${arg(2)}». Usa: sensor list`); return; }
    let changed = 0;
    for (const col of chosen) {
      if ((col.enabled !== false) === want) continue;
      if (typeof mp.applyProp === 'function') {
        const prev = mp.selected;
        mp.selected = { kind: 'collider', id: col.id };
        if (mp.applyProp('enabled', want)) changed++;
        mp.selected = prev;
      } else {
        col.enabled = want;
        changed++;
      }
    }
    this._refreshMapPhysicsUi?.();
    const names = chosen.map((c) => `«${c.event}»`).join(', ');
    ok(changed ? `Sensores ${want ? 'activados' : 'desactivados'}: ${names}.` : `Los sensores ya estaban ${want ? 'activados' : 'desactivados'}: ${names}.`);
  }

  _consolePhysics(arg, ok, err) {
    const mp = this.mapPhysics;
    if (!mp) { err('El editor Mapa no está listo para probar física.'); return; }
    const sub = arg(1).toLowerCase() || 'status';
    const colliders = Array.isArray(mp.colliders) ? mp.colliders : [];
    const joints = Array.isArray(mp.joints) ? mp.joints : [];
    if (sub === 'status') {
      const sensors = colliders.filter((c) => c.use === 'sensor').length;
      const zones = colliders.filter((c) => c.use === 'zone').length;
      ok(`Física del mapa: ${colliders.length} colliders y ${joints.length} joints · ${sensors} sensores · ${zones} zonas · prueba ${mp.testing ? 'en marcha' : 'detenida'}.`);
      return;
    }
    if (sub === 'stop') {
      if (!mp.testing) { ok('La prueba de física ya estaba detenida.'); return; }
      if (typeof mp.toggleTest === 'function') mp.toggleTest();
      else if (typeof mp._stopTest === 'function') mp._stopTest();
      this._refreshMapPhysicsUi?.();
      ok('Prueba de física detenida.');
      return;
    }
    if (sub !== 'test') { err(`Uso: ${commandUsage('physics')}`); return; }
    const raw = arg(2);
    const secs = raw === '' ? 1 : Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(secs) || secs <= 0 || secs > 10) { err('Uso: physics test [segundos 0.1..10]'); return; }
    const started = mp.testing || (typeof mp.startTest === 'function' && mp.startTest());
    if (!started) { err('No hay joints, sensores ni zonas activos que probar: dibuja uno en el mapa.'); return; }
    const steps = Math.max(1, Math.round(secs * 60));
    for (let i = 0; i < steps; i++) {
      if (typeof mp.frame === 'function') mp.frame(1 / 60, true);
    }
    const nj = Array.isArray(mp.testJoints) ? mp.testJoints.length : 0;
    const np = Array.isArray(mp.testProbes) ? mp.testProbes.length : 0;
    const evs = Array.isArray(mp.testEvents) ? mp.testEvents : [];
    const lastEv = evs.length ? evs[evs.length - 1] : null;
    const last = lastEv ? ` · último: ${String(lastEv.text || lastEv.name || 'evento')}` : ' · sin eventos';
    ok(`Física probada ${secs} s: ${nj} joint${nj === 1 ? '' : 's'} y ${np} sonda${np === 1 ? '' : 's'} · ${evs.length} evento${evs.length === 1 ? '' : 's'}${last}.`);
    this._refreshMapPhysicsUi?.();
  }

  executeCommand(line) {
    this._log(`> ${line}`, '');
    const trimmed = String(line || '').trim();
    if (!trimmed) return null;
    const result = { ok: true, command: '', line: trimmed, message: '', data: null, changed: null, ts: Date.now() };
    const finish = () => {
      this.lastConsoleResult = result;
      if (!Array.isArray(this.consoleResults)) this.consoleResults = [];
      this.consoleResults.push(result);
      if (this.consoleResults.length > 80) this.consoleResults.shift();
      result.ts = Date.now();
      return result;
    };
    // La confirmación de borrado (project delete) solo vale para la misma línea.
    if (this.consoleConfirm && this.consoleConfirm.line !== trimmed) this.consoleConfirm = null;
    if (trimmed.startsWith('=')) {
      result.command = 'eval';
      if (!this.mods || typeof this.mods.runREPL !== 'function') {
        result.ok = false;
        result.message = 'El REPL no está disponible en este proyecto 2D vacío.';
        this._log(result.message, 'err');
        return finish();
      }
      try {
        const v = this.mods.runREPL(trimmed.slice(1));
        result.message = `= ${fmt(v)}`;
        result.data = { value: v };
        this._log(result.message, 'ok');
      } catch (err) {
        result.ok = false;
        result.message = err.message;
        this._log(err.message, 'err');
      }
      return finish();
    }
    const parts = trimmed.split(/\s+/);
    const words = splitConsoleArgs(trimmed);
    const cmd = (parts[0] || '').toLowerCase();
    result.command = cmd;
    const arg = (i, def = '') => parts[i] ?? def;
    const rest = (start) => parts.slice(start).join(' ');
    const player = () => this.game._entityTile(this.game.playerId);
    const setResult = (type, t, data) => {
      const text = String(t ?? '');
      result.message = text;
      if (type === 'ok') {
        result.ok = true;
        if (data && typeof data === 'object') {
          result.data = data;
          if (data.changed !== undefined) result.changed = data.changed;
        }
      } else {
        result.ok = false;
        if (data && typeof data === 'object') result.data = data;
      }
    };
    const ok = (t, data) => { setResult('ok', t, data); this._log(t, 'ok'); };
    const err = (t, data) => { setResult('err', t, data); this._log(t, 'err'); };
    const usage = (name) => commandUsage(name) || `Uso de ${name}`;
    const actionCtx = {
      editor: this, game: this.game, engine: this.engine, ui: this.ui, mods: this.mods,
      get studio() { return typeof this.editor.getStudio === 'function' ? this.editor.getStudio() : null; },
      get library() { return typeof this.editor.getLibrary === 'function' ? this.editor.getLibrary() : null; },
      words, line: trimmed, cmd, ok, err, usage,
      parts, rawRest: (start) => parts.slice(start).join(' '),
    };
    try {
      switch (cmd) {
      case 'help': {
        const q = rest(1).trim();
        for (const l of helpLines(q)) ok(l);
        break;
      }
      case 'history': {
        const sub = arg(1).toLowerCase();
        if (sub === 'clear') {
          this.consoleHistory = [];
          this.consoleIndex = null;
          saveConsoleHistory(this._consoleStorage(), this.consoleHistory);
          ok('Historial de la consola borrado.');
          break;
        }
        const n = Math.max(1, Math.min(30, parseInt(arg(1, '10'), 10) || 10));
        const list = this.consoleHistory.slice(-n);
        if (!list.length) ok('Historial vacío.');
        else for (const l of list) ok(`  ${l}`);
        break;
      }
      case 'give': {
        const id = arg(1);
        if (!id) { err(`Falta el ítem. Uso: ${usage('give')}`); break; }
        if (!this.game?.data?.items || !this.game.data.items[id]) { err(`Ítem desconocido: ${id}. Uso: give <item> [n]`); break; }
        const n = Math.max(1, parseInt(arg(2, '1'), 10) || 1);
        this.game.addItem(id, n); this.game._ensureHotbar(); this.game.updateQuests();
        ok(`+${n} ${this.game.data.items[id].name} (tienes ${this.game.countItem(id)}).`);
        break;
      }
      case 'weather': {
        const k = arg(1).toLowerCase();
        if (!k) { err(`Falta el clima. Uso: ${usage('weather')}`); break; }
        if (!WEATHER_NAMES[k]) { err(`Clima desconocido: ${k}. Uso: ${usage('weather')}`); break; }
        this.game.setWeather(k); ok(`Clima: ${WEATHER_NAMES[k]}.`); break;
      }
      case 'time': {
        const v = arg(1).toLowerCase();
        if (!v) { err(`Falta la hora. Uso: ${usage('time')}`); break; }
        let t = NaN;
        if (v === 'day') t = 0.45;
        else if (v === 'night') t = 0.9;
        else if (v === 'dawn') t = 0.28;
        else if (v === 'sunset') t = 0.74;
        else t = Number(v);
        if (!Number.isFinite(t) || t < 0 || t > 1) { err(`Hora inválida: ${v}. Uso: ${usage('time')}`); break; }
        this.game.setTimeOfDay(t);
        ok(`Hora del mundo: ${this.game.getHudState().timeText}.`); break;
      }
      case 'tp': {
        if (arg(1) === '' || arg(2) === '') { err(`Uso: ${usage('tp')}`); break; }
        const tx = Math.round(parseFloat(arg(1))), ty = Math.round(parseFloat(arg(2)));
        if (!Number.isFinite(tx) || !Number.isFinite(ty)) { err(`Uso: ${usage('tp')}`); break; }
        const t = this.game.ecs.component('transform');
        t.x[this.game.playerId] = Math.round((tx + 0.5) * FP);
        t.y[this.game.playerId] = Math.round((ty + 0.5) * FP);
        this.game.removedResources.add(`${tx},${ty}`);
        const chunk = this.engine.stream.primeSync(tx, ty, 1);
        this.engine.camera.x = tx + 0.5; this.engine.camera.y = ty + 0.5;
        ok(`Jugador en (${tx},${ty}) · ${chunk.length} chunks asegurados.`);
        break;
      }
      case 'spawn': {
        const what = arg(1).toLowerCase();
        if (!what) { err(`Uso: ${usage('spawn')}`); break; }
        const p = player();
        if (what === 'colonist') {
          const spot = this.game._findFreeTileNear(p.tx, p.ty, 1, 3);
          if (!spot) { err('No hay casilla libre.'); break; }
          const id = this.game._createColonist(Math.round((spot.tx + 0.5) * FP), Math.round((spot.ty + 0.5) * FP));
          ok(`Colono creado: ${id}.`);
        } else if (what === 'enemy') {
          const id = this.game._spawnEnemyNearPlayer();
          ok(id ? `Limo creado: ${id}.` : 'No se pudo crear el limo.');
        } else err(`Uso: ${usage('spawn')}`);
        break;
      }
      case 'stress': {
        const what = arg(1).toLowerCase();
        if (!what) { err(`Uso: ${usage('stress')}`); break; }
        if (what === 'clear') { this.clearStress(); ok('Estrés eliminado.'); break; }
        if (what === 'sprites') { const n = parseInt(arg(2, '10000'), 10) || 10000; this.runSpriteStress(n); ok(`Stress de ${n} sprites creado.`); break; }
        err(`Uso: ${usage('stress')}`);
        break;
      }
      case 'mods': {
        ok(this.mods
          ? this.mods.list().map((m) => `${m.id} (capa ${m.layer}, ${m.enabled ? 'activo' : 'inactivo'}${m.error ? ', error: ' + m.error : ''})`).join(' · ')
          : 'Sin mods en el proyecto 2D vacío.');
        break;
      }
      case 'reload_script': {
        if (!this.mods) { err('El proyecto 2D vacío no carga mods.'); break; }
        const id = arg(1) || BUILTIN_MOD_ID;
        const okr = this.mods.reload(id);
        if (okr) ok(`Script recargado: ${id}`); else err(`Error al recargar ${id}: ${this.mods.get(id)?.error || 'no existe'}`);
        break;
      }
      case 'reload_data':
        this.game._ensureHotbar(); this.game._hudDirty = true; ok('Datos y catálogo refrescados en runtime.'); break;
      case 'save':
        ok(this.game.save() ? 'Partida guardada.' : 'No se pudo guardar.'); break;
      case 'project':
        this._consoleProject(words, ok, err, trimmed, actionCtx);
        break;
      case 'undo':
      case 'redo':
        this._consoleHistoryCmd(cmd, ok, err);
        break;
      case 'tab':
        this._consoleTab(words, ok, err);
        break;
      case 'shot':
        this._consoleShot(words, ok, err);
        break;
      case 'capture':
        this._consoleCapture(words, ok, err);
        break;
      case 'seed':
        ok(`Seed: ${this.engine.seed} · chunks: ${this.engine.stream.stats.loaded}`); break;
      case 'profile': {
        const r = this.engine.profiler.report({
          fps: this.engine.fps, drawCalls: this.engine.renderer.drawCalls,
          entities: this.engine.ecs.aliveCount, chunks: this.engine.stream.stats.loaded,
        });
        ok(`FPS ${r.fps?.toFixed?.(1) || this.engine.fps.toFixed(1)} · frame ${r.frameAvg.toFixed(2)} ms (p95 ${r.frameP95.toFixed(2)}) · mem ${r.memoryMB.toFixed(1)} MB · drawCalls ${r.drawCalls}`);
        for (const s of r.systems.slice(0, 6)) ok(`  ${s.name}: avg ${s.avg.toFixed(3)} ms · p95 ${s.p95.toFixed(3)} · max ${s.max.toFixed(3)}`);
        break;
      }
      case 'fps': {
        const rawSecs = arg(1);
        if (!rawSecs) {
          const fps = Number(this.engine?.fps);
          const cur = Number.isFinite(fps) ? fps : 0;
          const r = this.engine?.profiler?.report
            ? this.engine.profiler.report({ fps: cur, drawCalls: this.engine.renderer?.drawCalls || 0 })
            : null;
          if (r) ok(`FPS actuales: ${cur.toFixed(1)} · frame ${Number(r.frameAvg).toFixed(2)} ms (p95 ${Number(r.frameP95).toFixed(2)}) · drawCalls ${r.drawCalls || 0}`);
          else ok(`FPS actuales: ${cur.toFixed(1)}`);
          break;
        }
        const secs = Number(String(rawSecs).replace(',', '.'));
        if (!Number.isFinite(secs) || secs <= 0 || secs > 30) { err(`Uso: ${usage('fps')}`); break; }
        const span = Math.min(30, Math.max(0.2, secs));
        this._startFpsMeasure(span);
        ok(`Midiendo FPS durante ${span} s…`);
        break;
      }
      case 'inspect': {
        if (words.length <= 1) {
          const id = parseInt(String(this.game.playerId), 10);
          if (!this.engine.ecs.alive[id]) { err(`Entidad ${id} no está viva.`); break; }
          this.inspectedId = id;
          inspectorAction({ ...actionCtx, words: ['inspect', String(id)] });
          break;
        }
        inspectorAction(actionCtx);
        break;
      }
      case 'ent':
        this._consoleEnt(words, ok, err);
        break;
      case 'map':
        this._consoleMap(words, ok, err, actionCtx);
        break;
      case 'player':
        this._consolePlayer(words, ok, err);
        break;
      case 'scene':
        this._consoleScene(words, ok, err);
        break;
      case 'object':
      case 'obj':
      case 'objeto':
        this._consoleObject(words, ok, err);
        break;
      case 'dialogue':
      case 'dialogo':
        this._consoleDialogue(words, ok, err);
        break;
      case 'layer':
      case 'layers':
      case 'capa':
      case 'capas':
        this._consoleLayer(words, ok, err);
        break;
      case 'export':
      case 'exportar':
        this._consoleExport(words, ok, err);
        break;
      case 'test': {
        const filter = rest(1).trim();
        try {
          const results = this.testRunner(this.engine, this.game);
          const list = filter ? results.filter((r) => String(r.name).toLowerCase().includes(filter.toLowerCase())) : results;
          if (!list.length) { err(`Ninguna prueba coincide con «${filter}».`); break; }
          let pass = 0;
          for (const r of list) { this._log(`${r.ok ? 'OK' : 'FALLO'} · ${r.name}${r.ok ? '' : ' · ' + r.message}`, r.ok ? 'ok' : 'err'); if (r.ok) pass++; }
          ok(`Pruebas${filter ? ` «${filter}»` : ''}: ${pass}/${list.length} correctas.`);
        } catch (e) { err(`Pruebas fallaron al ejecutarse: ${e.message}`); }
        break;
      }
      case 'room':
      case 'rooms':
        this._consoleRoom(words, ok, err);
        break;
      case 'kick':
      case 'ban':
        this._consoleKickBan(cmd, words, ok, err);
        break;
      case 'connect': {
        const n = this.getNet ? this.getNet() : null;
        if (!n) { err('No hay cliente multijugador: abre Amigos (panel Multijugador).'); break; }
        const defUrl = (typeof location !== 'undefined' && location.host)
          ? `${location.protocol === 'https:' ? 'wss://' : 'ws://'}${location.host}/ws`
          : '';
        const url = String(words[1] || '').trim() || n.url || defUrl;
        if (!url) { err(`Falta el servidor. Uso: ${usage('connect')}`); break; }
        const name = words.slice(2).join(' ').trim().slice(0, 16);
        if (name) n.name = name;
        if (typeof n.connect !== 'function') { err('El cliente multijugador no puede conectar.'); break; }
        n.connect(url);
        const text = `Conectando con ${url} como ${n.name || 'Explorador'}…`;
        ok(text);
        this._notifyNet(text, 'warn');
        break;
      }
      case 'disconnect': {
        const n = this.getNet ? this.getNet() : null;
        if (!n) { err('No hay cliente multijugador: abre Amigos (panel Multijugador).'); break; }
        if (typeof n.disconnect !== 'function') { err('El cliente multijugador no puede desconectar.'); break; }
        n.disconnect();
        ok('Desconectado del servidor.');
        this._notifyNet('Desconectado del servidor.', 'warn');
        break;
      }
      case 'sensor':
        this._consoleSensor(arg, ok, err);
        break;
      case 'physics':
        this._consolePhysics(arg, ok, err);
        break;
      case 'loadtest': {
        if (parts.length > 3) { err(`Uso: ${usage('loadtest')}`); break; }
        this._consoleLoadTest(arg(1), arg(2), ok, err);
        break;
      }
      case 'volume':
        this._consoleVolume(words, ok, err);
        break;
      case 'mute':
        this._consoleMute(ok, err);
        break;
      case 'clear': this.consoleLog = []; this._renderConsoleLog(); break;
      case 'netlag':
      case 'netloss':
      case 'netclear': {
        const res = runNetSimCommand(this.getNet ? this.getNet() : null, cmd, arg(1));
        if (res.ok) ok(res.text); else err(res.text || 'No se pudo configurar la red simulada.');
        break;
      }
      case 'pause': this.engine.setPaused(true); ok('Simulación pausada.'); break;
      case 'resume': this.engine.setPaused(false); ok('Simulación reanudada.'); break;
      case 'eval': {
        const code = rest(1);
        if (!code) { err(`Uso: ${usage('eval')}`); break; }
        if (!this.mods || typeof this.mods.runREPL !== 'function') { err('El REPL no está disponible en este proyecto 2D vacío.'); break; }
        try { ok(fmt(this.mods.runREPL(code))); } catch (e) { err(e.message); }
        break;
      }
      case 'version':
        versionAction(actionCtx);
        break;
      case 'extension':
      case 'extensiones':
        extensionAction(actionCtx);
        break;
      case 'stats':
        statsAction(actionCtx);
        break;
      case 'data':
        dataAction(actionCtx);
        break;
      case 'item':
      case 'items':
        dataAction(actionCtx, 'items');
        break;
      case 'recipe':
      case 'recipes':
      case 'receta':
      case 'recetas':
        dataAction(actionCtx, 'recipes');
        break;
      case 'quest':
      case 'quests':
      case 'mision':
      case 'misiones':
        dataAction(actionCtx, 'quests');
        break;
      case 'enemy':
      case 'enemies':
      case 'enemigo':
      case 'enemigos':
        dataAction(actionCtx, 'enemies');
        break;
      case 'building':
      case 'buildings':
      case 'edificio':
      case 'edificios':
        dataAction(actionCtx, 'buildings');
        break;
      case 'theme':
      case 'tema':
        themeAction(actionCtx);
        break;
      case 'colonist':
      case 'colono':
      case 'colonos':
        colonistAction(actionCtx);
        break;
      case 'collider':
      case 'colliders':
        colliderAction(actionCtx);
        break;
      case 'joint':
      case 'joints':
        jointAction(actionCtx);
        break;
      case 'rig':
        rigAction(actionCtx);
        break;
      case 'anim':
      case 'animacion':
        animAction(actionCtx);
        break;
      case 'ui':
        uiAction(actionCtx);
        break;
      case 'particle':
      case 'particula':
      case 'particulas':
        particleAction(actionCtx);
        break;
      case 'code':
      case 'codigo':
        codeAction(actionCtx);
        break;
      case 'mod':
        modAction(actionCtx);
        break;
      case 'diagnose':
      case 'diagnostico':
        diagnoseAction(actionCtx);
        break;
      case 'import':
      case 'importar':
        importAction(actionCtx);
        break;
      default:
        err(`Comando desconocido: ${cmd}. Escribe 'help' para buscar comandos.`);
      }
    } catch (e) {
      err(`Error en «${cmd}»: ${e?.message || e}`);
    }
    if (this.game) this.game._hudDirty = true;
    return finish();
  }

  // ---------- Consola: escenas, objetos, diálogos, capas y exportación (2D) ----------
  _consoleIs2D() {
    return !!(this.game && typeof this.game.getScene === 'function' && typeof this.game.getScenes === 'function');
  }

  _consoleFindScene(ref) {
    const list = this.game?.getScenes?.() || [];
    const key = this._consoleNorm(ref);
    if (!key) return null;
    return list.find((s) => s.id === ref)
      || list.find((s) => this._consoleNorm(s.name) === key)
      || list.find((s) => this._consoleNorm(s.name).includes(key))
      || null;
  }

  _consoleScene(words, ok, err) {
    if (!this._consoleIs2D()) { err('Las escenas solo están disponibles en proyectos 2D.'); return; }
    const sub = String(words[1] || '').toLowerCase();
    const rest = words.slice(2).join(' ').trim();
    if (!sub || sub === 'list') {
      const list = this.game.getScenes();
      ok(`Escenas (${list.length}):`);
      for (const s of list) ok(`  ${s.active ? '●' : '○'} ${s.name} [${s.id}] · ${s.objects} objeto(s)${s.initial ? ' · inicial' : ''}`);
      return;
    }
    if (sub === 'create') {
      if (!rest) { err(`Uso: ${commandUsage('scene')}`); return; }
      const scene = this.game.addScene(rest);
      if (!scene) { err('No se pudo crear la escena.'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Escena «${scene.name}» creada y activa.`, { changed: { scene: scene.id, action: 'create' } });
      return;
    }
    if (sub === 'open') {
      if (!rest) { err(`Uso: ${commandUsage('scene')}`); return; }
      const target = this._consoleFindScene(rest);
      if (!target) { err(`No hay ninguna escena «${rest}». Usa scene list.`); return; }
      if (!this.game.changeScene(target.id)) { err('No se pudo abrir la escena.'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Escena «${target.name}» activa.`, { changed: { scene: target.id, action: 'open' } });
      return;
    }
    if (sub === 'rename') {
      if (words.length < 4) { err(`Uso: ${commandUsage('scene')}`); return; }
      const target = this._consoleFindScene(words[2]);
      const name = words.slice(3).join(' ').trim();
      if (!target) { err(`No hay ninguna escena «${words[2]}».`); return; }
      if (!this.game.renameScene(target.id, name)) { err('No se pudo renombrar la escena.'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Escena «${target.name}» renombrada a «${name}».`, { changed: { scene: target.id, action: 'rename', name } });
      return;
    }
    if (sub === 'delete') {
      if (!rest) { err(`Uso: ${commandUsage('scene')}`); return; }
      const target = this._consoleFindScene(rest);
      if (!target) { err(`No hay ninguna escena «${rest}».`); return; }
      if (!this.game.removeScene(target.id)) { err('No se pudo borrar (debe quedar al menos una escena).'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Escena «${target.name}» borrada.`, { changed: { scene: target.id, action: 'delete' } });
      return;
    }
    err(`Uso: ${commandUsage('scene')}`);
  }

  _consoleFindObject(ref) {
    const state = this.game?.getScene?.();
    if (!state) return null;
    const scenes = Array.isArray(state.scenes) ? state.scenes : [];
    const active = scenes.find((s) => s.id === state.activeSceneId) || scenes[0];
    if (!active) return null;
    const key = this._consoleNorm(ref);
    if (!key) return null;
    const list = Array.isArray(active.objects) ? active.objects : [];
    return list.find((o) => o.id === ref)
      || list.find((o) => this._consoleNorm(o.name) === key)
      || list.find((o) => this._consoleNorm(o.name).includes(key))
      || null;
  }

  _consoleObject(words, ok, err) {
    if (!this._consoleIs2D()) { err('Los objetos de escena solo están disponibles en proyectos 2D.'); return; }
    const sub = String(words[1] || '').toLowerCase();
    if (!sub || sub === 'list') {
      const state = this.game.getScene();
      const scenes = Array.isArray(state.scenes) ? state.scenes : [];
      const active = scenes.find((s) => s.id === state.activeSceneId) || scenes[0];
      const list = active?.objects || [];
      ok(`Objetos de «${active?.name || 'escena'}» (${list.length}):`);
      for (const o of list) ok(`  ${o.visible === false ? '○' : '●'} ${o.name} [${o.id}] · ${o.frame} · (${o.x}, ${o.y})`);
      return;
    }
    if (sub === 'add') {
      const frame = words[2];
      if (!frame) { err(`Uso: ${commandUsage('object')}`); return; }
      const options = {};
      const x = Number(words[3]);
      const y = Number(words[4]);
      if (words[3] !== undefined && words[4] !== undefined && Number.isFinite(x) && Number.isFinite(y)) {
        options.x = x;
        options.y = y;
        const name = words.slice(5).join(' ').trim();
        if (name) options.name = name;
      } else {
        const name = words.slice(3).join(' ').trim();
        if (name) options.name = name;
      }
      const created = this.game.addSceneSprite(frame, options);
      if (!created) { err(`No se pudo crear el objeto con el frame «${frame}».`); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Objeto «${created.name}» [${created.id}] creado en (${created.x}, ${created.y}).`, { changed: { object: created.id, action: 'create', frame } });
      return;
    }
    if (sub === 'move') {
      const obj = this._consoleFindObject(words[2]);
      const x = Number(String(words[3] ?? '').replace(',', '.'));
      const y = Number(String(words[4] ?? '').replace(',', '.'));
      if (!obj || !Number.isFinite(x) || !Number.isFinite(y)) { err(`Uso: ${commandUsage('object')}`); return; }
      const updated = this.game.updateSceneSprite(obj.id, { x, y });
      if (!updated) { err('No se pudo mover el objeto.'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Objeto «${updated.name}» movido a (${updated.x}, ${updated.y}).`, { changed: { object: updated.id, action: 'move', x: updated.x, y: updated.y } });
      return;
    }
    if (sub === 'set') {
      const obj = this._consoleFindObject(words[2]);
      const prop = String(words[3] || '').toLowerCase();
      const rawValue = words.slice(4).join(' ').trim();
      if (!obj || !prop) { err(`Uso: ${commandUsage('object')}`); return; }
      const patch = {};
      const num = Number(rawValue.replace(',', '.'));
      if (prop === 'visible') patch.visible = !['false', '0', 'no', 'oculto', 'off'].includes(rawValue.toLowerCase());
      else if (prop === 'name' || prop === 'nombre') patch.name = rawValue;
      else if (prop === 'frame') patch.frame = rawValue;
      else if (prop === 'dialogue' || prop === 'dialogo' || prop === 'diálogo') patch.dialogue = ['', '-', 'none', 'ninguno'].includes(rawValue.toLowerCase()) ? '' : rawValue;
      else if (prop === 'solid' || prop === 'solido' || prop === 'sólido') patch.collider = { solid: ['true', '1', 'si', 'sí', 'yes'].includes(rawValue.toLowerCase()) };
      else if (prop === 'rotation' || prop === 'rotacion' || prop === 'rotación') patch.rotation = num;
      else if (prop === 'x' || prop === 'y') patch[prop] = num;
      else { err('Propiedades: visible, name, frame, dialogue, solid, rotation, x, y.'); return; }
      if ((prop === 'x' || prop === 'y' || prop === 'rotation' || prop === 'rotacion' || prop === 'rotación') && !Number.isFinite(num)) {
        err(`Valor numérico inválido para ${prop}.`);
        return;
      }
      const updated = this.game.updateSceneSprite(obj.id, patch);
      if (!updated) { err('No se pudo actualizar el objeto (revisa el frame).'); return; }
      const changedValue = Object.values(patch).map((v) => (v && typeof v === 'object' ? v.solid : v))[0];
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Objeto «${updated.name}» actualizado (${prop}).`, { changed: { object: updated.id, action: 'set', prop, value: changedValue } });
      return;
    }
    if (sub === 'duplicate' || sub === 'duplicar') {
      const obj = this._consoleFindObject(words[2]);
      if (!obj) { err(`Uso: ${commandUsage('object')}`); return; }
      const copy = this.game.duplicateSceneSprite(obj.id);
      if (!copy) { err('No se pudo duplicar el objeto.'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Objeto duplicado como «${copy.name}» [${copy.id}].`, { changed: { object: copy.id, action: 'duplicate', from: obj.id } });
      return;
    }
    if (sub === 'delete' || sub === 'borrar') {
      const obj = this._consoleFindObject(words[2]);
      if (!obj) { err(`Uso: ${commandUsage('object')}`); return; }
      if (!this.game.removeSceneSprite(obj.id)) { err('No se pudo borrar el objeto.'); return; }
      this.getStudio?.()?.refreshBlankScene?.();
      ok(`Objeto «${obj.name}» borrado.`, { changed: { object: obj.id, action: 'delete' } });
      return;
    }
    err(`Uso: ${commandUsage('object')}`);
  }

  _consoleDialogue(words, ok, err) {
    if (!this.game || typeof this.game.getDialogues !== 'function' || typeof this.game.setDialogues !== 'function') {
      err('Los diálogos solo están disponibles en proyectos 2D.');
      return;
    }
    const lib = this.game.getDialogues();
    const list = Array.isArray(lib.dialogues) ? lib.dialogues : [];
    const sub = String(words[1] || '').toLowerCase();
    const findDialogue = (ref) => {
      const key = this._consoleNorm(ref);
      if (!key) return null;
      return list.find((d) => d.id === ref)
        || list.find((d) => this._consoleNorm(d.name) === key)
        || list.find((d) => this._consoleNorm(d.name).includes(key))
        || null;
    };
    const apply = (dialogues) => {
      const next = { version: lib.version || 1, dialogues };
      this.game.setDialogues(next);
      this.getStudio?.()?.dialogueEditor?.setState?.(next);
    };
    if (!sub || sub === 'list') {
      ok(`Conversaciones (${list.length}):`);
      for (const d of list) ok(`  ${d.startOnPlay ? '★' : '○'} ${d.name} [${d.id}] · ${(d.nodes || []).length} nodo(s)`);
      return;
    }
    if (sub === 'new') {
      const name = words.slice(2).join(' ').trim() || `Conversación ${list.length + 1}`;
      let n = list.length;
      let id = '';
      do { id = cleanDialogueId(`dlg_${n + 1}`); n++; } while (list.some((d) => d.id === id));
      const dialogue = createDefaultDialogue(list.length, id);
      dialogue.name = name;
      apply([...list, dialogue]);
      ok(`Conversación «${name}» creada [${dialogue.id}].`, { changed: { dialogue: dialogue.id, action: 'create' } });
      return;
    }
    if (sub === 'add') {
      if (words.length < 4) { err(`Uso: ${commandUsage('dialogue')}`); return; }
      const dialogue = findDialogue(words[2]);
      const text = words.slice(3).join(' ').trim();
      if (!dialogue) { err(`No hay ninguna conversación «${words[2]}».`); return; }
      if (!text) { err('Escribe el texto de la línea.'); return; }
      const nodes = Array.isArray(dialogue.nodes) ? dialogue.nodes : [];
      let n = 1;
      while (nodes.some((nd) => nd.id === `line_${n}`)) n++;
      const newId = `line_${n}`;
      let last = null;
      for (const nd of nodes) if (nd.kind === 'line' && !nd.next) last = nd;
      nodes.push(createDialogueNode('line', newId, 300, 120 + n * 90, { speaker: 'Hablante', text }));
      if (last) last.next = newId;
      apply([...list]);
      ok(`Línea ${newId} añadida a «${dialogue.name}».`, { changed: { dialogue: dialogue.id, action: 'add', node: newId } });
      return;
    }
    if (sub === 'delete' || sub === 'borrar') {
      const dialogue = findDialogue(words.slice(2).join(' ').trim());
      if (!dialogue) { err(`Uso: ${commandUsage('dialogue')}`); return; }
      apply(list.filter((d) => d.id !== dialogue.id));
      ok(`Conversación «${dialogue.name}» borrada.`, { changed: { dialogue: dialogue.id, action: 'delete' } });
      return;
    }
    err(`Uso: ${commandUsage('dialogue')}`);
  }

  _consoleLayer(words, ok, err) {
    const world = this.game?.world;
    if (!world || typeof world.setLayerTile !== 'function') { err('El mapa no está disponible.'); return; }
    const layerNames = ['decor', 'roof', 'collision'];
    const sub = String(words[1] || '').toLowerCase();
    if (!sub || sub === 'list') {
      const parts = layerNames.map((l) => `${l}: ${world.layerEntries ? world.layerEntries(l).length : 0}`);
      ok(`Capas del mapa — ${parts.join(' · ')}`);
      return;
    }
    if (sub === 'clear' || sub === 'limpiar') {
      const layer = String(words[2] || '').toLowerCase();
      if (!layerNames.includes(layer)) { err(`Uso: ${commandUsage('layer')}`); return; }
      const count = world.clearLayer ? world.clearLayer(layer) : 0;
      this.game._worldChanged?.();
      ok(`Capa ${layer} limpia (${count} casillas).`, { changed: { layer, action: 'clear', count } });
      return;
    }
    if (sub === 'set' || sub === 'pintar') {
      const layer = String(words[2] || '').toLowerCase();
      const x = Math.floor(Number(words[3]));
      const y = Math.floor(Number(words[4]));
      const raw = String(words[5] ?? '').toLowerCase();
      if (!layerNames.includes(layer) || !Number.isFinite(x) || !Number.isFinite(y) || !raw) {
        err(`Uso: ${commandUsage('layer')}`);
        return;
      }
      let value;
      if (['clear', 'borrar', 'none', '-', 'null'].includes(raw)) value = null;
      else if (layer === 'collision') value = ['1', 'true', 'si', 'sí', 'yes', 'bloquear', 'solido', 'sólido'].includes(raw) ? 1 : 0;
      else {
        value = Math.trunc(Number(raw));
        if (!Number.isFinite(value) || value < 0 || value > 255) { err('Valor fuera de rango (0..255).'); return; }
      }
      if (!world.setLayerTile(layer, x, y, value)) { err('No se pudo pintar la casilla.'); return; }
      this.game._worldChanged?.();
      this.game._hudDirty = true;
      ok(`Capa ${layer}: (${x}, ${y}) = ${value === null ? 'borrada' : value}.`, { changed: { layer, action: 'set', x, y, value } });
      return;
    }
    err(`Uso: ${commandUsage('layer')}`);
  }

  _consoleExport(words, ok, err) {
    const studio = this.getStudio ? this.getStudio() : null;
    if (!studio) { err('Studio no está disponible para exportar.'); return; }
    const sub = String(words[1] || '').toLowerCase();
    if (sub === 'project' || sub === 'proyecto') {
      if (typeof studio.exportProject !== 'function') { err('Exportar proyecto no está disponible.'); return; }
      studio.exportProject();
      ok('Proyecto .probon exportado.', { changed: { export: 'probon' } });
      return;
    }
    if (sub === 'web') {
      if (String(words[2] || '').toLowerCase() === 'download' && typeof studio._downloadWebGameExport === 'function') {
        ok('Generando y descargando el juego web…');
        Promise.resolve(studio._downloadWebGameExport()).then(
          () => ok('Juego web descargado.'),
          (e) => err(`No se pudo exportar el juego web: ${e?.message || e}`),
        );
        return;
      }
      if (typeof studio.openWebGameExport !== 'function') { err('La exportación web no está disponible.'); return; }
      studio.openWebGameExport();
      ok('Exportación de juego web abierta: elige el formato y descarga.', { changed: { export: 'web' } });
      return;
    }
    if (sub === 'android') {
      if (typeof studio.openAndroidGameExport !== 'function') { err('La exportación Android no está disponible.'); return; }
      studio.openAndroidGameExport();
      ok('Exportación Android abierta.', { changed: { export: 'android' } });
      return;
    }
    if (sub === 'ios') {
      if (typeof studio.openIosGameExport !== 'function') { err('La exportación iOS no está disponible.'); return; }
      studio.openIosGameExport();
      ok('Exportación iOS abierta.', { changed: { export: 'ios' } });
      return;
    }
    if (sub === 'desktop' || sub === 'escritorio') {
      if (typeof studio.openDesktopGameExport !== 'function') { err('La exportación de escritorio no está disponible.'); return; }
      studio.openDesktopGameExport();
      ok('Exportación de escritorio abierta.', { changed: { export: 'desktop' } });
      return;
    }
    err(`Uso: ${commandUsage('export')}`);
  }

  // Prueba de carga: lanza el trabajo en el servidor (hilo aparte) y muestra
  // el resultado en la consola y en el panel Multijugador.
  _consoleLoadTest(roomsRaw, secondsRaw, ok, err) {
    const parsed = parseLoadTestCommand(roomsRaw, secondsRaw);
    if (!parsed.ok) { err(parsed.error || `Uso: ${commandUsage('loadtest')}`); return null; }
    const request = parsed.request;
    const runner = typeof this.loadTestRunner === 'function' ? this.loadTestRunner : runLoadTestHttp;
    ok(`Prueba de carga lanzada: ${request.rooms} salas × ${request.seconds} s a 60 Hz…`);
    const done = (result) => {
      if (!result || !Number.isFinite(Number(result.frameAvg))) {
        err('La prueba de carga terminó sin resultado.');
        return null;
      }
      ok(loadTestResultLine(result));
      if (typeof this.onLoadTestResult === 'function') {
        try { this.onLoadTestResult(result); } catch (e) { /* un panel roto no rompe la consola */ }
      }
      return result;
    };
    const fail = (e) => {
      const msg = String(e?.message || e || 'error desconocido').replace(/\.$/, '');
      err(`La prueba de carga falló: ${msg}.`);
      return null;
    };
    let pending;
    try { pending = runner(request); } catch (e) { return fail(e); }
    if (pending && typeof pending.then === 'function') return pending.then(done, fail);
    return done(pending);
  }

  // Normaliza texto para comparar nombres de proyecto, pestañas, canales o propiedades.
  _consoleNorm(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  // ---------- Consola: proyectos, historial, pestañas y capturas ----------
  _consoleProject(words, ok, err, line = '', ctx = null) {
    const library = this.getLibrary ? this.getLibrary() : null;
    const studio = this.getStudio ? this.getStudio() : null;
    if (!library || typeof library.list !== 'function') { err('La biblioteca de proyectos no está disponible.'); return; }
    const sub = String(words[1] || '').toLowerCase();
    const nameArg = words.slice(2).join(' ').trim();
    const findProject = (name) => {
      const key = this._consoleNorm(name);
      if (!key) return null;
      const list = library.list();
      return list.find((p) => p.id === name)
        || list.find((p) => this._consoleNorm(p.name) === key)
        || list.find((p) => this._consoleNorm(p.name).includes(key))
        || null;
    };
    const when = (ms) => {
      const n = Number(ms);
      if (!Number.isFinite(n) || n <= 0) return '';
      try { return new Date(n).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return ''; }
    };
    if (!sub || sub === 'list') {
      const list = library.list();
      if (!list.length) { ok('No hay proyectos guardados. Usa project new <nombre>.'); return; }
      ok(`Proyectos (${list.length}):`);
      for (const p of list) {
        const saved = when(p.savedAt);
        ok(`  ${p.active ? '●' : '○'} ${p.name}${p.active ? ' (activo)' : ''}${saved ? ' · guardado ' + saved : ''}`);
      }
      return;
    }
    if (sub === 'new') {
      if (!nameArg) { err(`Falta el nombre. Uso: ${commandUsage('project')}`); return; }
      if (!studio || typeof studio.newProjectContent !== 'function') { err('Studio no está disponible para crear el proyecto.'); return; }
      const content = studio.newProjectContent(nameArg);
      const entry = library.create(content, { name: content.name, active: true });
      if (!entry) { err(library.lastError || 'No se pudo crear el proyecto.'); return; }
      if (typeof studio._bindProject === 'function') studio._bindProject(entry.id);
      if (typeof studio.applyProject === 'function') studio.applyProject(content, { silent: true });
      studio.projectName = entry.name;
      if (studio.history && typeof studio.history.seed === 'function') studio.history.seed('Proyecto creado');
      if (typeof studio.onLive === 'function') studio.onLive();
      ok(`Proyecto «${entry.name}» creado y activo.`);
      return;
    }
    if (sub === 'open') {
      if (!nameArg) { err(`Falta el nombre. Uso: ${commandUsage('project')}`); return; }
      const entry = findProject(nameArg);
      if (!entry) { err(`No hay ningún proyecto «${nameArg}». Usa project list.`); return; }
      if (!studio || typeof studio.openActiveProject !== 'function') { err('Studio no está disponible para abrir el proyecto.'); return; }
      if (!library.setActive(entry.id)) { err(library.lastError || 'No se pudo activar el proyecto.'); return; }
      if (typeof studio._bindProject === 'function') studio._bindProject(entry.id);
      const loaded = studio.openActiveProject();
      if (typeof studio.onLive === 'function') studio.onLive();
      if (loaded === false) { err(`El proyecto «${entry.name}» quedó activo, pero no se pudo cargar su contenido.`); return; }
      ok(`Proyecto «${entry.name}» abierto.`);
      return;
    }
    if (sub === 'save') {
      if (studio && typeof studio.saveAll === 'function') {
        const saved = studio.saveAll();
        if (saved) ok('Proyecto y partida guardados.');
        else err('No se pudo guardar el proyecto.');
        return;
      }
      if (this.game && typeof this.game.save === 'function') {
        const saved = this.game.save();
        ok(saved ? 'Partida guardada (Studio no está disponible para el proyecto).' : 'No se pudo guardar la partida.');
        return;
      }
      err('Studio no está disponible para guardar el proyecto.');
      return;
    }
    if (sub === 'duplicate' || sub === 'duplicar') {
      if (!nameArg) { err(`Falta el nombre. Uso: ${commandUsage('project')}`); return; }
      let entry = findProject(nameArg);
      let copyName = '';
      if (!entry) {
        const tokens = words.slice(2);
        for (let cut = tokens.length - 1; cut >= 1; cut--) {
          const candidate = tokens.slice(0, cut).join(' ').trim();
          const found = findProject(candidate);
          if (found) { entry = found; copyName = tokens.slice(cut).join(' ').trim(); break; }
        }
      }
      if (!entry) { err(`No hay ningún proyecto «${nameArg}». Usa project list.`); return; }
      const content = library.load(entry.id);
      if (!content) { err(library.lastError || 'No se pudo cargar el proyecto.'); return; }
      const finalName = copyName || `${entry.name} copia`;
      const clone = { ...JSON.parse(JSON.stringify(content)), name: finalName };
      const created = library.create(clone, { name: finalName, active: false, mode: clone.mode });
      if (!created) { err(library.lastError || 'No se pudo duplicar el proyecto.'); return; }
      ok(`Proyecto «${entry.name}» duplicado como «${created.name}».`, { changed: { project: created.id, action: 'duplicate', from: entry.id } });
      return;
    }
    if (sub === 'rename' || sub === 'renombrar') {
      if (!nameArg) { err(`Falta el nombre. Uso: ${commandUsage('project')}`); return; }
      const tokens = words.slice(2);
      let entry = null;
      let newName = '';
      for (let cut = tokens.length - 1; cut >= 1; cut--) {
        const candidate = tokens.slice(0, cut).join(' ').trim();
        const found = findProject(candidate);
        if (found) { entry = found; newName = tokens.slice(cut).join(' ').trim(); break; }
      }
      if (!entry) { err(`No hay ningún proyecto «${nameArg}». Usa project list.`); return; }
      if (!newName) { err(`Falta el nuevo nombre. Uso: ${commandUsage('project')}`); return; }
      const content = library.load(entry.id);
      if (!content) { err(library.lastError || 'No se pudo cargar el proyecto.'); return; }
      content.name = newName;
      const saved = library.save(entry.id, content);
      if (!saved) { err(library.lastError || 'No se pudo renombrar el proyecto.'); return; }
      if (studio && library.activeId() === entry.id) studio.projectName = newName;
      ok(`Proyecto «${entry.name}» renombrado a «${newName}».`, { changed: { project: entry.id, action: 'rename', name: newName } });
      return;
    }
    if (sub === 'info') {
      const entry = nameArg ? findProject(nameArg) : (library.list().find((p) => p.active) || library.list()[0]);
      if (!entry) { err(nameArg ? `No hay ningún proyecto «${nameArg}». Usa project list.` : 'No hay proyectos guardados.'); return; }
      const content = library.load(entry.id);
      if (!content) { err(library.lastError || 'No se pudo leer el proyecto.'); return; }
      let bytes = 0;
      try { bytes = JSON.stringify(content).length; } catch (e) { bytes = 0; }
      let versions = 0;
      try {
        const vkey = typeof library.versionsKey === 'function' ? library.versionsKey(entry.id) : '';
        const raw = vkey && library.storage ? library.storage.getItem(vkey) : null;
        const parsed = raw ? JSON.parse(raw) : null;
        versions = Array.isArray(parsed) ? parsed.length : (Array.isArray(parsed?.versions) ? parsed.versions.length : 0);
      } catch (e) { versions = 0; }
      const data = content.data || {};
      const info = {
        id: entry.id, name: entry.name, mode: entry.mode || content.mode || 'colony', active: !!entry.active,
        bytes, savedAt: entry.savedAt, versions,
        items: Object.keys(data.items || {}).length, recipes: Object.keys(data.recipes || {}).length,
        scenes: Array.isArray(content.blankScene?.scenes) ? content.blankScene.scenes.length : 0,
        objects: content.blankScene && Array.isArray(content.blankScene.scenes)
          ? content.blankScene.scenes.reduce((n, s) => n + (Array.isArray(s.objects) ? s.objects.length : 0), 0) : 0,
      };
      if (!nameArg && entry.active && studio && Array.isArray(studio.projectVersions)) info.versions = studio.projectVersions.length;
      let stats = null;
      try { stats = typeof this.getStats === 'function' ? this.getStats() : null; } catch (e) { stats = null; }
      if (stats) info.stats = stats;
      const sizeText = bytes > 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : bytes > 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
      ok(`Proyecto «${entry.name}» [${entry.id}] · ${info.mode} · ${sizeText} · ${info.items} ítems · ${info.recipes} recetas · ${info.scenes} escenas · ${info.objects} objetos · ${info.versions} versión(es)${stats ? ` · récord: días ${stats.record?.daysSurvived ?? 0}` : ''}.`, { info });
      return;
    }
    if (sub === 'export' || sub === 'exportar') {
      if (!studio || typeof studio.exportProject !== 'function') { err('Studio no está disponible para exportar el proyecto.'); return; }
      studio.exportProject();
      ok('Proyecto .probon exportado.', { changed: { export: 'probon' } });
      return;
    }
    if (sub === 'delete') {
      if (!nameArg) { err(`Falta el nombre. Uso: ${commandUsage('project')}`); return; }
      const entry = findProject(nameArg);
      if (!entry) { this.consoleConfirm = null; err(`No hay ningún proyecto «${nameArg}». Usa project list.`); return; }
      const confirm = this.consoleConfirm;
      if (!confirm || confirm.id !== entry.id || confirm.line !== line) {
        this.consoleConfirm = { line, id: entry.id, name: entry.name };
        ok(`¿Borrar el proyecto «${entry.name}»? Repite «${line}» para confirmar.`);
        return;
      }
      this.consoleConfirm = null;
      const wasActive = library.activeId() === entry.id;
      if (!library.remove(entry.id)) { err(library.lastError || 'No se pudo borrar el proyecto.'); return; }
      if (studio) {
        if (wasActive) {
          const nextId = library.activeId();
          if (typeof studio._bindProject === 'function') studio._bindProject(nextId || '');
          if (nextId && typeof studio.openActiveProject === 'function') {
            studio.openActiveProject();
            const nextEntry = typeof library.get === 'function' ? library.get(nextId) : null;
            ok(`Proyecto «${entry.name}» borrado; ahora está activo «${nextEntry ? nextEntry.name : nextId}».`);
          } else {
            studio.projectName = 'Void2D';
            if (studio.history && typeof studio.history.seed === 'function') studio.history.seed('Sin proyectos');
            if (typeof studio.onLive === 'function') studio.onLive();
            ok(`Proyecto «${entry.name}» borrado; no quedan proyectos guardados.`);
          }
        } else {
          studio.projects = library.list();
          ok(`Proyecto «${entry.name}» borrado.`);
        }
        return;
      }
      ok(`Proyecto «${entry.name}» borrado.`);
      return;
    }
    err(`Uso: ${commandUsage('project')}`);
  }

  _consoleHistoryCmd(cmd, ok, err) {
    const studio = this.getStudio ? this.getStudio() : null;
    const fn = cmd === 'redo' ? 'redo' : 'undo';
    if (!studio || typeof studio[fn] !== 'function') {
      err('El historial global vive en Studio; ábrelo y vuelve a intentarlo.');
      return;
    }
    let done = false;
    try { done = !!studio[fn](); } catch (e) { err(`No se pudo ${fn === 'undo' ? 'deshacer' : 'rehacer'}: ${e.message}`); return; }
    if (done) ok(fn === 'undo' ? 'Cambio deshecho.' : 'Cambio rehecho.');
    else err(fn === 'undo' ? 'Nada que deshacer.' : 'Nada que rehacer.');
  }

  _consoleTab(words, ok, err) {
    const raw = words.slice(1).join(' ').trim();
    if (!raw) { err(`Falta la pestaña. Uso: ${commandUsage('tab')}`); return; }
    const norm = this._consoleNorm(raw);
    const aliases = {
      map: 'mapa', mapa: 'mapa', data: 'datos', datos: 'datos', rig: 'rig',
      animacion: 'anim', anim: 'anim', animation: 'anim', ui: 'ui', interfaz: 'ui',
      particulas: 'particulas', particles: 'particulas', fisica: 'fisica', fisicas: 'fisica', physics: 'fisica',
      script: 'script', scripts: 'script', importar: 'importar', import: 'importar',
      consola: 'consola', console: 'consola', perfil: 'perfil', profile: 'perfil',
      inspector: 'inspector',
    };
    const id = aliases[norm] || norm;
    if (!CONSOLE_TAB_IDS.includes(id)) {
      err(`Pestaña desconocida: ${raw}. Válidas: ${CONSOLE_TAB_IDS.join(', ')}.`);
      return;
    }
    if (typeof this.showTab !== 'function') { err('El editor no puede abrir pestañas ahora mismo.'); return; }
    this.showTab(id);
    const label = (EDITOR_TABS.find(([tid]) => tid === id) || [id, id])[1];
    ok(`Pestaña abierta: ${label}.`);
  }

  // Captura el siguiente frame del juego (el render ocurre antes de los
  // listeners de frame) y la descarga como PNG.
  _consoleShot(words, ok, err) {
    const engine = this.engine;
    const canvas = engine?.canvas || engine?.renderer?.canvas || null;
    if (!canvas || typeof canvas.toDataURL !== 'function') { err('No hay canvas del juego para capturar.'); return; }
    if (!engine || typeof engine.addFrameListener !== 'function') { err('El motor no permite capturar el frame.'); return; }
    const rawName = words.slice(1).join(' ').trim();
    const clean = rawName.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 60);
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const file = `${(clean || `void2d-${stamp}`).replace(/\.png$/i, '')}.png`;
    let done = false;
    const listener = () => {
      if (done) return;
      done = true;
      const list = engine.frameListeners;
      if (Array.isArray(list)) {
        const idx = list.indexOf(listener);
        if (idx >= 0) list.splice(idx, 1);
      }
      let url = '';
      try { url = canvas.toDataURL('image/png'); } catch (e) { err(`No se pudo capturar: ${e.message}`); return; }
      if (typeof url !== 'string' || !url.startsWith('data:image/') || url.length < 32) {
        err('El canvas aún no tiene imagen; prueba cuando el juego esté visible.');
        return;
      }
      try {
        if (typeof document !== 'undefined') {
          const a = document.createElement('a');
          a.href = url;
          a.download = file;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      } catch (e) { err(`No se pudo descargar la captura: ${e.message}`); return; }
      const kb = Math.max(1, Math.round((url.length * 3) / 4 / 1024));
      ok(`Captura guardada: ${file} (${kb} KB).`);
      if (typeof this.onToast === 'function') this.onToast(`Captura guardada: ${file}`);
    };
    engine.addFrameListener(listener);
    ok(`Capturando el siguiente frame en «${file}»…`);
  }

  // Captura el viewport del juego en el siguiente frame: el mundo con el HUD
  // (o sólo el escenario con la opción «escenario») y lo guarda como PNG.
  _consoleCapture(words, ok, err) {
    const usage = commandUsage('capture');
    const parsed = parseCaptureCommand(words);
    if (!parsed.ok) { err(parsed.error || `Uso: ${usage}`); return; }
    const engine = this.engine;
    const canvas = engine?.canvas || engine?.renderer?.canvas || null;
    const width = canvas ? (Number(canvas.clientWidth) || Number(canvas.width) || 0) : 0;
    const height = canvas ? (Number(canvas.clientHeight) || Number(canvas.height) || 0) : 0;
    if (!canvas || typeof canvas.toDataURL !== 'function' || !engine || typeof engine.addFrameListener !== 'function' || !(width > 0 && height > 0)) {
      err(`El canvas del juego aún no está listo. Uso: ${usage}`);
      return;
    }
    const file = captureFileName(parsed.name);
    const modeLabel = parsed.mode === 'escenario' ? 'solo el escenario' : 'el mundo con el HUD';
    const runner = typeof this.captureRunner === 'function' ? this.captureRunner : captureViewportPng;
    let done = false;
    const finish = (result) => {
      if (!result || typeof result.dataUrl !== 'string' || !result.dataUrl.startsWith('data:image/') || result.dataUrl.length < 32) {
        err('El canvas aún no tiene imagen; prueba cuando el juego esté visible.');
        return;
      }
      try {
        if (typeof document !== 'undefined') {
          const a = document.createElement('a');
          a.href = result.dataUrl;
          a.download = file;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      } catch (e) { err(`No se pudo descargar la captura: ${e.message}`); return; }
      const sizeText = formatFileSize(dataUrlSize(result.dataUrl));
      ok(`Captura guardada: ${file} (${sizeText}).`);
      if (result.fallback && parsed.mode !== 'escenario') {
        this._log('Aviso: el navegador no pudo componer el HUD; se guardó solo el escenario.', 'err');
      }
      if (typeof this.onToast === 'function') this.onToast(`Captura guardada: ${file} (${sizeText})`);
    };
    const fail = (e) => {
      const message = String(e?.message || e || 'error desconocido').replace(/\.$/, '');
      err(`No se pudo capturar el viewport: ${message}. Uso: ${usage}`);
    };
    const listener = () => {
      if (done) return;
      done = true;
      const list = engine.frameListeners;
      if (Array.isArray(list)) {
        const idx = list.indexOf(listener);
        if (idx >= 0) list.splice(idx, 1);
      }
      try {
        const pending = runner({
          canvas,
          doc: typeof document !== 'undefined' ? document : null,
          win: typeof window !== 'undefined' ? window : null,
          width, height, mode: parsed.mode,
        });
        if (pending && typeof pending.then === 'function') pending.then(finish, fail);
        else finish(pending);
      } catch (e) { fail(e); }
    };
    engine.addFrameListener(listener);
    ok(`Capturando ${modeLabel} en «${file}»…`);
  }

  // ---------- Consola: entidades ECS ----------
  _consoleEntityIds(tipo = '') {
    const game = this.game;
    const ecs = game && game.ecs;
    if (!ecs || !ecs.alive) return [];
    const t = this._consoleNorm(tipo);
    if (!t || t === 'todos' || t === 'todas' || t === 'all') {
      if (typeof ecs.query === 'function') {
        try {
          const list = ecs.query([]);
          const ids = [];
          for (let i = 0; i < list.length; i++) if (ecs.alive[list[i]]) ids.push(list[i]);
          return ids;
        } catch (e) { /* recorre todas */ }
      }
      const ids = [];
      for (let id = 1; id <= (ecs.maxEntities || 0); id++) if (ecs.alive[id]) ids.push(id);
      return ids;
    }
    if (t === 'jugador' || t === 'jugadores' || t === 'player' || t === 'players') {
      return ecs.alive[game.playerId] ? [game.playerId] : [];
    }
    let comp = '';
    if (t === 'colono' || t === 'colonos' || t === 'colonist' || t === 'colonists') comp = 'colonist';
    else if (t === 'limo' || t === 'limos' || t === 'slime' || t === 'slimes' || t === 'enemigo' || t === 'enemigos' || t === 'enemy' || t === 'enemies') comp = 'enemy';
    else if (t === 'recurso' || t === 'recursos' || t === 'resource' || t === 'resources') comp = 'resource';
    else if (t === 'edificio' || t === 'edificios' || t === 'building' || t === 'buildings') comp = 'building';
    else if (t === 'actor' || t === 'actores' || t === 'actors') comp = 'actor';
    else return null;
    if (typeof ecs.hasComponent === 'function' && !ecs.hasComponent(comp)) return [];
    if (typeof ecs.query !== 'function') return [];
    const ids = [];
    const list = ecs.query([comp]);
    for (let i = 0; i < list.length; i++) if (ecs.alive[list[i]]) ids.push(list[i]);
    return ids;
  }

  _consoleEntityKind(id) {
    const game = this.game;
    const ecs = game && game.ecs;
    if (!ecs || !ecs.alive || !ecs.alive[id]) return '';
    const has = (name) => (typeof ecs.has === 'function' ? ecs.has(id, name) : false);
    if (id === game.playerId) return 'jugador';
    if (has('colonist')) return 'colono';
    if (has('enemy')) return 'limo';
    if (has('building')) return 'edificio';
    if (has('resource')) return 'recurso';
    if (has('actor')) return 'actor';
    return 'entidad';
  }

  _consoleEnt(words, ok, err) {
    const sub = String(words[1] || '').toLowerCase();
    const game = this.game;
    const ecs = game && game.ecs;
    if (!ecs || !ecs.alive) { err('El ECS del juego no está listo.'); return; }
    if (!sub || sub === 'list') {
      const tipo = words.slice(2).join(' ').trim();
      const ids = this._consoleEntityIds(tipo);
      if (ids === null) {
        err(`Tipo desconocido: ${tipo}. Usa colono, limo, recurso, edificio, actor, jugador o todos.`);
        return;
      }
      if (!ids.length) { ok(tipo ? `No hay entidades de tipo «${tipo}».` : 'No hay entidades vivas.'); return; }
      const tcomp = ecs.components && typeof ecs.components.get === 'function' ? ecs.components.get('transform') : null;
      const hcomp = ecs.components && typeof ecs.components.get === 'function' ? ecs.components.get('health') : null;
      const max = 40;
      for (const id of ids.slice(0, max)) {
        const kind = this._consoleEntityKind(id);
        const pos = tcomp ? ` · (${Math.floor((tcomp.x[id] || 0) / FP)},${Math.floor((tcomp.y[id] || 0) / FP)})` : '';
        const vida = hcomp && typeof ecs.has === 'function' && ecs.has(id, 'health') ? ` · vida ${hcomp.hp[id]}/${hcomp.maxHp[id]}` : '';
        ok(`${id} · ${kind}${pos}${vida}`);
      }
      if (ids.length > max) ok(`… y ${ids.length - max} más (${ids.length} en total).`);
      return;
    }
    if (sub === 'spawn') {
      const tipo = this._consoleNorm(words[2]);
      if (!tipo) { err(`Falta el tipo. Uso: ${commandUsage('ent')}`); return; }
      const xe = words[3], ye = words[4];
      const hasCoords = xe !== undefined && ye !== undefined;
      let tx = NaN, ty = NaN;
      if (hasCoords) {
        tx = Number(String(xe).replace(',', '.'));
        ty = Number(String(ye).replace(',', '.'));
        if (!Number.isFinite(tx) || !Number.isFinite(ty)) { err('Las coordenadas deben ser números (x y).'); return; }
        tx = Math.round(tx); ty = Math.round(ty);
      }
      const esColono = tipo === 'colono' || tipo === 'colonos' || tipo === 'colonist' || tipo === 'colonists';
      const esLimo = tipo === 'limo' || tipo === 'limos' || tipo === 'slime' || tipo === 'slimes' || tipo === 'enemigo' || tipo === 'enemigos' || tipo === 'enemy' || tipo === 'enemies';
      if (!esColono && !esLimo) { err(`Tipo desconocido: ${words[2]}. Usa colono o limo.`); return; }
      if (esColono) {
        let x = tx, y = ty;
        if (!hasCoords) {
          const p = game._entityTile ? game._entityTile(game.playerId) : null;
          const spot = p && typeof game._findFreeTileNear === 'function' ? game._findFreeTileNear(p.tx, p.ty, 1, 3) : null;
          if (!spot) { err('No hay casilla libre cerca del jugador.'); return; }
          x = spot.tx; y = spot.ty;
        } else if (isSolidTile(game.world.tileForPhysics(tx, ty)) || (game.occupancy && game.occupancy.has(`${tx},${ty}`))) {
          err(`La casilla (${tx},${ty}) es sólida u ocupada.`);
          return;
        }
        if (typeof game._createColonist !== 'function') { err('El juego no puede crear colonos ahora.'); return; }
        const id = game._createColonist(Math.round((x + 0.5) * FP), Math.round((y + 0.5) * FP));
        if (!id) { err('No se pudo crear el colono.'); return; }
        ok(`Colono creado: ${id} en (${x},${y}).`);
        return;
      }
      if (hasCoords) {
        if (typeof game._spawnEnemyAt !== 'function') { err('El juego no puede crear limos en una casilla.'); return; }
        const id = game._spawnEnemyAt(tx, ty);
        if (!id) { err(`No se pudo crear el limo en (${tx},${ty}): casilla sólida u ocupada.`); return; }
        ok(`Limo creado: ${id} en (${tx},${ty}).`);
        return;
      }
      if (typeof game._spawnEnemyNearPlayer !== 'function') { err('El juego no puede crear limos ahora.'); return; }
      const id = game._spawnEnemyNearPlayer();
      if (!id) { err('No se pudo crear el limo cerca del jugador; prueba ent spawn limo <x> <y>.'); return; }
      const t = ecs.components && typeof ecs.components.get === 'function' ? ecs.components.get('transform') : null;
      const at = t ? ` en (${Math.floor((t.x[id] || 0) / FP)},${Math.floor((t.y[id] || 0) / FP)})` : '';
      ok(`Limo creado: ${id}${at}.`);
      return;
    }
    if (sub === 'remove') {
      const id = parseInt(words[2], 10);
      if (!Number.isFinite(id) || id <= 0) { err(`Uso: ${commandUsage('ent')}`); return; }
      if (!ecs.alive[id]) { err(`Entidad ${id} no está viva.`); return; }
      if (id === game.playerId) { err('No se puede quitar al jugador; usa player hp <valor>.'); return; }
      if (game.buildings && typeof game.buildings.has === 'function' && game.buildings.has(id)) {
        if (typeof game._removeBuilding !== 'function') { err('No se puede quitar el edificio ahora.'); return; }
        game._removeBuilding(id);
        ok(`Edificio ${id} quitado.`);
        return;
      }
      if (typeof ecs.has === 'function' && ecs.has(id, 'resource') && typeof game._removeResourceEntity === 'function') {
        game._removeResourceEntity(id);
        ok(`Recurso ${id} quitado.`);
        return;
      }
      const kind = this._consoleEntityKind(id) || 'entidad';
      if (Array.isArray(game.colonistIds)) game.colonistIds = game.colonistIds.filter((x) => x !== id);
      if (game.colonistNames && typeof game.colonistNames.delete === 'function') game.colonistNames.delete(id);
      if (game.colonistPaths && typeof game.colonistPaths.delete === 'function') game.colonistPaths.delete(id);
      if (game.elderId === id) game.elderId = 0;
      if (game.flashEntities && typeof game.flashEntities.delete === 'function') game.flashEntities.delete(id);
      if (game.inspectedId === id) game.inspectedId = 0;
      ecs.destroy(id);
      game._hudDirty = true;
      ok(`${kind.charAt(0).toUpperCase() + kind.slice(1)} ${id} quitado.`);
      return;
    }
    if (sub === 'get') {
      const id = parseInt(words[2], 10);
      if (!Number.isFinite(id) || id <= 0) { err(`Uso: ${commandUsage('ent')}`); return; }
      if (!ecs.alive[id]) { err(`Entidad ${id} no está viva.`); return; }
      ok(`Entidad ${id} (${this._consoleEntityKind(id)}): ${this.describeEntity(id)}`);
      return;
    }
    if (sub === 'set') {
      const id = parseInt(words[2], 10);
      const propRaw = words[3];
      const valueRaw = words.slice(4).join(' ');
      if (!Number.isFinite(id) || id <= 0 || !propRaw || valueRaw === '') { err(`Uso: ${commandUsage('ent')}`); return; }
      if (!ecs.alive[id]) { err(`Entidad ${id} no está viva.`); return; }
      const prop = this._consoleNorm(propRaw);
      const num = Number(String(valueRaw).replace(',', '.'));
      const has = (name) => (typeof ecs.has === 'function' ? ecs.has(id, name) : false);
      const comp = (name) => (ecs.components && typeof ecs.components.get === 'function' ? ecs.components.get(name) : null);
      const setField = (name, field, value) => {
        const c = comp(name);
        if (!c || !c.arrays || !c.arrays[field]) return false;
        c.arrays[field][id] = value;
        return true;
      };
      const badNum = () => err(`Valor inválido para ${propRaw}: ${valueRaw}.`);
      if (prop === 'vida' || prop === 'hp' || prop === 'salud') {
        if (!has('health')) { err(`La entidad ${id} no tiene salud.`); return; }
        if (!Number.isFinite(num)) { badNum(); return; }
        const hc = comp('health');
        const maxHp = hc ? Number(hc.maxHp[id]) : 0;
        let hp = Math.max(0, Math.round(num));
        if (Number.isFinite(maxHp) && maxHp > 0) hp = Math.min(hp, maxHp);
        setField('health', 'hp', hp);
        if (id === game.playerId) game._hudDirty = true;
        ok(`Entidad ${id}: vida = ${hp}/${maxHp > 0 ? maxHp : '?'}.`);
        return;
      }
      if (prop === 'maxhp' || prop === 'vidamax' || prop === 'vidamaxima' || prop === 'saludmax') {
        if (!has('health')) { err(`La entidad ${id} no tiene salud.`); return; }
        if (!Number.isFinite(num)) { badNum(); return; }
        const maxHp = Math.max(1, Math.round(num));
        setField('health', 'maxHp', maxHp);
        if (id === game.playerId) game._hudDirty = true;
        ok(`Entidad ${id}: vida máxima = ${maxHp}.`);
        return;
      }
      if (prop === 'x' || prop === 'y') {
        if (!has('transform')) { err(`La entidad ${id} no tiene posición.`); return; }
        if (!Number.isFinite(num)) { badNum(); return; }
        const fixed = Math.round(num * FP);
        setField('transform', prop, fixed);
        ok(`Entidad ${id}: ${prop} = ${num} (${fixed} fijos).`);
        return;
      }
      if (prop === 'energia' || prop === 'energy') {
        if (id !== game.playerId) { err('La energía es del jugador; usa el id del jugador.'); return; }
        if (!Number.isFinite(num)) { badNum(); return; }
        game.playerEnergy = Math.max(0, Math.min(100, Math.round(num)));
        game._hudDirty = true;
        ok(`Jugador: energía = ${game.playerEnergy}.`);
        return;
      }
      if (prop === 'hambre' || prop === 'hunger') {
        if (id !== game.playerId) { err('El hambre es del jugador; usa el id del jugador.'); return; }
        if (!Number.isFinite(num)) { badNum(); return; }
        game.playerHunger = Math.max(0, Math.min(100, Math.round(num)));
        game._hudDirty = true;
        ok(`Jugador: hambre = ${game.playerHunger}.`);
        return;
      }
      if (prop === 'frame' || prop === 'sprite') {
        if (!has('sprite')) { err(`La entidad ${id} no tiene sprite.`); return; }
        const frameName = String(valueRaw).trim();
        const frames = this.engine && this.engine.atlas ? this.engine.atlas.frames : null;
        if (!frames || !frameName || !frames[frameName]) { err(`Frame desconocido: ${frameName}.`); return; }
        const fid = this.engine.atlas.frameId(frameName);
        setField('sprite', 'frame', fid);
        ok(`Entidad ${id}: frame = ${frameName}.`);
        return;
      }
      if (prop === 'solid' || prop === 'solido') {
        if (!has('collider')) { err(`La entidad ${id} no tiene collider.`); return; }
        const v = this._consoleNorm(valueRaw);
        const solid = ['1', 'true', 'si', 'yes', 'on'].includes(v) ? 1 : ['0', 'false', 'no', 'off'].includes(v) ? 0 : -1;
        if (solid < 0) { err(`Valor inválido para ${propRaw}: ${valueRaw} (usa 0/1 o si/no).`); return; }
        setField('collider', 'solid', solid);
        ok(`Entidad ${id}: sólido = ${solid ? 'sí' : 'no'}.`);
        return;
      }
      const parts = String(propRaw).split('.');
      if (parts.length === 2) {
        const cname = parts[0].trim();
        const field = parts[1].trim();
        const components = ecs.components;
        const known = components && typeof components.has === 'function' ? components.has(cname) : false;
        if (!known) { err(`Componente desconocido: ${cname}.`); return; }
        if (!has(cname)) { err(`La entidad ${id} no tiene el componente ${cname}.`); return; }
        const c = comp(cname);
        const spec = c && Array.isArray(c.specs) ? c.specs.find((s) => s.field === field) : null;
        if (!spec) { err(`Campo desconocido: ${cname}.${field}.`); return; }
        if (!Number.isFinite(num)) { badNum(); return; }
        const value = spec.type === 'f32' ? num : Math.trunc(num);
        setField(cname, field, value);
        if (cname === 'health' || cname === 'transform') game._hudDirty = true;
        ok(`Entidad ${id}: ${cname}.${field} = ${value}.`);
        return;
      }
      err(`Propiedad desconocida: ${propRaw}. Usa vida, maxhp, x, y, energia, hambre, frame, solid o componente.campo.`);
      return;
    }
    err(`Uso: ${commandUsage('ent')}`);
  }

  // ---------- Consola: mapa ----------
  _consoleMap(words, ok, err, ctx = null) {
    const world = this.game && this.game.world;
    if (!world || typeof world.setTile !== 'function') { err('El mundo del juego no está listo.'); return; }
    const sub = String(words[1] || '').toLowerCase();
    if (ctx) {
      if (sub === 'info' || sub === 'casilla') { mapInfo(ctx, words[2], words[3]); return; }
      if (sub === 'autotile' || sub === 'autotiling') { mapAutotile(ctx, words.slice(2)); return; }
      if (sub === 'wang') { mapWang(ctx, words.slice(2)); return; }
      if (sub === 'building' || sub === 'edificio') { mapBuilding(ctx, words.slice(2)); return; }
    }
    const intArg = (v) => {
      const n = Number(String(v ?? '').replace(',', '.'));
      return Number.isFinite(n) ? Math.round(n) : NaN;
    };
    const loadChunk = (tx, ty) => {
      if (this.engine && this.engine.stream && typeof this.engine.stream.primeSync === 'function') this.engine.stream.primeSync(tx, ty, 0);
    };
    const tileName = (id) => (TILE_DEFS[id] ? TILE_DEFS[id].name : String(id));
    if (sub === 'tile') {
      const tx = intArg(words[2]);
      const ty = intArg(words[3]);
      const name = words.slice(4).join(' ').trim();
      if (!Number.isFinite(tx) || !Number.isFinite(ty) || !name) { err(`Uso: ${commandUsage('map')}`); return; }
      const id = parseTileName(name);
      if (id < 0) { err(`Tile desconocido: «${name}». Válidos: ${TILE_SUGGESTIONS.join(', ')}.`); return; }
      world.setTile(tx, ty, id);
      loadChunk(tx, ty);
      this.game._hudDirty = true;
      this.onMapEdit?.({ tool: 'console', tx, ty, action: 'tile' });
      ok(`Tile (${tx},${ty}) = ${tileName(id)}.`, { changed: { map: 'tile', tx, ty, tile: id } });
      return;
    }
    if (sub === 'erase') {
      const tx = intArg(words[2]);
      const ty = intArg(words[3]);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) { err(`Uso: ${commandUsage('map')}`); return; }
      if (typeof world.resetTile !== 'function') { err('El mundo no puede borrar tiles ahora.'); return; }
      world.resetTile(tx, ty);
      loadChunk(tx, ty);
      this.game._hudDirty = true;
      this.onMapEdit?.({ tool: 'console', tx, ty, action: 'erase' });
      const got = typeof world.getTile === 'function' ? world.getTile(tx, ty) : -1;
      ok(`Casilla (${tx},${ty}) regenerada: ${got >= 0 ? tileName(got) : 'terreno procedural'}.`, { changed: { map: 'erase', tx, ty, tile: got } });
      return;
    }
    if (sub === 'fill') {
      const x1 = intArg(words[2]), y1 = intArg(words[3]), x2 = intArg(words[4]), y2 = intArg(words[5]);
      const name = words.slice(6).join(' ').trim();
      if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2) || !name) { err(`Uso: ${commandUsage('map')}`); return; }
      const id = parseTileName(name);
      if (id < 0) { err(`Tile desconocido: «${name}». Válidos: ${TILE_SUGGESTIONS.join(', ')}.`); return; }
      const xa = Math.min(x1, x2), xb = Math.max(x1, x2);
      const ya = Math.min(y1, y2), yb = Math.max(y1, y2);
      const count = (xb - xa + 1) * (yb - ya + 1);
      if (count > 4096) { err(`El área es demasiado grande (${count} casillas; máx. 4096).`); return; }
      for (let ty = ya; ty <= yb; ty++) for (let tx = xa; tx <= xb; tx++) world.setTile(tx, ty, id);
      loadChunk(xa, ya);
      this.game._hudDirty = true;
      this.onMapEdit?.({ tool: 'console', tx: xa, ty: ya, action: 'fill' });
      ok(`Rellenadas ${count} casillas (${xa},${ya})–(${xb},${yb}) con ${tileName(id)}.`, { changed: { map: 'fill', from: [xa, ya], to: [xb, yb], tile: id, count } });
      return;
    }
    err(`Uso: ${commandUsage('map')}`);
  }

  // ---------- Consola: jugador ----------
  _consolePlayer(words, ok, err) {
    const game = this.game;
    const ecs = game && game.ecs;
    const sub = String(words[1] || 'get').toLowerCase();
    const alive = !!(ecs && ecs.alive && ecs.alive[game.playerId]);
    if (sub === 'get') {
      const hp = ecs && ecs.components && typeof ecs.components.get === 'function' ? ecs.components.get('health') : null;
      const hpNow = alive && hp ? hp.hp[game.playerId] : 0;
      const hpMax = alive && hp ? hp.maxHp[game.playerId] : 0;
      const p = alive && typeof game._entityTile === 'function' ? game._entityTile(game.playerId) : { tx: 0, ty: 0 };
      const level = Number(game.playerLevel) || 1;
      const exp = Math.max(0, Math.trunc(Number(game.playerExp) || 0));
      const energy = Math.round(Number(game.playerEnergy) || 0);
      const hunger = Math.round(Number(game.playerHunger) || 0);
      ok(`Jugador: vida ${hpNow}/${hpMax} · energía ${energy} · hambre ${hunger} · posición (${p.tx},${p.ty}) · nivel ${level} · exp ${exp}.`);
      return;
    }
    if (sub === 'hp') {
      const raw = words[2];
      const v = Number(String(raw ?? '').replace(',', '.'));
      if (raw === undefined || raw === '' || !Number.isFinite(v)) { err(`Falta la vida. Uso: ${commandUsage('player')}`); return; }
      const hp = ecs && ecs.components && typeof ecs.components.get === 'function' ? ecs.components.get('health') : null;
      if (!alive || !hp) { err('El jugador no tiene salud ahora mismo.'); return; }
      const maxHp = Math.max(1, Number(hp.maxHp[game.playerId]) || 100);
      const value = Math.max(0, Math.min(maxHp, Math.round(v)));
      hp.hp[game.playerId] = value;
      game._hudDirty = true;
      ok(`Vida del jugador: ${value}/${maxHp}.`);
      return;
    }
    if (sub === 'exp') {
      const raw = words[2];
      const delta = Number(String(raw ?? '').replace(',', '.'));
      if (raw === undefined || raw === '' || !Number.isFinite(delta)) { err(`Falta la experiencia. Uso: ${commandUsage('player')}`); return; }
      const n = Math.trunc(delta);
      const beforeLevel = Number(game.playerLevel) || 1;
      const beforeExp = Math.max(0, Math.trunc(Number(game.playerExp) || 0));
      let afterExp = beforeExp;
      if (typeof game.addPlayerExp === 'function') {
        const r = game.addPlayerExp(n);
        afterExp = Math.max(0, Math.trunc(Number(r) || Number(game.playerExp) || 0));
      } else {
        afterExp = Math.max(0, beforeExp + n);
        game.playerExp = afterExp;
        game.playerLevel = 1 + Math.floor(afterExp / 100);
        game._hudDirty = true;
      }
      const afterLevel = Number(game.playerLevel) || 1;
      const up = afterLevel > beforeLevel ? ` · ¡nivel ${afterLevel}!` : '';
      ok(`Experiencia: ${n >= 0 ? '+' : ''}${n} → ${afterExp} · nivel ${afterLevel}${up}.`);
      return;
    }
    err(`Uso: ${commandUsage('player')}`);
  }

  // ---------- Consola: sonido ----------
  _consoleVolume(words, ok, err) {
    const chanRaw = words[1];
    const valRaw = words[2];
    if (chanRaw === undefined || valRaw === undefined) { err(`Uso: ${commandUsage('volume')}`); return; }
    const kind = resolveAudioChannel(chanRaw);
    if (!kind) { err(`Canal desconocido: ${chanRaw}. Usa master, musica, sfx, ui o ambiente.`); return; }
    const v = Number(String(valRaw).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 1) { err(`Volumen fuera de rango (0..1). Uso: ${commandUsage('volume')}`); return; }
    if (!this.audio || typeof this.audio.setVolume !== 'function') { err('El audio no está disponible en este momento.'); return; }
    this.audio.setVolume(kind, v);
    if (kind === 'master') this.consoleMuted = v === 0;
    ok(`Volumen de ${AUDIO_CHANNEL_LABELS[kind] || kind}: ${v.toFixed(2)}.`);
  }

  _consoleMute(ok, err) {
    if (!this.audio || typeof this.audio.setVolume !== 'function') { err('El audio no está disponible en este momento.'); return; }
    if (this.consoleMuted) {
      let prev = Number(this.consoleMuteVolume);
      if (!Number.isFinite(prev) || prev <= 0) prev = 0.78;
      const value = Math.max(0.01, Math.min(1, prev));
      this.audio.setVolume('master', value);
      this.consoleMuted = false;
      ok(`Sonido restaurado (volumen general ${value.toFixed(2)}).`);
      return;
    }
    const cur = this.audio.volumes ? Number(this.audio.volumes.master) : NaN;
    this.consoleMuteVolume = Number.isFinite(cur) && cur > 0 ? cur : 0.78;
    this.audio.setVolume('master', 0);
    this.consoleMuted = true;
    ok('Sonido silenciado.');
  }

  describeEntity(id) {
    const ecs = this.engine.ecs;
    const parts = [];
    for (const [name, comp] of ecs.components) {
      if (!(ecs.masks[id] & comp.bit)) continue;
      parts.push(`${name}(${comp.specs.map((s) => `${s.field}=${fmt(comp.arrays[s.field][id])}`).join(' ')})`);
    }
    return parts.join(' ');
  }

  runSpriteStress(n = 10000) {
    this.clearStress();
    const max = Math.min(n, 14000);
    const cols = Math.ceil(Math.sqrt(max));
    const spacing = 0.27;
    const cam = this.engine.camera;
    const total = Math.min(max, 14000);
    const rows = Math.ceil(total / cols);
    const x0 = cam.x - (cols * spacing) / 2;
    const y0 = cam.y - (rows * spacing) / 2;
    let made = 0;
    for (let i = 0; i < total; i++) {
      const cx = i % cols, cy = Math.floor(i / cols);
      const id = this.engine.spawnSprite({
        x: x0 + cx * spacing, y: y0 + cy * spacing, frame: 'item_wood',
        layer: 2, alpha: 190, unlit: 1, shadow: 0, outline: 0, glow: 0.25,
      });
      if (id) { this.stressIds.push(id); made++; }
    }
    this.onToast(`Stress: ${made} sprites creados en un batch; draw calls y perfil en Perfil.`);
    this.game._hudDirty = true;
    return made;
  }

  clearStress() {
    for (const id of this.stressIds) if (this.engine.ecs.alive[id]) this.engine.ecs.destroy(id);
    this.stressIds = [];
    this.onToast('Stress de sprites eliminado.');
  }

  // ---------- Perfil ----------
  _buildProfileTab() {
    if (this.statsResetTimer) {
      clearTimeout(this.statsResetTimer);
      this.statsResetTimer = null;
    }
    this.statsResetPending = false;
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Perfilador del motor</h3>
        <div id="profileReport" class="log-list" style="max-height:260px"></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="profRefresh" data-focusable>Actualizar</button>
          <button type="button" class="btn ghost small" id="profStress" data-focusable>Stress 10k sprites</button>
          <button type="button" class="btn ghost small" id="profClear" data-focusable>Limpiar stress</button>
        </div>
      </div>
      <div class="editor-section">
        <h3>Sesión de rendimiento reproducible</h3>
        <div id="perfSessionStatus" class="log-list" style="max-height:200px"></div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="perfRun" data-focusable>Medir rendimiento</button>
          <button type="button" class="btn ghost small" id="perfStop" data-focusable>Detener</button>
          <button type="button" class="btn ghost small" id="perfExport" data-focusable>Exportar informe</button>
          <input type="file" id="perfImport" accept=".json,application/json" multiple aria-label="Comparar informes de rendimiento">
        </div>
        <div id="perfCompare" class="log-list" style="max-height:220px"></div>
        <p class="muted">Semilla fija ${PERF_SESSION_SEED}, calentamiento ${PERF_SESSION_WARMUP_S} s y ${PERF_SESSION_DURATION_S} s por fase: 10 000 sprites, cambios de escena y ciclos de carga. Se contrasta con ${PERF_FPS_TARGET} FPS y ${PERF_DRAW_CALL_BUDGET} llamadas de dibujo en Android, iPhone y portátil; lo que falte se marca sin medir.</p>
      </div>
      <div class="editor-section">
        <h3>Estadísticas del proyecto</h3>
        <div id="sessionStats" class="log-list" style="max-height:190px"></div>
        <p class="muted">Se guardan por proyecto. Cada partida nueva empieza desde cero sin borrar el récord.</p>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="statsReset" data-focusable aria-label="Poner las estadísticas a cero">Poner a cero</button>
        </div>
      </div>
      <div class="editor-section">
        <h3>Telemetría de sesión</h3>
        <div id="telemetry" class="log-list" style="max-height:150px"></div>
      </div>
    `;
    this.bodyEl.querySelector('#profRefresh')?.addEventListener('click', () => this.renderProfile());
    this.bodyEl.querySelector('#profStress')?.addEventListener('click', () => { this.runSpriteStress(10000); this.renderProfile(); });
    this.bodyEl.querySelector('#profClear')?.addEventListener('click', () => { this.clearStress(); this.renderProfile(); });
    this.bodyEl.querySelector('#perfRun')?.addEventListener('click', () => { this.startPerfSession(); });
    this.bodyEl.querySelector('#perfStop')?.addEventListener('click', () => { this.stopPerfSession(); });
    this.bodyEl.querySelector('#perfExport')?.addEventListener('click', () => { this.exportPerfReport(); });
    const perfImport = this.bodyEl.querySelector('#perfImport');
    perfImport?.addEventListener('change', () => {
      const files = Array.from(perfImport.files || []);
      if (!files.length) return;
      const readFile = (file) => (file && typeof file.text === 'function'
        ? file.text()
        : new Promise((resolve, reject) => {
          if (typeof FileReader === 'undefined') { reject(new Error('No se puede leer el archivo.')); return; }
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
          reader.readAsText(file);
        }));
      Promise.all(files.map(readFile)).then((texts) => {
        for (const text of texts) this._importPerfReportsText(text);
        perfImport.value = '';
      }).catch((err) => {
        this.perfImportError = String(err?.message || err || 'error');
        this.onToast(`No se pudo leer el informe: ${this.perfImportError}`);
        this._renderPerfSection();
      });
    });
    const resetBtn = this.bodyEl.querySelector('#statsReset');
    resetBtn?.addEventListener('click', () => {
      if (!this.statsResetPending) {
        this.statsResetPending = true;
        resetBtn.textContent = '¿Seguro? Pulsa otra vez';
        resetBtn.classList.add('confirm');
        resetBtn.setAttribute('aria-label', 'Confirmar: poner las estadísticas a cero');
        if (this.statsResetTimer) clearTimeout(this.statsResetTimer);
        this.statsResetTimer = setTimeout(() => {
          this.statsResetPending = false;
          this.statsResetTimer = null;
          if (resetBtn.isConnected) {
            resetBtn.textContent = 'Poner a cero';
            resetBtn.classList.remove('confirm');
            resetBtn.setAttribute('aria-label', 'Poner las estadísticas a cero');
          }
        }, 5000);
        return;
      }
      if (this.statsResetTimer) {
        clearTimeout(this.statsResetTimer);
        this.statsResetTimer = null;
      }
      this.statsResetPending = false;
      resetBtn.textContent = 'Poner a cero';
      resetBtn.classList.remove('confirm');
      resetBtn.setAttribute('aria-label', 'Poner las estadísticas a cero');
      if (this.onResetStats) this.onResetStats();
      this.renderProfile();
      this.onToast('Estadísticas puestas a cero.');
    });
    this.renderProfile();
  }

  renderProfile() {
    const rep = this.bodyEl?.querySelector('#profileReport');
    if (rep) {
      const r = this.engine.profiler.report({
        fps: this.engine.fps, drawCalls: this.engine.renderer.drawCalls,
        visibleSprites: this.engine.renderer.visibleSpriteCount,
        entities: this.engine.ecs.aliveCount, chunks: this.engine.stream.stats.loaded,
        chunkMs: this.engine.world.lastChunkMs,
      });
      const lines = [
        `FPS ${(r.fps ?? this.engine.fps).toFixed(1)} · frame avg ${r.frameAvg.toFixed(2)} ms · p95 ${r.frameP95.toFixed(2)} ms · max ${r.frameMax.toFixed(2)} ms`,
        `entidades ${r.entities} · drawCalls ${r.drawCalls} · sprites visibles ${r.visibleSprites ?? 0} · chunks ${r.chunks} · memoria ${r.memoryMB.toFixed(1)} MB`,
        `último chunk ${(r.chunkMs ?? 0).toFixed(2)} ms · carga máxima ${this.engine.world.maxChunkMs.toFixed(2)} ms`,
      ];
      for (const s of r.systems) {
        lines.push(`${s.name.padEnd(12, ' ')} avg ${s.avg.toFixed(3)} ms · p95 ${s.p95.toFixed(3)} · max ${s.max.toFixed(3)} · n=${s.samples}`);
      }
      rep.innerHTML = '';
      for (const line of lines) {
        const d = document.createElement('div');
        d.textContent = line;
        d.className = line.startsWith('FPS') ? 'ok' : '';
        rep.appendChild(d);
      }
    }
    const statsBox = this.bodyEl?.querySelector('#sessionStats');
    if (statsBox) {
      let snapshot = null;
      try { snapshot = this.getStats ? this.getStats() : null; } catch (err) { snapshot = null; }
      const session = normalizeSessionStats(snapshot && snapshot.session);
      const record = normalizeSessionStats(snapshot && snapshot.record);
      statsBox.innerHTML = '';
      const rows = [
        ['daysSurvived', 'Días sobrevividos'],
        ['enemiesDefeated', 'Enemigos derrotados'],
        ['itemsCrafted', 'Objetos fabricados'],
        ['resourcesCollected', 'Recursos recolectados'],
        ['timePlayed', 'Tiempo jugado'],
      ];
      for (const [key, label] of rows) {
        const row = document.createElement('div');
        row.className = 'stat-line';
        const name = document.createElement('span');
        name.textContent = label;
        const value = document.createElement('b');
        value.textContent = `${formatStatValue(key, session[key])} · récord ${formatStatValue(key, record[key])}`;
        row.append(name, value);
        statsBox.appendChild(row);
      }
    }
    const tel = this.bodyEl?.querySelector('#telemetry');
    if (tel) {
      const t = this.game.getTelemetry();
      tel.innerHTML = '';
      const d = document.createElement('div');
      d.textContent = `Tiempo ${t.playSeconds.toFixed(0)} s · recolectado ${t.counters.harvested} · fabricado ${t.counters.crafted} · colocado ${t.counters.placed} · muertes ${t.counters.deaths} · kills ${t.counters.kills} · chunks ${this.engine.stream.stats.loaded}`;
      tel.appendChild(d);
    }
    this._renderPerfSection();
  }

  // ---------- Sesión de rendimiento e informes ----------
  startPerfSession(options = {}) {
    if (!this.engine || !this.engine.ecs) {
      this.onToast('El motor aún no está listo para medir.');
      return null;
    }
    this.stopPerfSession({ silent: true });
    const ecs = this.engine.ecs;
    for (const id of this.stressIds || []) {
      if (!ecs.alive || ecs.alive[id]) {
        try { ecs.destroy(id); } catch (err) { /* sprites de estrés ya eliminados */ }
      }
    }
    this.stressIds = [];
    const session = new PerfSession({
      engine: this.engine,
      game: this.game,
      seed: PERF_SESSION_SEED,
      warmupSec: options.warmupSec,
      durationSec: options.durationSec,
      sceneChangeInterval: options.sceneChangeInterval,
      loadInterval: options.loadInterval,
      spriteCount: options.spriteCount,
      sceneSprites: options.sceneSprites,
      navigator: options.navigator,
      onDone: (report) => this._onPerfSessionDone(report),
    });
    this.perfSession = session;
    if (!session.start()) {
      this.perfSession = null;
      this.onToast('No se pudo iniciar la sesión de rendimiento.');
      this._renderPerfSection();
      return null;
    }
    this.perfImportError = '';
    this.onToast('Sesión de rendimiento iniciada: calentamiento y tres fases medidas.');
    this._renderPerfSection();
    return session;
  }

  stopPerfSession(options = {}) {
    const session = this.perfSession;
    this.perfSession = null;
    if (session && session.state !== 'done' && typeof session.cancel === 'function') session.cancel();
    if (!options.silent) {
      this.onToast('Sesión de rendimiento detenida.');
      this._renderPerfSection();
    }
  }

  _advancePerfSession(dt) {
    const session = this.perfSession;
    if (!session || typeof session.advance !== 'function') return;
    try {
      const state = session.advance(dt);
      if (state === 'error') {
        this.perfSession = null;
        this.onToast(session.error || 'La sesión de rendimiento falló.');
        this._renderPerfSection();
      }
    } catch (err) {
      this.perfSession = null;
      try { session.cancel(); } catch (e) { /* ya detenida */ }
      const message = String(err?.message || err || 'error');
      this.onToast(`Sesión de rendimiento interrumpida: ${message}`);
      this._renderPerfSection();
    }
  }

  _onPerfSessionDone(report) {
    this.perfSession = null;
    this.perfLastReport = report;
    const list = Array.isArray(this.perfReports) ? this.perfReports.slice() : [];
    const key = perfReportKey(report);
    if (!list.some((item) => perfReportKey(item) === key)) list.push(report);
    this.perfReports = list.slice(-32);
    const sprites = report?.stages?.sprites;
    const budget = perfSpriteBudget(sprites, report?.thresholds);
    const fpsText = formatPerfValue(sprites?.fps, 1);
    const dcText = formatPerfValue(sprites?.drawCalls, 0);
    const verdict = budget.pass === true ? 'dentro de presupuesto' : budget.pass === false ? 'fuera de presupuesto' : 'sin medir';
    this.onToast(`Sesión terminada: ${fpsText} FPS · ${dcText} draw calls en sprites (${verdict}).`);
    if (this.openState && this.tab === 'perfil') this.renderProfile();
    else this._renderPerfSection();
  }

  exportPerfReport() {
    if (!this.perfLastReport) {
      this.onToast('Completa una sesión de rendimiento para exportar el informe.');
      return null;
    }
    const result = downloadPerfReport(this.perfLastReport);
    if (result && result.downloaded) this.onToast(`Informe exportado: ${result.filename}`);
    else this.onToast('No se pudo descargar el informe.');
    return result;
  }

  _importPerfReportsText(text) {
    const parsed = parsePerfReports(text);
    if (!parsed.ok) {
      this.perfImportError = parsed.error || 'Informe no válido.';
      this.onToast(`Informe no válido: ${this.perfImportError}`);
      this._renderPerfSection();
      return parsed;
    }
    this.perfImportError = '';
    const list = Array.isArray(this.perfReports) ? this.perfReports.slice() : [];
    let added = 0;
    for (const report of parsed.reports) {
      const key = perfReportKey(report);
      if (list.some((item) => perfReportKey(item) === key)) continue;
      list.push(report);
      added++;
    }
    this.perfReports = list.slice(-32);
    this.onToast(`Informes cargados: ${added} · comparación actualizada.`);
    this._renderPerfSection();
    return parsed;
  }

  _renderPerfSection() {
    const statusBox = this.bodyEl?.querySelector('#perfSessionStatus');
    if (statusBox) {
      statusBox.innerHTML = '';
      const lines = [];
      const session = this.perfSession;
      if (session && typeof session.progress === 'function') {
        const p = session.progress();
        lines.push({
          text: `Sesión en curso · ${p.label} · faltan ${p.remainingSec.toFixed(1)} s de esta fase`,
          kind: 'ok',
        });
        lines.push({
          text: `Semilla ${p.seed} · calentamiento ${p.warmupSec} s · duración ${p.durationSec} s por fase · ${p.spriteCount} sprites`,
          kind: '',
        });
        lines.push({ text: `Progreso ${Math.round(p.progress * 100)}% · cuadros medidos en la fase: ${p.stageSamples}`, kind: '' });
      } else if (this.perfLastReport) {
        for (const line of perfReportToLines(this.perfLastReport)) lines.push({ text: line, kind: '' });
      } else {
        lines.push({ text: 'Sin sesión medida todavía. Pulsa «Medir rendimiento» para lanzar la sesión reproducible.', kind: '' });
      }
      if (this.perfImportError) lines.push({ text: `Importación: ${this.perfImportError}`, kind: 'err' });
      for (const item of lines) {
        const d = document.createElement('div');
        d.textContent = item.text;
        if (item.kind) d.className = item.kind;
        statusBox.appendChild(d);
      }
    }
    const compareBox = this.bodyEl?.querySelector('#perfCompare');
    if (compareBox) {
      compareBox.innerHTML = '';
      const reports = Array.isArray(this.perfReports) ? this.perfReports : [];
      const comparison = comparePerfReports(reports);
      for (const row of perfCompareRows(comparison)) {
        const d = document.createElement('div');
        d.textContent = row.text;
        if (row.kind) d.className = row.kind;
        compareBox.appendChild(d);
      }
    }
    const runBtn = this.bodyEl?.querySelector('#perfRun');
    if (runBtn) runBtn.disabled = !!this.perfSession;
    const stopBtn = this.bodyEl?.querySelector('#perfStop');
    if (stopBtn) stopBtn.disabled = !this.perfSession;
    const exportBtn = this.bodyEl?.querySelector('#perfExport');
    if (exportBtn) exportBtn.disabled = !this.perfLastReport;
  }

  // ---------- Inspector ----------
  _buildInspectorTab() {
    this.bodyEl.innerHTML = `
      <div class="editor-section">
        <h3>Inspector ECS en vivo</h3>
        <div class="tool-row">
          <input type="number" id="inspId" min="1" value="${this.inspectedId || 1}" style="width:92px">
          <button type="button" class="btn accent small" id="inspGo" data-focusable>Inspeccionar</button>
          <button type="button" class="btn ghost small" id="inspPlayer" data-focusable>Jugador</button>
          <button type="button" class="btn ghost small" id="inspNear" data-focusable>Más cercana</button>
        </div>
        <div id="inspBody" class="log-list" style="max-height:300px"></div>
      </div>
      <div class="editor-section">
        <h3>Editar componentes</h3>
        <div class="editor-grid">
          <div class="field-row"><label>X (tile)</label><input type="number" id="inspX" step="0.01"></div>
          <div class="field-row"><label>Y (tile)</label><input type="number" id="inspY" step="0.01"></div>
          <div class="field-row"><label>Vida</label><input type="number" id="inspHp" step="1"></div>
        </div>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="inspApply" data-focusable>Aplicar cambios</button>
          <button type="button" class="btn ghost small" id="inspRefresh" data-focusable>Refrescar</button>
          <button type="button" class="btn danger small" id="inspDelete" data-focusable>Eliminar entidad</button>
        </div>
      </div>
    `;
    const idInput = this.bodyEl.querySelector('#inspId');
    const setInspect = (id) => {
      this.inspectedId = id | 0;
      if (idInput) idInput.value = String(this.inspectedId);
      this.renderInspector();
    };
    this.bodyEl.querySelector('#inspGo')?.addEventListener('click', () => setInspect(parseInt(idInput?.value, 10) || 0));
    this.bodyEl.querySelector('#inspPlayer')?.addEventListener('click', () => setInspect(this.game.playerId));
    this.bodyEl.querySelector('#inspNear')?.addEventListener('click', () => {
      const id = this.nearestEntity();
      if (id) setInspect(id); else this.onToast('No hay entidades cercanas.');
    });
    this.bodyEl.querySelector('#inspRefresh')?.addEventListener('click', () => this.renderInspector());
    this.bodyEl.querySelector('#inspApply')?.addEventListener('click', () => {
      const ecs = this.engine.ecs;
      const id = this.inspectedId;
      if (!ecs.alive[id]) return;
      const x = parseFloat(this.bodyEl.querySelector('#inspX')?.value);
      const y = parseFloat(this.bodyEl.querySelector('#inspY')?.value);
      if (ecs.has(id, 'transform') && Number.isFinite(x) && Number.isFinite(y)) {
        ecs.component('transform').x[id] = Math.round(x * FP);
        ecs.component('transform').y[id] = Math.round(y * FP);
      }
      const hp = parseInt(this.bodyEl.querySelector('#inspHp')?.value, 10);
      if (ecs.has(id, 'health') && Number.isFinite(hp)) {
        const h = ecs.component('health');
        h.hp[id] = Math.max(0, Math.min(h.maxHp[id], hp));
      }
      this.onToast(`Entidad ${id} actualizada en vivo.`);
      this.game._hudDirty = true;
      this.renderInspector();
    });
    this.bodyEl.querySelector('#inspDelete')?.addEventListener('click', () => {
      const id = this.inspectedId;
      if (!this.engine.ecs.alive[id]) return;
      if (this.game.buildings.has(id)) this.game._removeBuilding(id);
      else this.engine.ecs.destroy(id);
      this.onToast(`Entidad ${id} eliminada.`);
      this.inspectedId = this.game.playerId;
      this.renderInspector();
    });
    this.renderInspector();
  }

  nearestEntity() {
    const ecs = this.engine.ecs;
    const ids = ecs.query(['transform']);
    const t = ecs.component('transform');
    const p = this.game._entityTile(this.game.playerId);
    const px = p.tx + 0.5, py = p.ty + 0.5;
    let best = 0, bestD = 36;
    for (const id of ids) {
      if (id === this.game.playerId || id === this.game.ghostId) continue;
      const x = t.x[id] / FP, y = t.y[id] / FP;
      const d = Math.hypot(x - px, y - py);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  renderInspector() {
    const ecs = this.engine.ecs;
    const id = this.inspectedId;
    const body = this.bodyEl?.querySelector('#inspBody');
    const xI = this.bodyEl?.querySelector('#inspX');
    const yI = this.bodyEl?.querySelector('#inspY');
    const hpI = this.bodyEl?.querySelector('#inspHp');
    if (!body) return;
    body.innerHTML = '';
    if (!id || !ecs.alive[id]) {
      body.textContent = 'Entidad no viva. Elige el jugador o pulsa Más cercana.';
      return;
    }
    const st = ecs.stats();
    const info = document.createElement('div');
    info.className = 'ok';
    info.textContent = `Entidad ${id} · vivas ${st.alive} · libres ${st.free} · componentes ${st.components}`;
    body.appendChild(info);
    for (const [name, comp] of ecs.components) {
      if (!(ecs.masks[id] & comp.bit)) continue;
      const d = document.createElement('div');
      d.className = 'warn';
      d.textContent = `[${name}]`;
      body.appendChild(d);
      for (const spec of comp.specs) {
        const row = document.createElement('div');
        row.textContent = `  ${spec.field}: ${fmt(comp.arrays[spec.field][id])}`;
        body.appendChild(row);
      }
    }
    if (ecs.has(id, 'transform')) {
      const t = ecs.component('transform');
      if (xI) xI.value = (t.x[id] / FP).toFixed(2);
      if (yI) yI.value = (t.y[id] / FP).toFixed(2);
    } else {
      if (xI) xI.value = '';
      if (yI) yI.value = '';
    }
    if (ecs.has(id, 'health')) {
      const h = ecs.component('health');
      if (hpI) hpI.value = String(h.hp[id]);
    } else if (hpI) hpI.value = '';
  }

  // ---------- frame ----------
  frame(dt) {
    const mapActive = this.openState && this.tab === 'mapa';
    this.mapPhysics?.frame(dt, mapActive);
    if (!this.openState) return;
    if (this.perfSession) this._advancePerfSession(dt);
    if (this.tab === 'rig' || this.tab === 'anim') this.rigLab.update(dt);
    else if (this.tab === 'fisica') this.physicsLab.update(dt);
    else if (this.tab === 'particulas' && this.particlePreview) {
      this.particlePreview.system.update(dt, null);
      this._emitParticleStream(dt);
      this.renderParticlePreview();
    } else if (this.tab === 'perfil') {
      this.profileTimer -= dt;
      if (this.profileTimer <= 0) { this.profileTimer = 0.35; this.renderProfile(); }
    } else if (this.tab === 'inspector') {
      // refresco ligero de valores sin reconstruir el foco
      this.profileTimer -= dt;
      if (this.profileTimer <= 0) { this.profileTimer = 0.35; this.renderInspector(); }
    }
  }
}
