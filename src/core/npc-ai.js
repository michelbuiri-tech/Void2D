// IA de NPC y enemigos: árboles de comportamiento definidos por datos, campos
// de flujo (flow fields) sobre rejilla y evitación de choques entre agentes.
export const BEHAVIOR_NODE_TYPES = Object.freeze(['selector', 'sequence', 'condition', 'action', 'inverter', 'repeat']);
export const BEHAVIOR_TREE_DEPTH_LIMIT = 12;
export const BEHAVIOR_TREE_NODE_LIMIT = 128;

function cleanName(value, max = 60) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Normaliza un árbol de comportamiento en JSON: cada nodo tiene `type` y,
// según el caso, `test`/`run` (nombre en el registro) o `children`.
export function normalizeBehaviorTree(raw, depth = 0, counter = { count: 0 }) {
  if (!raw || typeof raw !== 'object' || depth > BEHAVIOR_TREE_DEPTH_LIMIT || counter.count >= BEHAVIOR_TREE_NODE_LIMIT) return null;
  const type = BEHAVIOR_NODE_TYPES.includes(raw.type) ? raw.type : '';
  if (!type) return null;
  counter.count++;
  const node = { type };
  if (type === 'condition') {
    if (typeof raw.test === 'function') node.test = raw.test;
    else {
      node.testName = cleanName(raw.test ?? raw.name, 60);
      if (!node.testName) return null;
    }
    return node;
  }
  if (type === 'action') {
    if (typeof raw.run === 'function') node.run = raw.run;
    else {
      node.runName = cleanName(raw.run ?? raw.name, 60);
      if (!node.runName) return null;
    }
    if (raw.result !== undefined) node.expected = raw.result !== false;
    return node;
  }
  if (type === 'inverter') {
    node.child = normalizeBehaviorTree(raw.child || (Array.isArray(raw.children) ? raw.children[0] : null), depth + 1, counter);
    return node.child ? node : null;
  }
  if (type === 'repeat') {
    node.times = Math.max(1, Math.min(16, Math.trunc(finite(raw.times, 2))));
    node.child = normalizeBehaviorTree(raw.child || (Array.isArray(raw.children) ? raw.children[0] : null), depth + 1, counter);
    return node.child ? node : null;
  }
  const children = [];
  for (const entry of Array.isArray(raw.children) ? raw.children : []) {
    const child = normalizeBehaviorTree(entry, depth + 1, counter);
    if (child) children.push(child);
  }
  if (!children.length) return null;
  node.children = children;
  return node;
}

export class BehaviorTree {
  constructor(definition, registry = {}) {
    this.conditions = registry && typeof registry.conditions === 'object' ? registry.conditions : {};
    this.actions = registry && typeof registry.actions === 'object' ? registry.actions : {};
    this.root = definition && definition.type
      ? normalizeBehaviorTree(definition)
      : normalizeBehaviorTree(registry.root || definition);
    this.lastAction = '';
    this.lastError = '';
    this.ticks = 0;
  }

  get valid() { return !!this.root; }

  _condition(node, ctx) {
    const fn = node.test || this.conditions[node.testName];
    if (typeof fn !== 'function') {
      this.lastError = `Condición desconocida: ${node.testName || ''}`;
      return false;
    }
    try { return !!fn(ctx); } catch (err) { this.lastError = err?.message || String(err); return false; }
  }

  _action(node, ctx) {
    const fn = node.run || this.actions[node.runName];
    if (typeof fn !== 'function') {
      this.lastError = `Acción desconocida: ${node.runName || ''}`;
      return false;
    }
    try {
      const result = fn(ctx);
      if (result !== undefined && result !== null) this.lastAction = node.runName || '';
      else this.lastAction = node.runName || '';
      const ok = node.expected === false ? result === false : result !== false;
      return ok;
    } catch (err) {
      this.lastError = err?.message || String(err);
      return false;
    }
  }

  _tick(node, ctx) {
    if (!node) return false;
    if (node.type === 'selector') {
      for (const child of node.children) if (this._tick(child, ctx)) return true;
      return false;
    }
    if (node.type === 'sequence') {
      for (const child of node.children) if (!this._tick(child, ctx)) return false;
      return true;
    }
    if (node.type === 'condition') return this._condition(node, ctx);
    if (node.type === 'action') return this._action(node, ctx);
    if (node.type === 'inverter') return !this._tick(node.child, ctx);
    if (node.type === 'repeat') {
      let ok = false;
      for (let i = 0; i < node.times; i++) {
        const res = this._tick(node.child, ctx);
        if (!res) break;
        ok = true;
      }
      return ok;
    }
    return false;
  }

  tick(ctx) {
    this.ticks++;
    this.lastError = '';
    return this._tick(this.root, ctx);
  }
}

export function createBehaviorTree(definition, registry = {}) {
  return new BehaviorTree(definition, registry);
}

