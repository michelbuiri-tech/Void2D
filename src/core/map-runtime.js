// Física del mapa en runtime: aplica durante la partida las definiciones de
// colliders (círculo, caja y polígono) y joints (revolute, prismático y
// distancia) que dibujadas en el editor Mapa viven en el proyecto (.probon).
// Solo actúan las definiciones activas del proyecto y la simulación corre en
// el paso fijo determinista de 60 Hz del motor (LAB_DT), sin tocar el guardado.
import { FP, TURNS, TAU, normTurn } from './fixed.js';
import { LAB_DT, Body, RevoluteJoint, PrismaticJoint, DistanceJoint } from './joints.js';
import { normalizeMapPhysics, rotate, pointInPolygon, targetKey } from './map-defs.js';

export const MAP_RUNTIME_STEP = LAB_DT;

// Empuja un círculo (en tiles) fuera de una forma del mapa. Devuelve la nueva
// posición del centro o null si no la toca.
function resolveCircleShape(cx, cy, r, shape) {
  if (shape.shape === 'circle') {
    const dx = cx - shape.cx, dy = cy - shape.cy;
    const minD = r + shape.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) return null;
    let d = Math.sqrt(d2);
    let nx = dx, ny = dy;
    if (d < 1e-9) { nx = 1; ny = 0; d = 1; }
    const push = minD - d;
    return { x: cx + (nx / d) * push, y: cy + (ny / d) * push };
  }
  const pts = shape.points;
  if (!pts || pts.length < 3) return null;
  const inside = pointInPolygon(cx, cy, pts);
  // Punto y borde más cercanos del polígono.
  let qx = 0, qy = 0, qd2 = Infinity, ex = 0, ey = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ex0 = b.x - a.x, ey0 = b.y - a.y;
    const len2 = ex0 * ex0 + ey0 * ey0;
    let t = len2 > 0 ? ((cx - a.x) * ex0 + (cy - a.y) * ey0) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px0 = a.x + ex0 * t, py0 = a.y + ey0 * t;
    const dx0 = cx - px0, dy0 = cy - py0;
    const d2 = dx0 * dx0 + dy0 * dy0;
    if (d2 < qd2) { qd2 = d2; qx = px0; qy = py0; ex = ex0; ey = ey0; }
  }
  if (inside) {
    // El centro está dentro: sale por el borde más cercano y queda a un radio.
    let nx = qx - cx, ny = qy - cy;
    const d = Math.hypot(nx, ny);
    if (d > 1e-9) { nx /= d; ny /= d; }
    else {
      const len = Math.hypot(ex, ey) || 1;
      nx = ey / len; ny = -ex / len;
      if (pointInPolygon(qx + nx * 0.01, qy + ny * 0.01, pts)) { nx = -nx; ny = -ny; }
    }
    return { x: qx + nx * r, y: qy + ny * r };
  }
  if (qd2 >= r * r) return null;
  const d = Math.sqrt(qd2);
  let nx = cx - qx, ny = cy - qy;
  if (d < 1e-9) {
    const len = Math.hypot(ex, ey) || 1;
    nx = ey / len; ny = -ex / len;
    if (pointInPolygon(cx + nx * 0.01, cy + ny * 0.01, pts)) { nx = -nx; ny = -ny; }
    return { x: qx + nx * r, y: qy + ny * r };
  }
  return { x: qx + (nx / d) * r, y: qy + (ny / d) * r };
}

export class MapPhysicsRuntime {
  constructor(options = {}) {
    this.game = options.game || null;
    this.state = normalizeMapPhysics(null);
    this.colliders = [];
    this.joints = [];
    this.bindings = new Map();
  }

  setGame(game) {
    this.game = game || null;
    this.bindings.clear();
  }

  getState() {
    return normalizeMapPhysics(this.state);
  }

  // El proyecto decide qué definiciones están activas en runtime: las que
  // están desactivadas no se aplican, y las que cambian se reenlazan.
  setDefinitions(raw) {
    const state = normalizeMapPhysics(raw);
    const prev = this.bindings;
    this.state = state;
    this.colliders = state.colliders.filter((c) => c.enabled !== false);
    this.joints = state.joints.filter((j) => j.enabled !== false);
    const next = new Map();
    for (const def of this.joints) {
      const old = prev.get(def.id);
      const aKey = targetKey(def.a), bKey = targetKey(def.b);
      // Conserva el cuerpo simulado si el joint sigue igual: editar otra
      // definición no reinicia el movimiento que ya tenía.
      if (old && old.def.type === def.type && old.aKey === aKey && old.bKey === bKey
        && old.anchorX === def.anchorX && old.anchorY === def.anchorY) {
        old.def = def;
        next.set(def.id, old);
      }
    }
    this.bindings = next;
  }

