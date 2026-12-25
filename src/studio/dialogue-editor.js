// Editor de diálogos ramificados de Probon Studio: lista de conversaciones a
// la izquierda, lienzo de nodos (inicio, línea con retrato, opciones, condición
// y acción) en el centro y vista previa jugable a la derecha. Guarda el estado
// en el proyecto a través del juego y notifica cada cambio al historial.
import {
  DIALOGUE_NODE_KINDS, DIALOGUE_NODE_LABELS, DIALOGUE_NODE_COLORS,
  DIALOGUE_ACTION_TYPES, DIALOGUE_ACTION_LABELS,
  DIALOGUE_MAX_NODES, DIALOGUE_MAX_OPTIONS, DIALOGUE_MAX_ACTIONS,
  normalizeDialogueLibrary, createDefaultDialogue, createDialogueNode,
  defaultDialogueOption, dialogueSummary, dialogueVariables, DialogueRuntime,
} from '../core/dialogues.js';
import { RULE_OPERATORS, RULE_OPERATOR_LABELS } from '../core/visual-rules.js';
import { icon } from '../ui/icons.js';
import { localPointer, localDelta, localOffset } from '../ui/orientation.js';
import { drawDialoguePortrait } from '../ui/dialogue-panel.js';

const NODE_W = 264;
const INNER_W = 1800;
const INNER_H = 1200;
const MIN_ZOOM = 0.28;
const MAX_ZOOM = 1.7;

const ADD_NODE_LABELS = {
  start: 'Inicio',
  line: 'Línea',
  choice: 'Opciones',
  condition: 'Condición',
  action: 'Acción',
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function cloneJson(value) {
  try { return JSON.parse(JSON.stringify(value)); } catch (err) { return null; }
}

function clean(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);
}

export class DialogueEditor {
  constructor(options = {}) {
    this.engine = options.engine || null;
    this.getLibrary = typeof options.getLibrary === 'function' ? options.getLibrary : null;
    this.getFrames = typeof options.getFrames === 'function' ? options.getFrames : () => [];
    this.getAtlas = typeof options.getAtlas === 'function' ? options.getAtlas : null;
    this.getVariables = typeof options.getVariables === 'function' ? options.getVariables : () => ({});
    this.getScenes = typeof options.getScenes === 'function' ? options.getScenes : () => [];
    this.onToast = options.onToast || (() => {});
    this.onSave = options.onSave || null;
    this.onBack = options.onBack || null;
    this.onHome = options.onHome || null;
    this.onChange = options.onChange || null;
    this.root = null;
    this.openState = false;
    this.library = normalizeDialogueLibrary(null);
    this.selectedId = '';
    this.previewVars = {};
    this.previewActive = false;
    this.previewSceneTarget = '';
    this.view = { panX: 0, panY: 0, zoom: 1 };
    this.nodeEls = new Map();
    this.pendingWire = null;
    this._cancelDrag = null;
    this.previewRuntime = new DialogueRuntime({ version: 1, dialogues: [] }, {
      host: {
        getVariable: (name) => Number(this.previewVars[name]) || 0,
        setVariable: (name, value) => { this.previewVars[name] = value; },
        changeScene: (ref) => { this.previewSceneTarget = String(ref || ''); return true; },
      },
    });
  }

  isOpen() { return this.openState; }

  mount(host) {
    if (!host || typeof document === 'undefined') return;
    const el = document.createElement('section');
    el.id = 'studioDialogueScreen';
    el.className = 'studio-dialogue hidden';
    el.setAttribute('aria-label', 'Editor de diálogos');
    el.innerHTML = `
      <header class="dialogue-topbar">
        <div class="dialogue-brand">
          <span class="dialogue-brand-mark" aria-hidden="true">${icon('chat')}</span>
          <div class="dialogue-brand-copy"><strong>DIÁLOGOS</strong><small>ramas · retratos · variables</small></div>
        </div>
        <label class="dialogue-name-field" for="dialogueName"><span>Conversación</span><input id="dialogueName" type="text" maxlength="48" spellcheck="false" autocomplete="off" value=""></label>
        <div class="dialogue-top-stats">
          <span class="pill" id="dialogueStatsPill">0 nodos</span>
          <span class="pill" id="dialogueStartPill">no inicia al jugar</span>
        </div>
        <div class="dialogue-top-actions">
          <button type="button" class="btn ghost" id="dialogueHome" data-focusable>${icon('home')}<span class="btn-label">Inicio</span></button>
          <button type="button" class="btn accent" id="dialogueTest" data-focusable>${icon('play')} Probar</button>
          <button type="button" class="btn accent" id="dialogueSave" data-focusable>${icon('save')} Guardar</button>
          <button type="button" class="btn ghost" id="dialogueBack" data-focusable>${icon('arrowLeft')} Volver</button>
        </div>
      </header>
      <div class="dialogue-body">
        <aside class="dialogue-side" aria-label="Conversaciones">
          <div class="dialogue-panel-title"><strong>CONVERSACIONES</strong><span class="muted" id="dialogueCount">0</span></div>
          <div class="dialogue-side-actions">
            <button type="button" class="btn ghost small" id="dialogueNew" data-focusable>${icon('plus')} Nueva</button>
            <button type="button" class="btn ghost small" id="dialogueDuplicate" data-focusable>Duplicar</button>
            <button type="button" class="btn ghost small" id="dialogueDelete" data-focusable>${icon('trash')} Borrar</button>
          </div>
          <label class="dialogue-toggle" for="dialogueStartOnPlay"><input type="checkbox" id="dialogueStartOnPlay"><span>Iniciar al jugar</span></label>
          <div id="dialogueList" class="dialogue-list"></div>
          <p class="dialogue-side-hint muted">La conversación marcada como inicio se abre al jugar en BlankGame y en el juego exportado.</p>
        </aside>
        <section class="dialogue-center" aria-label="Nodos del diálogo">
          <div class="dialogue-canvas-bar">
            <div class="dialogue-add-group" id="dialogueAddGroup">
              ${DIALOGUE_NODE_KINDS.map((kind) => `<button type="button" class="btn ghost small" data-dialogue-add="${kind}" data-focusable title="Añadir nodo ${ADD_NODE_LABELS[kind]}">+ ${ADD_NODE_LABELS[kind]}</button>`).join('')}
            </div>
            <span class="dialogue-canvas-info muted" id="dialogueCanvasInfo"></span>
          </div>
          <main class="dialogue-stage" id="dialogueStage" aria-label="Lienzo de nodos del diálogo">
            <div class="dialogue-stage-tools">
              <button type="button" class="btn ghost small" id="dialogueZoomOut" data-focusable aria-label="Alejar">−</button>
              <span class="dialogue-zoom-info" id="dialogueZoomInfo">100%</span>
              <button type="button" class="btn ghost small" id="dialogueZoomIn" data-focusable aria-label="Acercar">+</button>
              <button type="button" class="btn ghost small" id="dialogueFit" data-focusable>Ajustar</button>
            </div>
            <div class="dialogue-stage-hint">Arrastra de un puerto dorado a otro nodo · toca un cable para cortarlo · arrastra el fondo para mover</div>
            <div class="dialogue-inner" id="dialogueInner">
              <svg class="dialogue-wires" id="dialogueWires" width="${INNER_W}" height="${INNER_H}" viewBox="0 0 ${INNER_W} ${INNER_H}" aria-hidden="true"></svg>
              <div class="dialogue-nodes" id="dialogueNodes"></div>
            </div>
            <div class="dialogue-empty hidden" id="dialogueEmpty">Sin conversaciones. Pulsa «Nueva» para crear una con dos ramas.</div>
          </main>
        </section>
        <aside class="dialogue-preview-pane" aria-label="Vista previa del diálogo">
          <div class="dialogue-panel-title"><strong>VISTA PREVIA</strong><span class="muted" id="dialoguePreviewInfo">en vivo</span></div>
          <div class="dialogue-preview-box" id="dialoguePreviewBox">
            <div class="dialogue-preview-portrait empty" id="dialoguePreviewPortraitWrap">
              <canvas id="dialoguePreviewPortrait" width="128" height="128" aria-label="Retrato del personaje"></canvas>
              <span class="dialogue-preview-portrait-empty">Sin retrato</span>
            </div>
            <div class="dialogue-preview-main">
              <div class="dialogue-preview-head"><strong id="dialoguePreviewSpeaker"></strong><span class="muted" id="dialoguePreviewStep"></span></div>
              <p id="dialoguePreviewText"></p>
              <div id="dialoguePreviewChoices" class="dialogue-preview-choices"></div>
              <button type="button" class="btn accent small dialogue-preview-continue" id="dialoguePreviewContinue" data-focusable hidden>Continuar</button>
            </div>
          </div>
          <div class="dialogue-preview-status muted" id="dialoguePreviewStatus" role="status" aria-live="polite"></div>
          <div class="dialogue-preview-vars">
            <div class="dialogue-vars-head"><strong>VARIABLES DE PRUEBA</strong><span class="muted" id="dialogueVarsInfo"></span></div>
            <div id="dialogueVars" class="dialogue-vars"></div>
          </div>
          <datalist id="dialogueVarList"></datalist>
          <datalist id="dialogueSceneList"></datalist>
        </aside>
      </div>
    `;
    host.appendChild(el);
    this.root = el;
    this.stage = el.querySelector('#dialogueStage');
    this.inner = el.querySelector('#dialogueInner');
    this.nodesEl = el.querySelector('#dialogueNodes');
    this.wiresEl = el.querySelector('#dialogueWires');
    this.nameInput = el.querySelector('#dialogueName');
    this.listEl = el.querySelector('#dialogueList');
    this.previewPortraitCanvas = el.querySelector('#dialoguePreviewPortrait');
    this.previewPortraitWrap = el.querySelector('#dialoguePreviewPortraitWrap');
    this.previewSpeaker = el.querySelector('#dialoguePreviewSpeaker');
    this.previewStep = el.querySelector('#dialoguePreviewStep');
    this.previewText = el.querySelector('#dialoguePreviewText');
    this.previewChoices = el.querySelector('#dialoguePreviewChoices');
    this.previewContinue = el.querySelector('#dialoguePreviewContinue');
    this.previewStatus = el.querySelector('#dialoguePreviewStatus');
    this.previewInfo = el.querySelector('#dialoguePreviewInfo');
    this.varsEl = el.querySelector('#dialogueVars');
    this.varsInfo = el.querySelector('#dialogueVarsInfo');
    this.zoomInfo = el.querySelector('#dialogueZoomInfo');
    this._bind();
    this._renderAll();
  }

