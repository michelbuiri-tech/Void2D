// Colliders y joints dibujables del editor Mapa de Probon: las definiciones se
// dibujan sobre entidades y edificios, se superponen en el viewport, se prueban
// con los joints del laboratorio y se guardan en el proyecto (.probon).
import { Body, RevoluteJoint, PrismaticJoint, DistanceJoint, LAB_DT } from '../core/joints.js';
import { FP } from '../core/fixed.js';

export const MAP_PHYSICS_VERSION = 1;
export const MAP_COLLIDER_SHAPES = ['circle', 'box', 'polygon'];
export const MAP_JOINT_TYPES = ['revolute', 'prismatic', 'distance'];
export const MAP_PHYSICS_TOOLS = ['off', ...MAP_COLLIDER_SHAPES, ...MAP_JOINT_TYPES, 'select', 'erase'];
export const MAP_PHYSICS_LIMIT = { colliders: 64, joints: 64, points: 12 };

const SHAPE_LABELS = { circle: 'Círculo', box: 'Caja', polygon: 'Polígono' };
const JOINT_LABELS = { revolute: 'Revolute', prismatic: 'Prismático', distance: 'Distancia' };

function num(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function round3(v) { return Math.round(v * 1000) / 1000; }

function rotate(x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function targetKey(t) {
  if (!t) return '';
  return `${t.type}:${t.kind}:${t.tx | 0},${t.ty | 0}`;
}

function normalizeTarget(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type === 'building' ? 'building' : 'entity';
  const tx = Math.round(num(raw.tx, -9999, 9999, 0));
  const ty = Math.round(num(raw.ty, -9999, 9999, 0));
  const id = Math.max(0, Math.floor(num(raw.id, 0, 1e9, 0)));
  const kind = String(raw.kind || (type === 'building' ? 'building' : 'entity')).slice(0, 24);
  const label = String(raw.label || (type === 'building' ? 'Edificio' : 'Entidad')).slice(0, 32);
  return { type, id, kind, tx, ty, label };
}

function uniqueId(id, used, prefix, index) {
  const base = String(id || `${prefix}${index + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `${prefix}${index + 1}`;
  let out = base, n = 2;
  while (used.has(out)) out = `${base.slice(0, 20)}_${n++}`;
  used.add(out);
  return out;
}

function normalizeCollider(raw, index, used) {
  if (!raw || typeof raw !== 'object') return null;
  const shape = MAP_COLLIDER_SHAPES.includes(raw.shape) ? raw.shape : null;
  if (!shape) return null;
  const target = normalizeTarget(raw.target);
  if (!target) return null;
  const id = uniqueId(raw.id, used, 'col', index);
  const out = {
    id, shape, target,
    name: String(raw.name || `${SHAPE_LABELS[shape]} ${index + 1}`).slice(0, 32),
    ox: round3(num(raw.ox, -16, 16, 0)),
    oy: round3(num(raw.oy, -16, 16, 0)),
    angle: round3(num(raw.angle, -Math.PI * 2, Math.PI * 2, 0)),
    enabled: raw.enabled !== false,
  };
  if (shape === 'circle') {
    out.radius = round3(num(raw.radius, 0.1, 8, 0.5));
  } else if (shape === 'box') {
    out.w = round3(num(raw.w, 0.1, 16, 1));
    out.h = round3(num(raw.h, 0.1, 16, 1));
  } else {
    const pts = [];
    if (Array.isArray(raw.points)) {
      for (const p of raw.points.slice(0, MAP_PHYSICS_LIMIT.points)) {
        if (!p) continue;
        const px = Array.isArray(p) ? p[0] : p.x;
        const py = Array.isArray(p) ? p[1] : p.y;
        const x = Number(px), y = Number(py);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        pts.push([round3(Math.max(-16, Math.min(16, x))), round3(Math.max(-16, Math.min(16, y)))]);
      }
    }
    if (pts.length < 3) return null;
    out.points = pts;
  }
  return out;
}

function normalizeJoint(raw, index, used) {
  if (!raw || typeof raw !== 'object') return null;
  const type = MAP_JOINT_TYPES.includes(raw.type) ? raw.type : null;
  if (!type) return null;
  const a = normalizeTarget(raw.a), b = normalizeTarget(raw.b);
  if (!a || !b) return null;
  const id = uniqueId(raw.id, used, 'jnt', index);
  const distAB = Math.hypot(b.tx - a.tx, b.ty - a.ty);
  const out = {
    id, type, a, b,
    name: String(raw.name || `${JOINT_LABELS[type]} ${index + 1}`).slice(0, 32),
    anchorX: round3(num(raw.anchorX, -9999, 9999, a.tx + 0.5)),
    anchorY: round3(num(raw.anchorY, -9999, 9999, a.ty + 0.5)),
    enabled: raw.enabled !== false,
  };
  if (type === 'revolute') {
    out.minAngle = round3(num(raw.minAngle, -Math.PI, 0, -1.2));
    out.maxAngle = round3(num(raw.maxAngle, 0, Math.PI, 1.2));
    out.motorSpeed = round3(num(raw.motorSpeed, 0.2, 6, 1.4));
    out.motorTorque = num(raw.motorTorque, 0, 200, 30);
    out.damping = num(raw.damping, 0, 30, 2.4);
  } else if (type === 'prismatic') {
    let ax = Number(raw.axisX), ay = Number(raw.axisY);
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || (ax === 0 && ay === 0)) {
      ax = b.tx - a.tx; ay = b.ty - a.ty;
      if (ax === 0 && ay === 0) { ax = 1; ay = 0; }
    }
    const len = Math.hypot(ax, ay) || 1;
    out.axisX = round3(ax / len);
    out.axisY = round3(ay / len);
    out.minDistance = round3(num(raw.minDistance, -16, 16, 0));
    const defMax = Math.max(out.minDistance + 0.25, round3(distAB * 1.5));
    out.maxDistance = round3(Math.max(out.minDistance + 0.1, num(raw.maxDistance, -16, 16, defMax)));
    out.motorSpeed = round3(num(raw.motorSpeed, 0.1, 6, 1.1));
    out.motorForce = num(raw.motorForce, 0, 300, 45);
    out.damping = num(raw.damping, 0, 30, 3);
    out.startDistance = round3(num(raw.startDistance, out.minDistance, out.maxDistance, Math.min(out.maxDistance, Math.max(out.minDistance, distAB))));
  } else {
    out.restLength = round3(num(raw.restLength, 0.1, 24, Math.max(0.25, distAB)));
    out.stiffness = num(raw.stiffness, 1, 200, 28);
    out.damping = num(raw.damping, 0, 30, 2);
    out.impulse = num(raw.impulse, 0.5, 20, 5);
  }
  return out;
}

// Normaliza y valida las definiciones que llegan del proyecto o del historial.
export function normalizeMapPhysics(raw) {
  const out = { version: MAP_PHYSICS_VERSION, colliders: [], joints: [] };
  if (!raw || typeof raw !== 'object') return out;
  const usedCol = new Set();
  const usedJnt = new Set();
  if (Array.isArray(raw.colliders)) {
    for (const c of raw.colliders.slice(0, MAP_PHYSICS_LIMIT.colliders)) {
      const n = normalizeCollider(c, out.colliders.length, usedCol);
      if (n) out.colliders.push(n);
    }
  }
  if (Array.isArray(raw.joints)) {
    for (const j of raw.joints.slice(0, MAP_PHYSICS_LIMIT.joints)) {
      const n = normalizeJoint(j, out.joints.length, usedJnt);
      if (n) out.joints.push(n);
    }
  }
  return out;
}

export class MapPhysics {
  constructor(options = {}) {
    this.engine = options.engine || null;
    this.game = options.game || null;
    this.onToast = options.onToast || (() => {});
    this.onChange = options.onChange || null;
    this.onUI = options.onUI || null;
    this.colliders = [];
    this.joints = [];
    this.tool = 'off';
    this.selected = null;
    this.show = true;
    this.draft = null;
    this.pendingJoint = null;
    this.dragging = false;
    this.hoverWorld = null;
    this.testing = false;
    this.testJoints = [];
    this.testPoses = new Map();
    this.testAcc = 0;
    this.testTime = 0;
    this.testAuto = true;
    this.testMotor = 0;
    this._uiTimer = 0;
    this.overlay = null;
    this.octx = null;
    if (typeof document !== 'undefined' && options.overlay !== false) this._createOverlay(options.overlayHost);
  }

  _createOverlay(host) {
    const el = document.createElement('canvas');
    el.id = 'mapPhysicsOverlay';
    el.setAttribute('aria-hidden', 'true');
    el.style.position = 'fixed';
    el.style.left = '0';
    el.style.top = '0';
    el.style.width = '1px';
    el.style.height = '1px';
    el.style.zIndex = '7';
    el.style.pointerEvents = 'none';
    el.style.display = 'none';
    (host || document.getElementById('app') || document.body).appendChild(el);
    this.overlay = el;
    this.octx = el.getContext('2d');
  }

  _hideOverlay() {
    if (this.overlay) this.overlay.style.display = 'none';
  }

  _changed(label) {
    if (typeof this.onChange === 'function') this.onChange(label);
    this.onUI?.();
  }

  // ---------- Estado y definiciones ----------
  getState() {
    return normalizeMapPhysics({ version: MAP_PHYSICS_VERSION, colliders: this.colliders, joints: this.joints });
  }

  setState(raw) {
    const state = normalizeMapPhysics(raw);
    this.colliders = state.colliders;
    this.joints = state.joints;
    this.selected = null;
    this.draft = null;
    this.pendingJoint = null;
    this.dragging = false;
    this.hoverWorld = null;
    this._stopTest();
    this.onUI?.();
  }

  setTool(tool) {
    const t = MAP_PHYSICS_TOOLS.includes(tool) ? tool : 'off';
    if (this.tool === t) { this.onUI?.(); return; }
    this.tool = t;
    this.draft = null;
    this.dragging = false;
    this.pendingJoint = null;
    if (this.testing) this._stopTest();
    this.onUI?.();
  }

  setShow(show) {
    this.show = !!show;
    if (!this.show) this._hideOverlay();
    this.onUI?.();
  }

  onTabHidden() {
    this.dragging = false;
    this.draft = null;
    this.pendingJoint = null;
    this.hoverWorld = null;
    if (this.testing) this._stopTest();
    this._hideOverlay();
    this.onUI?.();
  }

  // ---------- Textos de ayuda ----------
  statusText() {
    const total = `${this.colliders.length} collider${this.colliders.length === 1 ? '' : 's'} · ${this.joints.length} joint${this.joints.length === 1 ? '' : 's'}`;
    const polygonDraft = this.draft && this.draft.shape === 'polygon';
    const hints = {
      off: total,
      circle: 'Collider círculo: toca y arrastra desde el centro sobre una entidad o edificio.',
      box: 'Collider caja: toca y arrastra desde una esquina sobre una entidad o edificio.',
      polygon: polygonDraft
        ? `Polígono: ${this.draft.points.length}/12 puntos. Toca el primer punto o pulsa «Cerrar polígono».`
        : 'Collider polígono: toca puntos sobre una entidad o edificio.',
      revolute: this.pendingJoint
        ? `Revolute: cuerpo A «${this.pendingJoint.label}» (${this.pendingJoint.tx},${this.pendingJoint.ty}). Toca el cuerpo móvil B.`
        : 'Revolute: toca el cuerpo fijo A (pivote) sobre una entidad o edificio.',
      prismatic: this.pendingJoint
        ? `Prismático: cuerpo A «${this.pendingJoint.label}» (${this.pendingJoint.tx},${this.pendingJoint.ty}). Toca el cuerpo móvil B.`
        : 'Prismático: toca el cuerpo base A sobre una entidad o edificio.',
      distance: this.pendingJoint
        ? `Distancia: cuerpo A «${this.pendingJoint.label}» (${this.pendingJoint.tx},${this.pendingJoint.ty}). Toca el cuerpo B.`
        : 'Distancia: toca el primer cuerpo A sobre una entidad o edificio.',
      select: 'Seleccionar: toca un collider o joint del viewport.',
      erase: 'Borrar: toca un collider o joint del viewport.',
    };
    let out = hints[this.tool] || total;
    if (this.testing) {
      const mode = this.testAuto ? 'auto' : this.testMotor === 0 ? 'parado' : this.testMotor > 0 ? 'motor +' : 'motor −';
      out = `Probando ${this.testJoints.length} joint${this.testJoints.length === 1 ? '' : 's'} · ${mode} · ${this.testTime.toFixed(1)} s — ${out}`;
    }
    return out;
  }

  selectionText() {
    if (!this.selected) {
      const c = this.colliders.length, j = this.joints.length;
      return `${c} collider${c === 1 ? '' : 's'} y ${j} joint${j === 1 ? '' : 's'} guardados en el proyecto.`;
    }
    if (this.selected.kind === 'collider') {
      const c = this.colliders.find((x) => x.id === this.selected.id);
      if (!c) return '';
      const geo = c.shape === 'circle' ? `radio ${c.radius} tiles` : c.shape === 'box' ? `${c.w}×${c.h} tiles` : `${c.points.length} puntos`;
      return `Seleccionado: ${c.name} · ${SHAPE_LABELS[c.shape]} sobre ${c.target.label} (${c.target.tx},${c.target.ty}) · ${geo}`;
    }
    const j = this.joints.find((x) => x.id === this.selected.id);
    if (!j) return '';
    const geo = j.type === 'revolute'
      ? `límites ${j.minAngle.toFixed(2)}..${j.maxAngle.toFixed(2)} rad · motor ${j.motorSpeed} rad/s`
      : j.type === 'prismatic'
        ? `eje ${j.axisX.toFixed(2)},${j.axisY.toFixed(2)} · límites ${j.minDistance}..${j.maxDistance} tiles · motor ${j.motorSpeed} tiles/s`
        : `longitud ${j.restLength} tiles · rigidez ${j.stiffness} · impulso ${j.impulse}`;
    return `Seleccionado: ${j.name} · A ${j.a.label} (${j.a.tx},${j.a.ty}) → B ${j.b.label} (${j.b.tx},${j.b.ty}) · ${geo}`;
  }

  // ---------- Objetivos: entidades y edificios ----------
  _describeEntity(id) {
    const ecs = this.game?.ecs;
    if (!ecs || !ecs.alive[id]) return null;
    if (ecs.has(id, 'actor')) {
      const a = ecs.component('actor');
      const k = a.kind[id];
      if (k === 0) return { kind: 'player', label: 'Jugador' };
      if (k === 1) return { kind: 'colonist', label: 'Colono' };
      if (k === 2) return { kind: 'enemy', label: 'Limo' };
      return { kind: 'elder', label: 'Anciano' };
    }
    if (ecs.has(id, 'resource')) return { kind: 'resource', label: 'Recurso' };
    if (ecs.has(id, 'building')) return { kind: 'building', label: 'Edificio' };
    if (ecs.has(id, 'collider')) return { kind: 'entity', label: 'Entidad' };
    return null;
  }

  // Busca el edificio o entidad más cercano al punto del mundo (en tiles).
  _findTargetAt(world) {
    const g = this.game;
    if (!g || !world) return null;
    let best = null;
    let bestD = 2.2 * 2.2;
    let ids = [];
    try { ids = g.buildings?.keys ? [...g.buildings.keys()] : []; } catch (err) { ids = []; }
    for (const id of ids) {
      const rec = g.buildings.get(id);
      if (!rec) continue;
      const d = (rec.tx + 0.5 - world.x) ** 2 + (rec.ty + 0.5 - world.y) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = {
          type: 'building',
          id: rec.entityId | 0 || (id | 0),
          kind: rec.kind,
          tx: rec.tx | 0,
          ty: rec.ty | 0,
          label: g.data?.buildings?.[rec.kind]?.name || 'Edificio',
        };
      }
    }
    const ecs = g.ecs;
    if (ecs) {
      let list = [];
      try { list = ecs.query(['transform']); } catch (err) { list = []; }
      const t = ecs.component('transform');
      for (const id of list) {
        if (!ecs.alive[id] || !ecs.has(id, 'transform')) continue;
        if (ecs.has(id, 'building')) continue; // ya cubierto por game.buildings
        const info = this._describeEntity(id);
        if (!info) continue;
        const x = t.x[id] / FP, y = t.y[id] / FP;
        const d = (x - world.x) ** 2 + (y - world.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { type: 'entity', id: id | 0, kind: info.kind, tx: Math.floor(x), ty: Math.floor(y), label: info.label };
        }
      }
    }
    return best;
  }

  // Posición actual del objetivo (o la casilla guardada si ya no existe).
  _targetPose(target) {
    if (!target) return null;
    const g = this.game;
    if (target.type === 'building') {
      let rec = g?.buildings?.get?.(target.id);
      if (!rec || rec.tx !== target.tx || rec.ty !== target.ty) rec = null;
      if (!rec) {
        for (const r of g?.buildings?.values?.() || []) {
          if (r.tx === target.tx && r.ty === target.ty && (!target.kind || r.kind === target.kind)) { rec = r; break; }
        }
      }
      if (rec) return { x: rec.tx + 0.5, y: rec.ty + 0.5 };
      return { x: target.tx + 0.5, y: target.ty + 0.5 };
    }
    const ecs = g?.ecs;
    const id = target.id;
    if (ecs && id && ecs.alive[id] && ecs.has(id, 'transform')) {
      const t = ecs.component('transform');
      const x = t.x[id] / FP, y = t.y[id] / FP;
      if (Math.abs(Math.floor(x) - target.tx) <= 1 && Math.abs(Math.floor(y) - target.ty) <= 1) return { x, y };
    }
    return { x: target.tx + 0.5, y: target.ty + 0.5 };
  }

  // Pose para dibujar: la del cuerpo en prueba si existe, si no la de reposo.
  _drawPose(target) {
    const key = targetKey(target);
    if (this.testing && this.testPoses.has(key)) {
      const p = this.testPoses.get(key);
      return { x: p.x, y: p.y, delta: p.delta || 0 };
    }
    const rest = this._targetPose(target) || { x: target.tx + 0.5, y: target.ty + 0.5 };
    return { x: rest.x, y: rest.y, delta: 0 };
  }

  _colliderPose(col) {
    const pose = this._drawPose(col.target);
    const off = rotate(col.ox || 0, col.oy || 0, pose.delta || 0);
    return { x: pose.x + off.x, y: pose.y + off.y, delta: pose.delta || 0 };
  }

  _colliderWorld(col, pose) {
    const angle = (Number(col.angle) || 0) + (pose.delta || 0);
    if (col.shape === 'circle') return { cx: pose.x, cy: pose.y, r: col.radius };
    if (col.shape === 'box') {
      const hw = col.w / 2, hh = col.h / 2;
      const points = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([px, py]) => {
        const r = rotate(px, py, angle);
        return { x: pose.x + r.x, y: pose.y + r.y };
      });
      return { points, cx: pose.x, cy: pose.y };
    }
    const points = (col.points || []).map(([px, py]) => {
      const r = rotate(px, py, angle);
      return { x: pose.x + r.x, y: pose.y + r.y };
    });
    return { points, cx: pose.x, cy: pose.y };
  }

  _jointWorld(joint) {
    const a = this._drawPose(joint.a);
    const b = this._drawPose(joint.b);
    if (joint.type === 'revolute') {
      const pivot = { x: joint.anchorX, y: joint.anchorY };
      const restB = this._targetPose(joint.b) || { x: joint.b.tx + 0.5, y: joint.b.ty + 0.5 };
      const restAngle = Math.atan2(restB.y - pivot.y, restB.x - pivot.x);
      const radius = Math.max(0.25, Math.hypot(restB.x - pivot.x, restB.y - pivot.y));
      return { a, b, pivot, restAngle, minAngle: restAngle + joint.minAngle, maxAngle: restAngle + joint.maxAngle, radius };
    }
    if (joint.type === 'prismatic') {
      const anchor = { x: joint.anchorX, y: joint.anchorY };
      const axis = { x: joint.axisX, y: joint.axisY };
      return {
        a, b, anchor, axis,
        start: { x: anchor.x + axis.x * joint.minDistance, y: anchor.y + axis.y * joint.minDistance },
        end: { x: anchor.x + axis.x * joint.maxDistance, y: anchor.y + axis.y * joint.maxDistance },
      };
    }
    return { a, b, anchor: a };
  }

  // ---------- Dibujo de colliders y joints ----------
  _createCollider(data) {
    if (!data || typeof data !== 'object') return null;
    if (this.colliders.length >= MAP_PHYSICS_LIMIT.colliders) {
      this.onToast('Máximo 64 colliders en el mapa.');
      this.onUI?.();
      return null;
    }
    const shape = MAP_COLLIDER_SHAPES.includes(data.shape) ? data.shape : null;
    const target = normalizeTarget(data.target);
    if (!shape || !target) return null;
    let n = 0;
    for (const c of this.colliders) if (c.shape === shape) n++;
    const col = {
      id: this._nextId('col', this.colliders),
      shape, target,
      name: `${SHAPE_LABELS[shape]} ${n + 1}`,
      ox: round3(num(data.ox, -16, 16, 0)),
      oy: round3(num(data.oy, -16, 16, 0)),
      angle: round3(num(data.angle, -Math.PI * 2, Math.PI * 2, 0)),
      enabled: true,
    };
    if (shape === 'circle') col.radius = round3(num(data.radius, 0.1, 8, 0.5));
    else if (shape === 'box') {
      col.w = round3(num(data.w, 0.1, 16, 1));
      col.h = round3(num(data.h, 0.1, 16, 1));
    } else {
      col.points = (data.points || []).slice(0, MAP_PHYSICS_LIMIT.points)
        .map((p) => [round3(num(p[0], -16, 16, 0)), round3(num(p[1], -16, 16, 0))]);
      if (col.points.length < 3) return null;
    }
    this.colliders.push(col);
    this.selected = { kind: 'collider', id: col.id };
    this.onToast(`${col.name} añadido sobre ${target.label} (${target.tx},${target.ty}).`);
    this._changed(`Añadir collider ${shape}`);
    return col;
  }

  _createJoint(type, a, b) {
    if (!MAP_JOINT_TYPES.includes(type)) return null;
    if (this.joints.length >= MAP_PHYSICS_LIMIT.joints) {
      this.onToast('Máximo 64 joints en el mapa.');
      this.onUI?.();
      return null;
    }
    const na = normalizeTarget(a), nb = normalizeTarget(b);
    if (!na || !nb) return null;
    const ax0 = na.tx + 0.5, ay0 = na.ty + 0.5;
    const bx0 = nb.tx + 0.5, by0 = nb.ty + 0.5;
    const dx = bx0 - ax0, dy = by0 - ay0;
    const distAB = Math.max(0.25, Math.hypot(dx, dy));
    let n = 0;
    for (const j of this.joints) if (j.type === type) n++;
    const joint = {
      id: this._nextId('jnt', this.joints),
      type, a: na, b: nb,
      name: `${JOINT_LABELS[type]} ${n + 1}`,
      anchorX: round3(ax0), anchorY: round3(ay0),
      enabled: true,
    };
    if (type === 'revolute') {
      joint.minAngle = -1.2; joint.maxAngle = 1.2;
      joint.motorSpeed = 1.4; joint.motorTorque = 30; joint.damping = 2.4;
    } else if (type === 'prismatic') {
      let sx = dx, sy = dy;
      if (Math.abs(sx) + Math.abs(sy) < 1e-6) sx = 0.25;
      const len = Math.hypot(sx, sy) || 1;
      joint.axisX = round3(sx / len); joint.axisY = round3(sy / len);
      joint.minDistance = 0;
      joint.maxDistance = round3(Math.max(0.75, distAB * 1.5));
      joint.motorSpeed = 1.1; joint.motorForce = 45; joint.damping = 3;
      joint.startDistance = round3(Math.min(joint.maxDistance, distAB));
    } else {
      joint.restLength = round3(distAB);
      joint.stiffness = 28; joint.damping = 2; joint.impulse = 5;
    }
    this.joints.push(joint);
    this.selected = { kind: 'joint', id: joint.id };
    const label = type === 'revolute' ? 'revolute' : type === 'prismatic' ? 'prismático' : 'distancia';
    this.onToast(`${joint.name} (${label}) entre ${na.label} y ${nb.label}.`);
    this._changed(`Añadir joint ${type}`);
    return joint;
  }

  _nextId(prefix, list) {
    let max = 0;
    const re = new RegExp(`^${prefix}(\\d+)$`);
    for (const item of list) {
      const m = String(item?.id || '').match(re);
      if (m) max = Math.max(max, Number(m[1]));
    }
    let n = max + 1;
    while (list.some((item) => item.id === `${prefix}${n}`)) n++;
    return `${prefix}${n}`;
  }

  _removeCollider(id) {
    const idx = this.colliders.findIndex((c) => c.id === id);
    if (idx < 0) return false;
    const [removed] = this.colliders.splice(idx, 1);
    if (this.selected && this.selected.kind === 'collider' && this.selected.id === id) this.selected = null;
    if (this.testing) this._stopTest();
    this.onToast(`Collider eliminado: ${removed.name}.`);
    this._changed('Borrar collider');
    return true;
  }

  _removeJoint(id) {
    const idx = this.joints.findIndex((j) => j.id === id);
    if (idx < 0) return false;
    const [removed] = this.joints.splice(idx, 1);
    if (this.selected && this.selected.kind === 'joint' && this.selected.id === id) this.selected = null;
    if (this.testing) this._stopTest();
    this.onToast(`Joint eliminado: ${removed.name}.`);
    this._changed('Borrar joint');
    return true;
  }

  deleteSelected() {
    if (!this.selected) {
      this.onToast('Toca un collider o joint para seleccionarlo y borrarlo.');
      return false;
    }
    const { kind, id } = this.selected;
    return kind === 'collider' ? this._removeCollider(id) : this._removeJoint(id);
  }

  clear() {
    if (!this.colliders.length && !this.joints.length) {
      this.onToast('No hay colliders ni joints que limpiar.');
      return false;
    }
    this.colliders = [];
    this.joints = [];
    this.selected = null;
    this.draft = null;
    this.dragging = false;
    this.pendingJoint = null;
    if (this.testing) this._stopTest();
    this.onToast('Colliders y joints del mapa limpiados.');
    this._changed('Limpiar colliders y joints');
    return true;
  }

  // ---------- Prueba de movimiento ----------
  startTest() {
    this._buildTest();
    if (!this.testJoints.length) {
      this.testing = false;
      this.onToast('No hay joints activos que probar: dibuja un joint entre dos cuerpos.');
      this.onUI?.();
      return false;
    }
    this.testing = true;
    this.testAcc = 0;
    this.testTime = 0;
    this.testAuto = true;
    this.testMotor = 0;
    this.onToast(`Probando movimiento de ${this.testJoints.length} joint${this.testJoints.length === 1 ? '' : 's'} en el viewport.`);
    this.onUI?.();
    return true;
  }

  _stopTest() {
    this.testing = false;
    this.testJoints = [];
    this.testPoses.clear();
    this.testAcc = 0;
    this.testAuto = true;
    this.testMotor = 0;
    this.onUI?.();
  }

  toggleTest() {
    if (this.testing) {
      this._stopTest();
      this.onToast('Prueba de movimiento detenida.');
    } else this.startTest();
    this.onUI?.();
  }

  _buildTest() {
    this.testJoints = [];
    this.testPoses.clear();
    for (const joint of this.joints) {
      if (joint.enabled === false) continue;
      const keyB = targetKey(joint.b);
      const aRest = this._targetPose(joint.a) || { x: joint.a.tx + 0.5, y: joint.a.ty + 0.5 };
      const bRest = this._targetPose(joint.b) || { x: joint.b.tx + 0.5, y: joint.b.ty + 0.5 };
      if (joint.type === 'revolute') {
        const anchor = { x: joint.anchorX, y: joint.anchorY };
        const dx = bRest.x - anchor.x, dy = bRest.y - anchor.y;
        const radius = Math.max(0.25, Math.hypot(dx, dy) || 0.25);
        const restAngle = Math.atan2(dy, dx);
        const minLimit = restAngle + joint.minAngle;
        const maxLimit = restAngle + joint.maxAngle;
        const startAngle = Math.max(minLimit, Math.min(maxLimit, restAngle));
        const body = new Body(anchor.x + Math.cos(startAngle) * radius, anchor.y + Math.sin(startAngle) * radius, 1);
        const j = new RevoluteJoint(body, anchor.x, anchor.y, {
          minAngle: minLimit, maxAngle: maxLimit, length: radius * 2, startAngle,
          damping: joint.damping, motorSpeed: 0, motorTorque: joint.motorTorque,
        });
        j.body.angle = startAngle;
        j.update(0);
        this.testJoints.push({ def: joint, kind: 'revolute', joint: j, body, restAngle, autoDir: 1, keyB });
        this.testPoses.set(keyB, { x: j.body.x, y: j.body.y, delta: 0 });
      } else if (joint.type === 'prismatic') {
        const anchor = { x: joint.anchorX, y: joint.anchorY };
        const axis = { x: joint.axisX, y: joint.axisY };
        const proj = (bRest.x - anchor.x) * axis.x + (bRest.y - anchor.y) * axis.y;
        const startDistance = Math.max(joint.minDistance, Math.min(joint.maxDistance, Number.isFinite(proj) ? proj : joint.startDistance));
        const body = new Body(anchor.x + axis.x * startDistance, anchor.y + axis.y * startDistance, 1);
        const j = new PrismaticJoint(body, anchor.x, anchor.y, {
          axis: { x: axis.x, y: axis.y },
          minDistance: joint.minDistance, maxDistance: joint.maxDistance,
          startDistance, motorSpeed: 0, motorForce: joint.motorForce, damping: joint.damping,
        });
        this.testJoints.push({ def: joint, kind: 'prismatic', joint: j, body, autoDir: 1, keyB });
        this.testPoses.set(keyB, { x: j.body.x, y: j.body.y, delta: 0 });
      } else if (joint.type === 'distance') {
        const aBody = new Body(aRest.x, aRest.y, 1);
        aBody.fixed = true;
        const bBody = new Body(bRest.x, bRest.y, 1);
        const j = new DistanceJoint(aBody, bBody, {
          restLength: joint.restLength, stiffness: joint.stiffness, damping: joint.damping, enableSpring: true,
        });
        const dx = bBody.x - aBody.x, dy = bBody.y - aBody.y;
        const len = Math.hypot(dx, dy) || 1;
        const imp = Math.max(0.5, Number(joint.impulse) || 5);
        bBody.applyImpulse((dx / len) * imp, (dy / len) * imp);
        this.testJoints.push({ def: joint, kind: 'distance', joint: j, aBody, bBody, keyB });
        this.testPoses.set(keyB, { x: bBody.x, y: bBody.y, delta: 0 });
      }
    }
  }

  setMotor(dir) {
    const d = Number(dir) < 0 ? -1 : Number(dir) > 0 ? 1 : 0;
    if (!this.testing) {
      this.onToast('Pulsa «Probar movimiento» para usar el motor.');
      return;
    }
    this.testAuto = false;
    this.testMotor = d;
    for (const t of this.testJoints) {
      if (d === 0) {
        if (t.kind === 'revolute') { t.joint.motorSpeed = 0; t.joint.body.angularVelocity = 0; }
        else if (t.kind === 'prismatic') { t.joint.motorSpeed = 0; t.joint.velocity = 0; }
        else if (t.kind === 'distance') { t.bBody.vx = 0; t.bBody.vy = 0; }
        continue;
      }
      if (t.kind === 'distance') {
        const dx = t.bBody.x - t.aBody.x, dy = t.bBody.y - t.aBody.y;
        const len = Math.hypot(dx, dy) || 1;
        const imp = Math.max(0.5, Number(t.def.impulse) || 5);
        t.bBody.applyImpulse((dx / len) * d * imp, (dy / len) * d * imp);
      }
    }
    this.onUI?.();
  }

  _updateTest(dt) {
    const step = Math.max(0, Math.min(0.1, Number(dt) || 0));
    this.testAcc = Math.min(0.1, this.testAcc + step);
    while (this.testAcc >= LAB_DT) {
      this.testAcc -= LAB_DT;
      this.testTime += LAB_DT;
      for (const t of this.testJoints) {
        if (t.kind === 'revolute') {
          const j = t.joint;
          const speed = Math.max(0.2, Number(t.def.motorSpeed) || 1.2);
          let dir;
          if (this.testAuto) {
            if (t.autoDir > 0 && j.body.angle >= j.maxAngle - 0.02) t.autoDir = -1;
            else if (t.autoDir < 0 && j.body.angle <= j.minAngle + 0.02) t.autoDir = 1;
            dir = t.autoDir;
          } else dir = this.testMotor;
          if (dir === 0) { j.motorSpeed = 0; j.body.angularVelocity = 0; }
          else j.drive(dir * speed, Number(t.def.motorTorque) || 30);
          j.update(LAB_DT);
          this.testPoses.set(t.keyB, { x: j.body.x, y: j.body.y, delta: j.body.angle - t.restAngle });
        } else if (t.kind === 'prismatic') {
          const j = t.joint;
          const speed = Math.max(0.2, Number(t.def.motorSpeed) || 1);
          let dir;
          if (this.testAuto) {
            if (t.autoDir > 0 && j.distance >= j.maxDistance - 0.02) t.autoDir = -1;
            else if (t.autoDir < 0 && j.distance <= j.minDistance + 0.02) t.autoDir = 1;
            dir = t.autoDir;
          } else dir = this.testMotor;
          if (dir === 0) { j.motorSpeed = 0; j.velocity = 0; }
          else { j.motorSpeed = dir * speed; j.motorForce = Number(t.def.motorForce) || 45; }
          j.update(LAB_DT);
          this.testPoses.set(t.keyB, { x: j.body.x, y: j.body.y, delta: 0 });
        } else if (t.kind === 'distance') {
          t.joint.update(LAB_DT);
          t.bBody.integrate(LAB_DT, 0);
          this.testPoses.set(t.keyB, { x: t.bBody.x, y: t.bBody.y, delta: 0 });
        }
      }
    }
  }

  // ---------- Puntero sobre el viewport ----------
  _worldPoint(e) {
    const engine = this.engine;
    if (!engine?.canvas || !engine.renderer || !e) return null;
    const rect = engine.canvas.getBoundingClientRect();
    return engine.renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  }

  _pickAt(world) {
    let best = null;
    let bestD = Infinity;
    for (const col of this.colliders) {
      const pose = this._colliderPose(col);
      const geom = this._colliderWorld(col, pose);
      let hit = false;
      let d = 0;
      if (col.shape === 'circle') {
        d = Math.hypot(world.x - geom.cx, world.y - geom.cy);
        hit = d <= col.radius + 0.2;
      } else {
        hit = pointInPolygon(world.x, world.y, geom.points);
        d = Math.hypot(world.x - geom.cx, world.y - geom.cy);
        if (!hit) {
          for (let i = 0; i < geom.points.length; i++) {
            const a = geom.points[i], b = geom.points[(i + 1) % geom.points.length];
            if (distToSegment(world.x, world.y, a.x, a.y, b.x, b.y) <= 0.22) { hit = true; d = 0.4; break; }
          }
        }
      }
      if (hit && d < bestD) { bestD = d; best = { kind: 'collider', id: col.id }; }
    }
    if (best) return best;
    for (const joint of this.joints) {
      const gw = this._jointWorld(joint);
      let d = Infinity;
      if (joint.type === 'revolute') {
        d = Math.min(
          Math.hypot(world.x - gw.pivot.x, world.y - gw.pivot.y),
          distToSegment(world.x, world.y, gw.pivot.x, gw.pivot.y, gw.b.x, gw.b.y),
        );
      } else if (joint.type === 'prismatic') {
        d = Math.min(
          distToSegment(world.x, world.y, gw.start.x, gw.start.y, gw.end.x, gw.end.y),
          distToSegment(world.x, world.y, gw.anchor.x, gw.anchor.y, gw.b.x, gw.b.y),
          Math.hypot(world.x - gw.b.x, world.y - gw.b.y),
        );
      } else {
        d = distToSegment(world.x, world.y, gw.a.x, gw.a.y, gw.b.x, gw.b.y);
      }
      if (d <= 0.45 && d < bestD) { bestD = d; best = { kind: 'joint', id: joint.id }; }
    }
    return best;
  }

  pointerDown(e) {
    if (this.tool === 'off') return;
    const w = this._worldPoint(e);
    if (!w) return;
    this.hoverWorld = w;
    if (this.tool === 'select') {
      const hit = this._pickAt(w);
      this.selected = hit || null;
      if (hit) {
        const name = hit.kind === 'collider'
          ? this.colliders.find((c) => c.id === hit.id)?.name
          : this.joints.find((j) => j.id === hit.id)?.name;
        this.onToast(`Seleccionado: ${name || hit.kind}.`);
      } else this.onToast('Sin collider ni joint bajo el dedo.');
      this.onUI?.();
      return;
    }
    if (this.tool === 'erase') {
      const hit = this._pickAt(w);
      if (!hit) { this.onToast('Toca un collider o joint para borrarlo.'); return; }
      if (hit.kind === 'collider') this._removeCollider(hit.id);
      else this._removeJoint(hit.id);
      return;
    }
    if (this.tool === 'circle' || this.tool === 'box') {
      if (this.testing) this._stopTest();
      const target = this._findTargetAt(w);
      if (!target) { this.onToast('Toca una entidad o edificio para dibujar el collider.'); return; }
      const lx = Math.max(-16, Math.min(16, w.x - (target.tx + 0.5)));
      const ly = Math.max(-16, Math.min(16, w.y - (target.ty + 0.5)));
      this.draft = { shape: this.tool, target, sx: lx, sy: ly, ex: lx, ey: ly };
      this.dragging = true;
      this.selected = null;
      this.onUI?.();
      return;
    }
    if (this.tool === 'polygon') {
      if (this.testing) this._stopTest();
      if (!this.draft || this.draft.shape !== 'polygon') {
        const target = this._findTargetAt(w);
        if (!target) { this.onToast('Toca una entidad o edificio para dibujar el polígono.'); return; }
        this.draft = { shape: 'polygon', target, points: [], hover: null };
        this.selected = null;
      }
      const target = this.draft.target;
      const p = {
        x: Math.max(-16, Math.min(16, w.x - (target.tx + 0.5))),
        y: Math.max(-16, Math.min(16, w.y - (target.ty + 0.5))),
      };
      const pts = this.draft.points;
      if (pts.length >= 3) {
        const first = pts[0];
        if (Math.hypot(p.x - first.x, p.y - first.y) <= 0.4) { this.closePolygon(); return; }
      }
      if (pts.length >= MAP_PHYSICS_LIMIT.points) {
        this.onToast('Máximo 12 puntos por polígono: pulsa «Cerrar polígono».');
        this.onUI?.();
        return;
      }
      pts.push({ x: round3(p.x), y: round3(p.y) });
      this.onUI?.();
      return;
    }
    if (this.tool === 'revolute' || this.tool === 'prismatic' || this.tool === 'distance') {
      if (this.testing) this._stopTest();
      const target = this._findTargetAt(w);
      if (!target) {
        if (this.pendingJoint) {
          this.pendingJoint = null;
          this.onToast('Sin entidad o edificio: cuerpo A cancelado.');
          this.onUI?.();
        } else this.onToast('Toca una entidad o edificio como cuerpo del joint.');
        return;
      }
      if (!this.pendingJoint) {
        this.pendingJoint = target;
        this.selected = null;
        this.onToast(`Cuerpo A: ${target.label} (${target.tx},${target.ty}). Toca el cuerpo móvil B.`);
        this.onUI?.();
        return;
      }
      if (targetKey(target) === targetKey(this.pendingJoint)) {
        this.onToast('Toca un cuerpo B distinto del cuerpo A.');
        return;
      }
      const a = this.pendingJoint;
      this.pendingJoint = null;
      this._createJoint(this.tool, a, target);
    }
  }

  pointerMove(e) {
    if (this.tool === 'off') return;
    const w = this._worldPoint(e);
    if (!w) return;
    this.hoverWorld = w;
    if (this.dragging && this.draft && (this.draft.shape === 'circle' || this.draft.shape === 'box')) {
      const t = this.draft.target;
      this.draft.ex = Math.max(-16, Math.min(16, w.x - (t.tx + 0.5)));
      this.draft.ey = Math.max(-16, Math.min(16, w.y - (t.ty + 0.5)));
    } else if (this.draft && this.draft.shape === 'polygon' && this.draft.target) {
      const t = this.draft.target;
      this.draft.hover = {
        x: Math.max(-16, Math.min(16, w.x - (t.tx + 0.5))),
        y: Math.max(-16, Math.min(16, w.y - (t.ty + 0.5))),
      };
    }
  }

  pointerUp() {
    if (!this.dragging || !this.draft) return;
    const d = this.draft;
    this.dragging = false;
    if (d.shape === 'circle') {
      const radius = Math.hypot(d.ex - d.sx, d.ey - d.sy);
      if (radius < 0.15) {
        this.draft = null;
        this.onToast('Arrastra para dar tamaño al círculo.');
        this.onUI?.();
        return;
      }
      this.draft = null;
      this._createCollider({ shape: 'circle', target: d.target, ox: d.sx, oy: d.sy, radius });
    } else if (d.shape === 'box') {
      const w = Math.abs(d.ex - d.sx), h = Math.abs(d.ey - d.sy);
      if (w < 0.15 || h < 0.15) {
        this.draft = null;
        this.onToast('Arrastra para dar ancho y alto a la caja.');
        this.onUI?.();
        return;
      }
      this.draft = null;
      this._createCollider({ shape: 'box', target: d.target, ox: (d.sx + d.ex) / 2, oy: (d.sy + d.ey) / 2, w, h });
    }
  }

  pointerLeave() {
    this.hoverWorld = null;
    if (this.dragging) this.pointerUp();
  }

  closePolygon() {
    const d = this.draft;
    if (!d || d.shape !== 'polygon') {
      this.onToast('No hay polígono en curso.');
      return false;
    }
    if (!d.points || d.points.length < 3) {
      this.onToast('El polígono necesita al menos 3 puntos.');
      this.onUI?.();
      return false;
    }
    const target = d.target;
    const points = d.points.map((p) => [round3(p.x), round3(p.y)]);
    this.draft = null;
    this._createCollider({ shape: 'polygon', target, ox: 0, oy: 0, points });
    return true;
  }

  // ---------- Superposición en el viewport ----------
  frame(dt, active) {
    if (!active) {
      this._hideOverlay();
      return;
    }
    if (this.testing) {
      this._updateTest(dt);
      this._uiTimer -= Math.max(0, Math.min(0.1, Number(dt) || 0));
      if (this._uiTimer <= 0) {
        this._uiTimer = 0.12;
        this.onUI?.();
      }
    }
    this._renderOverlay();
  }

  _renderOverlay() {
    const cv = this.overlay, ctx = this.octx, engine = this.engine;
    if (!cv || !ctx || !engine?.canvas || !engine.renderer) return;
    if (!this.show) { this._hideOverlay(); return; }
    const rect = engine.canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) { this._hideOverlay(); return; }
    const hasContent = this.colliders.length || this.joints.length || this.draft || this.pendingJoint;
    if (!hasContent) { this._hideOverlay(); return; }
    const dpr = Math.max(1, Math.min(2, Number(globalThis.devicePixelRatio) || 1));
    const W = Math.max(1, Math.round(rect.width)), H = Math.max(1, Math.round(rect.height));
    cv.style.display = 'block';
    cv.style.left = `${Math.round(rect.left)}px`;
    cv.style.top = `${Math.round(rect.top)}px`;
    cv.style.width = `${W}px`;
    cv.style.height = `${H}px`;
    const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const renderer = engine.renderer;
    if (typeof renderer.worldToScreen !== 'function') return;
    const toS = (wx, wy) => renderer.worldToScreen(wx, wy);
    const pxPerTile = Math.max(1, toS(1, 0).x - toS(0, 0).x);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    const selectedId = this.selected ? this.selected.id : '';
    const selectedKind = this.selected ? this.selected.kind : '';

    // Colliders
    for (const col of this.colliders) {
      const pose = this._colliderPose(col);
      const geom = this._colliderWorld(col, pose);
      const isSel = selectedKind === 'collider' && selectedId === col.id;
      const active = col.enabled !== false;
      const stroke = isSel ? '#ffd27d' : active ? '#8fe5bf' : 'rgba(160,184,172,.55)';
      const fill = isSel ? 'rgba(242,183,88,.18)' : active ? 'rgba(143,229,191,.12)' : 'rgba(160,184,172,.08)';
      ctx.lineWidth = isSel ? 2.4 : 1.8;
      if (col.shape === 'circle') {
        const c = toS(geom.cx, geom.cy);
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(3, geom.r * pxPerTile), 0, Math.PI * 2);
        ctx.fillStyle = fill; ctx.fill();
        ctx.strokeStyle = stroke; ctx.stroke();
      } else {
        ctx.beginPath();
        geom.points.forEach((p, i) => {
          const s = toS(p.x, p.y);
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.closePath();
        ctx.fillStyle = fill; ctx.fill();
        ctx.strokeStyle = stroke; ctx.stroke();
      }
      const lp = toS(geom.cx, geom.cy);
      ctx.fillStyle = isSel ? '#ffe0a6' : 'rgba(220,244,232,.78)';
      ctx.fillText(col.name, lp.x + 7, lp.y - 7);
    }

    // Joints
    for (let ji = 0; ji < this.joints.length; ji++) {
      const joint = this.joints[ji];
      const labelRow = ji % 4;
      const isSel = selectedKind === 'joint' && selectedId === joint.id;
      const active = joint.enabled !== false;
      const stroke = isSel ? '#ffd27d' : active ? '#7fc8f8' : 'rgba(160,184,192,.55)';
      const gw = this._jointWorld(joint);
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = isSel ? 2.4 : 1.8;
      if (joint.type === 'revolute') {
        const pv = toS(gw.pivot.x, gw.pivot.y);
        const rPx = Math.max(4, gw.radius * pxPerTile);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(pv.x, pv.y, rPx, gw.minAngle, gw.maxAngle);
        ctx.strokeStyle = isSel ? 'rgba(255,210,125,.82)' : 'rgba(127,200,248,.5)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
        const bp = toS(gw.b.x, gw.b.y);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isSel ? 2.4 : 1.8;
        ctx.beginPath(); ctx.moveTo(pv.x, pv.y); ctx.lineTo(bp.x, bp.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(pv.x, pv.y, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#f2b758'; ctx.fill();
        this._drawBodyMarker(ctx, bp, this.testing ? '#ffd27d' : stroke);
        ctx.fillStyle = isSel ? '#ffe0a6' : 'rgba(220,236,250,.78)';
        ctx.fillText(joint.name, bp.x + 8, bp.y - 10 - labelRow * 11);
      } else if (joint.type === 'prismatic') {
        const s0 = toS(gw.start.x, gw.start.y), s1 = toS(gw.end.x, gw.end.y);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = isSel ? 'rgba(255,210,125,.85)' : 'rgba(127,200,248,.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(s0.x, s0.y); ctx.lineTo(s1.x, s1.y); ctx.stroke();
        ctx.restore();
        const nx = -gw.axis.y, ny = gw.axis.x;
        for (const end of [gw.start, gw.end]) {
          const e0 = toS(end.x + nx * 0.18, end.y + ny * 0.18);
          const e1 = toS(end.x - nx * 0.18, end.y - ny * 0.18);
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(e0.x, e0.y); ctx.lineTo(e1.x, e1.y); ctx.stroke();
        }
        const an = toS(gw.anchor.x, gw.anchor.y);
        const bp = toS(gw.b.x, gw.b.y);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isSel ? 2.4 : 1.8;
        ctx.beginPath(); ctx.moveTo(an.x, an.y); ctx.lineTo(bp.x, bp.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(an.x, an.y, 4, 0, Math.PI * 2); ctx.fillStyle = '#f2b758'; ctx.fill();
        const sz = Math.max(5, 0.35 * pxPerTile);
        ctx.fillStyle = 'rgba(127,200,248,.18)';
        ctx.fillRect(bp.x - sz, bp.y - sz, sz * 2, sz * 2);
        ctx.strokeStyle = stroke;
        ctx.strokeRect(bp.x - sz, bp.y - sz, sz * 2, sz * 2);
        ctx.fillStyle = isSel ? '#ffe0a6' : 'rgba(220,236,250,.78)';
        ctx.fillText(joint.name, bp.x + sz + 5, bp.y - sz - 4 - labelRow * 11);
      } else {
        const a = toS(gw.a.x, gw.a.y), b = toS(gw.b.x, gw.b.y);
        const restPx = Math.max(4, joint.restLength * pxPerTile);
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.strokeStyle = isSel ? 'rgba(255,210,125,.55)' : 'rgba(127,200,248,.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(a.x, a.y, restPx, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        const dxs = b.x - a.x, dys = b.y - a.y;
        const len = Math.hypot(dxs, dys) || 1;
        const nx = -dys / len, ny = dxs / len;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isSel ? 2.2 : 1.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        for (let i = 1; i < 6; i++) {
          const t = i / 6;
          const off = (i % 2 === 0 ? -1 : 1) * Math.min(9, len * 0.06);
          ctx.lineTo(a.x + dxs * t + nx * off, a.y + dys * t + ny * off);
        }
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        this._drawBodyMarker(ctx, a, '#f2b758');
        this._drawBodyMarker(ctx, b, this.testing ? '#ffd27d' : stroke);
        ctx.fillStyle = isSel ? '#ffe0a6' : 'rgba(220,236,250,.78)';
        ctx.fillText(joint.name, b.x + 9, b.y - 9 - labelRow * 11);
      }
    }

    // Borrador en curso
    if (this.draft) {
      const target = this.draft.target;
      const rest = this._targetPose(target) || { x: target.tx + 0.5, y: target.ty + 0.5 };
      ctx.strokeStyle = '#ffd27d';
      ctx.fillStyle = 'rgba(242,183,88,.14)';
      ctx.lineWidth = 1.8;
      if (this.draft.shape === 'circle' || this.draft.shape === 'box') {
        const d = this.draft;
        const sx = rest.x + d.sx, sy = rest.y + d.sy;
        const ex = rest.x + d.ex, ey = rest.y + d.ey;
        ctx.save();
        ctx.setLineDash([4, 3]);
        if (d.shape === 'circle') {
          const c = toS(sx, sy);
          const rPx = Math.max(2, Math.hypot(ex - sx, ey - sy) * pxPerTile);
          ctx.beginPath();
          ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        } else {
          const x0 = Math.min(sx, ex), y0 = Math.min(sy, ey);
          const p0 = toS(x0, y0), p1 = toS(x0 + Math.abs(ex - sx), y0 + Math.abs(ey - sy));
          ctx.beginPath();
          ctx.rect(p0.x, p0.y, Math.max(1, p1.x - p0.x), Math.max(1, p1.y - p0.y));
          ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      } else if (this.draft.shape === 'polygon') {
        const pts = this.draft.points || [];
        if (pts.length) {
          ctx.beginPath();
          pts.forEach((p, i) => {
            const s = toS(rest.x + p.x, rest.y + p.y);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          if (this.draft.hover) {
            const s = toS(rest.x + this.draft.hover.x, rest.y + this.draft.hover.y);
            ctx.lineTo(s.x, s.y);
          }
          if (pts.length >= 3) ctx.closePath();
          ctx.fill();
          ctx.stroke();
          pts.forEach((p, i) => {
            const s = toS(rest.x + p.x, rest.y + p.y);
            ctx.beginPath();
            ctx.arc(s.x, s.y, i === 0 ? 4.5 : 2.6, 0, Math.PI * 2);
            ctx.fillStyle = '#ffd27d';
            ctx.fill();
          });
        }
      }
    }

    // Cuerpo A pendiente para un joint
    if (this.pendingJoint) {
      const t = this.pendingJoint;
      const rest = this._targetPose(t) || { x: t.tx + 0.5, y: t.ty + 0.5 };
      const c = toS(rest.x, rest.y);
      ctx.strokeStyle = '#ffd27d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(10, 0.55 * pxPerTile), 0, Math.PI * 2);
      ctx.stroke();
      if (this.hoverWorld) {
        const h = toS(this.hoverWorld.x, this.hoverWorld.y);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(h.x, h.y); ctx.stroke();
        ctx.restore();
      }
    }
  }

  _drawBodyMarker(ctx, p, color) {
    ctx.fillStyle = 'rgba(8,26,21,.55)';
    ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
  }
}
