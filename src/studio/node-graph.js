// Grafo de nodos de Probon Studio, al estilo Godot/Unity: escena y sistemas
// conectados, con valores en vivo y edición visual del flujo del juego.
import { localDelta } from '../ui/orientation.js';
import {
  RULE_CATEGORIES,
  isRuleNodeKind, isRuleLikeKind, ruleNodeMeta, defaultRuleConfig,
  normalizeRuleConfig, normalizeRuleGraphState, validateRuleGraph, ruleNodeSummary,
  allRuleNodeKinds,
} from '../core/visual-rules.js';
const DEFAULT_NODES = [
  ['world', 'Mundo', 'world', 18, 230],
  ['player', 'Jugador', 'player', 18, 80],
  ['camera', 'Cámara', 'camera', 162, 48],
  ['render', 'Render 2D', 'render', 306, 48],
  ['ecs', 'ECS', 'ecs', 18, 350],
  ['colonists', 'Colonos', 'colonists', 162, 288],
  ['enemies', 'Enemigos', 'enemies', 162, 366],
  ['physics', 'Física 2D', 'physics', 306, 126],
  ['audio', 'Audio', 'audio', 306, 204],
  ['ai', 'IA Copiloto', 'ai', 162, 204],
  ['save', 'Guardado', 'save', 18, 456],
  ['optimizer', 'Optimizador', 'optimizer', 306, 306],
  ['errors', 'Errores', 'errors', 162, 444],
];

const DEFAULT_EDGES = [
  ['world', 'player'], ['world', 'render'], ['world', 'physics'], ['world', 'audio'],
  ['ecs', 'player'], ['ecs', 'colonists'], ['ecs', 'enemies'],
  ['render', 'camera'], ['ai', 'colonists'], ['ai', 'player'],
  ['save', 'world'], ['optimizer', 'render'], ['optimizer', 'physics'],
  ['errors', 'optimizer'], ['physics', 'player'], ['audio', 'player'],
];

const NODE_COLORS = {
  world: '#43c08f', player: '#67b7ff', camera: '#9fd7ff', render: '#f2b758',
  ecs: '#8fe5bf', colonists: '#9ccc65', enemies: '#ff7b7b', physics: '#67b7ff',
  audio: '#d69bff', ai: '#f2b758', save: '#c9c9df', optimizer: '#ffd27d',
  errors: '#ff8c8c', custom: '#b8e5cf',
};

export function createDefaultGraph() {
  return {
    nodes: DEFAULT_NODES.map(([id, title, kind, x, y]) => ({ id, title, kind, x, y })),
    edges: DEFAULT_EDGES.map(([a, b]) => ({ a, b })),
    variables: {},
  };
}

export class NodeGraph {
  constructor(options = {}) {
    this.onSelect = options.onSelect || (() => {});
    this.onToast = options.onToast || (() => {});
    this.onChange = options.onChange || (() => {});
    this.getRuleContext = options.getRuleContext || null;
    this.nodes = new Map();
    this.edges = [];
    this.variables = {};
    this.selected = null;
    this.connectMode = false;
    this.pendingConnect = null;
    this.drag = null;
    this.host = null;
    this.inner = null;
    this.svg = null;
    this.nodeEls = new Map();
    this.innerW = 440;
    this.innerH = 530;
    this.activeNodes = new Set();
    this.validation = { ok: true, valid: true, issues: [], invalidEdgeKeys: [], invalidNodeIds: [] };
    this.state = createDefaultGraph();
    this._loadState(this.state);
  }

  _loadState(state) {
    const normalized = normalizeRuleGraphState(state);
    this.nodes.clear();
    this.edges = [];
    this.variables = { ...normalized.variables };
    for (const n of normalized.nodes) {
      const node = {
        id: n.id, title: n.title || n.id, kind: n.kind || 'custom',
        x: Number.isFinite(n.x) ? n.x : 20, y: Number.isFinite(n.y) ? n.y : 20,
      };
      if (n.config && typeof n.config === 'object') node.config = { ...n.config };
      this.nodes.set(node.id, node);
    }
    for (const e of normalized.edges) {
      this.edges.push({ a: e.a, b: e.b });
    }
    if (this.edges.length === 0 && this.nodes.size > 0) {
      // permite un grafo vacío si así se guardó
    }
    this.selected = this.nodes.has(this.selected) ? this.selected : (this.nodes.keys().next().value || null);
  }