  // ---------- objetivos de las definiciones ----------
  _pos(id) {
    const ecs = this.game?.ecs;
    if (!ecs || !id || !ecs.alive[id] || !ecs.has(id, 'transform')) return null;
    const t = ecs.component('transform');
    return { x: t.x[id] / FP, y: t.y[id] / FP, rot: t.rot[id] || 0 };
  }

  _kindMatches(id, kind) {
    const ecs = this.game.ecs;
    if (kind === 'resource') return ecs.has(id, 'resource');
    if (kind === 'building') return ecs.has(id, 'building');
    if (kind === 'player' || kind === 'colonist' || kind === 'enemy' || kind === 'elder') {
      if (!ecs.has(id, 'actor')) return false;
      const a = ecs.component('actor');
      const want = kind === 'player' ? 0 : kind === 'colonist' ? 1 : kind === 'enemy' ? 2 : 3;
      return a.kind[id] === want;
    }
    return true;
  }

  _resolveTarget(target) {
    const g = this.game;
    const ecs = g?.ecs;
    if (!target || !ecs) return null;
    if (target.type === 'building') {
      let rec = null;
      try { rec = g.buildings?.get?.(target.id) || null; } catch (err) { rec = null; }
      if (rec && target.kind && rec.kind !== target.kind) rec = null;
      if (!rec && g.buildings?.values) {
        for (const r of g.buildings.values()) {
          if (r.tx === target.tx && r.ty === target.ty && (!target.kind || r.kind === target.kind)) { rec = r; break; }
        }
      }
      if (!rec || !rec.entityId || !ecs.alive[rec.entityId] || !ecs.has(rec.entityId, 'transform')) return null;
      return { entityId: rec.entityId, building: rec, kind: rec.kind };
    }
    const id = target.id | 0;
    if (id > 0 && ecs.alive[id] && ecs.has(id, 'transform') && this._kindMatches(id, target.kind)) {
      return { entityId: id, building: null, kind: target.kind };
    }
    if (target.kind === 'player' && g.playerId && ecs.alive[g.playerId] && ecs.has(g.playerId, 'transform')) {
      return { entityId: g.playerId, building: null, kind: 'player' };
    }
    if (target.kind === 'elder' && g.elderId && ecs.alive[g.elderId] && ecs.has(g.elderId, 'transform')) {
      return { entityId: g.elderId, building: null, kind: 'elder' };
    }
    // Los recursos se recrean con los chunks: se buscan por su casilla.
    if (target.kind === 'resource') {
      let list = [];
      try { list = ecs.query(['resource']); } catch (err) { list = []; }
      if (!list || !list.length) return null;
      const r = ecs.component('resource');
      for (let i = 0; i < list.length; i++) {
        const rid = list[i];
        if (ecs.alive[rid] && r.tx[rid] === target.tx && r.ty[rid] === target.ty) {
          return { entityId: rid, building: null, kind: 'resource' };
        }
      }
    }
    return null;
  }

