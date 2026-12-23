// Colliders y joints dibujables del editor Mapa de Probon: las definiciones se
// dibujan sobre entidades y edificios, se superponen en el viewport, se prueban
// con los joints del laboratorio y se guardan en el proyecto (.probon).
import { Body, RevoluteJoint, PrismaticJoint, DistanceJoint, LAB_DT } from '../core/joints.js';
import { FP } from '../core/fixed.js';
import { localPointer } from '../ui/orientation.js';
import {
  MAP_PHYSICS_VERSION, MAP_COLLIDER_SHAPES, MAP_JOINT_TYPES, MAP_PHYSICS_TOOLS, MAP_PHYSICS_LIMIT,
  SHAPE_LABELS, JOINT_LABELS, MAP_COLLIDER_USES, MAP_ZONE_EFFECTS, MAP_COLLIDER_USE_LABELS,
  MAP_ZONE_EFFECT_LABELS, MAP_ZONE_POWER_RANGES, MAP_ZONE_EFFECT_DEFAULTS, normalizeEventName,
  num, round3, rotate, pointInPolygon, targetKey, normalizeTarget, normalizeMapPhysics,
  resolveCircleShape,
} from '../core/map-defs.js';

export {
  MAP_PHYSICS_VERSION, MAP_COLLIDER_SHAPES, MAP_JOINT_TYPES, MAP_PHYSICS_TOOLS, MAP_PHYSICS_LIMIT,
  normalizeMapPhysics,
};