  getState() {
    return {
      nodes: [...this.nodes.values()].map((n) => {
        const out = { id: n.id, title: n.title, kind: n.kind, x: n.x, y: n.y };
        if (n.config && typeof n.config === 'object') {
          try { out.config = JSON.parse(JSON.stringify(n.config)); } catch (err) { out.config = { ...n.config }; }
        }
        return out;
      }),
      edges: this.edges.map((e) => ({ a: e.a, b: e.b })),
      variables: { ...this.variables },
    };
  }

  setState(state) {
    if (!state || !Array.isArray(state.nodes)) return;
    this.state = state;
    this._loadState(state);
    this.refresh();
    this._notifySelect();
  }

  _ruleContext() {
    try {
      if (typeof this.getRuleContext === 'function') return this.getRuleContext();
      return this.getRuleContext || undefined;
    } catch (err) {
      return undefined;
    }
  }

  validateRules(context) {
    const ctx = context === undefined ? this._ruleContext() : context;
    this.validation = validateRuleGraph(this.getState(), ctx);
    this._applyValidationDom();
    return this.validation;
  }

  _updateRuleStatus() {
    const el = this.host?.querySelector('#graphRuleStatus');
    if (!el) return;
    const ruleNodes = [...this.nodes.values()].filter((n) => isRuleNodeKind(n.kind) || isRuleLikeKind(n.kind));
    if (!ruleNodes.length) {
      el.textContent = 'Sin reglas visuales';
      el.className = 'studio-graph-status';
      el.title = '';
      return;
    }
    const issues = this.validation?.issues || [];
    if (!issues.length) {
      el.textContent = `${ruleNodes.length} nodo${ruleNodes.length === 1 ? '' : 's'} de regla · conexiones válidas`;
      el.className = 'studio-graph-status ok';
      el.title = '';
      return;
    }
    el.textContent = `${issues.length} conexión${issues.length === 1 ? '' : 'es'} o regla${issues.length === 1 ? '' : 's'} inválida${issues.length === 1 ? '' : 's'} antes de probar`;
    el.className = 'studio-graph-status invalid';
    el.title = issues.slice(0, 6).map((i) => i.message).join(' · ');
  }

  _applyValidationDom() {
    const invalidNodes = new Set(this.validation?.invalidNodeIds || []);
    for (const [id, rec] of this.nodeEls) {
      rec.el.classList.toggle('invalid', invalidNodes.has(id));
      rec.el.classList.toggle('active', this.activeNodes.has(id));
    }
    if (this.svg) {
      const invalidEdges = new Set(this.validation?.invalidEdgeKeys || []);
      for (const line of this.svg.querySelectorAll('line[data-edge-key]')) {
        const key = line.getAttribute('data-edge-key') || '';
        const parts = key.split('->');
        const active = parts.length === 2 && this.activeNodes.has(parts[0]) && this.activeNodes.has(parts[1]);
        const invalid = invalidEdges.has(key);
        line.classList.toggle('invalid', invalid);
        line.classList.toggle('active', active && !invalid);
        if (invalid) line.setAttribute('stroke', 'rgba(255,123,123,.85)');
        else if (active) line.setAttribute('stroke', 'rgba(143,229,191,.85)');
        else line.setAttribute('stroke', 'rgba(125,214,177,.35)');
        line.setAttribute('stroke-width', invalid ? '1.5' : active ? '2' : '1.3');
      }
    }
    this._updateRuleStatus();
  }

  setActiveNodes(ids) {
    const list = ids && typeof ids[Symbol.iterator] === 'function' ? [...ids] : [];
    const next = new Set(list);
    let changed = next.size !== this.activeNodes.size;
    if (!changed) {
      for (const id of next) if (!this.activeNodes.has(id)) { changed = true; break; }
    }
    if (!changed) return;
    this.activeNodes = next;
    this._applyValidationDom();
  }

  _emitChange(label, key) {
    if (typeof this.onChange === 'function') {
      try { this.onChange(label, key); } catch (err) { /* un fallo del historial no bloquea el grafo */ }
    }
  }

