// Sincronización de las definiciones de colliders y joints del mapa entre el
// servidor autoritativo y los clientes: el servidor simula los joints con el
// mismo paso fijo determinista de 60 Hz del runtime y reparte su estado dentro
// del interés espacial; los clientes predicen el movimiento y reconcilian con
// los snapshots.
import { ECS } from '../core/ecs.js';
import { FP } from '../core/fixed.js';
import { normalizeMapPhysics } from '../core/map-defs.js';
import { MapPhysicsRuntime } from '../core/map-runtime.js';
import { INTEREST_RADIUS } from './protocol.js';

// Mundo mínimo del servidor con los objetivos de los joints en su casilla de
// reposo: así simula los joints con el mismo código y paso fijo que el juego.
export function buildMapSim(raw) {
  const state = normalizeMapPhysics(raw);
  const ecs = new ECS(256);
  ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
  ecs.defineComponent('actor', { kind: ['u8', 0] });
  ecs.defineComponent('resource', { tx: ['i32', 0], ty: ['i32', 0], hp: ['i32', 1], maxHp: ['i32', 1] });
  ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
  const buildings = new Map();
  const byKey = new Map();
  const actorKind = { player: 0, colonist: 1, enemy: 2, elder: 3 };
  const ensure = (t) => {
    if (!t) return 0;
    const key = `${t.type}:${t.kind}:${t.tx},${t.ty}`;
    if (byKey.has(key)) return byKey.get(key);
    const x = Math.round((t.tx + 0.5) * FP), y = Math.round((t.ty + 0.5) * FP);
    let id;
    if (t.type === 'building') {
      id = ecs.create({ transform: { x, y, rot: 0 }, building: { kind: 0, opened: 0 } });
      buildings.set(id, { entityId: id, kind: t.kind, tx: t.tx, ty: t.ty, opened: 0 });
    } else if (t.kind === 'resource') {
      id = ecs.create({ transform: { x, y, rot: 0 }, resource: { tx: t.tx, ty: t.ty, hp: 1, maxHp: 1 } });
    } else if (actorKind[t.kind] !== undefined) {
      id = ecs.create({ transform: { x, y, rot: 0 }, actor: { kind: actorKind[t.kind] } });
    } else {
      id = ecs.create({ transform: { x, y, rot: 0 } });
    }
    byKey.set(key, id);
    return id;
  };
  const joints = [];
  for (const j of state.joints) {
    const a = ensure(j.a);
    const b = ensure(j.b);
    joints.push({ ...j, a: { ...j.a, id: a }, b: { ...j.b, id: b }, bEntity: b });
  }
  const runtime = new MapPhysicsRuntime({ game: { ecs, buildings } });
  runtime.setDefinitions({ version: state.version, colliders: [], joints });
  return {
    state, ecs, buildings, runtime,
    joints: joints.map((j) => ({ id: j.id, bEntity: j.bEntity })),
  };
}

// Estado de cada joint simulado: posición y giro (turnos) del cuerpo móvil B.
export function readJointStates(sim) {
  if (!sim || !sim.ecs) return [];
  const t = sim.ecs.component('transform');
  const out = [];
  for (const j of sim.joints) {
    const id = j.bEntity;
    if (!id || !sim.ecs.alive[id]) continue;
    out.push({
      id: j.id,
      x: Math.round((t.x[id] / FP) * 1000) / 1000,
      y: Math.round((t.y[id] / FP) * 1000) / 1000,
      rot: t.rot[id] | 0,
    });
  }
  return out;
}

// Joints cuyo cuerpo móvil cae dentro del interés espacial del jugador.
export function jointsInInterest(states, x, y, radius = INTEREST_RADIUS) {
  return (states || []).filter((j) => Math.hypot(j.x - x, j.y - y) <= radius);
}

// Aplica en el cliente el estado de joints que llega en un snapshot.
export function reconcileJointSnapshot(mapPhysics, joints) {
  if (!mapPhysics || typeof mapPhysics.reconcileJoint !== 'function' || !Array.isArray(joints)) return 0;
  let n = 0;
  for (const j of joints) {
    if (j && j.id && mapPhysics.reconcileJoint(j.id, j)) n++;
  }
  return n;
}