  // ---------- colliders: choque de cuerpos en movimiento ----------
  _colliderShape(def) {
    const target = this._resolveTarget(def.target);
    if (!target) return null;
    const ecs = this.game.ecs;
    const t = ecs.component('transform');
    const id = target.entityId;
    const px = t.x[id] / FP, py = t.y[id] / FP;
    const delta = ((t.rot[id] || 0) / TURNS) * TAU;
    const off = rotate(def.ox || 0, def.oy || 0, delta);
    const cx = px + off.x, cy = py + off.y;
    const angle = (Number(def.angle) || 0) + delta;
    if (def.shape === 'circle') return { shape: 'circle', cx, cy, r: def.radius, entityId: id };
    if (def.shape === 'box') {
      const hw = def.w / 2, hh = def.h / 2;
      const points = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => {
        const r = rotate(x, y, angle);
        return { x: cx + r.x, y: cy + r.y };
      });
      return { shape: 'polygon', points, cx, cy, entityId: id };
    }
    const points = (def.points || []).map(([x, y]) => {
      const r = rotate(x, y, angle);
      return { x: cx + r.x, y: cy + r.y };
    });
    return { shape: 'polygon', points, cx, cy, entityId: id };
  }

  // Resuelve un cuerpo circular (posición y radio en Q10) contra los colliders
  // activos. `moverId` no choca con los colliders adjuntos a sí mismo.
  collideCircle(moverId, x, y, radius) {
    if (!this.colliders.length) return null;
    const r = radius / FP;
    let px = x | 0, py = y | 0;
    let moved = false;
    for (let iter = 0; iter < 2; iter++) {
      let touched = false;
      for (const def of this.colliders) {
        const shape = this._colliderShape(def);
        if (!shape || shape.entityId === moverId) continue;
        const res = resolveCircleShape(px / FP, py / FP, r, shape);
        if (!res) continue;
        px = Math.round(res.x * FP);
        py = Math.round(res.y * FP);
        touched = true;
        moved = true;
      }
      if (!touched) break;
    }
    return moved ? { x: px, y: py } : null;
  }

  // ¿Un círculo en tiles toca algún collider activo? Se usa al aparecer los
  // recursos de un chunk: también chocan con los colliders del mapa.
  blocksPoint(x, y, radius, tx = 0, ty = 0) {
    for (const def of this.colliders) {
      const t = def.target;
      // Un collider dibujado sobre un recurso no impide que el recurso exista.
      if (t.type === 'entity' && t.kind === 'resource' && t.tx === tx && t.ty === ty) continue;
      const shape = this._colliderShape(def);
      if (!shape) continue;
      if (resolveCircleShape(x, y, radius, shape)) return true;
    }
    return false;
  }

  // ---------- joints: puertas, compuertas y objetos en movimiento ----------
  _bindJoint(def) {
    const a = this._resolveTarget(def.a);
    const b = this._resolveTarget(def.b);
    if (!a || !b) return null;
    const aPos = this._pos(a.entityId), bPos = this._pos(b.entityId);
    if (!aPos || !bPos) return null;
    const base = {
      def, aEntity: a.entityId, bEntity: b.entityId, bBuilding: b.building,
      aKey: targetKey(def.a), bKey: targetKey(def.b),
      anchorX: def.anchorX, anchorY: def.anchorY, autoDir: 1,
    };
    if (def.type === 'revolute') {
      const anchor = { x: def.anchorX, y: def.anchorY };
      const dx = bPos.x - anchor.x, dy = bPos.y - anchor.y;
      const radius = Math.max(0.25, Math.hypot(dx, dy) || 0.25);
      const restAngle = Math.atan2(dy, dx);
      const body = new Body(anchor.x + Math.cos(restAngle) * radius, anchor.y + Math.sin(restAngle) * radius, 1);
      const joint = new RevoluteJoint(body, anchor.x, anchor.y, {
        minAngle: restAngle + def.minAngle, maxAngle: restAngle + def.maxAngle,
        length: radius * 2, startAngle: restAngle, damping: def.damping,
        motorSpeed: 0, motorTorque: def.motorTorque,
      });
      joint.body.angle = restAngle;
      joint.update(0);
      return { ...base, kind: 'revolute', joint, body, restAngle, radius };
    }
    if (def.type === 'prismatic') {
      const anchor = { x: def.anchorX, y: def.anchorY };
      const n = Math.hypot(def.axisX, def.axisY) || 1;
      const axis = { x: def.axisX / n, y: def.axisY / n };
      const proj = (bPos.x - anchor.x) * axis.x + (bPos.y - anchor.y) * axis.y;
      const startDistance = Math.max(def.minDistance, Math.min(def.maxDistance, proj));
      const body = new Body(anchor.x + axis.x * startDistance, anchor.y + axis.y * startDistance, 1);
      const joint = new PrismaticJoint(body, anchor.x, anchor.y, {
        axis, minDistance: def.minDistance, maxDistance: def.maxDistance,
        startDistance, motorSpeed: 0, motorForce: def.motorForce, damping: def.damping,
      });
      return { ...base, kind: 'prismatic', joint, body };
    }
    const aBody = new Body(aPos.x, aPos.y, 1);
    aBody.fixed = true;
    const bBody = new Body(bPos.x, bPos.y, 1);
    const joint = new DistanceJoint(aBody, bBody, {
      restLength: def.restLength, stiffness: def.stiffness, damping: def.damping, enableSpring: true,
    });
    const dx = bBody.x - aBody.x, dy = bBody.y - aBody.y;
    const len = Math.hypot(dx, dy) || 1;
    const imp = Math.max(0.5, Number(def.impulse) || 5);
    bBody.applyImpulse((dx / len) * imp, (dy / len) * imp);
    return { ...base, kind: 'distance', joint, aBody, bBody };
  }

  _ensureBindings() {
    const ecs = this.game?.ecs;
    if (!ecs) return;
    for (const [id, b] of [...this.bindings]) {
      if (!ecs.alive[b.aEntity] || !ecs.alive[b.bEntity] || !ecs.has(b.bEntity, 'transform')) this.bindings.delete(id);
    }
    for (const def of this.joints) {
      if (this.bindings.has(def.id)) continue;
      const b = this._bindJoint(def);
      if (b) this.bindings.set(def.id, b);
    }
  }

  _applyPose(b, x, y, deltaRad) {
    const ecs = this.game.ecs;
    const id = b.bEntity;
    if (!ecs.alive[id] || !ecs.has(id, 'transform')) return;
    const t = ecs.component('transform');
    t.x[id] = Math.round(x * FP);
    t.y[id] = Math.round(y * FP);
    if (deltaRad !== null && Number.isFinite(deltaRad)) {
      t.rot[id] = normTurn(Math.round((deltaRad / TAU) * TURNS));
    }
  }

  // Un paso fijo de 60 Hz: mueve los joints activos y aplica su pose a las
  // entidades y edificios reales del juego.
  frame() {
    const ecs = this.game?.ecs;
    if (!ecs) return;
    this._ensureBindings();
    if (!this.bindings.size) return;
    const dt = LAB_DT;
    const t = ecs.component('transform');
    for (const b of this.bindings.values()) {
      if (!ecs.alive[b.aEntity] || !ecs.alive[b.bEntity] || !ecs.has(b.bEntity, 'transform')) continue;
      const def = b.def;
      if (b.kind === 'revolute') {
        const j = b.joint;
        j.minAngle = b.restAngle + def.minAngle;
        j.maxAngle = b.restAngle + def.maxAngle;
        j.damping = def.damping;
        j.motorTorque = def.motorTorque;
        const speed = Math.max(0.2, Number(def.motorSpeed) || 1.2);
        if (b.autoDir > 0 && j.body.angle >= j.maxAngle - 0.02) b.autoDir = -1;
        else if (b.autoDir < 0 && j.body.angle <= j.minAngle + 0.02) b.autoDir = 1;
        j.drive(b.autoDir * speed, Number(def.motorTorque) || 30);
        j.update(dt);
        this._applyPose(b, j.body.x, j.body.y, j.body.angle - b.restAngle);
      } else if (b.kind === 'prismatic') {
        const j = b.joint;
        j.minDistance = def.minDistance;
        j.maxDistance = def.maxDistance;
        const n = Math.hypot(def.axisX, def.axisY) || 1;
        j.axis = { x: def.axisX / n, y: def.axisY / n };
        j.damping = def.damping;
        const speed = Math.max(0.2, Number(def.motorSpeed) || 1);
        if (b.autoDir > 0 && j.distance >= j.maxDistance - 0.02) b.autoDir = -1;
        else if (b.autoDir < 0 && j.distance <= j.minDistance + 0.02) b.autoDir = 1;
        j.motorSpeed = b.autoDir * speed;
        j.motorForce = Number(def.motorForce) || 45;
        j.update(dt);
        this._applyPose(b, j.body.x, j.body.y, null);
      } else {
        const j = b.joint;
        j.restLength = def.restLength;
        j.stiffness = def.stiffness;
        j.damping = def.damping;
        // El anclaje sigue al cuerpo A si se mueve; B cuelga del resorte.
        b.aBody.x = t.x[b.aEntity] / FP;
        b.aBody.y = t.y[b.aEntity] / FP;
        j.update(dt);
        b.bBody.integrate(dt, 0);
        this._applyPose(b, b.bBody.x, b.bBody.y, null);
      }
    }
  }
}