  mount(host, options = {}) {
    if (!host) return;
    this.onSelect = options.onSelect || this.onSelect;
    if (typeof options.onChange === 'function') this.onChange = options.onChange;
    if (options.getRuleContext) this.getRuleContext = options.getRuleContext;
    this.host = host;
    const kindOptions = this._kindOptionsHtml();
    host.innerHTML = `
      <div class="studio-graph-tools">
        <select id="graphAddKind" class="studio-graph-add" aria-label="Tipo de nodo" data-focusable>${kindOptions}</select>
        <button type="button" class="btn ghost small" id="graphAdd" data-focusable>+ Añadir</button>
        <button type="button" class="btn ghost small" id="graphConnect" data-focusable>Conectar</button>
        <button type="button" class="btn ghost small" id="graphDelete" data-focusable>Eliminar</button>
        <button type="button" class="btn ghost small" id="graphLayout" data-focusable>Auto</button>
      </div>
      <div class="studio-graph-status" id="graphRuleStatus" role="status">Sin reglas visuales</div>
      <div class="studio-graph" id="studioGraph">
        <div class="studio-graph-inner" id="studioGraphInner"></div>
      </div>
    `;
    this.inner = host.querySelector('#studioGraphInner');
    if (this.inner) {
      this.inner.style.width = `${this.innerW}px`;
      this.inner.style.height = `${this.innerH}px`;
    }
    host.querySelector('#graphAdd')?.addEventListener('click', () => {
      const kind = host.querySelector('#graphAddKind')?.value || 'custom';
      const meta = ruleNodeMeta(kind);
      const title = meta ? meta.title : `Nodo ${this.nodes.size + 1}`;
      this.addNode(title, kind);
      this.onToast(meta ? `Regla añadida: ${this.nodes.get(this.selected)?.title || title}` : `Nodo añadido: ${title}`);
    });
    host.querySelector('#graphConnect')?.addEventListener('click', () => {
      this.connectMode = !this.connectMode;
      this.pendingConnect = null;
      this._refreshTools();
      this.onToast(this.connectMode ? 'Modo conectar: pulsa un nodo y luego otro.' : 'Modo conectar desactivado.');
    });
    host.querySelector('#graphDelete')?.addEventListener('click', () => this.deleteSelected());
    host.querySelector('#graphLayout')?.addEventListener('click', () => { this.autoLayout(); this.onToast('Nodos auto-organizados.'); });
    // Arrastrar el fondo desplaza el grafo (ratón o dedo): así se llega a
    // todos los nodos también en el móvil y en la tira del taller.
    const scroller = host.querySelector('#studioGraph');
    if (scroller) {
      scroller.addEventListener('pointerdown', (e) => {
        if (e.target && e.target.closest && e.target.closest('.studio-node')) return;
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY;
        const sl = scroller.scrollLeft, st = scroller.scrollTop;
        const move = (ev) => {
          const d = localDelta(ev.clientX - sx, ev.clientY - sy, scroller);
          scroller.scrollLeft = sl - d.x;
          scroller.scrollTop = st - d.y;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      });
    }
    this.refresh();
  }

  _kindOptionsHtml() {
    const kinds = allRuleNodeKinds();
    const groups = ['event', 'condition', 'action'].map((category) => {
      const items = kinds
        .filter((kind) => ruleNodeMeta(kind)?.category === category)
        .map((kind) => {
          const meta = ruleNodeMeta(kind);
          return `<option value="${kind}">${meta?.label || meta?.title || kind}</option>`;
        })
        .join('');
      return items ? `<optgroup label="${RULE_CATEGORIES[category]}">${items}</optgroup>` : '';
    }).join('');
    return `<option value="custom">Nodo libre</option>${groups}`;
  }

  // Rehace el selector de tipos cuando se activan o desactivan extensiones
  // que aportan nodos visuales.
  refreshRuleKinds() {
    if (!this.host) return;
    const sel = this.host.querySelector('#graphAddKind');
    if (sel) {
      const current = sel.value;
      sel.innerHTML = this._kindOptionsHtml();
      if ([...sel.options].some((opt) => opt.value === current)) sel.value = current;
    }
    this.refresh();
  }

  unmount() {
    this.host = null;
    this.inner = null;
    this.nodeEls.clear();
  }

  _refreshTools() {
    if (!this.host) return;
    const b = this.host.querySelector('#graphConnect');
    if (b) b.classList.toggle('accent', this.connectMode);
  }

  refresh() {
    this.validation = validateRuleGraph(this.getState(), this._ruleContext());
    if (!this.inner) {
      if (this.host) {
        this.inner = this.host.querySelector('#studioGraphInner');
        if (this.inner) {
          this.inner.style.width = `${this.innerW}px`;
          this.inner.style.height = `${this.innerH}px`;
        }
      }
      if (!this.inner) {
        this._updateRuleStatus();
        return;
      }
    }
    this.inner.innerHTML = '';
    this.nodeEls.clear();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'studio-edges');
    svg.setAttribute('width', String(this.innerW));
    svg.setAttribute('height', String(this.innerH));
    svg.style.position = 'absolute';
    svg.style.left = '0';
    svg.style.top = '0';
    svg.style.pointerEvents = 'none';
    this.svg = svg;
    this.inner.appendChild(svg);
    const invalidNodes = new Set(this.validation.invalidNodeIds || []);
    for (const node of this.nodes.values()) {
      const el = document.createElement('div');
      const meta = ruleNodeMeta(node.kind);
      el.className = `studio-node${node.id === this.selected ? ' selected' : ''}${invalidNodes.has(node.id) ? ' invalid' : ''}${this.activeNodes.has(node.id) ? ' active' : ''}${meta ? ' rule-node' : ''}`;
      el.dataset.node = node.id;
      if (meta) el.dataset.ruleKind = node.kind;
      el.tabIndex = 0;
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
      const dot = document.createElement('span');
      dot.className = 'studio-node-dot';
      dot.style.background = meta?.color || NODE_COLORS[node.kind] || NODE_COLORS.custom;
      const title = document.createElement('span');
      title.className = 'studio-node-title';
      title.textContent = node.title;
      const stats = document.createElement('span');
      stats.className = 'studio-node-stats';
      stats.textContent = isRuleNodeKind(node.kind) ? ruleNodeSummary(node) : '…';
      el.append(dot, title, stats);
      el.addEventListener('pointerdown', (e) => this._nodeDown(e, node));
      this.inner.appendChild(el);
      this.nodeEls.set(node.id, { el, stats });
    }
    this.refreshEdges();
    this._refreshTools();
    this._updateRuleStatus();
  }

