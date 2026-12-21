// Pathfinding determinista con A* sobre la rejilla de tiles y presupuesto de nodos.
// Incluye string-pulling para movimiento orgánico y un NavMesh poligonal local.
import { FP, floorDiv } from './fixed.js';
import { isSolidTile, CHUNK_SIZE } from './worldgen.js';

class MinHeap {
  constructor() {
    this.ids = [];
    this.f = [];
  }
  get size() { return this.ids.length; }
  clear() { this.ids.length = 0; this.f.length = 0; }
  push(id, f) {
    let i = this.ids.length;
    this.ids.push(id);
    this.f.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[p] <= this.f[i]) break;
      [this.ids[p], this.ids[i]] = [this.ids[i], this.ids[p]];
      [this.f[p], this.f[i]] = [this.f[i], this.f[p]];
      i = p;
    }
  }
  pop() {
    const id = this.ids[0];
    const lastId = this.ids.pop();
    const lastF = this.f.pop();
    if (this.ids.length > 0) {
      this.ids[0] = lastId;
      this.f[0] = lastF;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.ids.length && this.f[l] < this.f[m]) m = l;
        if (r < this.ids.length && this.f[r] < this.f[m]) m = r;
        if (m === i) break;
        [this.ids[m], this.ids[i]] = [this.ids[i], this.ids[m]];
        [this.f[m], this.f[i]] = [this.f[i], this.f[m]];
        i = m;
      }
    }
    return id;
  }
}

const keyOf = (x, y) => `${x},${y}`;

function heuristic(ax, ay, bx, by) {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return Math.max(dx, dy) * 10 + Math.min(dx, dy) * 4;
}

export function isWalkable(world, tx, ty, extraBlocked = null) {
  if (world.isSolidAt(tx, ty)) return false;
  return !(extraBlocked && extraBlocked(tx, ty));
}

// A* en 8 direcciones, sin cortar esquinas. Devuelve una lista de tiles
// [{x,y}] o null si se agota el presupuesto o no hay ruta.
export function findPathGrid(world, sx, sy, gx, gy, maxNodes = 3000, extraBlocked = null) {
  sx |= 0; sy |= 0; gx |= 0; gy |= 0;
  if (sx === gx && sy === gy) return [];
  if (!isWalkable(world, gx, gy, extraBlocked)) {
    // Busca un vecino caminable del objetivo.
    let found = null;
    for (let r = 1; r <= 3 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) {
        for (let dx = -r; dx <= r && !found; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (isWalkable(world, gx + dx, gy + dy, extraBlocked)) found = [gx + dx, gy + dy];
        }
      }
    }
    if (!found) return null;
    gx = found[0]; gy = found[1];
  }

  const startKey = keyOf(sx, sy);
  const goalKey = keyOf(gx, gy);
  const open = new MinHeap();
  const gScore = new Map();
  const parents = new Map();
  const closed = new Set();
  gScore.set(startKey, 0);
  open.push(startKey, heuristic(sx, sy, gx, gy));
  let expanded = 0;
  let bestKey = startKey;
  let bestH = heuristic(sx, sy, gx, gy);

  while (open.size > 0 && expanded < maxNodes) {
    const currentKey = open.pop();
    if (closed.has(currentKey)) continue;
    closed.add(currentKey);
    expanded++;
    const [cx, cy] = currentKey.split(',').map(Number);
    if (currentKey === goalKey) {
      return reconstruct(parents, currentKey);
    }
    const h = heuristic(cx, cy, gx, gy);
    if (h < bestH) { bestH = h; bestKey = currentKey; }
    const cg = gScore.get(currentKey);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (!isWalkable(world, nx, ny, extraBlocked)) continue;
        if (dx !== 0 && dy !== 0) {
          // No atravesar esquinas entre dos tiles sólidos.
          if (!isWalkable(world, cx + dx, cy, extraBlocked) || !isWalkable(world, cx, cy + dy, extraBlocked)) continue;
        }
        const nk = keyOf(nx, ny);
        if (closed.has(nk)) continue;
        const step = dx !== 0 && dy !== 0 ? 14 : 10;
        const tentative = cg + step;
        const old = gScore.get(nk);
        if (old === undefined || tentative < old) {
          parents.set(nk, currentKey);
          gScore.set(nk, tentative);
          open.push(nk, tentative + heuristic(nx, ny, gx, gy));
        }
      }
    }
  }

  // Presupuesto agotado: devuelve la mejor ruta parcial encontrada.
  if (bestKey !== startKey && parents.has(bestKey)) {
    return reconstruct(parents, bestKey);
  }
  return null;
}

