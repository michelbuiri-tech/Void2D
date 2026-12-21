// Definiciones de colliders y joints del mapa de Probon: constantes, límites,
// geometría y normalización compartidas por el editor Mapa y la física en
// runtime del juego. Las definiciones viven en el proyecto (.probon).

export const MAP_PHYSICS_VERSION = 1;
export const MAP_COLLIDER_SHAPES = ['circle', 'box', 'polygon'];
export const MAP_JOINT_TYPES = ['revolute', 'prismatic', 'distance'];
export const MAP_PHYSICS_TOOLS = ['off', ...MAP_COLLIDER_SHAPES, ...MAP_JOINT_TYPES, 'select', 'erase'];
export const MAP_PHYSICS_LIMIT = { colliders: 64, joints: 64, points: 12 };

export const SHAPE_LABELS = { circle: 'Círculo', box: 'Caja', polygon: 'Polígono' };
export const JOINT_LABELS = { revolute: 'Revolute', prismatic: 'Prismático', distance: 'Distancia' };

export function num(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function round3(v) { return Math.round(v * 1000) / 1000; }

export function rotate(x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

export function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function targetKey(t) {
  if (!t) return '';
  return `${t.type}:${t.kind}:${t.tx | 0},${t.ty | 0}`;
}

export function normalizeTarget(raw) {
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