  refreshEdges() {
    if (!this.svg) return;
    const svg = this.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const ns = 'http://www.w3.org/2000/svg';
    const invalidEdges = new Set(this.validation?.invalidEdgeKeys || []);
    for (const edge of this.edges) {
      const a = this.nodes.get(edge.a), b = this.nodes.get(edge.b);
      if (!a || !b) continue;
      const key = `${edge.a}->${edge.b}`;
      const invalid = invalidEdges.has(key);
      const active = this.activeNodes.has(edge.a) && this.activeNodes.has(edge.b);
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('data-edge-key', key);
      line.setAttribute('class', `studio-edge${invalid ? ' invalid' : ''}${active && !invalid ? ' active' : ''}`);
      line.setAttribute('x1', String(a.x + 59));
      line.setAttribute('y1', String(a.y + 23));
      line.setAttribute('x2', String(b.x + 59));
      line.setAttribute('y2', String(b.y + 23));
      line.setAttribute('stroke', invalid ? 'rgba(255,123,123,.85)' : active ? 'rgba(143,229,191,.85)' : 'rgba(125,214,177,.35)');
      line.setAttribute('stroke-width', invalid ? '1.5' : active ? '2' : '1.3');
      svg.appendChild(line);
    }
    if (this.pendingConnect && this.nodes.has(this.pendingConnect)) {
      const a = this.nodes.get(this.pendingConnect);
      for (const b of this.nodes.values()) {
        if (b.id === a.id) continue;
        if (this.edges.some((e) => (e.a === a.id && e.b === b.id) || (e.a === b.id && e.b === a.id))) continue;
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', String(a.x + 59));
        line.setAttribute('y1', String(a.y + 23));
        line.setAttribute('x2', String(b.x + 59));
        line.setAttribute('y2', String(b.y + 23));
        line.setAttribute('stroke', 'rgba(242,183,88,.38)');
        line.setAttribute('stroke-dasharray', '3 4');
        line.setAttribute('stroke-width', '1');
        svg.appendChild(line);
      }
    }
  }