  _bind() {
    const root = this.root;
    if (!root) return;
    root.querySelector('#dialogueBack')?.addEventListener('click', () => this.onBack?.());
    root.querySelector('#dialogueHome')?.addEventListener('click', () => this.onHome?.());
    root.querySelector('#dialogueSave')?.addEventListener('click', () => {
      const ok = this.onSave ? this.onSave() : false;
      if (ok) this.onToast('Diálogos guardados en el proyecto.');
    });
    root.querySelector('#dialogueTest')?.addEventListener('click', () => this.startPreview());
    root.querySelector('#dialogueNew')?.addEventListener('click', () => this.addConversation());
    root.querySelector('#dialogueDuplicate')?.addEventListener('click', () => this.duplicateConversation());
    root.querySelector('#dialogueDelete')?.addEventListener('click', () => this.deleteConversation());
    root.querySelector('#dialogueStartOnPlay')?.addEventListener('change', (e) => {
      const conv = this._selectedDialogue();
      if (!conv) return;
      const checked = !!e.target.checked;
      for (const item of this.library.dialogues) item.startOnPlay = checked && item.id === conv.id;
      this._renderList();
      this._updateToolbar();
      this._commit(`Diálogo · ${checked ? 'iniciar al jugar' : 'no iniciar al jugar'}`, `dlg:start:${conv.id}`);
    });
    this.nameInput?.addEventListener('input', () => {
      const conv = this._selectedDialogue();
      if (!conv) return;
      conv.name = clean(this.nameInput.value, 48) || 'Conversación';
      const item = this.listEl?.querySelector(`[data-dialogue-select="${conv.id}"] strong`);
      if (item) item.textContent = conv.name;
      if (this.previewInfo) this.previewInfo.textContent = `${conv.name} · vista previa`;
      this._commit('Diálogo · nombre', `dlg:name:${conv.id}`);
    });
    for (const btn of root.querySelectorAll('[data-dialogue-add]')) {
      btn.addEventListener('click', () => this.addNode(btn.dataset.dialogueAdd));
    }
    root.querySelector('#dialogueZoomIn')?.addEventListener('click', () => this._zoomAtStageCenter(1.2));
    root.querySelector('#dialogueZoomOut')?.addEventListener('click', () => this._zoomAtStageCenter(1 / 1.2));
    root.querySelector('#dialogueFit')?.addEventListener('click', () => this.fitView());
    this.previewContinue?.addEventListener('click', () => this._previewAdvance());

    this.stage?.addEventListener('wheel', (e) => {
      const factor = Math.exp(-e.deltaY * 0.0012);
      this._zoomAt(e.clientX, e.clientY, factor);
      e.preventDefault();
    }, { passive: false });

    this.stage?.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target?.closest?.('.dialogue-node')) return;
      if (e.target?.closest?.('.dialogue-stage-tools')) return;
      if (e.target?.closest?.('.dialogue-wire-hit')) return;
      if (this.pendingWire) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const ox = this.view.panX;
      const oy = this.view.panY;
      let moved = false;
      const move = (ev) => {
        const d = localDelta(ev.clientX - startX, ev.clientY - startY, this.stage);
        if (!moved && Math.abs(d.x) + Math.abs(d.y) < 3) return;
        moved = true;
        this.view.panX = ox + d.x;
        this.view.panY = oy + d.y;
        this.applyView();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        this._cancelDrag = null;
      };
      this._cancelDrag = up;
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  }

  open() {
    if (!this.root) return;
    this.openState = true;
    if (this.getLibrary) {
      try { this.library = normalizeDialogueLibrary(this.getLibrary()); }
      catch (err) { this.library = normalizeDialogueLibrary(null); }
    }
    if (!this._selectedDialogue()) this.selectedId = this.library.dialogues[0]?.id || '';
    this._syncPreviewVars(true);
    this.previewActive = false;
    this.root.classList.remove('hidden');
    this._renderAll();
    this.fitView();
  }

  close() {
    this.openState = false;
    this.root?.classList.add('hidden');
    this.pendingWire = null;
    if (this._cancelDrag) this._cancelDrag();
    this.previewActive = false;
  }

  setState(raw) {
    this.library = normalizeDialogueLibrary(raw);
    if (!this._selectedDialogue()) this.selectedId = this.library.dialogues[0]?.id || '';
    this.previewActive = false;
    this._syncPreviewVars(false);
    if (this.root) {
      this._renderAll();
      this.fitView();
    }
  }

  getState() {
    return cloneJson(normalizeDialogueLibrary(this.library));
  }

  // ---------- Utilidades del modelo ----------
  _selectedDialogue() {
    if (!this.selectedId) return null;
    return this.library.dialogues.find((d) => d.id === this.selectedId) || null;
  }

  _selectDialogue(id) {
    this.selectedId = this.library.dialogues.some((d) => d.id === id) ? id : (this.library.dialogues[0]?.id || '');
    this.previewActive = false;
    this._syncPreviewVars(false);
    this._renderAll();
    this.fitView();
  }

  _commit(label, key = '') {
    const snapshot = this.getState();
    this.previewRuntime.setLibrary(snapshot);
    this.onChange?.(label, key);
    this._updateToolbar();
    if (!this.previewActive) this._renderPreview();
    this.renderVars();
  }

  _structureChanged(label) {
    this.library = normalizeDialogueLibrary(this.library);
    if (!this._selectedDialogue()) this.selectedId = this.library.dialogues[0]?.id || '';
    this.previewRuntime.setLibrary(this.library);
    this._renderAll();
    this.onChange?.(label, '');
    if (!this.previewActive) this._renderPreview();
    this.renderVars();
    this._updateToolbar();
  }

  _uniqueDialogueId() {
    let n = this.library.dialogues.length + 1;
    let id = `dlg_${n}`;
    while (this.library.dialogues.some((d) => d.id === id)) { n++; id = `dlg_${n}`; }
    return id;
  }

  _uniqueDialogueName(base) {
    const wanted = String(base || 'Conversación').slice(0, 40);
    if (!this.library.dialogues.some((d) => d.name === wanted)) return wanted;
    let n = 2;
    while (this.library.dialogues.some((d) => d.name === `${wanted} ${n}`)) n++;
    return `${wanted} ${n}`;
  }

  _uniqueNodeId(kind) {
    const conv = this._selectedDialogue();
    const nodes = conv?.nodes || [];
    let n = nodes.length + 1;
    let id = `${kind}_${n}`;
    while (nodes.some((node) => node.id === id)) { n++; id = `${kind}_${n}`; }
    return id;
  }

  _uniqueOptionId(node) {
    const options = node?.options || [];
    let n = options.length + 1;
    let id = `opt_${n}`;
    while (options.some((option) => option.id === id)) { n++; id = `opt_${n}`; }
    return id;
  }

  _knownVariables() {
    const graphVars = this.getVariables?.() || {};
    const names = [];
    for (const name of Object.keys(graphVars || {})) if (name && !names.includes(name)) names.push(name);
    for (const name of dialogueVariables(this.library)) if (name && !names.includes(name)) names.push(name);
    return names;
  }

  _syncPreviewVars(reset = false) {
    const graphVars = this.getVariables?.() || {};
    if (reset) this.previewVars = {};
    for (const [name, value] of Object.entries(graphVars || {})) {
      const n = Number(value);
      if (reset || !Number.isFinite(Number(this.previewVars[name]))) {
        this.previewVars[name] = Number.isFinite(n) ? n : 0;
      }
    }
    for (const name of this._knownVariables()) {
      if (!Number.isFinite(Number(this.previewVars[name]))) this.previewVars[name] = 0;
    }
  }

  // ---------- Conversaciones ----------
  addConversation() {
    if (this.library.dialogues.length >= 64) {
      this.onToast('Se alcanzó el máximo de 64 conversaciones.');
      return null;
    }
    const conv = createDefaultDialogue(this.library.dialogues.length, this._uniqueDialogueId());
    conv.name = this._uniqueDialogueName(conv.name);
    this.library.dialogues.push(conv);
    this.selectedId = conv.id;
    this.previewActive = false;
    this._syncPreviewVars(false);
    this._renderAll();
    this.fitView();
    this.onChange?.(`Diálogo · nueva conversación ${conv.name}`, '');
    this.onToast(`Conversación «${conv.name}» creada con dos ramas.`);
    return conv;
  }

  duplicateConversation() {
    const source = this._selectedDialogue();
    if (!source) { this.onToast('Elige una conversación para duplicar.'); return null; }
    if (this.library.dialogues.length >= 64) {
      this.onToast('Se alcanzó el máximo de 64 conversaciones.');
      return null;
    }
    const copy = cloneJson(source);
    copy.id = this._uniqueDialogueId();
    copy.name = this._uniqueDialogueName(`${source.name} copia`);
    copy.startOnPlay = false;
    this.library.dialogues.push(copy);
    this.selectedId = copy.id;
    this.previewActive = false;
    this._syncPreviewVars(false);
    this._renderAll();
    this.fitView();
    this.onChange?.(`Diálogo · duplicar ${source.name}`, '');
    this.onToast(`Conversación «${copy.name}» duplicada.`);
    return copy;
  }

  deleteConversation() {
    const conv = this._selectedDialogue();
    if (!conv) return false;
    this.library.dialogues = this.library.dialogues.filter((d) => d.id !== conv.id);
    this.selectedId = this.library.dialogues[0]?.id || '';
    this.previewActive = false;
    this._renderAll();
    this.fitView();
    this.onChange?.(`Diálogo · borrar ${conv.name}`, '');
    this.onToast(`Conversación «${conv.name}» eliminada.`);
    return true;
  }

  // ---------- Nodos ----------
  addNode(kind) {
    const conv = this._selectedDialogue();
    if (!conv) { this.onToast('Crea una conversación antes de añadir nodos.'); return null; }
    if (!DIALOGUE_NODE_KINDS.includes(kind)) return null;
    if (conv.nodes.length >= DIALOGUE_MAX_NODES) {
      this.onToast('Se alcanzó el máximo de nodos de la conversación.');
      return null;
    }
    if (kind === 'start' && conv.nodes.some((node) => node.kind === 'start')) {
      this.onToast('La conversación ya tiene un nodo de inicio.');
      return conv.nodes.find((node) => node.kind === 'start') || null;
    }
    const center = this._viewCenter();
    const id = this._uniqueNodeId(kind);
    const stagger = (conv.nodes.length % 5) * 16;
    const x = clamp(center.x - NODE_W / 2 + stagger, 6, INNER_W - NODE_W - 6);
    const y = clamp(center.y - 70 + stagger, 6, INNER_H - 180);
    const node = createDialogueNode(kind, id, x, y, kind === 'choice' ? { text: '' } : {});
    if (kind === 'line' && !node.text) node.text = '';
    if (kind === 'choice' && node.text === '') node.text = '';
    conv.nodes.push(node);
    this._structureChanged(`Diálogo · añadir ${DIALOGUE_NODE_LABELS[kind]}`);
    return node;
  }

  deleteNode(nodeId) {
    const conv = this._selectedDialogue();
    if (!conv) return false;
    const node = conv.nodes.find((n) => n.id === nodeId);
    if (!node) return false;
    if (node.kind === 'start') {
      this.onToast('El nodo de inicio no se puede borrar.');
      return false;
    }
    conv.nodes = conv.nodes.filter((n) => n.id !== nodeId);
    // Limpia las referencias que apuntaban al nodo eliminado.
    for (const other of conv.nodes) {
      if (other.kind === 'condition') {
        if (other.then === nodeId) other.then = '';
        if (other.else === nodeId) other.else = '';
      } else if (other.kind === 'choice') {
        for (const option of other.options) if (option.next === nodeId) option.next = '';
      } else if (other.next === nodeId) {
        other.next = '';
      }
    }
    this._structureChanged(`Diálogo · borrar ${DIALOGUE_NODE_LABELS[node.kind]}`);
    return true;
  }

  _nodeById(id) {
    const conv = this._selectedDialogue();
    return conv?.nodes.find((n) => n.id === id) || null;
  }

  _connect(fromId, key, toId) {
    const conv = this._selectedDialogue();
    const node = this._nodeById(fromId);
    const target = conv?.nodes.find((n) => n.id === toId);
    if (!node || !target) return false;
    if (target.kind === 'start') {
      this.onToast('El nodo de inicio no recibe conexiones.');
      return false;
    }
    if (fromId === toId) {
      this.onToast('Un nodo no puede conectarse a sí mismo.');
      return false;
    }
    this._setRef(node, key, target.id);
    this._structureChanged('Diálogo · conexión');
    return true;
  }

  _disconnect(fromId, key) {
    const node = this._nodeById(fromId);
    if (!node) return false;
    this._setRef(node, key, '');
    this._commit('Diálogo · cortar conexión', `dlg:wire:${fromId}:${key}`);
    this.refreshWires();
    this._updateToolbar();
    return true;
  }

  _setRef(node, key, targetId) {
    if (!node) return;
    if (node.kind === 'condition') {
      if (key === 'then') node.then = targetId;
      else if (key === 'else') node.else = targetId;
      return;
    }
    if (node.kind === 'choice' && key.startsWith('opt:')) {
      const optionId = key.slice(4);
      const option = (node.options || []).find((o) => o.id === optionId);
      if (option) option.next = targetId;
      return;
    }
    if (key === 'next') node.next = targetId;
  }

  _getRef(node, key) {
    if (!node) return '';
    if (node.kind === 'condition') return key === 'then' ? node.then : (key === 'else' ? node.else : '');
    if (node.kind === 'choice' && key.startsWith('opt:')) {
      return (node.options || []).find((o) => o.id === key.slice(4))?.next || '';
    }
    return node.next || '';
  }

  // ---------- Render del editor ----------
  _renderAll() {
    if (!this.root) return;
    this._renderList();
    this._renderName();
    this._renderDatalists();
    this.renderGraph();
    this._renderPreview();
    this.renderVars();
    this._updateToolbar();
    this.applyView();
  }

  _renderList() {
    if (!this.listEl) return;
    this.listEl.innerHTML = '';
    for (const conv of this.library.dialogues) {
      const item = document.createElement('div');
      item.className = `dialogue-list-item${conv.id === this.selectedId ? ' active' : ''}`;
      item.dataset.dialogueItem = conv.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dialogue-list-btn';
      btn.dataset.dialogueSelect = conv.id;
      btn.dataset.focusable = '';
      const strong = document.createElement('strong');
      strong.textContent = conv.name;
      const small = document.createElement('small');
      const info = dialogueSummary(conv);
      small.textContent = `${info.lines} línea${info.lines === 1 ? '' : 's'} · ${info.choices} elección${info.choices === 1 ? '' : 'es'}${conv.startOnPlay ? ' · inicio' : ''}`;
      btn.append(strong, small);
      btn.addEventListener('click', () => this._selectDialogue(conv.id));
      item.appendChild(btn);
      this.listEl.appendChild(item);
    }
    const count = this.root?.querySelector('#dialogueCount');
    if (count) count.textContent = `${this.library.dialogues.length} conv.`;
  }

  _renderName() {
    const conv = this._selectedDialogue();
    if (this.nameInput) {
      this.nameInput.disabled = !conv;
      if (document.activeElement !== this.nameInput) this.nameInput.value = conv ? conv.name : '';
    }
    const startBox = this.root?.querySelector('#dialogueStartOnPlay');
    if (startBox) {
      startBox.disabled = !conv;
      startBox.checked = !!conv?.startOnPlay;
    }
    if (this.previewInfo) this.previewInfo.textContent = conv ? `${conv.name} · vista previa` : 'sin conversación';
  }

  _renderDatalists() {
    const varList = this.root?.querySelector('#dialogueVarList');
    if (varList) {
      varList.innerHTML = '';
      for (const name of this._knownVariables()) {
        const opt = document.createElement('option');
        opt.value = name;
        varList.appendChild(opt);
      }
    }
    const sceneList = this.root?.querySelector('#dialogueSceneList');
    if (sceneList) {
      sceneList.innerHTML = '';
      for (const scene of this.getScenes?.() || []) {
        const opt = document.createElement('option');
        opt.value = scene.id || scene.name || '';
        opt.label = scene.name || scene.id || '';
        sceneList.appendChild(opt);
      }
    }
  }

  _updateToolbar() {
    const conv = this._selectedDialogue();
    const info = conv ? dialogueSummary(conv) : null;
    const pill = this.root?.querySelector('#dialogueStatsPill');
    if (pill) pill.textContent = info ? `${info.nodes} nodos · ${info.lines} líneas` : '0 nodos';
    const startPill = this.root?.querySelector('#dialogueStartPill');
    if (startPill) {
      startPill.textContent = conv?.startOnPlay ? 'inicia al jugar' : 'no inicia al jugar';
      startPill.classList.toggle('good', !!conv?.startOnPlay);
    }
    const canvasInfo = this.root?.querySelector('#dialogueCanvasInfo');
    if (canvasInfo) canvasInfo.textContent = conv ? `${info.lines} líneas · ${info.choices} opciones · ${info.conditions} condiciones · ${info.actions} acciones` : '';
    const startBtn = this.root?.querySelector('[data-dialogue-add="start"]');
    if (startBtn) {
      const hasStart = !!conv?.nodes.some((node) => node.kind === 'start');
      startBtn.disabled = !conv || hasStart;
    }
    const dup = this.root?.querySelector('#dialogueDuplicate');
    const del = this.root?.querySelector('#dialogueDelete');
    if (dup) dup.disabled = !conv;
    if (del) del.disabled = !conv;
    const empty = this.root?.querySelector('#dialogueEmpty');
    if (empty) empty.classList.toggle('hidden', !!conv);
    const testBtn = this.root?.querySelector('#dialogueTest');
    if (testBtn) testBtn.disabled = !conv;
  }

  _atlas() {
    if (this.getAtlas) {
      try { return this.getAtlas(); } catch (err) { return null; }
    }
    return this.engine?.atlas || null;
  }

  renderGraph() {
    if (!this.nodesEl) return;
    this.nodesEl.innerHTML = '';
    this.nodeEls.clear();
    const conv = this._selectedDialogue();
    if (!conv) {
      this.refreshWires();
      return;
    }
    for (const node of conv.nodes) {
      const el = this._buildNodeElement(node);
      if (!el) continue;
      this.nodesEl.appendChild(el);
      this.nodeEls.set(node.id, el);
    }
    this.refreshWires();
  }

  _nodeColor(node) {
    return DIALOGUE_NODE_COLORS[node.kind] || '#9ee8c3';
  }

  _buildNodeElement(node) {
    const conv = this._selectedDialogue();
    if (!conv) return null;
    const el = document.createElement('div');
    el.className = `dialogue-node dialogue-node-${node.kind}`;
    el.dataset.node = node.id;
    el.dataset.nodeKind = node.kind;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.width = `${NODE_W}px`;
    el.style.setProperty('--node-accent', this._nodeColor(node));
    const head = document.createElement('div');
    head.className = 'dialogue-node-head';
    const dot = document.createElement('span');
    dot.className = 'dialogue-node-dot';
    const name = document.createElement('span');
    name.className = 'dialogue-node-name';
    name.textContent = DIALOGUE_NODE_LABELS[node.kind] || node.kind;
    head.append(dot, name);
    if (node.kind !== 'start') {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'dialogue-node-del';
      del.textContent = '×';
      del.dataset.focusable = '';
      del.setAttribute('aria-label', `Eliminar nodo ${DIALOGUE_NODE_LABELS[node.kind]}`);
      del.addEventListener('pointerdown', (e) => e.stopPropagation());
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteNode(node.id);
      });
      head.appendChild(del);
    }
    const body = document.createElement('div');
    body.className = 'dialogue-node-body';
    if (node.kind !== 'start') body.appendChild(this._inputRow('Entrada', 'in', node));
    if (node.kind === 'start') {
      const note = document.createElement('p');
      note.className = 'dialogue-node-note';
      note.textContent = 'Comienza la conversación';
      body.appendChild(note);
      body.appendChild(this._socketRow('Siguiente', 'out', node, 'next'));
    } else if (node.kind === 'line') {
      body.appendChild(this._lineEditor(node));
      body.appendChild(this._socketRow('Siguiente', 'out', node, 'next'));
    } else if (node.kind === 'choice') {
      body.appendChild(this._choiceEditor(node));
    } else if (node.kind === 'condition') {
      body.appendChild(this._conditionEditor(node));
      body.appendChild(this._socketRow('Sí', 'out', node, 'then'));
      body.appendChild(this._socketRow('No', 'out', node, 'else'));
    } else if (node.kind === 'action') {
      body.appendChild(this._actionListEditor(node.actions, node, 'node'));
      body.appendChild(this._socketRow('Siguiente', 'out', node, 'next'));
    }
    el.append(head, body);
    head.addEventListener('pointerdown', (e) => this._onNodeDrag(e, node));
    return el;
  }

  _inputRow(label, socket, node) {
    const row = document.createElement('div');
    row.className = 'dialogue-node-row dialogue-node-input-row';
    const text = document.createElement('span');
    text.className = 'dialogue-node-input-label';
    text.textContent = label;
    const sock = document.createElement('span');
    sock.className = 'dialogue-sock in';
    sock.dataset.socketIn = socket;
    sock.dataset.node = node.id;
    const dot = document.createElement('span');
    dot.className = 'dialogue-sock-dot';
    dot.style.background = this._nodeColor(node);
    sock.appendChild(dot);
    row.append(sock, text);
    return row;
  }

  _socketRow(label, dir, node, key) {
    const row = document.createElement('div');
    row.className = 'dialogue-node-row dialogue-sock-row';
    const text = document.createElement('span');
    text.className = 'dialogue-sock-label';
    text.textContent = label;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `dialogue-sock ${dir}`;
    btn.dataset.socketOut = key;
    btn.dataset.node = node.id;
    btn.title = `${label} · arrastra a otro nodo`;
    const dot = document.createElement('span');
    dot.className = 'dialogue-sock-dot';
    dot.style.background = '#f2b758';
    btn.appendChild(dot);
    if (dir === 'out') {
      btn.addEventListener('pointerdown', (e) => this._onSocketDown(e, node, key));
    }
    row.append(text, btn);
    return row;
  }

  _lineEditor(node) {
    const wrap = document.createElement('div');
    wrap.className = 'dialogue-node-fields';
    const portraitLabel = document.createElement('label');
    portraitLabel.className = 'dialogue-field';
    const pSpan = document.createElement('span');
    pSpan.textContent = 'Retrato';
    const pSelect = document.createElement('select');
    pSelect.dataset.nodePortrait = node.id;
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'Sin retrato';
    pSelect.appendChild(empty);
    const frames = Array.from(new Set((this.getFrames?.() || []).filter(Boolean)));
    if (node.portrait && !frames.includes(node.portrait)) frames.unshift(node.portrait);
    for (const frame of frames) {
      const opt = document.createElement('option');
      opt.value = frame;
      opt.textContent = frame;
      pSelect.appendChild(opt);
    }
    pSelect.value = node.portrait || '';
    pSelect.addEventListener('change', () => {
      node.portrait = clean(pSelect.value, 120);
      this._commit('Diálogo · retrato', `dlg:portrait:${node.id}`);
    });
    portraitLabel.append(pSpan, pSelect);

    const speakerLabel = document.createElement('label');
    speakerLabel.className = 'dialogue-field';
    const sSpan = document.createElement('span');
    sSpan.textContent = 'Hablante';
    const speaker = document.createElement('input');
    speaker.type = 'text';
    speaker.maxLength = 40;
    speaker.placeholder = 'Nombre del personaje';
    speaker.value = node.speaker || '';
    speaker.dataset.nodeSpeaker = node.id;
    speaker.addEventListener('input', () => {
      node.speaker = clean(speaker.value, 40);
      this._commit('Diálogo · hablante', `dlg:speaker:${node.id}`);
    });
    speakerLabel.append(sSpan, speaker);

    const textLabel = document.createElement('label');
    textLabel.className = 'dialogue-field';
    const tSpan = document.createElement('span');
    tSpan.textContent = 'Texto';
    const textarea = document.createElement('textarea');
    textarea.rows = 3;
    textarea.maxLength = 400;
    textarea.placeholder = 'Lo que dice el personaje…';
    textarea.value = node.text || '';
    textarea.dataset.nodeText = node.id;
    textarea.addEventListener('input', () => {
      node.text = clean(textarea.value, 400);
      this._commit('Diálogo · texto', `dlg:text:${node.id}`);
    });
    textLabel.append(tSpan, textarea);
    wrap.append(portraitLabel, speakerLabel, textLabel);
    return wrap;
  }

  _conditionFields(condition, onChange) {
    const row = document.createElement('div');
    row.className = 'dialogue-cond-row';
    const variable = document.createElement('input');
    variable.type = 'text';
    variable.placeholder = 'Variable';
    variable.setAttribute('list', 'dialogueVarList');
    variable.value = condition?.variable || '';
    variable.dataset.condVariable = '';
    const op = document.createElement('select');
    op.dataset.condOp = '';
    for (const opKey of RULE_OPERATORS) {
      const opt = document.createElement('option');
      opt.value = opKey;
      opt.textContent = opKey;
      opt.title = RULE_OPERATOR_LABELS[opKey] || opKey;
      op.appendChild(opt);
    }
    op.value = condition?.op || '>=';
    const value = document.createElement('input');
    value.type = 'number';
    value.step = '1';
    value.value = String(Number.isFinite(Number(condition?.value)) ? Number(condition.value) : 0);
    value.dataset.condValue = '';
    const sync = (structural = false) => {
      const name = clean(variable.value, 40).replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^[^a-zA-Z_]+/, '');
      const next = name ? { variable: name, op: op.value, value: Number(value.value) || 0 } : null;
      const disabled = !name;
      op.disabled = disabled;
      value.disabled = disabled;
      row.classList.toggle('inactive', disabled);
      onChange(next, structural);
    };
    variable.addEventListener('input', () => sync(false));
    op.addEventListener('change', () => sync(false));
    value.addEventListener('input', () => sync(false));
    row.classList.toggle('inactive', !condition?.variable);
    op.disabled = !condition?.variable;
    value.disabled = !condition?.variable;
    row.append(variable, op, value);
    return row;
  }

  _choiceEditor(node) {
    const wrap = document.createElement('div');
    wrap.className = 'dialogue-node-fields';
    const promptLabel = document.createElement('label');
    promptLabel.className = 'dialogue-field';
    const pSpan = document.createElement('span');
    pSpan.textContent = 'Pregunta';
    const prompt = document.createElement('input');
    prompt.type = 'text';
    prompt.maxLength = 160;
    prompt.placeholder = '¿Qué responde el jugador?';
    prompt.value = node.text || '';
    prompt.dataset.choiceText = node.id;
    prompt.addEventListener('input', () => {
      node.text = clean(prompt.value, 160);
      this._commit('Diálogo · pregunta', `dlg:choice:${node.id}`);
    });
    promptLabel.append(pSpan, prompt);
    wrap.appendChild(promptLabel);

    const list = document.createElement('div');
    list.className = 'dialogue-options-list';
    node.options.forEach((option, index) => {
      const box = document.createElement('div');
      box.className = 'dialogue-option-box';
      box.dataset.optionId = option.id;
      const top = document.createElement('div');
      top.className = 'dialogue-option-top';
      const label = document.createElement('input');
      label.type = 'text';
      label.maxLength = 120;
      label.placeholder = `Respuesta ${index + 1}`;
      label.value = option.label || '';
      label.dataset.optionLabel = option.id;
      label.addEventListener('input', () => {
        option.label = clean(label.value, 120);
        this._commit('Diálogo · respuesta', `dlg:opt:${node.id}:${option.id}`);
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'dialogue-node-del';
      del.textContent = '×';
      del.dataset.focusable = '';
      del.setAttribute('aria-label', `Quitar respuesta ${index + 1}`);
      del.addEventListener('click', () => {
        if (node.options.length <= 1) {
          this.onToast('Una elección necesita al menos una respuesta.');
          return;
        }
        node.options.splice(index, 1);
        this._structureChanged('Diálogo · quitar respuesta');
      });
      top.append(label, del);

      const condTitle = document.createElement('span');
      condTitle.className = 'dialogue-option-sub';
      condTitle.textContent = 'Condición (vacía = siempre)';
      const condRow = this._conditionFields(option.condition, (next) => {
        option.condition = next;
        this._commit('Diálogo · condición de respuesta', `dlg:optcond:${node.id}:${option.id}`);
      });
      condRow.dataset.optionCond = option.id;

      const actionsTitle = document.createElement('span');
      actionsTitle.className = 'dialogue-option-sub';
      actionsTitle.textContent = 'Acciones al elegir';
      const actionBox = this._actionListEditor(option.actions, node, `opt:${option.id}`);
      actionBox.dataset.optionActions = option.id;

      const target = document.createElement('div');
      target.className = 'dialogue-node-row dialogue-sock-row';
      const targetLabel = document.createElement('span');
      targetLabel.className = 'dialogue-sock-label';
      targetLabel.textContent = 'Ir a';
      const sock = document.createElement('button');
      sock.type = 'button';
      sock.className = 'dialogue-sock out';
      sock.dataset.socketOut = `opt:${option.id}`;
      sock.dataset.node = node.id;
      sock.title = 'Arrastra a la respuesta o línea siguiente';
      const dot = document.createElement('span');
      dot.className = 'dialogue-sock-dot';
      dot.style.background = '#d69bff';
      sock.appendChild(dot);
      sock.addEventListener('pointerdown', (e) => this._onSocketDown(e, node, `opt:${option.id}`));
      target.append(targetLabel, sock);
      box.append(top, condTitle, condRow, actionsTitle, actionBox, target);
      list.appendChild(box);
    });
    wrap.appendChild(list);
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn ghost small dialogue-add-option';
    addBtn.textContent = '+ Respuesta';
    addBtn.dataset.focusable = '';
    addBtn.disabled = node.options.length >= DIALOGUE_MAX_OPTIONS;
    addBtn.addEventListener('click', () => {
      if (node.options.length >= DIALOGUE_MAX_OPTIONS) return;
      node.options.push({ ...defaultDialogueOption(node.options.length), id: this._uniqueOptionId(node), label: `Opción ${node.options.length + 1}` });
      this._structureChanged('Diálogo · añadir respuesta');
    });
    wrap.appendChild(addBtn);
    return wrap;
  }

  _conditionEditor(node) {
    const wrap = document.createElement('div');
    wrap.className = 'dialogue-node-fields';
    const title = document.createElement('span');
    title.className = 'dialogue-option-sub';
    title.textContent = 'Si la variable cumple';
    wrap.appendChild(title);
    const row = this._conditionFields(
      { variable: node.variable || 'puntos', op: node.op || '>=', value: node.value ?? 0 },
      (next) => {
        node.variable = next?.variable || '';
        node.op = next?.op || '>=';
        node.value = next ? next.value : 0;
        this._commit('Diálogo · condición', `dlg:cond:${node.id}`);
      },
    );
    row.dataset.nodeCondition = node.id;
    wrap.appendChild(row);
    return wrap;
  }

  _actionListEditor(actions, node, ownerKey) {
    const box = document.createElement('div');
    box.className = 'dialogue-actions-list';
    if (!actions) actions = [];
    actions.forEach((action, index) => {
      box.appendChild(this._actionRow(action, node, ownerKey, index, actions));
    });
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn ghost small dialogue-add-action';
    addBtn.textContent = '+ Acción';
    addBtn.dataset.focusable = '';
    addBtn.disabled = actions.length >= DIALOGUE_MAX_ACTIONS;
    addBtn.addEventListener('click', () => {
      if (actions.length >= DIALOGUE_MAX_ACTIONS) return;
      actions.push({ type: 'set_var', variable: 'puntos', value: 0 });
      this._structureChanged('Diálogo · añadir acción');
    });
    box.appendChild(addBtn);
    return box;
  }

  _actionRow(action, node, ownerKey, index, actions) {
    const row = document.createElement('div');
    row.className = 'dialogue-action-row';
    row.dataset.actionIndex = String(index);
    const type = document.createElement('select');
    type.dataset.actionType = '';
    for (const key of DIALOGUE_ACTION_TYPES) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = DIALOGUE_ACTION_LABELS[key];
      type.appendChild(opt);
    }
    type.value = action.type;
    const fields = document.createElement('div');
    fields.className = 'dialogue-action-fields';
    const buildFields = () => {
      fields.innerHTML = '';
      if (action.type === 'change_scene') {
        const scene = document.createElement('select');
        scene.dataset.actionScene = '';
        const current = action.scene || '';
        const scenes = this.getScenes?.() || [];
        const optBlank = document.createElement('option');
        optBlank.value = '';
        optBlank.textContent = 'Elige escena…';
        scene.appendChild(optBlank);
        const seen = new Set();
        for (const s of scenes) {
          const id = s.id || s.name || '';
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const opt = document.createElement('option');
          opt.value = id;
          opt.textContent = s.name || id;
          scene.appendChild(opt);
        }
        if (current && !seen.has(current)) {
          const opt = document.createElement('option');
          opt.value = current;
          opt.textContent = current;
          scene.appendChild(opt);
        }
        scene.value = current;
        scene.addEventListener('change', () => {
          action.scene = clean(scene.value, 60);
          this._commit('Diálogo · acción de escena', `dlg:action:${node.id}:${ownerKey}:${index}`);
        });
        fields.appendChild(scene);
      } else {
        const variable = document.createElement('input');
        variable.type = 'text';
        variable.placeholder = 'Variable';
        variable.setAttribute('list', 'dialogueVarList');
        variable.value = action.variable || '';
        variable.dataset.actionVariable = '';
        const number = document.createElement('input');
        number.type = 'number';
        number.step = '1';
        number.value = String(Number.isFinite(Number(action.type === 'add_var' ? action.amount : action.value)) ? Number(action.type === 'add_var' ? action.amount : action.value) : 0);
        number.dataset.actionValue = '';
        variable.addEventListener('input', () => {
          action.variable = clean(variable.value, 40).replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^[^a-zA-Z_]+/, '');
          this._commit('Diálogo · acción', `dlg:action:${node.id}:${ownerKey}:${index}`);
        });
        number.addEventListener('input', () => {
          const n = Number(number.value) || 0;
          if (action.type === 'add_var') action.amount = n;
          else action.value = n;
          this._commit('Diálogo · acción', `dlg:action:${node.id}:${ownerKey}:${index}`);
        });
        fields.append(variable, number);
      }
    };
    buildFields();
    type.addEventListener('change', () => {
      const nextType = DIALOGUE_ACTION_TYPES.includes(type.value) ? type.value : 'set_var';
      if (nextType === 'change_scene') {
        action.type = 'change_scene';
        action.scene = action.scene || (this.getScenes?.()[0]?.id || '');
        delete action.variable;
        delete action.value;
        delete action.amount;
      } else {
        const previous = action.variable || 'puntos';
        const previousValue = action.type === 'add_var' ? Number(action.amount) : Number(action.value);
        action.type = nextType;
        action.variable = previous;
        if (nextType === 'set_var') action.value = Number.isFinite(previousValue) ? previousValue : 0;
        else action.amount = Number.isFinite(previousValue) ? previousValue : 0;
        delete action.scene;
        if (nextType === 'set_var') delete action.amount;
        else delete action.value;
      }
      this._structureChanged('Diálogo · tipo de acción');
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'dialogue-node-del';
    del.textContent = '×';
    del.dataset.focusable = '';
    del.setAttribute('aria-label', 'Quitar acción');
    del.addEventListener('click', () => {
      actions.splice(index, 1);
      this._structureChanged('Diálogo · quitar acción');
    });
    row.append(type, fields, del);
    return row;
  }

  // ---------- Cables y arrastre ----------
  _onSocketDown(event, node, key) {
    if (event.button !== undefined && event.button !== 0) return;
    const start = this._socketPoint(node.id, key, 'out') || this._viewCenter();
    event.preventDefault();
    event.stopPropagation();
    this.pendingWire = { from: node.id, key, x: start.x, y: start.y };
    const toGraph = (e) => {
      const p = localPointer(this.stage, e.clientX, e.clientY);
      return {
        x: (p.x - this.view.panX) / this.view.zoom,
        y: (p.y - this.view.panY) / this.view.zoom,
      };
    };
    const move = (e) => {
      if (!this.pendingWire) return;
      const p = toGraph(e);
      this.pendingWire.x = p.x;
      this.pendingWire.y = p.y;
      this.refreshWires();
    };
    const up = (e) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this._cancelDrag = null;
      const pending = this.pendingWire;
      this.pendingWire = null;
      if (!pending) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const targetEl = under?.closest?.('[data-socket-in]');
      const targetNodeEl = under?.closest?.('.dialogue-node');
      if (targetEl?.dataset?.node) {
        this._connect(pending.from, pending.key, targetEl.dataset.node);
      } else if (targetNodeEl?.dataset?.node && targetNodeEl.dataset.node !== pending.from) {
        this._connect(pending.from, pending.key, targetNodeEl.dataset.node);
      }
      this.refreshWires();
    };
    this._cancelDrag = up;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.refreshWires();
  }

  _onNodeDrag(event, node) {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target?.closest?.('button')) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const ox = node.x;
    const oy = node.y;
    const el = this.nodeEls.get(node.id);
    const height = el?.offsetHeight || 160;
    let moved = false;
    const move = (e) => {
      const d = localDelta(e.clientX - startX, e.clientY - startY, this.inner);
      const dx = d.x / this.view.zoom;
      const dy = d.y / this.view.zoom;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      moved = true;
      node.x = Math.round(clamp(ox + dx, 4, INNER_W - NODE_W - 4));
      node.y = Math.round(clamp(oy + dy, 4, INNER_H - height - 4));
      if (el) { el.style.left = `${node.x}px`; el.style.top = `${node.y}px`; }
      this.refreshWires();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this._cancelDrag = null;
      if (moved) this._commit('Diálogo · mover nodo', `dlg:move:${node.id}`);
    };
    this._cancelDrag = up;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  _socketPoint(nodeId, key, dir) {
    const nodeEl = this.nodeEls.get(nodeId);
    if (!nodeEl) return null;
    const selector = dir === 'out'
      ? `[data-socket-out="${key}"]`
      : `[data-socket-in="${key}"]`;
    const sock = nodeEl.querySelector(selector);
    const dot = sock?.querySelector('.dialogue-sock-dot') || sock;
    if (!dot || !this.inner) return null;
    const r = dot.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) return null;
    const p = localOffset(this.inner, r.left + r.width / 2, r.top + r.height / 2);
    return { x: p.x / this.view.zoom, y: p.y / this.view.zoom };
  }

  _wirePath(p1, p2) {
    const dx = Math.max(34, Math.abs(p2.x - p1.x) * 0.45);
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${(p1.x + dx).toFixed(1)} ${p1.y.toFixed(1)}, ${(p2.x - dx).toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  _wireList() {
    const conv = this._selectedDialogue();
    const out = [];
    if (!conv) return out;
    const ids = new Set(conv.nodes.map((node) => node.id));
    for (const node of conv.nodes) {
      if (node.kind === 'choice') {
        for (const option of node.options || []) {
          if (option.next && ids.has(option.next)) out.push({ from: node.id, key: `opt:${option.id}`, to: option.next });
        }
      } else if (node.kind === 'condition') {
        if (node.then && ids.has(node.then)) out.push({ from: node.id, key: 'then', to: node.then });
        if (node.else && ids.has(node.else)) out.push({ from: node.id, key: 'else', to: node.else });
      } else if (node.next && ids.has(node.next)) {
        out.push({ from: node.id, key: 'next', to: node.next });
      }
    }
    return out;
  }

  refreshWires() {
    const svg = this.wiresEl;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const conv = this._selectedDialogue();
    if (!conv || !this.inner || this.inner.getBoundingClientRect().width <= 0) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (const wire of this._wireList()) {
      const p1 = this._socketPoint(wire.from, wire.key, 'out');
      const p2 = this._socketPoint(wire.to, 'in', 'in');
      if (!p1 || !p2) continue;
      const d = this._wirePath(p1, p2);
      const hit = document.createElementNS(ns, 'path');
      hit.setAttribute('d', d);
      hit.setAttribute('fill', 'none');
      hit.setAttribute('stroke', 'rgba(0,0,0,0.001)');
      hit.setAttribute('stroke-width', '14');
      hit.setAttribute('pointer-events', 'stroke');
      hit.setAttribute('class', 'dialogue-wire-hit');
      hit.style.cursor = 'pointer';
      const line = document.createElementNS(ns, 'path');
      line.setAttribute('d', d);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', '#f2b758');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('pointer-events', 'none');
      svg.appendChild(hit);
      svg.appendChild(line);
      hit.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._disconnect(wire.from, wire.key);
      });
    }
    if (this.pendingWire) {
      const pending = this.pendingWire;
      const p1 = this._socketPoint(pending.from, pending.key, 'out') || { x: pending.x, y: pending.y };
      const line = document.createElementNS(ns, 'path');
      line.setAttribute('d', this._wirePath(p1, { x: pending.x, y: pending.y }));
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', '#f2b758');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-dasharray', '5 5');
      line.setAttribute('pointer-events', 'none');
      svg.appendChild(line);
    }
  }

  _viewCenter() {
    const w = this.stage?.clientWidth || 0;
    const h = this.stage?.clientHeight || 0;
    return {
      x: (w / 2 - this.view.panX) / this.view.zoom,
      y: (h / 2 - this.view.panY) / this.view.zoom,
    };
  }

  _zoomAt(clientX, clientY, factor) {
    if (!this.stage) return;
    const p = localPointer(this.stage, clientX, clientY);
    const gx = (p.x - this.view.panX) / this.view.zoom;
    const gy = (p.y - this.view.panY) / this.view.zoom;
    const next = clamp(this.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.view.zoom = next;
    this.view.panX = p.x - gx * next;
    this.view.panY = p.y - gy * next;
    this.applyView();
  }

  _zoomAtStageCenter(factor) {
    if (!this.stage) return;
    const rect = this.stage.getBoundingClientRect();
    this._zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  }

  applyView() {
    if (this.inner) {
      this.inner.style.transformOrigin = '0 0';
      this.inner.style.transform = `translate(${this.view.panX}px, ${this.view.panY}px) scale(${this.view.zoom})`;
    }
    if (this.zoomInfo) this.zoomInfo.textContent = `${Math.round(this.view.zoom * 100)}%`;
  }

  fitView() {
    if (!this.stage) return;
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    if (w < 40 || h < 40) return;
    const conv = this._selectedDialogue();
    const nodes = conv?.nodes || [];
    if (!nodes.length) {
      this.view.zoom = 1;
      this.view.panX = 0;
      this.view.panY = 0;
      this.applyView();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const node of nodes) {
      const el = this.nodeEls.get(node.id);
      const nh = el?.offsetHeight || 180;
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + NODE_W);
      maxY = Math.max(maxY, node.y + nh);
    }
    const pad = 34;
    const bw = Math.max(1, maxX - minX + pad * 2);
    const bh = Math.max(1, maxY - minY + pad * 2);
    const zoom = clamp(Math.min(w / bw, h / bh), 0.32, 1.05);
    this.view.zoom = zoom;
    this.view.panX = (w - (minX + maxX) * zoom) / 2;
    this.view.panY = (h - (minY + maxY) * zoom) / 2;
    this.applyView();
  }

  // ---------- Vista previa jugable ----------
  startPreview() {
    const conv = this._selectedDialogue();
    if (!conv) {
      this.onToast('Crea una conversación primero.');
      return false;
    }
    this._syncPreviewVars(false);
    this.previewRuntime.setLibrary(cloneJson(normalizeDialogueLibrary(this.library)));
    this.previewSceneTarget = '';
    this.previewActive = true;
    this.previewRuntime.start(conv.id);
    this._renderPreview();
    this.renderVars();
    this.onToast(`Probando «${conv.name}» en la vista previa.`);
    return true;
  }

  _previewAdvance() {
    if (!this.previewActive) return;
    this.previewRuntime.advance();
    this._renderPreview();
    this.renderVars();
  }

  _previewChoose(index) {
    if (!this.previewActive) return;
    this.previewRuntime.choose(index);
    this._renderPreview();
    this.renderVars();
  }

  _renderPreview() {
    if (!this.root) return;
    const conv = this._selectedDialogue();
    if (!conv) {
      if (this.previewSpeaker) this.previewSpeaker.textContent = '';
      if (this.previewText) this.previewText.textContent = 'Sin conversación seleccionada.';
      if (this.previewChoices) this.previewChoices.innerHTML = '';
      if (this.previewStep) this.previewStep.textContent = '';
      if (this.previewContinue) this.previewContinue.hidden = true;
      if (this.previewStatus) this.previewStatus.textContent = '';
      this._setPreviewPortrait('');
      return;
    }
    let state;
    let interactive = false;
    if (this.previewActive && this.previewRuntime.dialogueId === conv.id) {
      interactive = true;
      state = this.previewRuntime.getState();
    } else {
      const preview = new DialogueRuntime({ version: 1, dialogues: [cloneJson(conv)] }, { variables: { ...this.previewVars } });
      state = preview.start(conv.id);
    }
    const active = !!state?.active;
    if (this.previewSpeaker) {
      this.previewSpeaker.textContent = state?.speaker || (state?.kind === 'choice' ? (conv.name || 'Elige') : '');
    }
    if (this.previewStep) this.previewStep.textContent = active ? `${state.kind === 'choice' ? 'Elección' : `Línea ${state.step + 1}`}` : '';
    if (this.previewText) {
      if (active) this.previewText.textContent = state.text || (state.kind === 'choice' ? '' : '…');
      else if (this.previewActive) this.previewText.textContent = state?.finished ? 'Fin del diálogo.' : 'La conversación no tiene líneas todavía.';
      else this.previewText.textContent = state?.finished ? 'La conversación termina aquí.' : 'La conversación no tiene líneas todavía.';
    }
    if (this.previewChoices) {
      this.previewChoices.innerHTML = '';
      const options = active && state.kind === 'choice' ? (state.options || []) : [];
      for (const opt of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ghost small dialogue-preview-choice';
        btn.textContent = opt.label;
        btn.dataset.previewChoice = String(opt.index);
        btn.dataset.focusable = '';
        btn.disabled = !interactive;
        if (interactive) btn.addEventListener('click', () => this._previewChoose(opt.index));
        this.previewChoices.appendChild(btn);
      }
      this.previewChoices.classList.toggle('hidden', !options.length);
    }
    if (this.previewContinue) {
      this.previewContinue.hidden = !(interactive && active && state.kind === 'line');
    }
    this._setPreviewPortrait(active ? state.portrait : '');
    if (this.previewStatus) {
      if (interactive) {
        if (!active) this.previewStatus.textContent = state?.finished ? 'Fin del diálogo · pulsa Probar para repetir.' : 'Sin respuestas disponibles.';
        else if (state.error) this.previewStatus.textContent = state.error;
        else if (state.kind === 'choice') this.previewStatus.textContent = `Elige una respuesta · ${state.options.length} disponible${state.options.length === 1 ? '' : 's'}`;
        else this.previewStatus.textContent = `Línea ${state.step + 1} · la acción de interactuar avanza`;
      } else {
        this.previewStatus.textContent = 'Vista previa · pulsa Probar para recorrer las ramas.';
      }
    }
  }

  _setPreviewPortrait(frameName) {
    if (!this.previewPortraitCanvas || !this.previewPortraitWrap) return;
    const ok = !!frameName && drawDialoguePortrait(this.previewPortraitCanvas, this._atlas(), frameName);
    this.previewPortraitWrap.classList.toggle('empty', !ok);
  }

  renderVars() {
    if (!this.varsEl) return;
    this.varsEl.innerHTML = '';
    const names = this._knownVariables();
    // Sólo se muestran las variables que usan los diálogos o el grafo actual,
    // con campos editables para probar condiciones y ramas en vivo.
    const used = new Set(dialogueVariables(this.library));
    const list = names.filter((name) => used.has(name) || Object.prototype.hasOwnProperty.call(this.getVariables?.() || {}, name));
    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'muted dialogue-vars-empty';
      p.textContent = 'Sin variables. Añade una condición o acción para probar ramas según su valor.';
      this.varsEl.appendChild(p);
    }
    for (const name of list) {
      const row = document.createElement('label');
      row.className = 'dialogue-var-row';
      const label = document.createElement('span');
      label.textContent = name;
      const input = document.createElement('input');
      input.type = 'number';
      input.step = '1';
      input.value = String(Number.isFinite(Number(this.previewVars[name])) ? Number(this.previewVars[name]) : 0);
      input.dataset.dialogueVar = name;
      input.setAttribute('aria-label', `Valor de prueba de ${name}`);
      input.addEventListener('input', () => {
        this.previewVars[name] = Number(input.value) || 0;
        if (this.previewActive) this.previewRuntime.refresh();
        this._renderPreview();
      });
      row.append(label, input);
      this.varsEl.appendChild(row);
    }
    if (this.varsInfo) this.varsInfo.textContent = list.length ? `${list.length} variable${list.length === 1 ? '' : 's'}` : '';
  }
}