function reconstruct(parents, key) {
  const out = [];
  let cur = key;
  while (cur) {
    const [x, y] = cur.split(',').map(Number);
    out.push({ x, y });
    cur = parents.get(cur);
  }
  out.reverse();
  out.shift(); // quitar el tile inicial
  return out;
}

function tileClearLine(world, ax, ay, bx, by, extraBlocked = null) {
  const dx = bx - ax;
  const dy = by - ay;
  const d2 = dx * dx + dy * dy;
  if (d2 === 0) return true;
  const steps = Math.max(1, Math.ceil(Math.sqrt(d2) * 4));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const tx = Math.round(ax + dx * t);
    const ty = Math.round(ay + dy * t);
    if (!isWalkable(world, tx, ty, extraBlocked)) return false;
  }
  return true;
}

// String-pulling: sustituye segmentos por líneas rectas caminables.
export function smoothPath(world, startX, startY, path, extraBlocked = null) {
  if (!path || path.length === 0) return [];
  const out = [];
  let cx = startX | 0;
  let cy = startY | 0;
  let i = 0;
  while (i < path.length) {
    let far = i;
    for (let j = path.length - 1; j > i; j--) {
      if (tileClearLine(world, cx, cy, path[j].x, path[j].y, extraBlocked)) {
        far = j;
        break;
      }
    }
    out.push(path[far]);
    cx = path[far].x;
    cy = path[far].y;
    i = far + 1;
  }
  return out;
}

export function findSmoothedPath(world, sx, sy, gx, gy, maxNodes = 3000, extraBlocked = null) {
  const raw = findPathGrid(world, sx, sy, gx, gy, maxNodes, extraBlocked);
  if (!raw) return null;
  return smoothPath(world, sx, sy, raw, extraBlocked);
}

// NavMesh poligonal local: fusiona tiles caminables en rectángulos convexos,
// los conecta y encuentra una ruta entre polígonos. Se usa en interiores y
// espacios cerrados; el movimiento final se suaviza con visibilidad.
export class NavMesh {
  constructor(world, size = 40) {
    this.world = world;
    this.size = size;
    this.polygons = [];
    this.adj = [];
    this.originX = 0;
    this.originY = 0;
  }