// Campo de flujo: distancias en pasos desde el objetivo hasta cada celda libre
// y dirección de avance hacia distancias menores. Rejilla uniforme y determinista.
export class FlowField {
  constructor(width, height) {
    this.width = Math.max(1, Math.trunc(Number(width) || 1));
    this.height = Math.max(1, Math.trunc(Number(height) || 1));
    this.dist = new Int32Array(this.width * this.height).fill(-1);
    this.target = { x: 0, y: 0 };
    this.blockedCheck = null;
    this.computedAt = -1;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  compute(targetX, targetY, isBlocked = null) {
    const W = this.width;
    const H = this.height;
    const tx = Math.trunc(finite(targetX, 0));
    const ty = Math.trunc(finite(targetY, 0));
    this.target = { x: tx, y: ty };
    this.blockedCheck = typeof isBlocked === 'function' ? isBlocked : null;
    this.dist.fill(-1);
    this.computedAt = Date.now();
    if (!this.inBounds(tx, ty)) return this;
    if (this.blockedCheck && this.blockedCheck(tx, ty)) return this;
    const queue = new Int32Array(W * H);
    let head = 0;
    let tail = 0;
    const start = ty * W + tx;
    this.dist[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % W;
      const cy = (cur - cx) / W;
      const nextDist = this.dist[cur] + 1;
      const neighbors = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]];
      for (const [nx, ny] of neighbors) {
        if (!this.inBounds(nx, ny)) continue;
        const index = ny * W + nx;
        if (this.dist[index] !== -1) continue;
        if (this.blockedCheck && this.blockedCheck(nx, ny)) continue;
        this.dist[index] = nextDist;
        queue[tail++] = index;
      }
    }
    return this;
  }

  distanceAt(x, y) {
    const tx = Math.trunc(finite(x, 0));
    const ty = Math.trunc(finite(y, 0));
    if (!this.inBounds(tx, ty)) return -1;
    return this.dist[ty * this.width + tx];
  }

  // Dirección normalizada hacia el vecino (de 8) con menor distancia.
  directionAt(x, y) {
    const tx = Math.trunc(finite(x, 0));
    const ty = Math.trunc(finite(y, 0));
    if (!this.inBounds(tx, ty)) return { x: 0, y: 0 };
    const current = this.dist[ty * this.width + tx];
    if (current === 0) return { x: 0, y: 0 };
    let best = current > 0 ? current : Infinity;
    let bx = 0, by = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = tx + dx, ny = ty + dy;
        if (!this.inBounds(nx, ny)) continue;
        const d = this.dist[ny * this.width + nx];
        if (d < 0) continue;
        // Diagonal: exige que las dos casillas ortogonales no estén bloqueadas.
        if (dx && dy && this.blockedCheck) {
          if (this.blockedCheck(tx + dx, ty) || this.blockedCheck(tx, ty + dy)) continue;
        }
        if (d < best) { best = d; bx = dx; by = dy; }
      }
    }
    if (!bx && !by) {
      if (current < 0) return { x: 0, y: 0 };
      return { x: 0, y: 0 };
    }
    const len = Math.hypot(bx, by) || 1;
    return { x: bx / len, y: by / len };
  }
}

// Vector de separación para evitar choques: aleja al agente de los vecinos
// dentro de `radius`, con más fuerza cuanto más cerca están.
export function separationVector(x, y, neighbors, radius = 0.8) {
  const r = Math.max(0.01, finite(radius, 0.8));
  let sx = 0;
  let sy = 0;
  for (const other of Array.isArray(neighbors) ? neighbors : []) {
    if (!other || other === null) continue;
    const ox = finite(other.x, 0);
    const oy = finite(other.y, 0);
    let dx = x - ox;
    let dy = y - oy;
    const d = Math.hypot(dx, dy);
    if (d >= r) continue;
    if (d < 1e-6) {
      // Mismo punto: usa el índice del vecino para un empuje determinista.
      const angle = (Array.isArray(neighbors) ? neighbors.indexOf(other) : 0) * 2.399;
      sx += Math.cos(angle);
      sy += Math.sin(angle);
      continue;
    }
    const strength = 1 - d / r;
    dx /= d;
    dy /= d;
    sx += dx * strength;
    sy += dy * strength;
  }
  return { x: sx, y: sy };
}

// Combina la dirección deseada con la evitación de choques y devuelve una
// dirección normalizada (o {0,0} si no hay movimiento).
export function steerWithAvoidance(dirX, dirY, pos, neighbors, options = {}) {
  const weight = Math.max(0, finite(options.weight, 1.2));
  const sep = separationVector(finite(pos?.x, 0), finite(pos?.y, 0), neighbors, options.radius ?? 0.8);
  let x = finite(dirX, 0) + sep.x * weight;
  let y = finite(dirY, 0) + sep.y * weight;
  const len = Math.hypot(x, y);
  if (len < 1e-6) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}