  _nodeDown(e, node) {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const ox = node.x, oy = node.y;
    let moved = false;
    if (this.inner?.setPointerCapture) { try { this.inner.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ } }
    const move = (ev) => {
      const d = localDelta(ev.clientX - startX, ev.clientY - startY, this.inner);
      if (Math.abs(d.x) + Math.abs(d.y) > 4) moved = true;
      if (!moved) return;
      node.x = Math.max(4, Math.min(this.innerW - 122, ox + d.x));
      node.y = Math.max(4, Math.min(this.innerH - 48, oy + d.y));
      const el = this.nodeEls.get(node.id)?.el;
      if (el) { el.style.left = `${node.x}px`; el.style.top = `${node.y}px`; }
      this.refreshEdges();
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!moved) {
        if (this.connectMode) this._connectClick(node.id);
        else this.select(node.id);
      }
      void ev;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  _connectClick(id) {
    if (!this.pendingConnect) {
      this.pendingConnect = id;
      this.onToast(`Conectar: ${this.nodes.get(id)?.title} → elige el segundo nodo.`);
      this.refreshEdges();
      return;
    }
    if (this.pendingConnect === id) {
      this.pendingConnect = null;
      this.refreshEdges();
      return;
    }
    const a = this.pendingConnect;
    this.connect(a, id);
    this.pendingConnect = null;
    this.connectMode = false;
    this._refreshTools();
    this.refreshEdges();
    this.onToast(`Conexión creada: ${this.nodes.get(a)?.title} → ${this.nodes.get(id)?.title}.`);
  }

  select(id) {
    if (!this.nodes.has(id)) return;
    this.selected = id;
    for (const [nid, { el }] of this.nodeEls) el.classList.toggle('selected', nid === id);
    this._notifySelect();
  }

  selectedNode() {
    return this.selected ? this.nodes.get(this.selected) || null : null;
  }

  _notifySelect() {
    this.onSelect(this.selectedNode());
  }

  _uniqueNodeTitle(title) {
    const base = String(title || 'Nuevo nodo').trim() || 'Nuevo nodo';
    const used = new Set([...this.nodes.values()].map((n) => String(n.title || '').toLowerCase()));
    if (!used.has(base.toLowerCase())) return base;
    let n = 2;
    while (used.has(`${base} ${n}`.toLowerCase())) n++;
    return `${base} ${n}`;
  }

  addNode(title, kind = 'custom', id = null, config = null) {
    const nodeKind = typeof kind === 'string' && kind.trim() ? kind.trim() : 'custom';
    let nid = id || `node_${Date.now().toString(36)}_${this.nodes.size + 1}`;
    while (!id && this.nodes.has(nid)) nid = `${nid}_${this.nodes.size + 1}`;
    const cols = 3;
    const index = this.nodes.size;
    const meta = ruleNodeMeta(nodeKind);
    const node = {
      id: nid, title: this._uniqueNodeTitle(title || meta?.title || 'Nuevo nodo'), kind: nodeKind,
      x: 14 + (index % cols) * 142, y: 20 + Math.floor(index / cols) * 58,
    };
    if (isRuleNodeKind(nodeKind)) {
      node.config = normalizeRuleConfig(nodeKind, config || defaultRuleConfig(nodeKind));
    }
    this.nodes.set(nid, node);
    this.selected = nid;
    this.refresh();
    this._notifySelect();
    this._emitChange(meta ? `Reglas: añadir ${meta.label}` : 'Grafo: añadir nodo', meta ? `rules:add:${nodeKind}` : 'graph:add');
    return node;
  }

  updateRuleConfig(id, patch = {}) {
    const node = this.nodes.get(id);
    if (!node || !isRuleNodeKind(node.kind)) return null;
    const current = node.config && typeof node.config === 'object' ? node.config : defaultRuleConfig(node.kind);
    const next = normalizeRuleConfig(node.kind, { ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
    node.config = next;
    this.refresh();
    this._emitChange(`Reglas: configurar «${node.title}»`, `rules:config:${node.id}`);
    return node;
  }

  renameNode(id, title) {
    const node = this.nodes.get(id);
    if (!node) return null;
    const clean = String(title || '').trim().slice(0, 60);
    if (!clean) return node;
    if (node.title !== clean) {
      node.title = this._uniqueNodeTitle(clean);
      this.refresh();
      this._emitChange(`Reglas: renombrar «${node.title}»`, `rules:rename:${node.id}`);
    }
    return node;
  }

  deleteSelected() {
    if (!this.selected) return;
    const title = this.nodes.get(this.selected)?.title || this.selected;
    this.nodes.delete(this.selected);
    this.edges = this.edges.filter((e) => e.a !== this.selected && e.b !== this.selected);
    this.selected = this.nodes.keys().next().value || null;
    this.pendingConnect = null;
    this.refresh();
    this._notifySelect();
    this._emitChange('Reglas: eliminar nodo', `rules:delete:${title}`);
    this.onToast(`Nodo eliminado: ${title}`);
  }

  connect(a, b) {
    if (!this.nodes.has(a) || !this.nodes.has(b) || a === b) return false;
    if (this.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))) return false;
    this.edges.push({ a, b });
    this.refresh();
    this._emitChange('Reglas: conectar nodos', 'rules:connect');
    return true;
  }

  connectByName(nameA, nameB) {
    const norm = (s) => String(s || '').toLowerCase();
    const a = [...this.nodes.values()].find((n) => norm(n.title).includes(norm(nameA)) || n.id === nameA);
    const b = [...this.nodes.values()].find((n) => norm(n.title).includes(norm(nameB)) || n.id === nameB);
    if (!a || !b) return false;
    return this.connect(a.id, b.id);
  }

  autoLayout() {
    const order = ['world', 'player', 'ecs', 'save', 'ia', 'ai', 'camera', 'render', 'physics', 'audio', 'colonists', 'enemies', 'optimizer', 'errors'];
    const sorted = [...this.nodes.values()].sort((a, b) => {
      const ia = order.indexOf(a.kind), ib = order.indexOf(b.kind);
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      return a.title.localeCompare(b.title);
    });
    sorted.forEach((node, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      node.x = 12 + col * 140;
      node.y = 16 + row * 58;
    });
    this.refreshEdges();
    this.refresh();
  }

  updateLive(context = {}) {
    if (!this.inner) return;
    const { engine, game, audio, aiEnabled = true, errorCount = 0 } = context;
    const set = (kind, text) => {
      for (const [id, rec] of this.nodeEls) {
        const n = this.nodes.get(id);
        if (n && n.kind === kind) rec.stats.textContent = text;
      }
    };
    for (const [id, rec] of this.nodeEls) {
      const n = this.nodes.get(id);
      if (!n) continue;
      if (isRuleNodeKind(n.kind)) rec.stats.textContent = ruleNodeSummary(n);
      else if (n.kind === 'custom') rec.stats.textContent = 'nodo libre';
    }
    if (engine && game) {
      const st = game.ecs?.stats?.() || { alive: 0 };
      const chunks = engine.stream?.stats?.loaded || 0;
      const hasPlayer = !!(game.ecs?.alive?.[game.playerId]);
      const p = hasPlayer && typeof game._entityTile === 'function' ? game._entityTile(game.playerId) : { tx: 0, ty: 0 };
      const hp = game.ecs?.hasComponent?.('health') ? game.ecs.component('health') : null;
      const hpv = hasPlayer && hp ? hp.hp[game.playerId] : 0;
      set('world', `${chunks} chunks · seed ${engine.seed}`);
      set('player', `(${p.tx}, ${p.ty}) · vida ${hpv} · energía ${Math.round(game.playerEnergy || 0)}`);
      set('camera', `zoom ${engine.camera.zoom.toFixed(2)} · (${engine.camera.x.toFixed(1)}, ${engine.camera.y.toFixed(1)})`);
      set('render', `${engine.renderer.visibleSpriteCount || 0} sprites · ${engine.renderer.drawCalls || 0} dc`);
      set('ecs', `${st.alive} entidades · ${st.components} comp.`);
      set('colonists', `${game.colonistIds?.length || 0} colonos · ${game.stockpile?.wood || 0} madera`);
      const enemies = game.ecs && game.ecs.hasComponent?.('enemy') ? game.ecs.query(['enemy']).length : 0;
      set('enemies', `${enemies} limos · ${game.kills?.slime || 0} bajas`);
      const col = game.ecs && game.ecs.hasComponent?.('collider') ? game.ecs.query(['collider']).length : 0;
      set('physics', `${col} colliders · ${game.buildings?.size || 0} edificios`);
      set('audio', `${audio?.musicEnabled ? 'música on' : 'música off'} · ${audio?.sfxEnabled ? 'sfx on' : 'sfx off'}`);
      set('ai', `${aiEnabled ? 'vinculada al grafo' : 'pausada'} · ${this.nodes.size} nodos`);
      set('save', `mundo + proyecto · ${game.saveManager?.lastSaveAt ? new Date(game.saveManager.lastSaveAt).toLocaleTimeString('es-ES', { hour12: false }) : 'sin guardar'}`);
      set('optimizer', `${engine.renderer.quality} · p95 ${(engine.profiler?.report?.().frameP95 || 0).toFixed(1)} ms`);
      set('errors', `${errorCount} incidencias`);
    }
    this._updateRuleStatus();
  }
}
