// Grafo de nodos de Probon Studio, al estilo Godot/Unity: escena y sistemas
// conectados, con valores en vivo y edición visual del flujo del juego.
import { localDelta } from '../ui/orientation.js';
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
  };
}

export class NodeGraph {
  constructor(options = {}) {
    this.onSelect = options.onSelect || (() => {});
    this.onToast = options.onToast || (() => {});
    this.nodes = new Map();
    this.edges = [];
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
    this.state = createDefaultGraph();
    this._loadState(this.state);
  }

  _loadState(state) {
    this.nodes.clear();
    this.edges = [];
    for (const n of state?.nodes || []) {
      const node = {
        id: n.id, title: n.title || n.id, kind: n.kind || 'custom',
        x: Number.isFinite(n.x) ? n.x : 20, y: Number.isFinite(n.y) ? n.y : 20,
      };
      this.nodes.set(node.id, node);
    }
    for (const e of state?.edges || []) {
      if (this.nodes.has(e.a) && this.nodes.has(e.b)) this.edges.push({ a: e.a, b: e.b });
    }
    if (this.edges.length === 0 && this.nodes.size > 0) {
      // permite un grafo vacío si así se guardó
    }
    this.selected = this.nodes.has(this.selected) ? this.selected : (this.nodes.keys().next().value || null);
  }

  getState() {
    return {
      nodes: [...this.nodes.values()].map((n) => ({ id: n.id, title: n.title, kind: n.kind, x: n.x, y: n.y })),
      edges: this.edges.map((e) => ({ a: e.a, b: e.b })),
    };
  }

  setState(state) {
    if (!state || !Array.isArray(state.nodes)) return;
    this.state = state;
    this._loadState(state);
    this.refresh();
    this._notifySelect();
  }

  mount(host, options = {}) {
    if (!host) return;
    this.onSelect = options.onSelect || this.onSelect;
    this.host = host;
    host.innerHTML = `
      <div class="studio-graph-tools">
        <button type="button" class="btn ghost small" id="graphAdd" data-focusable>+ Nodo</button>
        <button type="button" class="btn ghost small" id="graphConnect" data-focusable>Conectar</button>
        <button type="button" class="btn ghost small" id="graphDelete" data-focusable>Eliminar</button>
        <button type="button" class="btn ghost small" id="graphLayout" data-focusable>Auto</button>
      </div>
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
      const title = `Nodo ${this.nodes.size + 1}`;
      this.addNode(title, 'custom');
      this.onToast(`Nodo añadido: ${title}`);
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
    if (!this.inner) {
      if (this.host) {
        this.inner = this.host.querySelector('#studioGraphInner');
        if (this.inner) {
          this.inner.style.width = `${this.innerW}px`;
          this.inner.style.height = `${this.innerH}px`;
        }
      }
      if (!this.inner) return;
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
    for (const node of this.nodes.values()) {
      const el = document.createElement('div');
      el.className = `studio-node${node.id === this.selected ? ' selected' : ''}`;
      el.dataset.node = node.id;
      el.tabIndex = 0;
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
      const dot = document.createElement('span');
      dot.className = 'studio-node-dot';
      dot.style.background = NODE_COLORS[node.kind] || NODE_COLORS.custom;
      const title = document.createElement('span');
      title.className = 'studio-node-title';
      title.textContent = node.title;
      const stats = document.createElement('span');
      stats.className = 'studio-node-stats';
      stats.textContent = '…';
      el.append(dot, title, stats);
      el.addEventListener('pointerdown', (e) => this._nodeDown(e, node));
      this.inner.appendChild(el);
      this.nodeEls.set(node.id, { el, stats });
    }
    this.refreshEdges();
    this._refreshTools();
  }

  refreshEdges() {
    if (!this.svg) return;
    const svg = this.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const ns = 'http://www.w3.org/2000/svg';
    for (const edge of this.edges) {
      const a = this.nodes.get(edge.a), b = this.nodes.get(edge.b);
      if (!a || !b) continue;
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', String(a.x + 59));
      line.setAttribute('y1', String(a.y + 23));
      line.setAttribute('x2', String(b.x + 59));
      line.setAttribute('y2', String(b.y + 23));
      line.setAttribute('stroke', 'rgba(125,214,177,.35)');
      line.setAttribute('stroke-width', '1.3');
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

  addNode(title, kind = 'custom', id = null) {
    const nid = id || `node_${Date.now().toString(36)}_${this.nodes.size + 1}`;
    const cols = 3;
    const index = this.nodes.size;
    const node = {
      id: nid, title: String(title || 'Nuevo nodo'), kind: kind || 'custom',
      x: 14 + (index % cols) * 142, y: 20 + Math.floor(index / cols) * 58,
    };
    this.nodes.set(nid, node);
    this.selected = nid;
    this.refresh();
    this._notifySelect();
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
    this.onToast(`Nodo eliminado: ${title}`);
  }

  connect(a, b) {
    if (!this.nodes.has(a) || !this.nodes.has(b) || a === b) return false;
    if (this.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))) return false;
    this.edges.push({ a, b });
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
      for (const [id, rec] of this.nodeEls) {
        const n = this.nodes.get(id);
        if (!n) continue;
        if (n.kind === 'custom') rec.stats.textContent = 'nodo libre';
      }
    }
  }
}
