// Física del mapa en runtime: aplica durante la partida las definiciones de
// colliders (círculo, caja y polígono) y joints (revolute, prismático y
// distancia) que dibujadas en el editor Mapa viven en el proyecto (.probon).
// Solo actúan las definiciones activas del proyecto y la simulación corre en
// el paso fijo determinista de 60 Hz del motor (LAB_DT), sin tocar el guardado.
import { FP, TURNS, TAU, normTurn } from './fixed.js';
import { LAB_DT, Body, RevoluteJoint, PrismaticJoint, DistanceJoint } from './joints.js';
import { normalizeMapPhysics, rotate, targetKey, resolveCircleShape } from './map-defs.js';
import { collideCircleWorld } from './physics.js';

export const MAP_RUNTIME_STEP = LAB_DT;

export class MapPhysicsRuntime {
  constructor(options = {}) {
    this.game = options.game || null;
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
    this.state = normalizeMapPhysics(null);
    this.colliders = [];
    this.solidColliders = [];
    this.sensors = [];
    this.zones = [];
    this.joints = [];
    this.bindings = new Map();
    this.sensorInside = new Map();
    this.zoneAcc = new Map();
    this.lastPos = new Map();
    this.shapeCache = new WeakMap();
  }

  setGame(game) {
    this.game = game || null;
    this.bindings.clear();
    this.sensorInside.clear();
    this.zoneAcc.clear();
    this.lastPos.clear();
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
    this.shapeCache = new WeakMap();
    this.colliders = state.colliders.filter((c) => c.enabled !== false);
    this.solidColliders = this.colliders.filter((c) => (c.use || 'solid') === 'solid');
    this.sensors = this.colliders.filter((c) => c.use === 'sensor');
    this.zones = this.colliders.filter((c) => c.use === 'zone');
    this.joints = state.joints.filter((j) => j.enabled !== false);
    const sensorIds = new Set(this.sensors.map((c) => c.id));
    for (const id of [...this.sensorInside.keys()]) if (!sensorIds.has(id)) this.sensorInside.delete(id);
    const zoneIds = new Set(this.zones.map((c) => c.id));
    for (const key of [...this.zoneAcc.keys()]) if (!zoneIds.has(key.split(':')[0])) this.zoneAcc.delete(key);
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
  // Los colliders de recursos, edificios y del anciano no se mueven: su forma se
  // guarda mientras su entidad siga viva para no recalcularla en cada paso.
  _colliderShape(def) {
    const kind = def.target && def.target.kind;
    const canCache = kind === 'resource' || kind === 'building' || kind === 'elder';
    if (canCache) {
      const cached = this.shapeCache.get(def);
      if (cached) {
        const ecs = this.game?.ecs;
        if (ecs && ecs.alive[cached.entityId] && ecs.has(cached.entityId, 'transform')) return cached;
        this.shapeCache.delete(def);
      }
    }
    const shape = this._computeColliderShape(def);
    if (shape && canCache) this.shapeCache.set(def, shape);
    return shape;
  }

  _computeColliderShape(def) {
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
    if (!this.solidColliders.length) return null;
    const r = radius / FP;
    let px = x | 0, py = y | 0;
    let moved = false;
    for (let iter = 0; iter < 2; iter++) {
      let touched = false;
      for (const def of this.solidColliders) {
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
    for (const def of this.solidColliders) {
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

  // ---------- sensores y zonas de efecto ----------
  _bodyKind(id) {
    const ecs = this.game?.ecs;
    if (!ecs || !ecs.alive[id]) return '';
    if (ecs.has(id, 'actor')) {
      const k = ecs.component('actor').kind[id];
      return k === 0 ? 'player' : k === 1 ? 'colonist' : k === 2 ? 'enemy' : 'elder';
    }
    if (ecs.has(id, 'resource')) return 'resource';
    return 'entity';
  }

  // Cuerpos que detectan los sensores y que sufren las zonas: jugador,
  // colonos, limos (y el anciano) y recursos. La posición y el radio se leen
  // una vez por paso para no repetir búsquedas por cada sensor o zona.
  _bodies() {
    const ecs = this.game?.ecs;
    if (!ecs) return [];
    const out = [];
    let t = null;
    try { t = ecs.component('transform'); } catch (err) { t = null; }
    if (!t) return out;
    let col = null;
    try { col = ecs.component('collider'); } catch (err) { col = null; }
    const add = (id, kind) => {
      if (!ecs.alive[id] || !ecs.has(id, 'transform')) return;
      let r = 0.3;
      if (col && ecs.has(id, 'collider') && col.r[id] > 0) r = Math.min(2, col.r[id] / FP);
      out.push({ id, kind, x: t.x[id] / FP, y: t.y[id] / FP, r });
    };
    let actors = [];
    try { actors = ecs.query(['actor', 'transform']); } catch (err) { actors = []; }
    for (let i = 0; i < actors.length; i++) add(actors[i], this._bodyKind(actors[i]));
    let resources = [];
    try { resources = ecs.query(['resource', 'transform']); } catch (err) { resources = []; }
    for (let i = 0; i < resources.length; i++) add(resources[i], 'resource');
    return out;
  }

  _bodyRadius(id) {
    const ecs = this.game?.ecs;
    if (ecs && ecs.has(id, 'collider')) {
      const r = ecs.component('collider').r[id] || 0;
      if (r > 0) return Math.min(2, r / FP);
    }
    return 0.3;
  }

  _moveBody(id, vx, vy, radius) {
    if (!vx && !vy) return;
    const g = this.game;
    const ecs = g?.ecs;
    if (!ecs || !ecs.alive[id] || !ecs.has(id, 'transform')) return;
    // El radio llega en tiles y la física del juego trabaja en Q10.
    const r = Math.max(1, Math.round((Number(radius) || 0.3) * FP));
    if (typeof g._moveEntity === 'function') {
      try { g._moveEntity(id, vx | 0, vy | 0, r); return; } catch (err) { /* sigue abajo */ }
    }
    const t = ecs.component('transform');
    let x = (t.x[id] | 0) + (vx | 0), y = (t.y[id] | 0) + (vy | 0);
    if (g.world) {
      try { const res = collideCircleWorld(g.world, x, y, r); x = res.x; y = res.y; } catch (err) { /* sin mundo */ }
    }
    if (g.mapPhysics && typeof g.mapPhysics.collideCircle === 'function') {
      try { const res = g.mapPhysics.collideCircle(id, x, y, r); if (res) { x = res.x; y = res.y; } } catch (err) { /* sin colliders */ }
    }
    t.x[id] = x;
    t.y[id] = y;
  }

  _dispatch(ev) {
    if (!this.onEvent) return;
    try { this.onEvent(ev); } catch (err) { /* un script roto no rompe la simulación */ }
  }

  _emitSensor(def, entityId, kind, pos, type) {
    const name = def.event || 'sensor';
    this._dispatch({
      type,
      sensor: name,
      event: `${name}:${type}`,
      collider: def.id,
      label: def.name,
      entity: entityId,
      kind,
      tx: Math.floor(pos.x),
      ty: Math.floor(pos.y),
    });
  }

  _shapeBounds(shape) {
    if (shape.shape === 'circle') {
      return { x0: shape.cx - shape.r, y0: shape.cy - shape.r, x1: shape.cx + shape.r, y1: shape.cy + shape.r };
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of shape.points || []) {
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
    return { x0, y0, x1, y1 };
  }

  _inBounds(shape, pos, radius) {
    const b = this._shapeBounds(shape);
    return !(pos.x < b.x0 - radius || pos.x > b.x1 + radius || pos.y < b.y0 - radius || pos.y > b.y1 + radius);
  }

  _stepSensors(bodies) {
    if (!this.sensors.length) return;
    for (const def of this.sensors) {
      const shape = this._colliderShape(def);
      let inside = this.sensorInside.get(def.id);
      if (!inside) { inside = new Set(); this.sensorInside.set(def.id, inside); }
      if (!shape) { inside.clear(); continue; }
      const bd = this._shapeBounds(shape);
      const now = new Set();
      for (const b of bodies) {
        if (b.x < bd.x0 - b.r || b.x > bd.x1 + b.r || b.y < bd.y0 - b.r || b.y > bd.y1 + b.r) continue;
        if (!resolveCircleShape(b.x, b.y, b.r, shape)) continue;
        now.add(b.id);
        if (!inside.has(b.id)) this._emitSensor(def, b.id, b.kind, b, 'enter');
      }
      for (const id of inside) {
        if (now.has(id)) continue;
        const pos = this._pos(id) || { x: def.target.tx + 0.5, y: def.target.ty + 0.5 };
        this._emitSensor(def, id, this._bodyKind(id) || 'entity', pos, 'exit');
      }
      this.sensorInside.set(def.id, now);
    }
  }

  _stepZones(bodies) {
    if (!this.zones.length) return;
    for (const def of this.zones) {
      const shape = this._colliderShape(def);
      if (!shape) continue;
      const bd = this._shapeBounds(shape);
      for (const b of bodies) {
        if (b.x < bd.x0 - b.r || b.x > bd.x1 + b.r || b.y < bd.y0 - b.r || b.y > bd.y1 + b.r) continue;
        if (!resolveCircleShape(b.x, b.y, b.r, shape)) continue;
        if (def.effect === 'impulse') this._zoneImpulse(def, b, shape);
        else if (def.effect === 'brake') this._zoneBrake(def, b);
        else this._zoneVital(def, b);
      }
    }
  }

  _zoneImpulse(def, b, shape) {
    if (b.kind === 'resource') return;
    const radius = b.r || this._bodyRadius(b.id);
    const total = Math.max(1, Math.round(Math.max(0.05, Number(def.power) || 3) * FP * LAB_DT));
    let dx = b.x - shape.cx, dy = b.y - shape.cy;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
    // Varios tramos cortos: en cada uno choca con tiles, entidades y colliders,
    // así un impulso fuerte no atraviesa una pared.
    const maxStep = Math.max(1, Math.round(Math.min(radius, 0.3) * FP * 0.5));
    const n = Math.max(1, Math.ceil(total / maxStep));
    const step = total / n;
    for (let i = 0; i < n; i++) {
      this._moveBody(b.id, Math.round(dx * step), Math.round(dy * step), radius);
    }
  }

  _zoneBrake(def, b) {
    if (b.kind === 'resource') return;
    const ecs = this.game.ecs;
    const prev = this.lastPos.get(b.id);
    if (!prev) return;
    const t = ecs.component('transform');
    const mvx = (t.x[b.id] | 0) - prev.x, mvy = (t.y[b.id] | 0) - prev.y;
    if (!mvx && !mvy) return;
    const f = Math.max(0.1, Math.min(0.95, Number(def.power) || 0.5));
    const bx = Math.round(mvx * f), by = Math.round(mvy * f);
    if (bx || by) this._moveBody(b.id, -bx, -by, b.r || this._bodyRadius(b.id));
  }

  _zoneVital(def, b) {
    const ecs = this.game.ecs;
    const key = `${def.id}:${b.id}`;
    let acc = this.zoneAcc.get(key) || 0;
    acc += Math.round(Math.max(0.05, Number(def.power) || 1) * FP * LAB_DT);
    let n = 0;
    while (acc >= FP) { acc -= FP; n++; }
    this.zoneAcc.set(key, acc);
    if (!n || !ecs.alive[b.id]) return;
    const amount = Math.min(n, 10);
    if (def.effect === 'damage') this._applyDamage(b, amount);
    else this._applyHeal(b, amount);
  }

  _applyDamage(b, amount) {
    const g = this.game;
    const ecs = g.ecs;
    const id = b.id;
    if (ecs.has(id, 'health')) {
      const hp = ecs.component('health');
      const cur = hp.hp[id] | 0;
      if (cur <= 0) return;
      const n = Math.min(amount, cur);
      if (b.kind === 'player' && typeof g._damagePlayer === 'function') { g._damagePlayer(n, 0); return; }
      if (b.kind === 'enemy' && typeof g._damageEnemy === 'function') { g._damageEnemy(id, n, 'zona'); return; }
      hp.hp[id] = Math.max(0, cur - n);
      if (ecs.has(id, 'sprite')) ecs.component('sprite').flash[id] = 180;
      return;
    }
    if (ecs.has(id, 'resource')) {
      if (typeof g._harvestResource === 'function') {
        const r = ecs.component('resource');
        const n = Math.min(amount, Math.max(1, r.hp[id] | 0));
        for (let i = 0; i < n; i++) {
          if (!ecs.alive[id] || !ecs.has(id, 'resource')) break;
          g._harvestResource(id, 1, false, 0);
        }
      } else {
        const r = ecs.component('resource');
        r.hp[id] = Math.max(0, (r.hp[id] | 0) - amount);
      }
    }
  }

  _applyHeal(b, amount) {
    const ecs = this.game.ecs;
    const id = b.id;
    if (ecs.has(id, 'health')) {
      const hp = ecs.component('health');
      hp.hp[id] = Math.min(hp.maxHp[id], (hp.hp[id] | 0) + amount);
      return;
    }
    if (ecs.has(id, 'resource')) {
      const r = ecs.component('resource');
      r.hp[id] = Math.min(r.maxHp[id], (r.hp[id] | 0) + amount);
    }
  }

  // Coloca los joints en un estado guardado (al restaurar la sala en el
  // servidor): el cuerpo móvil vuelve a su posición y giro sin esperar al
  // suavizado de la red.
  restoreJointStates(states) {
    if (!Array.isArray(states) || !states.length) return 0;
    this._ensureBindings();
    let n = 0;
    for (const s of states) {
      if (!s || typeof s !== 'object') continue;
      let id = s.id;
      let b = this.bindings.get(id);
      if (!b && id !== undefined && id !== null) {
        b = this.bindings.get(String(id)) || this.bindings.get(Number(id)) || null;
      }
      if (!b) continue;
      const sx = Number(s.x), sy = Number(s.y);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      if (b.kind === 'revolute') {
        const j = b.joint;
        const body = j.body;
        const rot = Number(s.rot);
        if (Number.isFinite(rot)) {
          const rad = (rot / TURNS) * TAU;
          let d = b.restAngle + rad - body.angle;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          body.angle += d;
        }
        body.angularVelocity = 0;
        body.x = j.anchorX + Math.cos(body.angle) * j.length * 0.5;
        body.y = j.anchorY + Math.sin(body.angle) * j.length * 0.5;
        this._applyPose(b, body.x, body.y, body.angle - b.restAngle);
        n++;
      } else if (b.kind === 'prismatic') {
        const j = b.joint;
        const axis = j.axis;
        const proj = (sx - j.anchorX) * axis.x + (sy - j.anchorY) * axis.y;
        j.distance = Math.max(j.minDistance, Math.min(j.maxDistance, proj));
        j.velocity = 0;
        j._positionBody();
        this._applyPose(b, j.body.x, j.body.y, null);
        n++;
      } else {
        b.bBody.x = sx;
        b.bBody.y = sy;
        b.bBody.vx = 0;
        b.bBody.vy = 0;
        b.bBody.angle = Number.isFinite(Number(s.rot)) ? (Number(s.rot) / TURNS) * TAU : b.bBody.angle;
        this._applyPose(b, sx, sy, null);
        n++;
      }
    }
    return n;
  }

  // Reconcilia un joint del cliente con el estado autoritativo del servidor:
  // los errores pequeños se suavizan (12 %) y los grandes se corrigen en seco.
  reconcileJoint(id, state) {
    if (!state || typeof state !== 'object') return false;
    const b = this.bindings.get(id);
    const ecs = this.game?.ecs;
    if (!b || !ecs) return false;
    if (!ecs.alive[b.aEntity] || !ecs.alive[b.bEntity] || !ecs.has(b.bEntity, 'transform')) return false;
    const sx = Number(state.x), sy = Number(state.y);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return false;
    const SNAP = 1.15, SMOOTH = 0.06, BLEND = 0.12;
    if (b.kind === 'revolute') {
      const j = b.joint;
      const body = j.body;
      const rad = Number.isFinite(state.rot) ? (state.rot / TURNS) * TAU : null;
      const target = rad === null ? body.angle : b.restAngle + rad;
      let d = target - body.angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const err = Math.hypot(sx - body.x, sy - body.y);
      if (Math.abs(d) > 0.5 || err > SNAP) {
        body.angle += d;
        body.angularVelocity = 0;
      } else if (Math.abs(d) > 0.04 || err > SMOOTH) {
        body.angle += d * BLEND;
        body.angularVelocity *= 1 - BLEND;
      } else {
        return false;
      }
      // El cuerpo móvil sigue sobre el círculo del pivote.
      body.x = j.anchorX + Math.cos(body.angle) * j.length * 0.5;
      body.y = j.anchorY + Math.sin(body.angle) * j.length * 0.5;
      this._applyPose(b, body.x, body.y, body.angle - b.restAngle);
      return true;
    }
    if (b.kind === 'prismatic') {
      const j = b.joint;
      const axis = j.axis;
      const proj = (sx - j.anchorX) * axis.x + (sy - j.anchorY) * axis.y;
      const target = Math.max(j.minDistance, Math.min(j.maxDistance, proj));
      const err = target - j.distance;
      if (Math.abs(err) > SNAP) {
        j.distance = target;
        j.velocity = 0;
      } else if (Math.abs(err) > SMOOTH) {
        j.distance = Math.max(j.minDistance, Math.min(j.maxDistance, j.distance + err * BLEND));
        j.velocity *= 1 - BLEND;
      } else {
        return false;
      }
      j._positionBody();
      this._applyPose(b, j.body.x, j.body.y, null);
      return true;
    }
    const body = b.bBody;
    const err = Math.hypot(sx - body.x, sy - body.y);
    if (err > SNAP) {
      body.x = sx;
      body.y = sy;
      body.vx = 0;
      body.vy = 0;
    } else if (err > SMOOTH) {
      body.x += (sx - body.x) * BLEND;
      body.y += (sy - body.y) * BLEND;
      body.vx *= 1 - BLEND;
      body.vy *= 1 - BLEND;
    } else {
      return false;
    }
    this._applyPose(b, body.x, body.y, null);
    return true;
  }

  // Un paso fijo de 60 Hz: mueve los joints activos, detecta la entrada y
  // salida en los sensores y aplica las zonas de efecto a los cuerpos dentro.
  frame() {
    const ecs = this.game?.ecs;
    if (!ecs) return;
    this._ensureBindings();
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
    if (!this.sensors.length && !this.zones.length) return;
    const bodies = this._bodies();
    this._stepSensors(bodies);
    this._stepZones(bodies);
    // Guarda la posición de cada cuerpo para medir su movimiento (freno).
    for (const b of bodies) {
      if (!ecs.alive[b.id] || !ecs.has(b.id, 'transform')) { this.lastPos.delete(b.id); continue; }
      this.lastPos.set(b.id, { x: t.x[b.id] | 0, y: t.y[b.id] | 0 });
    }
  }
}