  build(centerTx, centerTy, size = this.size) {
    const half = size >> 1;
    const ox = centerTx - half;
    const oy = centerTy - half;
    this.originX = ox;
    this.originY = oy;
    this.polygons = [];
    this.adj = [];
    const w = size, h = size;
    const claimed = new Uint8Array(w * h);
    const walk = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        walk[y * w + x] = this.world.isSolidAt(ox + x, oy + y) ? 0 : 1;
      }
    }
    // Fusión greedy en rectángulos maximales.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!walk[i] || claimed[i]) continue;
        let rw = 1;
        while (x + rw < w && walk[y * w + x + rw] && !claimed[y * w + x + rw]) rw++;
        let rh = 1;
        outer: while (y + rh < h) {
          for (let k = 0; k < rw; k++) {
            const j = (y + rh) * w + x + k;
            if (!walk[j] || claimed[j]) break outer;
          }
          rh++;
        }
        for (let yy = 0; yy < rh; yy++) {
          for (let xx = 0; xx < rw; xx++) claimed[(y + yy) * w + x + xx] = 1;
        }
        const gx = ox + x, gy = oy + y;
        this.polygons.push({
          id: this.polygons.length,
          x0: gx, y0: gy, x1: gx + rw - 1, y1: gy + rh - 1,
          cx: gx + (rw - 1) / 2, cy: gy + (rh - 1) / 2,
          w: rw, h: rh,
        });
      }
    }
    const n = this.polygons.length;
    this.adj = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (this._touch(this.polygons[i], this.polygons[j])) {
          this.adj[i].push(j);
          this.adj[j].push(i);
        }
      }
    }
    return this;
  }

  _touch(a, b) {
    const ax0 = a.x0, ax1 = a.x1 + 1, ay0 = a.y0, ay1 = a.y1 + 1;
    const bx0 = b.x0, bx1 = b.x1 + 1, by0 = b.y0, by1 = b.y1 + 1;
    const overlapX = Math.min(ax1, bx1) - Math.max(ax0, bx0);
    const overlapY = Math.min(ay1, by1) - Math.max(ay0, by0);
    return overlapX >= 0 && overlapY >= 0 && (overlapX > 0 || overlapY > 0) &&
      !(overlapX >= 0 && overlapY >= 0 && overlapX > 0 && overlapY > 0);
  }

  _polyAt(tx, ty) {
    for (let i = 0; i < this.polygons.length; i++) {
      const p = this.polygons[i];
      if (tx >= p.x0 && tx <= p.x1 && ty >= p.y0 && ty <= p.y1) return i;
    }
    return -1;
  }

  findPath(sx, sy, gx, gy) {
    let a = this._polyAt(sx, sy);
    let b = this._polyAt(gx, gy);
    if (a < 0 || b < 0) return null;
    if (a === b) return [{ x: gx, y: gy }];
    const open = new MinHeap();
    const g = new Map();
    const parent = new Map();
    const closed = new Set();
    g.set(a, 0);
    open.push(a, Math.hypot(this.polygons[a].cx - gx, this.polygons[a].cy - gy));
    let found = false;
    while (open.size) {
      const cur = open.pop();
      if (closed.has(cur)) continue;
      closed.add(cur);
      if (cur === b) { found = true; break; }
      for (const next of this.adj[cur]) {
        if (closed.has(next)) continue;
        const cost = g.get(cur) + 1;
        if (!g.has(next) || cost < g.get(next)) {
          g.set(next, cost);
          parent.set(next, cur);
          open.push(next, cost + Math.hypot(this.polygons[next].cx - gx, this.polygons[next].cy - gy));
        }
      }
    }
    if (!found) return null;
    const chain = [];
    let cur = b;
    while (cur !== undefined) {
      const p = this.polygons[cur];
      chain.push({ x: Math.round(p.cx), y: Math.round(p.cy) });
      cur = parent.get(cur);
    }
    chain.reverse();
    chain[0] = { x: sx, y: sy };
    chain.push({ x: gx, y: gy });
    // Elimina centros repetidos y suaviza con la línea caminable.
    const cleaned = [];
    for (const p of chain) {
      const last = cleaned[cleaned.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) cleaned.push(p);
    }
    return smoothPath(this.world, sx, sy, cleaned.slice(1));
  }

  drawTo(ctx, toScreen) {
    for (const p of this.polygons) {
      const a = toScreen(p.x0, p.y0);
      const b = toScreen(p.x1 + 1, p.y1 + 1);
      ctx.strokeStyle = 'rgba(242,183,88,0.65)';
      ctx.fillStyle = 'rgba(242,183,88,0.08)';
      ctx.lineWidth = 1;
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      for (const n of this.adj[p.id]) {
        if (n < p.id) continue;
        const q = this.polygons[n];
        const pa = toScreen(p.cx, p.cy);
        const qa = toScreen(q.cx, q.cy);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(qa.x, qa.y);
        ctx.strokeStyle = 'rgba(103,183,255,0.45)';
        ctx.stroke();
      }
    }
  }
}