// Colores del overlay para los usos de collider (sólido, sensor y zona).
const USE_COLORS = { solid: '#8fe5bf', sensor: '#7fc8f8', zone: '#e6b86a' };
const ZONE_COLORS = { impulse: '#8fc8f0', brake: '#c9c9df', damage: '#ff9a8a', heal: '#9fe8b0' };

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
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
    this.gizmoDrag = null;
    this.selectedVertex = -1;
    this._gizmoCaptured = false;
    this._gizmoPointerId = undefined;
    this.testing = false;
    this.testJoints = [];
    this.testProbes = [];
    this.testEvents = [];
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

  _changed(label, coalesceKey = '') {
    if (typeof this.onChange === 'function') this.onChange(label, coalesceKey);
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
    this.gizmoDrag = null;
    this.selectedVertex = -1;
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
    this.selected = null;
    this.selectedVertex = -1;
    this.gizmoDrag = null;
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
    this.gizmoDrag = null;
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
      circle: 'Collider círculo: toca y arrastra desde el centro sobre una entidad o edificio. Su uso (sólido, sensor o zona) se cambia en Propiedades.',
      box: 'Collider caja: toca y arrastra desde una esquina sobre una entidad o edificio. Su uso (sólido, sensor o zona) se cambia en Propiedades.',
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
      select: 'Seleccionar: toca un collider o joint y arrastra sus tiradores (radio, esquinas, vértices, anclaje, eje o límites).',
      erase: 'Borrar: toca un collider o joint del viewport.',
    };
    let out = hints[this.tool] || total;
    if (this.testing) {
      const mode = this.testAuto ? 'auto' : this.testMotor === 0 ? 'parado' : this.testMotor > 0 ? 'motor +' : 'motor −';
      const nj = `${this.testJoints.length} joint${this.testJoints.length === 1 ? '' : 's'}`;
      const np = `${this.testProbes.length} sonda${this.testProbes.length === 1 ? '' : 's'}`;
      const last = this.testEvents.length ? ` · último: ${this.testEvents[this.testEvents.length - 1].text}` : '';
      out = `Probando ${nj} y ${np} · ${mode} · ${this.testTime.toFixed(1)} s${last} — ${out}`;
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
      const use = c.use || 'solid';
      const role = use === 'sensor'
        ? `Sensor «${c.event}» sobre ${c.target.label} (${c.target.tx},${c.target.ty})`
        : use === 'zone'
          ? `Zona de ${(MAP_ZONE_EFFECT_LABELS[c.effect] || c.effect).toLowerCase()} (${c.power}) sobre ${c.target.label} (${c.target.tx},${c.target.ty})`
          : `${SHAPE_LABELS[c.shape]} sobre ${c.target.label} (${c.target.tx},${c.target.ty})`;
      return `Seleccionado: ${c.name} · ${role} · ${geo}`;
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

  // Forma del collider en el mundo con el formato de la física del mapa
  // (círculo o polígono): la usan las sondas de la prueba en el visor.
  _colliderShape(col) {
    const pose = this._colliderPose(col);
    const geom = this._colliderWorld(col, pose);
    if (col.shape === 'circle') return { shape: 'circle', cx: geom.cx, cy: geom.cy, r: geom.r };
    return { shape: 'polygon', points: geom.points, cx: geom.cx, cy: geom.cy };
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
      use: MAP_COLLIDER_USES.includes(data.use) ? data.use : 'solid',
      enabled: true,
    };
    if (col.use === 'sensor') col.event = normalizeEventName(data.event, this.colliders.length);
    else if (col.use === 'zone') {
      col.effect = MAP_ZONE_EFFECTS.includes(data.effect) ? data.effect : 'impulse';
      const range = MAP_ZONE_POWER_RANGES[col.effect];
      col.power = round3(num(data.power, range[0], range[1], MAP_ZONE_EFFECT_DEFAULTS[col.effect]));
    }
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
    this.selectedVertex = -1;
    const useLabel = col.use === 'sensor' ? ` · sensor «${col.event}»` : col.use === 'zone' ? ` · zona de ${(MAP_ZONE_EFFECT_LABELS[col.effect] || col.effect).toLowerCase()}` : '';
    this.onToast(`${col.name} añadido sobre ${target.label} (${target.tx},${target.ty})${useLabel}.`);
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
    this.selectedVertex = -1;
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
    if (this.selected && this.selected.kind === 'collider' && this.selected.id === id) {
      this.selected = null;
      this.selectedVertex = -1;
      this.gizmoDrag = null;
    }
    if (this.testing) this._stopTest();
    this.onToast(`Collider eliminado: ${removed.name}.`);
    this._changed('Borrar collider');
    return true;
  }

  _removeJoint(id) {
    const idx = this.joints.findIndex((j) => j.id === id);
    if (idx < 0) return false;
    const [removed] = this.joints.splice(idx, 1);
    if (this.selected && this.selected.kind === 'joint' && this.selected.id === id) {
      this.selected = null;
      this.selectedVertex = -1;
      this.gizmoDrag = null;
    }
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
    this.selectedVertex = -1;
    this.gizmoDrag = null;
    this.draft = null;
    this.dragging = false;
    this.pendingJoint = null;
    if (this.testing) this._stopTest();
    this.onToast('Colliders y joints del mapa limpiados.');
    this._changed('Limpiar colliders y joints');
    return true;
  }

  // ---------- Prueba de movimiento (joints, sensores y zonas) ----------
  startTest() {
    this._buildTest();
    if (!this.testJoints.length && !this.testProbes.length) {
      this.testing = false;
      this.onToast('No hay joints, sensores ni zonas activos que probar: dibuja uno en el mapa.');
      this.onUI?.();
      return false;
    }
    this.testing = true;
    this.testAcc = 0;
    this.testTime = 0;
    this.testAuto = true;
    this.testMotor = 0;
    const parts = [];
    if (this.testJoints.length) parts.push(`${this.testJoints.length} joint${this.testJoints.length === 1 ? '' : 's'}`);
    if (this.testProbes.length) parts.push(`${this.testProbes.length} sonda${this.testProbes.length === 1 ? '' : 's'}`);
    this.onToast(`Probando ${parts.join(' y ')} en el viewport.`);
    this.onUI?.();
    return true;
  }

  _stopTest() {
    this.testing = false;
    this.testJoints = [];
    this.testProbes = [];
    this.testEvents = [];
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
    this.testProbes = [];
    this.testEvents = [];
    this.testPoses.clear();
    for (const col of this.colliders) {
      if (col.enabled === false) continue;
      const use = col.use || 'solid';
      if (use !== 'sensor' && use !== 'zone') continue;
      const shape = this._colliderShape(col);
      if (!shape) continue;
      const center = this._shapeCenter(shape);
      let reach = 0.5;
      if (shape.shape === 'circle') reach = shape.r;
      else for (const p of shape.points) reach = Math.max(reach, Math.hypot(p.x - center.x, p.y - center.y));
      const span = reach + 0.75;
      const heal = use === 'zone' && col.effect === 'heal';
      this.testProbes.push({
        col, use, from: { x: center.x - span, y: center.y }, to: { x: center.x + span, y: center.y },
        x: center.x - span, y: center.y, dir: 1, speed: 4, hp: heal ? 50 : 100, acc: 0,
        inside: false, flash: null, events: [],
      });
    }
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
      for (const p of this.testProbes) this._updateProbe(p, LAB_DT);
    }
  }

  // Centro para la sonda de prueba: centro del círculo/caja o media de los vértices.
  _shapeCenter(shape) {
    if (shape.shape === 'circle') return { x: shape.cx, y: shape.cy };
    const pts = shape.points || [];
    if (!pts.length) return { x: shape.cx || 0, y: shape.cy || 0 };
    let x = 0, y = 0;
    for (const p of pts) { x += p.x; y += p.y; }
    return { x: x / pts.length, y: y / pts.length };
  }

  _testEvent(probe, text, name) {
    const ev = {
      time: this.testTime, text, name,
      collider: probe.col.id, label: probe.col.name,
      sensor: probe.col.event || '', effect: probe.col.effect || '', kind: probe.col.use || 'collider',
    };
    probe.flash = { text, until: this.testTime + 0.9 };
    probe.events.push(ev);
    if (probe.events.length > 8) probe.events.shift();
    this.testEvents.push(ev);
    if (this.testEvents.length > 24) this.testEvents.shift();
  }

  // Recorre la forma de la sonda (ida y vuelta) y registra sus eventos: en un
  // sensor «entra»/«sale» y en una zona el efecto mientras está dentro.
  _updateProbe(p, dt) {
    const col = p.col;
    const target = p.dir > 0 ? p.to : p.from;
    const dx = target.x - p.x, dy = target.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.05) { p.dir = -p.dir; return; }
    const shape = this._colliderShape(col);
    if (!shape) return;
    const inside = !!resolveCircleShape(p.x, p.y, 0.16, shape);
    if (inside !== p.inside) {
      p.inside = inside;
      if (p.use === 'sensor') {
        this._testEvent(p, inside ? 'entra · sonda' : 'sale · sonda', `${col.event}:${inside ? 'enter' : 'exit'}`);
      } else if (inside) {
        const eff = col.effect || 'impulse';
        const label = eff === 'damage' ? 'daño' : eff === 'heal' ? 'curación' : MAP_ZONE_EFFECT_LABELS[eff] ? MAP_ZONE_EFFECT_LABELS[eff].toLowerCase() : eff;
        this._testEvent(p, label, `zone:${eff}`);
      }
    }
    let speed = p.speed;
    if (inside && p.use === 'zone') {
      const eff = col.effect || 'impulse';
      if (eff === 'brake') {
        speed *= Math.max(0.05, 1 - Math.max(0.1, Math.min(0.95, Number(col.power) || 0.5)));
      } else if (eff === 'impulse') {
        const center = this._shapeCenter(shape);
        let nx = p.x - center.x, ny = p.y - center.y;
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
        p.x += nx * Math.max(0.5, Number(col.power) || 3) * dt;
        p.y += ny * Math.max(0.5, Number(col.power) || 3) * dt;
      } else {
        p.acc += Math.round(Math.max(0.05, Number(col.power) || 1) * FP * dt);
        while (p.acc >= FP) {
          p.acc -= FP;
          if (eff === 'damage') {
            if (p.hp > 0) {
              p.hp--;
              this._testEvent(p, `daño −1 · vida ${p.hp}`, 'zone:damage');
            }
          } else if (p.hp < 100) {
            p.hp++;
            this._testEvent(p, `curación +1 · vida ${p.hp}`, 'zone:heal');
          }
        }
      }
    }
    const step = speed * dt;
    p.x += (dx / dist) * step;
    p.y += (dy / dist) * step;
    // Si el impulso la saca del recorrido, la sonda se reencauza en su franja.
    if (p.y < p.from.y - 2.5) p.y = p.from.y - 2.5;
    else if (p.y > p.from.y + 2.5) p.y = p.from.y + 2.5;
  }

  // ---------- Edición fina: gizmos y panel de propiedades ----------
  selectedItem() {
    if (!this.selected) return null;
    return this.selected.kind === 'collider'
      ? this.colliders.find((c) => c.id === this.selected.id) || null
      : this.joints.find((j) => j.id === this.selected.id) || null;
  }

  // Tiradores del elemento seleccionado (posiciones en tiles del mundo).
  _gizmoHandles() {
    const sel = this.selected;
    if (!sel) return [];
    const out = [];
    if (sel.kind === 'collider') {
      const col = this.colliders.find((c) => c.id === sel.id);
      if (!col) return out;
      const pose = this._colliderPose(col);
      const geom = this._colliderWorld(col, pose);
      if (col.shape === 'circle') {
        out.push({ kind: 'radius', x: geom.cx + col.radius, y: geom.cy });
      } else if (col.shape === 'box') {
        const hw = col.w / 2, hh = col.h / 2;
        const angle = (Number(col.angle) || 0) + (pose.delta || 0);
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (let i = 0; i < corners.length; i++) {
          const r = rotate(corners[i][0] * hw, corners[i][1] * hh, angle);
          out.push({ kind: 'corner', index: i, x: geom.cx + r.x, y: geom.cy + r.y });
        }
      } else {
        const pts = geom.points || [];
        const n = pts.length;
        for (let i = 0; i < n; i++) out.push({ kind: 'vertex', index: i, x: pts[i].x, y: pts[i].y });
        if (n >= 3 && n < MAP_PHYSICS_LIMIT.points) {
          for (let i = 0; i < n; i++) {
            const a = pts[i], b = pts[(i + 1) % n];
            out.push({ kind: 'midpoint', index: i, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          }
        }
      }
      return out;
    }
    const joint = this.joints.find((j) => j.id === sel.id);
    if (!joint) return out;
    const gw = this._jointWorld(joint);
    if (joint.type === 'revolute') {
      const r = Math.max(0.25, gw.radius || 0.25);
      out.push({ kind: 'anchor', x: gw.pivot.x, y: gw.pivot.y });
      out.push({ kind: 'limitMin', x: gw.pivot.x + Math.cos(gw.minAngle) * r, y: gw.pivot.y + Math.sin(gw.minAngle) * r });
      out.push({ kind: 'limitMax', x: gw.pivot.x + Math.cos(gw.maxAngle) * r, y: gw.pivot.y + Math.sin(gw.maxAngle) * r });
    } else if (joint.type === 'prismatic') {
      // El anclaje se dibuja al lado del eje para no tapar el tirador del límite.
      const perp = { x: -gw.axis.y, y: gw.axis.x };
      out.push({ kind: 'anchor', x: gw.anchor.x + perp.x * 0.42, y: gw.anchor.y + perp.y * 0.42 });
      out.push({ kind: 'axis', x: gw.anchor.x + gw.axis.x * 0.9, y: gw.anchor.y + gw.axis.y * 0.9 });
      out.push({ kind: 'limitMin', x: gw.start.x, y: gw.start.y });
      out.push({ kind: 'limitMax', x: gw.end.x, y: gw.end.y });
    } else {
      const dx = gw.b.x - gw.a.x, dy = gw.b.y - gw.a.y;
      const len = Math.hypot(dx, dy) || 1;
      out.push({ kind: 'length', x: gw.a.x + (dx / len) * joint.restLength, y: gw.a.y + (dy / len) * joint.restLength });
    }
    return out;
  }

  _handleAt(world) {
    if (!this.selected || this.testing || !world) return null;
    const renderer = this.engine?.renderer;
    if (!renderer || typeof renderer.worldToScreen !== 'function') return null;
    const p = renderer.worldToScreen(world.x, world.y);
    let best = null, bestD = 18 * 18;
    for (const h of this._gizmoHandles()) {
      const s = renderer.worldToScreen(h.x, h.y);
      const dx = s.x - p.x, dy = s.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD) { bestD = d2; best = h; }
    }
    return best;
  }

  _gizmoStart(handle, world, e) {
    const item = this.selectedItem();
    if (!item) return;
    this.gizmoDrag = { handle, item, start: { x: world.x, y: world.y } };
    this._gizmoCaptured = false;
    this._gizmoPointerId = e && e.pointerId !== undefined ? e.pointerId : undefined;
    const canvas = this.engine?.canvas;
    if (canvas?.setPointerCapture && this._gizmoPointerId !== undefined) {
      try { canvas.setPointerCapture(this._gizmoPointerId); this._gizmoCaptured = true; } catch (err) { this._gizmoCaptured = false; }
    }
    this.onUI?.();
  }

  _endGizmo() {
    this.gizmoDrag = null;
    const canvas = this.engine?.canvas;
    if (this._gizmoCaptured && canvas?.releasePointerCapture && this._gizmoPointerId !== undefined) {
      try { canvas.releasePointerCapture(this._gizmoPointerId); } catch (err) { /* ignorar */ }
    }
    this._gizmoCaptured = false;
    this._gizmoPointerId = undefined;
  }

  _addVertexAtEdge(col, edgeIndex) {
    const pts = col.points || [];
    if (pts.length >= MAP_PHYSICS_LIMIT.points) {
      this.onToast('Máximo 12 vértices por polígono.');
      return -1;
    }
    const a = pts[edgeIndex], b = pts[(edgeIndex + 1) % pts.length];
    if (!a || !b) return -1;
    pts.splice(edgeIndex + 1, 0, [round3((a[0] + b[0]) / 2), round3((a[1] + b[1]) / 2)]);
    return edgeIndex + 1;
  }

  _activateHandle(handle, world, e) {
    const col = this.selected?.kind === 'collider' ? this.selectedItem() : null;
    if (handle.kind === 'midpoint' && col && col.shape === 'polygon') {
      const idx = this._addVertexAtEdge(col, handle.index);
      if (idx < 0) return false;
      this.selectedVertex = idx;
      this.onToast('Vértice añadido: arrástralo para colocarlo.');
      this._changed('Collider: añadir vértice', `phy:${col.id}`);
      this._gizmoStart({ kind: 'vertex', index: idx }, world, e);
      return true;
    }
    this.selectedVertex = handle.kind === 'vertex' ? handle.index : -1;
    this._gizmoStart(handle, world, e);
    this.onUI?.();
    return true;
  }

  _gizmoMove(world) {
    const drag = this.gizmoDrag;
    if (!drag || !world) return;
    const sel = this.selected;
    const item = drag.item;
    const h = drag.handle;
    if (!sel || !item) return;
    if (sel.kind === 'collider') {
      const col = item;
      if (!this.colliders.includes(col)) return;
      const tp = this._drawPose(col.target);
      const toLocal = (x, y) => rotate(x - tp.x, y - tp.y, -(tp.delta || 0));
      if (h.kind === 'radius') {
        const pose = this._colliderPose(col);
        const r = Math.hypot(world.x - pose.x, world.y - pose.y);
        col.radius = round3(Math.max(0.1, Math.min(8, r)));
        this._changed('Editar collider: radio', `phy:${col.id}:radius`);
      } else if (h.kind === 'corner') {
        const sx = h.index === 0 || h.index === 3 ? -1 : 1;
        const sy = h.index === 0 || h.index === 1 ? -1 : 1;
        const local = toLocal(world.x, world.y);
        const c = rotate(local.x - col.ox, local.y - col.oy, -(Number(col.angle) || 0));
        const ox0 = -sx * (col.w / 2), oy0 = -sy * (col.h / 2);
        let qx = c.x, qy = c.y;
        // La esquina arrastrada no cruza la opuesta y respeta el máximo de 16 tiles.
        if ((qx - ox0) * sx < 0.1) qx = ox0 + sx * 0.1;
        if ((qy - oy0) * sy < 0.1) qy = oy0 + sy * 0.1;
        if ((qx - ox0) * sx > 16) qx = ox0 + sx * 16;
        if ((qy - oy0) * sy > 16) qy = oy0 + sy * 16;
        const wNew = (qx - ox0) * sx, hNew = (qy - oy0) * sy;
        const cLocal = rotate((qx + ox0) / 2, (qy + oy0) / 2, Number(col.angle) || 0);
        col.ox = round3(Math.max(-16, Math.min(16, col.ox + cLocal.x)));
        col.oy = round3(Math.max(-16, Math.min(16, col.oy + cLocal.y)));
        col.w = round3(wNew);
        col.h = round3(hNew);
        this._changed('Editar collider: tamaño', `phy:${col.id}:box`);
      } else if (h.kind === 'vertex') {
        const pts = col.points || [];
        if (!pts[h.index]) return;
        const p = toLocal(world.x, world.y);
        pts[h.index] = [round3(Math.max(-16, Math.min(16, p.x))), round3(Math.max(-16, Math.min(16, p.y)))];
        this._changed('Editar collider: vértice', `phy:${col.id}:vertex:${h.index}`);
      }
      return;
    }
    const joint = item;
    if (!this.joints.includes(joint)) return;
    if (h.kind === 'anchor') {
      if (!drag.anchor) drag.anchor = { x: joint.anchorX, y: joint.anchorY };
      joint.anchorX = round3(Math.max(-9999, Math.min(9999, drag.anchor.x + (world.x - drag.start.x))));
      joint.anchorY = round3(Math.max(-9999, Math.min(9999, drag.anchor.y + (world.y - drag.start.y))));
      this._changed('Editar joint: anclaje', `phy:${joint.id}:anchor`);
    } else if (h.kind === 'axis' && joint.type === 'prismatic') {
      const dx = world.x - joint.anchorX, dy = world.y - joint.anchorY;
      const len = Math.hypot(dx, dy);
      if (len < 0.05) return;
      joint.axisX = round3(dx / len);
      joint.axisY = round3(dy / len);
      this._changed('Editar joint: eje', `phy:${joint.id}:axis`);
    } else if (h.kind === 'limitMin' || h.kind === 'limitMax') {
      if (joint.type === 'revolute') {
        const gw = this._jointWorld(joint);
        const ang = Math.atan2(world.y - gw.pivot.y, world.x - gw.pivot.x) - gw.restAngle;
        const rel = Math.atan2(Math.sin(ang), Math.cos(ang));
        if (h.kind === 'limitMin') joint.minAngle = round3(Math.max(-Math.PI, Math.min(0, rel)));
        else joint.maxAngle = round3(Math.min(Math.PI, Math.max(0, rel)));
      } else if (joint.type === 'prismatic') {
        const ax = Number(joint.axisX) || 0, ay = Number(joint.axisY) || 0;
        const al = Math.hypot(ax, ay) || 1;
        const proj = (world.x - joint.anchorX) * (ax / al) + (world.y - joint.anchorY) * (ay / al);
        if (h.kind === 'limitMin') joint.minDistance = round3(Math.max(-16, Math.min(joint.maxDistance - 0.1, proj)));
        else joint.maxDistance = round3(Math.max(joint.minDistance + 0.1, Math.min(16, proj)));
      } else return;
      this._changed('Editar joint: límites', `phy:${joint.id}:limits`);
    } else if (h.kind === 'length' && joint.type === 'distance') {
      const gw = this._jointWorld(joint);
      const d = Math.hypot(world.x - gw.a.x, world.y - gw.a.y);
      joint.restLength = round3(Math.max(0.1, Math.min(24, d)));
      this._changed('Editar joint: longitud', `phy:${joint.id}:length`);
    }
  }

  // Borra el vértice seleccionado del polígono (necesita al menos 3 vértices).
  deleteSelectedVertex() {
    const col = this.selected?.kind === 'collider' ? this.selectedItem() : null;
    if (!col || col.shape !== 'polygon') return false;
    const pts = col.points || [];
    if (this.selectedVertex < 0 || this.selectedVertex >= pts.length) {
      this.onToast('Toca un vértice del polígono para seleccionarlo.');
      return false;
    }
    if (pts.length <= 3) {
      this.onToast('El polígono necesita al menos 3 vértices.');
      return false;
    }
    pts.splice(this.selectedVertex, 1);
    this.selectedVertex = -1;
    this.onToast('Vértice borrado.');
    this._changed('Collider: borrar vértice', `phy:${col.id}`);
    return true;
  }

  _renderGizmos(ctx, toS) {
    if (!this.selected || this.tool === 'off' || this.tool === 'erase' || this.testing) return;
    const sel = this.selected;
    const item = this.selectedItem();
    if (!item) return;
    const handles = this._gizmoHandles();
    if (!handles.length) return;
    const active = this.gizmoDrag ? this.gizmoDrag.handle : null;
    const isActive = (h) => !!active && active.kind === h.kind && (active.index === undefined || active.index === h.index);
    ctx.save();
    if (sel.kind === 'collider') {
      const col = item;
      if (col.shape === 'circle') {
        const pose = this._colliderPose(col);
        const c = toS(pose.x, pose.y);
        for (const h of handles) {
          if (h.kind !== 'radius') continue;
          const s = toS(h.x, h.y);
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(255,210,125,.55)';
          ctx.lineWidth = 1.3;
          ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(s.x, s.y); ctx.stroke();
          ctx.setLineDash([]);
          this._drawHandle(ctx, s, 'circle', '#ffd27d', isActive(h));
        }
      } else if (col.shape === 'box') {
        for (const h of handles) if (h.kind === 'corner') this._drawHandle(ctx, toS(h.x, h.y), 'square', '#ffd27d', isActive(h));
      } else {
        for (const h of handles) {
          const s = toS(h.x, h.y);
          if (h.kind === 'vertex') this._drawHandle(ctx, s, 'square', '#ffd27d', h.index === this.selectedVertex || isActive(h));
          else if (h.kind === 'midpoint') this._drawHandle(ctx, s, 'plus', 'rgba(143,229,191,.9)', isActive(h));
        }
      }
    } else {
      const joint = item;
      const gw = this._jointWorld(joint);
      const find = (kind) => handles.find((h) => h.kind === kind) || null;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.3;
      if (joint.type === 'revolute') {
        const pv = toS(gw.pivot.x, gw.pivot.y);
        ctx.strokeStyle = 'rgba(143,229,191,.5)';
        for (const kind of ['limitMin', 'limitMax']) {
          const h = find(kind);
          if (!h) continue;
          const s = toS(h.x, h.y);
          ctx.beginPath(); ctx.moveTo(pv.x, pv.y); ctx.lineTo(s.x, s.y); ctx.stroke();
        }
        ctx.setLineDash([]);
        for (const h of handles) {
          const s = toS(h.x, h.y);
          if (h.kind === 'anchor') this._drawHandle(ctx, s, 'diamond', '#ffd27d', isActive(h));
          else if (h.kind === 'limitMin' || h.kind === 'limitMax') this._drawHandle(ctx, s, 'square', '#8fe5bf', isActive(h));
        }
      } else if (joint.type === 'prismatic') {
        const an = toS(gw.anchor.x, gw.anchor.y);
        ctx.strokeStyle = 'rgba(127,200,248,.55)';
        for (const kind of ['axis', 'limitMin', 'limitMax']) {
          const h = find(kind);
          if (!h) continue;
          const s = toS(h.x, h.y);
          ctx.beginPath(); ctx.moveTo(an.x, an.y); ctx.lineTo(s.x, s.y); ctx.stroke();
        }
        ctx.setLineDash([]);
        for (const h of handles) {
          const s = toS(h.x, h.y);
          if (h.kind === 'anchor') this._drawHandle(ctx, s, 'diamond', '#ffd27d', isActive(h));
          else if (h.kind === 'axis') this._drawHandle(ctx, s, 'circle', '#7fc8f8', isActive(h));
          else if (h.kind === 'limitMin' || h.kind === 'limitMax') this._drawHandle(ctx, s, 'square', '#8fe5bf', isActive(h));
        }
      } else {
        const a = toS(gw.a.x, gw.a.y);
        for (const h of handles) {
          if (h.kind !== 'length') continue;
          const s = toS(h.x, h.y);
          ctx.strokeStyle = 'rgba(143,229,191,.5)';
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(s.x, s.y); ctx.stroke();
          this._drawHandle(ctx, s, 'circle', '#8fe5bf', isActive(h));
        }
      }
    }
    ctx.restore();
  }

  _drawHandle(ctx, s, shape, color, filled = false) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.fillStyle = filled ? color : 'rgba(8, 26, 21, .92)';
    if (shape === 'square') {
      ctx.beginPath(); ctx.rect(s.x - 7, s.y - 7, 14, 14); ctx.fill(); ctx.stroke();
    } else if (shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - 8); ctx.lineTo(s.x + 8, s.y); ctx.lineTo(s.x, s.y + 8); ctx.lineTo(s.x - 8, s.y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (shape === 'plus') {
      ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x - 3.5, s.y); ctx.lineTo(s.x + 3.5, s.y);
      ctx.moveTo(s.x, s.y - 3.5); ctx.lineTo(s.x, s.y + 3.5);
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(s.x, s.y, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- Panel de propiedades ----------
  propSpecs() {
    const item = this.selectedItem();
    const sel = this.selected;
    if (!item || !sel) return [];
    const out = [];
    const add = (prop, label, min, max, step, kind = 'num', extra = null) => out.push({ prop, label, min, max, step, kind, ...(extra || {}) });
    if (sel.kind === 'collider') {
      const use = item.use || 'solid';
      add('use', 'Uso', 0, 0, 0, 'select', {
        options: MAP_COLLIDER_USES.map((u) => [u, MAP_COLLIDER_USE_LABELS[u] || u]),
      });
      if (item.shape === 'circle') add('radius', 'Radio', 0.1, 8, 0.05);
      else if (item.shape === 'box') {
        add('w', 'Ancho', 0.1, 16, 0.05);
        add('h', 'Alto', 0.1, 16, 0.05);
        add('angle', 'Ángulo (°)', -360, 360, 5, 'deg');
      } else add('angle', 'Ángulo (°)', -360, 360, 5, 'deg');
      if (use === 'sensor') {
        add('event', 'Evento', 0, 0, 0, 'text', { maxLength: 24 });
      } else if (use === 'zone') {
        add('effect', 'Efecto', 0, 0, 0, 'select', {
          options: MAP_ZONE_EFFECTS.map((e) => [e, MAP_ZONE_EFFECT_LABELS[e] || e]),
        });
        const range = MAP_ZONE_POWER_RANGES[item.effect] || [0.5, 50];
        add('power', 'Potencia', range[0], range[1], item.effect === 'brake' ? 0.05 : 0.5);
      }
      add('enabled', 'Activado', 0, 1, 1, 'check');
      return out;
    }
    if (item.type === 'revolute') {
      add('minAngle', 'Límite mín (°)', -180, 0, 5, 'deg');
      add('maxAngle', 'Límite máx (°)', 0, 180, 5, 'deg');
      add('motorSpeed', 'Velocidad motor', 0.2, 6, 0.1);
      add('motorTorque', 'Fuerza motor', 0, 200, 5);
      add('damping', 'Amortiguación', 0, 30, 0.5);
    } else if (item.type === 'prismatic') {
      add('minDistance', 'Límite mín', -16, 16, 0.1);
      add('maxDistance', 'Límite máx', -16, 16, 0.1);
      add('motorSpeed', 'Velocidad motor', 0.1, 6, 0.1);
      add('motorForce', 'Fuerza motor', 0, 300, 5);
      add('damping', 'Amortiguación', 0, 30, 0.5);
    } else {
      add('restLength', 'Longitud reposo', 0.1, 24, 0.1);
      add('stiffness', 'Rigidez', 1, 200, 1);
      add('damping', 'Amortiguación', 0, 30, 0.5);
      add('impulse', 'Impulso', 0.5, 20, 0.5);
    }
    add('enabled', 'Activado', 0, 1, 1, 'check');
    return out;
  }

  // Valor que muestra el panel para una propiedad (ángulos en grados).
  propDisplay(prop) {
    const item = this.selectedItem();
    if (!item) return null;
    if (prop === 'enabled') return item.enabled !== false;
    if (prop === 'use') return item.use || 'solid';
    if (prop === 'effect') return item.effect || 'impulse';
    if (prop === 'event') return item.event || '';
    const spec = this.propSpecs().find((s) => s.prop === prop);
    const v = Number(item[prop]);
    if (!Number.isFinite(v)) return null;
    if (spec && spec.kind === 'deg') return Math.round((v * 180) / Math.PI);
    return Number(v.toFixed(3));
  }

  _nextSensorEvent() {
    let n = 1;
    while (this.colliders.some((c) => c.event === `sensor${n}`)) n++;
    return `sensor${n}`;
  }

  // Cambia una propiedad del elemento seleccionado con los mismos límites que
  // la normalización. Devuelve true si el valor cambió (overlay, proyecto e
  // historial se actualizan al instante con _changed).
  applyProp(prop, value) {
    const item = this.selectedItem();
    const sel = this.selected;
    if (!item || !sel) return false;
    const key = `phy:${item.id}:${prop}`;
    if (prop === 'enabled') {
      const v = !!value;
      if ((item.enabled !== false) === v) return false;
      item.enabled = v;
      this._changed(`Editar ${sel.kind === 'collider' ? 'collider' : 'joint'}: activado`, key);
      return true;
    }
    if (sel.kind === 'collider' && prop === 'use') {
      const col = item;
      const v = MAP_COLLIDER_USES.includes(value) ? value : 'solid';
      if ((col.use || 'solid') === v) return false;
      col.use = v;
      if (v === 'sensor') {
        col.event = normalizeEventName(col.event || this._nextSensorEvent(), this.colliders.indexOf(col));
      } else if (v === 'zone') {
        if (!MAP_ZONE_EFFECTS.includes(col.effect)) col.effect = 'impulse';
        const range = MAP_ZONE_POWER_RANGES[col.effect] || [0.5, 50];
        col.power = round3(Math.max(range[0], Math.min(range[1], num(col.power, range[0], range[1], MAP_ZONE_EFFECT_DEFAULTS[col.effect] || 3))));
      }
      this._changed('Editar collider: uso', key);
      return true;
    }
    if (sel.kind === 'collider' && prop === 'event') {
      const col = item;
      const v = normalizeEventName(value, this.colliders.indexOf(col));
      if (!String(value == null ? '' : value).replace(/[^a-zA-Z0-9_:-]/g, '')) return false;
      if ((col.event || '') === v) return false;
      col.event = v;
      this._changed('Editar collider: evento', key);
      return true;
    }
    if (sel.kind === 'collider' && prop === 'effect') {
      const col = item;
      const v = MAP_ZONE_EFFECTS.includes(value) ? value : 'impulse';
      if ((col.effect || 'impulse') === v) return false;
      col.effect = v;
      const range = MAP_ZONE_POWER_RANGES[v] || [0.5, 50];
      col.power = round3(Math.max(range[0], Math.min(range[1], num(col.power, range[0], range[1], MAP_ZONE_EFFECT_DEFAULTS[v] || 3))));
      this._changed('Editar collider: efecto', key);
      return true;
    }
    if (sel.kind === 'collider' && prop === 'power') {
      const col = item;
      const range = MAP_ZONE_POWER_RANGES[col.effect] || [0.5, 50];
      const v = round3(num(value, range[0], range[1], Number(col.power) || range[0]));
      if (Number(col.power) === v) return false;
      col.power = v;
      this._changed('Editar collider: potencia', key);
      return true;
    }
    const spec = this.propSpecs().find((s) => s.prop === prop);
    if (!spec) return false;
    let v = Number(value);
    if (!Number.isFinite(v)) return false;
    if (spec.kind === 'deg') v = (v * Math.PI) / 180;
    const name = spec.label.replace(/\s*\(°\)$/, '').toLowerCase();
    if (sel.kind === 'collider') {
      const col = item;
      if (prop === 'radius') v = Math.max(0.1, Math.min(8, v));
      else if (prop === 'w' || prop === 'h') v = Math.max(0.1, Math.min(16, v));
      else if (prop === 'angle') v = Math.max(-Math.PI * 2, Math.min(Math.PI * 2, v));
      const nv = round3(v);
      if (Number(col[prop]) === nv) return false;
      col[prop] = nv;
      this._changed(`Editar collider: ${name}`, key);
      return true;
    }
    const j = item;
    if (prop === 'minAngle') v = Math.max(-Math.PI, Math.min(0, v));
    else if (prop === 'maxAngle') v = Math.max(0, Math.min(Math.PI, v));
    else if (prop === 'minDistance') v = Math.max(-16, Math.min(j.maxDistance - 0.1, v));
    else if (prop === 'maxDistance') v = Math.max(j.minDistance + 0.1, Math.min(16, v));
    else if (prop === 'motorSpeed' || prop === 'motorTorque' || prop === 'motorForce') v = Math.max(spec.min, Math.min(spec.max, v));
    else if (prop === 'damping') v = Math.max(0, Math.min(30, v));
    else if (prop === 'stiffness') v = Math.max(1, Math.min(200, v));
    else if (prop === 'impulse') v = Math.max(0.5, Math.min(20, v));
    else if (prop === 'restLength') v = Math.max(0.1, Math.min(24, v));
    const nv = round3(v);
    if (Number(j[prop]) === nv) return false;
    j[prop] = nv;
    this._changed(`Editar joint: ${name}`, key);
    return true;
  }

  // ---------- Puntero sobre el viewport ----------
  _worldPoint(e) {
    const engine = this.engine;
    if (!engine?.canvas || !engine.renderer || !e) return null;
    const p = localPointer(engine.canvas, e.clientX, e.clientY);
    return engine.renderer.screenToWorld(p.x, p.y);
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
    // Los tiradores del elemento seleccionado tienen prioridad sobre el pincel.
    if (!this.testing && this.tool !== 'erase') {
      const handle = this._handleAt(w);
      if (handle && this._activateHandle(handle, w, e)) return;
    }
    if (this.tool === 'select') {
      const hit = this._pickAt(w);
      this.selected = hit || null;
      this.selectedVertex = -1;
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
    if (this.gizmoDrag) { this._gizmoMove(w); return; }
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
    if (this.gizmoDrag) {
      this._endGizmo();
      this.onUI?.();
      return;
    }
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
    if (this.gizmoDrag && !this._gizmoCaptured) {
      this._endGizmo();
      this.onUI?.();
    }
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
    // Tamaño de caja del lienzo (sin el giro de #app) y overlay dentro de #app:
    // así dibuja y responde al puntero igual con la interfaz girada o no.
    const rect = engine.canvas.getBoundingClientRect();
    const cw = Number(engine.canvas.clientWidth), ch = Number(engine.canvas.clientHeight);
    const W = Math.max(1, Math.round(cw > 0 ? cw : rect.width));
    const H = Math.max(1, Math.round(ch > 0 ? ch : rect.height));
    if (W < 2 || H < 2) { this._hideOverlay(); return; }
    const hasContent = this.colliders.length || this.joints.length || this.draft || this.pendingJoint;
    if (!hasContent) { this._hideOverlay(); return; }
    const dpr = Math.max(1, Math.min(2, Number(globalThis.devicePixelRatio) || 1));
    cv.style.display = 'block';
    cv.style.left = '0px';
    cv.style.top = '0px';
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

    // Colliders (sólidos, sensores y zonas de efecto)
    for (const col of this.colliders) {
      const pose = this._colliderPose(col);
      const geom = this._colliderWorld(col, pose);
      const isSel = selectedKind === 'collider' && selectedId === col.id;
      const active = col.enabled !== false;
      const use = col.use || 'solid';
      const baseStroke = use === 'zone' ? (ZONE_COLORS[col.effect] || USE_COLORS.zone) : (USE_COLORS[use] || USE_COLORS.solid);
      const stroke = isSel ? '#ffd27d' : active ? baseStroke : 'rgba(160,184,172,.55)';
      let fill = isSel ? 'rgba(242,183,88,.18)' : active ? 'rgba(143,229,191,.12)' : 'rgba(160,184,172,.08)';
      if (!isSel && active) {
        if (use === 'sensor') fill = 'rgba(127,200,248,.10)';
        else if (use === 'zone') fill = col.effect === 'damage' ? 'rgba(255,154,138,.12)' : col.effect === 'heal' ? 'rgba(159,232,176,.12)' : 'rgba(230,184,106,.10)';
      }
      ctx.save();
      ctx.setLineDash(use === 'solid' ? [] : use === 'sensor' ? [5, 4] : [2, 3]);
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
      ctx.restore();
      const lp = toS(geom.cx, geom.cy);
      ctx.fillStyle = isSel ? '#ffe0a6' : 'rgba(220,244,232,.78)';
      const tag = use === 'sensor'
        ? `${col.name} · sensor ${col.event}`
        : use === 'zone'
          ? `${col.name} · ${(MAP_ZONE_EFFECT_LABELS[col.effect] || col.effect).toLowerCase()} ${col.power}`
          : col.name;
      ctx.fillText(tag, lp.x + 7, lp.y - 7);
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

    // Tiradores del elemento seleccionado (edición fina con gizmos).
    this._renderGizmos(ctx, toS);

    // Sondas de la prueba de sensores y zonas con su último evento.
    this._renderProbes(ctx, toS);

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

  // Sondas de prueba: recorren sensores y zonas y muestran su evento actual.
  _renderProbes(ctx, toS) {
    if (!this.testing || !this.testProbes.length) return;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    for (const p of this.testProbes) {
      const col = p.col;
      const shape = this._colliderShape(col);
      if (!shape) continue;
      const center = this._shapeCenter(shape);
      const c = toS(center.x, center.y);
      const s = toS(p.x, p.y);
      const eff = col.effect || 'impulse';
      const color = p.use === 'sensor' ? USE_COLORS.sensor : (ZONE_COLORS[eff] || USE_COLORS.zone);
      ctx.strokeStyle = 'rgba(255,210,125,.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(s.x, s.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffd27d';
      ctx.fillStyle = p.inside ? color : 'rgba(8, 26, 21, .92)';
      ctx.beginPath(); ctx.arc(s.x, s.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const vital = p.use === 'zone' && (eff === 'damage' || eff === 'heal');
      const tag = p.use === 'sensor'
        ? `sonda · ${p.inside ? 'dentro' : 'fuera'}`
        : vital ? `vida ${p.hp}` : 'sonda';
      ctx.fillStyle = 'rgba(220,236,250,.82)';
      ctx.fillText(tag, s.x - 14, s.y + 24);
      if (p.flash && p.flash.until >= this.testTime) {
        ctx.fillStyle = '#ffe0a6';
        ctx.fillText(p.flash.text, c.x + 8, c.y - 34);
      }
    }
    ctx.restore();
  }

  _drawBodyMarker(ctx, p, color) {
    ctx.fillStyle = 'rgba(8,26,21,.55)';
    ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
  }
}
