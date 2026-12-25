// Skeleton2D de Void2D: huesos, FK, IK (TwoBone, CCDIK, FABRIK), slots,
// mallas con pesos, clips con curvas Bézier/Hermite, eventos y poses.
// Las transformaciones globales se cuantizan para que el runtime sea estable.
export const QUANT = 4096;
const q = (v) => Math.round(v * QUANT) / QUANT;
const normAngle = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const lerpAngle = (a, b, t) => a + normAngle(b - a) * t;

function rotate(x, y, r) {
  const c = Math.cos(r), s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
}

function compose(parent, local) {
  const p = parent || { x: 0, y: 0, rot: 0, scale: 1 };
  const off = rotate(local.x * p.scale, local.y * p.scale, p.rot);
  return {
    x: q(p.x + off.x),
    y: q(p.y + off.y),
    rot: q(p.rot + local.rot),
    scale: q(p.scale * local.scale),
  };
}

function invert(t) {
  const inv = 1 / (t.scale || 1);
  return { x: -t.x * inv, y: -t.y * inv, rot: -t.rot, scale: inv };
}

function point(t, x, y) {
  const p = rotate(x * t.scale, y * t.scale, t.rot);
  return { x: t.x + p.x, y: t.y + p.y };
}

function pointInverse(t, x, y) {
  const dx = x - t.x, dy = y - t.y;
  const p = rotate(dx, dy, -t.rot);
  const inv = 1 / (t.scale || 1);
  return { x: p.x * inv, y: p.y * inv };
}

function quantizePose(pose) {
  for (const t of pose.values()) {
    t.x = q(t.x); t.y = q(t.y); t.rot = q(t.rot); t.scale = q(t.scale);
  }
  return pose;
}

export class Skeleton {
  constructor(name = 'Void2D') {
    this.name = name;
    this.bones = [];
    this.byId = new Map();
    this.slots = [];
    this.meshes = [];
    this.constraints = [];
    this.clips = [];
    this.poses = [];
    this.globals = new Map();
    this.rest = new Map();
    this.restGlobals = new Map();
    this.nextId = 1;
  }

  addBone(options) {
    const id = options.id || `bone${this.nextId++}`;
    if (this.byId.has(id)) {
      this.nextId++;
      return this.byId.get(id);
    }
    const parent = options.parent && this.byId.has(options.parent) ? options.parent : null;
    const bone = {
      id,
      name: options.name || id,
      parent,
      x: options.x || 0,
      y: options.y || 0,
      rotation: options.rotation || 0,
      length: options.length ?? 24,
      scale: options.scale ?? 1,
      color: options.color || '#8fe5bf',
      hidden: !!options.hidden,
    };
    this.bones.push(bone);
    this.byId.set(id, bone);
    this.rest.set(id, { x: bone.x, y: bone.y, rot: bone.rotation, scale: bone.scale });
    this.updateFK();
    return bone;
  }

  removeBone(id) {
    if (!this.byId.has(id)) return false;
    this.bones = this.bones.filter((b) => b.id !== id);
    this.byId.delete(id);
    for (const b of this.bones) if (b.parent === id) b.parent = null;
    this.globals.delete(id);
    this.rest.delete(id);
    this.restGlobals.delete(id);
    for (const c of this.constraints) c.bones = c.bones.filter((b) => b !== id);
    this.constraints = this.constraints.filter((c) => c.bones.length > 0);
    this.updateFK();
    return true;
  }

  getBone(id) {
    return this.byId.get(id) || null;
  }

  addSlot(slot) {
    const s = {
      id: slot.id || `slot${this.nextId++}`,
      name: slot.name || slot.id || 'slot',
      boneId: slot.boneId || (this.bones[0] && this.bones[0].id),
      type: slot.type || 'rect',
      offsetX: slot.offsetX || 0,
      offsetY: slot.offsetY || 0,
      width: slot.width || 24,
      height: slot.height || 12,
      length: slot.length || 24,
      radius: slot.radius || 10,
      color: slot.color || '#e7c09a',
      visible: slot.visible !== false,
      attachments: slot.attachments || [slot.attachment || slot.type || 'default'],
      attachment: slot.attachment || (slot.attachments && slot.attachments[0]) || slot.type || 'default',
    };
    this.slots.push(s);
    return s;
  }

  addMesh(mesh) {
    const m = {
      id: mesh.id || `mesh${this.nextId++}`,
      name: mesh.name || 'Malla',
      vertices: (mesh.vertices || []).map((v) => ({
        x: v.x, y: v.y, weights: new Map(Object.entries(v.weights || {})),
      })),
      color: mesh.color || '#7bd3ab',
    };
    this.meshes.push(m);
    return m;
  }

  addConstraint(c) {
    const chain = (c.bones || []).filter((id) => this.byId.has(id));
    if (!chain.length) return null;
    const constraint = {
      id: c.id || `ik${this.nextId++}`,
      type: c.type || 'twoBone',
      bones: chain,
      targetBoneId: c.targetBoneId || null,
      targetX: c.targetX ?? 0,
      targetY: c.targetY ?? 0,
      mix: c.mix ?? 1,
      bend: c.bend ?? 1,
      iterations: c.iterations ?? 10,
      enabled: c.enabled !== false,
    };
    this.constraints.push(constraint);
    return constraint;
  }

  addClip(clip) {
    const c = {
      name: clip.name || 'clip',
      duration: clip.duration || 40,
      loop: !!clip.loop,
      fps: clip.fps || 30,
      tracks: {},
      events: (clip.events || []).map((e) => ({ frame: e.frame, name: e.name })),
    };
    for (const [boneId, track] of Object.entries(clip.tracks || {})) {
      const out = {};
      for (const channel of ['x', 'y', 'rot', 'scale']) {
        if (Array.isArray(track[channel])) {
          out[channel] = track[channel].map((k) => ({
            frame: Number(k.frame) || 0, value: Number(k.value) || 0,
            curve: k.curve || 'bezier',
          })).sort((a, b) => a.frame - b.frame);
        }
      }
      c.tracks[boneId] = out;
    }
    this.clips.push(c);
    return c;
  }

  clipByName(name) {
    return this.clips.find((c) => c.name === name) || null;
  }

  updateFK() {
    for (const b of this.bones) {
      const local = { x: b.x, y: b.y, rot: b.rotation, scale: b.scale };
      const parentGlobal = b.parent ? this.globals.get(b.parent) : null;
      const g = compose(parentGlobal, local);
      b.gx = g.x; b.gy = g.y; b.grot = g.rot; b.gscale = g.scale;
      this.globals.set(b.id, g);
    }
    quantizePose(this.globals);
    return this.globals;
  }

  boneLength(id) {
    const b = this.byId.get(id);
    if (!b) return 0;
    const g = this.globals.get(id);
    return b.length * (g ? g.scale : 1);
  }

  boneTip(id) {
    const b = this.byId.get(id);
    const g = this.globals.get(id);
    if (!b || !g) return { x: 0, y: 0 };
    const len = this.boneLength(id);
    return { x: g.x + Math.cos(g.rot) * len, y: g.y + Math.sin(g.rot) * len };
  }

  _computeGlobals(locals) {
    const out = new Map();
    for (const b of this.bones) {
      const local = locals.get(b.id) || { x: b.x, y: b.y, rot: b.rotation, scale: b.scale };
      const parentGlobal = b.parent ? out.get(b.parent) : null;
      out.set(b.id, compose(parentGlobal, local));
    }
    return quantizePose(out);
  }

  saveRestPose() {
    for (const b of this.bones) {
      this.rest.set(b.id, { x: b.x, y: b.y, rot: b.rotation, scale: b.scale });
    }
    this.restGlobals = this._computeGlobals(this.rest);
    return this.rest;
  }

  resetToRest(applyIK = true) {
    for (const b of this.bones) {
      const r = this.rest.get(b.id) || { x: b.x, y: b.y, rot: b.rotation, scale: b.scale };
      b.x = r.x; b.y = r.y; b.rotation = r.rot; b.scale = r.scale;
    }
    this.updateFK();
    if (applyIK) this.solveIK();
    return this;
  }

  saveRestFromCurrent() {
    return this.saveRestPose();
  }

  _targetFor(c) {
    if (c.targetBoneId) {
      const g = this.globals.get(c.targetBoneId);
      if (g) return { x: g.x, y: g.y };
    }
    return { x: c.targetX, y: c.targetY };
  }

  _applyLocalRotation(id, globalRotation) {
    const b = this.byId.get(id);
    if (!b) return;
    const parentGlobal = b.parent ? this.globals.get(b.parent) : null;
    const parentRot = parentGlobal ? parentGlobal.rot : 0;
    b.rotation = normAngle(globalRotation - parentRot);
  }

  _solveTwoBone(c, target) {
    if (c.bones.length < 2) return;
    const b0 = this.byId.get(c.bones[0]);
    const b1 = this.byId.get(c.bones[1]);
    if (!b0 || !b1) return;
    this.updateFK();
    const A = this.globals.get(b0.id);
    const L1 = this.boneLength(b0.id);
    const L2 = this.boneLength(b1.id);
    if (!A || L1 <= 0 || L2 <= 0) return;
    const dx = target.x - A.x, dy = target.y - A.y;
    const dist = Math.hypot(dx, dy);
    if (!Number.isFinite(dist)) return;
    const base = dist > 1e-9 ? Math.atan2(dy, dx) : 0;
    const bend = c.bend >= 0 ? 1 : -1;
    const maxReach = L1 + L2;
    const minReach = Math.abs(L1 - L2);
    // Fuera del alcance (demasiado lejos o demasiado cerca) el brazo se estira
    // o se pliega al máximo hacia el objetivo; dentro, el triángulo exacto.
    const d = Math.max(minReach, Math.min(maxReach, dist));
    if (d <= 1e-9) {
      // Huesos de igual largo y objetivo en el hombro: se dobla en ángulo recto.
      this._applyLocalRotation(b0.id, base - bend * (Math.PI / 2));
      this.updateFK();
    } else {
      const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
      const angleA = Math.acos(cosA);
      this._applyLocalRotation(b0.id, base - bend * angleA);
      this.updateFK();
    }
    const B = this.globals.get(b1.id);
    if (!B) return;
    const aim = Math.atan2(target.y - B.y, target.x - B.x);
    this._applyLocalRotation(b1.id, aim);
    this.updateFK();
  }

  _solveCCDIK(c, target) {
    const chain = c.bones.filter((id) => this.byId.has(id));
    if (!chain.length) return;
    const lastId = chain[chain.length - 1];
    this.updateFK();
    for (let iter = 0; iter < (c.iterations || 10); iter++) {
      const tip = this.boneTip(lastId);
      if (Math.hypot(tip.x - target.x, tip.y - target.y) < 0.5) break;
      for (let i = chain.length - 1; i >= 0; i--) {
        const id = chain[i];
        const g = this.globals.get(id);
        if (!g) continue;
        const t = this.boneTip(lastId);
        const angTip = Math.atan2(t.y - g.y, t.x - g.x);
        const angTarget = Math.atan2(target.y - g.y, target.x - g.x);
        const delta = normAngle(angTarget - angTip);
        if (Math.abs(delta) < 0.0001) continue;
        this._applyLocalRotation(id, g.rot + delta);
        this.updateFK();
      }
    }
  }

  _solveFABRIK(c, target) {
    const chain = c.bones.filter((id) => this.byId.has(id));
    if (!chain.length) return;
    this.updateFK();
    const joints = [];
    for (const id of chain) {
      const g = this.globals.get(id);
      if (!g) return;
      joints.push({ x: g.x, y: g.y });
    }
    const lastTip = this.boneTip(chain[chain.length - 1]);
    joints.push({ x: lastTip.x, y: lastTip.y });
    const lengths = chain.map((id) => this.boneLength(id));
    const root = { x: joints[0].x, y: joints[0].y };
    const total = lengths.reduce((a, b) => a + b, 0);
    const dist = Math.hypot(target.x - root.x, target.y - root.y);
    if (total <= 0) return;
    if (dist > total) {
      const ux = (target.x - root.x) / (dist || 1);
      const uy = (target.y - root.y) / (dist || 1);
      let acc = 0;
      for (let i = 0; i < lengths.length; i++) {
        acc += lengths[i];
        joints[i + 1] = { x: root.x + ux * acc, y: root.y + uy * acc };
      }
      joints[0] = root;
    } else {
      for (let iter = 0; iter < (c.iterations || 10); iter++) {
        const tip = joints[joints.length - 1];
        if (Math.hypot(tip.x - target.x, tip.y - target.y) < 0.2) break;
        joints[joints.length - 1] = { x: target.x, y: target.y };
        for (let i = joints.length - 2; i >= 0; i--) {
          const ax = joints[i].x - joints[i + 1].x;
          const ay = joints[i].y - joints[i + 1].y;
          const len = Math.hypot(ax, ay) || 0.0001;
          const l = lengths[i];
          joints[i] = { x: joints[i + 1].x + (ax / len) * l, y: joints[i + 1].y + (ay / len) * l };
        }
        joints[0] = { x: root.x, y: root.y };
        for (let i = 0; i < joints.length - 1; i++) {
          const ax = joints[i + 1].x - joints[i].x;
          const ay = joints[i + 1].y - joints[i].y;
          const len = Math.hypot(ax, ay) || 0.0001;
          const l = lengths[i];
          joints[i + 1] = { x: joints[i].x + (ax / len) * l, y: joints[i].y + (ay / len) * l };
        }
      }
    }
    // Convierte posiciones de joints en rotaciones locales.
    for (let i = 0; i < chain.length; i++) {
      const id = chain[i];
      const b = this.byId.get(id);
      if (!b) continue;
      const a = joints[i], c2 = joints[i + 1];
      const desired = Math.atan2(c2.y - a.y, c2.x - a.x);
      this._applyLocalRotation(id, desired);
      this.updateFK();
    }
    // Reapunta el último hueso al objetivo exacto si es posible.
    const lastId = chain[chain.length - 1];
    const lb = this.byId.get(lastId);
    if (lb) {
      const g = this.globals.get(lastId);
      if (g) {
        this._applyLocalRotation(lastId, Math.atan2(target.y - g.y, target.x - g.x));
      }
    }
    this.updateFK();
  }

  solveIK() {
    this.updateFK();
    for (const c of this.constraints) {
      if (!c.enabled || c.mix <= 0) continue;
      const target = this._targetFor(c);
      if (!target) continue;
      const before = new Map();
      for (const id of c.bones) {
        const b = this.byId.get(id);
        if (b) before.set(id, b.rotation);
      }
      if (c.type === 'ccdik' || c.type === 'ccd') this._solveCCDIK(c, target);
      else if (c.type === 'fabrik' || c.type === 'fabrik2') this._solveFABRIK(c, target);
      else this._solveTwoBone(c, target);
      if (c.mix < 1) {
        for (const id of c.bones) {
          const b = this.byId.get(id);
          if (!b) continue;
          const old = before.get(id) ?? b.rotation;
          b.rotation = lerpAngle(old, b.rotation, Math.max(0, Math.min(1, c.mix)));
        }
        this.updateFK();
      }
    }
    return this;
  }

  // ---- animación ----
  _sampleTrack(keys, frame) {
    if (!keys || !keys.length) return null;
    if (keys.length === 1) return keys[0].value;
    if (frame <= keys[0].frame) return keys[0].value;
    if (frame >= keys[keys.length - 1].frame) return keys[keys.length - 1].value;
    let i = 0;
    while (i < keys.length - 1 && keys[i + 1].frame <= frame) i++;
    const k0 = keys[i], k1 = keys[i + 1];
    const span = Math.max(0.0001, k1.frame - k0.frame);
    const t = (frame - k0.frame) / span;
    if (k0.curve === 'step' || k1.curve === 'step') return k0.value;
    if (k0.curve === 'linear' || k1.curve === 'linear') return k0.value + (k1.value - k0.value) * t;
    // Hermite Catmull-Rom: una curva Bézier cúbica con tangentes continuas.
    const km = keys[i - 1] || k0;
    const kn = keys[i + 2] || k1;
    const m0 = (k1.value - km.value) / Math.max(0.0001, k1.frame - km.frame) * span;
    const m1 = (kn.value - k0.value) / Math.max(0.0001, kn.frame - k0.frame) * span;
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * k0.value + h10 * m0 + h01 * k1.value + h11 * m1;
  }

  sampleClip(clip, frame) {
    const out = new Map();
    if (!clip) return out;
    for (const b of this.bones) {
      const track = clip.tracks[b.id];
      if (!track) continue;
      const local = { x: b.x, y: b.y, rot: b.rotation, scale: b.scale };
      const rest = this.rest.get(b.id) || local;
      if (track.x && track.x.length) local.x = this._sampleTrack(track.x, frame);
      if (track.y && track.y.length) local.y = this._sampleTrack(track.y, frame);
      if (track.rot && track.rot.length) local.rot = this._sampleTrack(track.rot, frame);
      if (track.scale && track.scale.length) local.scale = this._sampleTrack(track.scale, frame);
      local.x = q(local.x); local.y = q(local.y); local.rot = q(local.rot); local.scale = q(local.scale);
      void rest;
      out.set(b.id, local);
    }
    return out;
  }

  applyPoseMap(pose) {
    for (const b of this.bones) {
      const p = pose.get(b.id);
      if (!p) continue;
      b.x = p.x; b.y = p.y; b.rotation = p.rot; b.scale = p.scale;
    }
    this.updateFK();
    this.solveIK();
    return this;
  }

  applyClip(clip, frame) {
    this.resetToRest(false);
    if (!clip) { this.solveIK(); return this; }
    const f = clip.duration > 0 ? ((frame % clip.duration) + clip.duration) % clip.duration : 0;
    const pose = this.sampleClip(clip, f);
    for (const b of this.bones) {
      const p = pose.get(b.id);
      if (!p) continue;
      b.x = p.x; b.y = p.y; b.rotation = p.rot; b.scale = p.scale;
    }
    this.updateFK();
    this.solveIK();
    return this;
  }

  setKey(clipName, boneId, channel, frame, value, curve = 'bezier') {
    let clip = this.clipByName(clipName);
    if (!clip) clip = this.addClip({ name: clipName, duration: 40 });
    if (!clip.tracks[boneId]) clip.tracks[boneId] = {};
    if (!clip.tracks[boneId][channel]) clip.tracks[boneId][channel] = [];
    const arr = clip.tracks[boneId][channel];
    const f = Math.round(frame);
    const existing = arr.find((k) => k.frame === f);
    if (existing) { existing.value = q(value); existing.curve = curve; }
    else arr.push({ frame: f, value: q(value), curve });
    arr.sort((a, b) => a.frame - b.frame);
    return clip;
  }

  removeKey(clipName, boneId, channel, frame) {
    const clip = this.clipByName(clipName);
    if (!clip) return;
    const arr = clip.tracks[boneId] && clip.tracks[boneId][channel];
    if (!arr) return;
    clip.tracks[boneId][channel] = arr.filter((k) => k.frame !== Math.round(frame));
  }

  addEvent(clipName, frame, name) {
    let clip = this.clipByName(clipName);
    if (!clip) clip = this.addClip({ name: clipName, duration: 40 });
    clip.events.push({ frame: Math.round(frame), name: String(name || 'evento') });
    clip.events.sort((a, b) => a.frame - b.frame);
    return clip;
  }

  keyframeFrames() {
    const set = new Set();
    for (const clip of this.clips) {
      for (const track of Object.values(clip.tracks)) {
        for (const ch of Object.values(track)) for (const k of ch) set.add(k.frame);
      }
      for (const e of clip.events) set.add(e.frame);
    }
    return [...set].sort((a, b) => a - b);
  }

  savePose(name) {
    const pose = { name: name || `Pose ${this.poses.length + 1}`, bones: {} };
    for (const b of this.bones) pose.bones[b.id] = { x: b.x, y: b.y, rot: b.rotation, scale: b.scale };
    this.poses.push(pose);
    return pose;
  }

  applySavedPose(name) {
    const p = this.poses.find((x) => x.name === name);
    if (!p) return false;
    for (const b of this.bones) {
      const qv = p.bones[b.id];
      if (!qv) continue;
      b.x = qv.x; b.y = qv.y; b.rotation = qv.rot; b.scale = qv.scale;
    }
    this.updateFK();
    this.solveIK();
    return true;
  }

  // ---- mallas y piel ----
  autoWeightMesh(mesh) {
    for (const v of mesh.vertices) {
      const weights = new Map();
      let sum = 0;
      for (const b of this.bones) {
        if (b.hidden || !this.globals.has(b.id)) continue;
        const g = this.globals.get(b.id);
        const len = Math.max(1, this.boneLength(b.id));
        const dx = Math.cos(g.rot) * len, dy = Math.sin(g.rot) * len;
        const wx = v.x - g.x, wy = v.y - g.y;
        const t = Math.max(0, Math.min(1, (wx * dx + wy * dy) / (len * len)));
        const px = g.x + dx * t, py = g.y + dy * t;
        const dist = Math.hypot(v.x - px, v.y - py);
        const w = 1 / (dist * dist + 18);
        if (w > 0.02) { weights.set(b.id, w); sum += w; }
      }
      if (sum === 0 && this.bones[0]) {
        weights.set(this.bones[0].id, 1);
        sum = 1;
      }
      for (const [id, w] of weights) weights.set(id, w / sum);
      v.weights = weights;
    }
    return mesh;
  }

  skinVertex(mesh, v) {
    let x = 0, y = 0, total = 0;
    const restGlobals = this.restGlobals;
    for (const [boneId, weight] of v.weights || []) {
      if (weight <= 0.0001) continue;
      const restG = restGlobals.get(boneId);
      const curG = this.globals.get(boneId);
      if (!restG || !curG) continue;
      const local = pointInverse(restG, v.x, v.y);
      const p = point(curG, local.x, local.y);
      x += p.x * weight;
      y += p.y * weight;
      total += weight;
    }
    if (total <= 0.0001) {
      const b = this.bones[0];
      return { x: v.x + (b ? b.gx : 0), y: v.y + (b ? b.gy : 0) };
    }
    return { x: x / total, y: y / total };
  }

  skinnedMesh(mesh) {
    return mesh.vertices.map((v) => ({ ...this.skinVertex(mesh, v), weights: v.weights }));
  }

  // ---- serialización ----
  toJSON() {
    const bones = this.bones.map((b) => ({ ...b }));
    const slots = this.slots.map((s) => ({ ...s }));
    const constraints = this.constraints.map((c) => ({ ...c }));
    const meshes = this.meshes.map((m) => ({
      id: m.id, name: m.name, color: m.color,
      vertices: m.vertices.map((v) => ({ x: v.x, y: v.y, weights: Object.fromEntries(v.weights) })),
    }));
    const clips = this.clips.map((c) => ({ ...c }));
    return {
      format: 'probon-skeleton', version: 2, name: this.name,
      bones, slots, constraints, meshes, clips, poses: this.poses,
    };
  }

  static fromJSON(data) {
    if (!data || typeof data !== 'object') throw new Error('JSON de esqueleto inválido');
    const sk = new Skeleton(data.name || 'Void2D');
    for (const b of data.bones || []) {
      sk.addBone({
        id: b.id, name: b.name, parent: b.parent, x: b.x, y: b.y,
        rotation: b.rotation ?? b.rot ?? 0, length: b.length ?? 24,
        scale: b.scale ?? 1, color: b.color, hidden: b.hidden,
      });
    }
    for (const s of data.slots || []) sk.addSlot(s);
    for (const c of data.constraints || []) sk.addConstraint(c);
    for (const m of data.meshes || []) sk.addMesh(m);
    for (const c of data.clips || []) sk.addClip(c);
    sk.poses = Array.isArray(data.poses) ? data.poses : [];
    sk.saveRestPose();
    sk.autoWeightMeshes();
    return sk;
  }

  autoWeightMeshes() {
    for (const m of this.meshes) {
      if (!m.vertices.some((v) => v.weights && v.weights.size)) this.autoWeightMesh(m);
    }
  }

  static fromSpineJSON(data) {
    if (!data || !Array.isArray(data.bones)) throw new Error('Spine JSON: faltan bones');
    const sk = new Skeleton(data.skeleton?.name || 'Spine import');
    for (const b of data.bones) {
      sk.addBone({
        id: b.name, name: b.name, parent: null,
        x: b.x || 0, y: b.y || 0,
        rotation: ((b.rotation || 0) * Math.PI) / 180,
        length: b.length || 24,
        scale: b.scaleX ?? b.scale ?? 1,
      });
    }
    for (const b of data.bones) {
      const target = sk.byId.get(b.name);
      if (target) target.parent = b.parent && sk.byId.has(b.parent) ? b.parent : null;
    }
    for (const s of data.slots || []) {
      sk.addSlot({
        id: s.name, name: s.name, boneId: s.bone, type: s.attachment ? 'rect' : 'circle',
        attachment: s.attachment || 'default',
      });
    }
    for (const ik of data.ik || []) {
      sk.addConstraint({
        id: ik.name, type: (ik.type || '').toLowerCase().includes('ccd') ? 'ccdik' : 'twoBone',
        bones: ik.bones || [], targetBoneId: ik.target || null,
        mix: ik.mix ?? 1, bend: ik.bendPositive === false ? -1 : 1,
        iterations: ik.iterations || 12,
      });
    }
    for (const [name, anim] of Object.entries(data.animations || {})) {
      const clip = sk.addClip({ name, duration: 40 });
      let maxT = 0;
      for (const [boneName, timelines] of Object.entries(anim.bones || {})) {
        const add = (channel, arr, convert) => {
          for (const k of arr || []) {
            const f = Math.round((k.time || 0) * 30);
            maxT = Math.max(maxT, f);
            sk.setKey(name, boneName, channel, f, convert(k), k.curve === 'stepped' ? 'step' : 'bezier');
          }
        };
        if (timelines.rotate) add('rot', timelines.rotate, (k) => ((k.angle || 0) * Math.PI) / 180);
        if (timelines.translate) add('x', timelines.translate, (k) => k.x || 0);
        if (timelines.translate) add('y', timelines.translate, (k) => k.y || 0);
      }
      clip.duration = Math.max(1, maxT);
    }
    sk.saveRestPose();
    return sk;
  }

  static fromDragonBonesJSON(data) {
    const armature = Array.isArray(data.armature) ? data.armature[0] : data.armature;
    if (!armature || !Array.isArray(armature.bone)) throw new Error('DragonBones JSON: falta armature.bone');
    const sk = new Skeleton(armature.name || 'DragonBones import');
    for (const b of armature.bone) {
      const tr = b.transform || {};
      sk.addBone({
        id: b.name, name: b.name, parent: b.parent || null,
        x: tr.x || 0, y: tr.y || 0,
        rotation: ((tr.skY || tr.rotation || 0) * Math.PI) / 180,
        length: b.length || 24, scale: 1,
      });
    }
    sk.saveRestPose();
    return sk;
  }
}

// Esqueleto de ejemplo: humanoide 2D con brazo IK y clip de ataque.
export function createDefaultSkeleton() {
  const sk = new Skeleton('Guardián de Void2D');
  sk.addBone({ id: 'torso', name: 'Torso', parent: null, x: 0, y: 0, rotation: -Math.PI / 2, length: 58, color: '#7be0bd' });
  sk.addBone({ id: 'head', name: 'Cabeza', parent: 'torso', x: 58, y: 0, rotation: 0, length: 26, color: '#ffd58f' });
  sk.addBone({ id: 'arm_upper', name: 'Brazo superior', parent: 'torso', x: 48, y: 12, rotation: 2.15, length: 28, color: '#ffad7a' });
  sk.addBone({ id: 'arm_fore', name: 'Antebrazo', parent: 'arm_upper', x: 28, y: 0, rotation: 0.22, length: 26, color: '#ffcf8a' });
  sk.addBone({ id: 'hand', name: 'Mano', parent: 'arm_fore', x: 26, y: 0, rotation: 0, length: 8, color: '#ffe3b0' });
  sk.addBone({ id: 'leg_upper', name: 'Pierna superior', parent: 'torso', x: 0, y: 9, rotation: Math.PI, length: 34, color: '#7ea6d9' });
  sk.addBone({ id: 'leg_lower', name: 'Pierna inferior', parent: 'leg_upper', x: 34, y: 0, rotation: 0, length: 28, color: '#a6c7ef' });
  sk.addBone({ id: 'leg_upper_l', name: 'Pierna izq. superior', parent: 'torso', x: 0, y: -9, rotation: Math.PI + 0.05, length: 34, color: '#6e96c9' });
  sk.addBone({ id: 'leg_lower_l', name: 'Pierna izq. inferior', parent: 'leg_upper_l', x: 34, y: 0, rotation: 0, length: 28, color: '#95b8e3' });
  sk.addBone({ id: 'hand_target', name: 'Objetivo IK', parent: null, x: 58, y: -32, rotation: 0, length: 0, color: '#f2b758', hidden: true });
  sk.saveRestPose();

  sk.addSlot({ id: 'torso_slot', name: 'Torso', boneId: 'torso', type: 'rect', offsetX: 30, offsetY: 0, width: 64, height: 34, color: '#2d8097' });
  sk.addSlot({ id: 'head_slot', name: 'Cabeza', boneId: 'head', type: 'circle', offsetX: 12, offsetY: 0, radius: 15, color: '#d9a87d' });
  sk.addSlot({ id: 'helmet_slot', name: 'Casco', boneId: 'head', type: 'circle', offsetX: 16, offsetY: 0, radius: 10, color: '#3f5d6f' });
  sk.addSlot({ id: 'weapon_slot', name: 'Arma', boneId: 'hand', type: 'sword', offsetX: 6, offsetY: 0, length: 34, color: '#d8e0de', attachments: ['sword', 'daga'], attachment: 'sword' });
  sk.addSlot({ id: 'belt_slot', name: 'Cinturón', boneId: 'torso', type: 'rect', offsetX: 2, offsetY: 0, width: 8, height: 36, color: '#f2b758' });
  sk.addMesh({
    id: 'mesh_arm', name: 'Malla del brazo', color: '#7bd3ab',
    vertices: [
      { x: 10, y: -35 }, { x: 24, y: -42 }, { x: 36, y: -33 }, { x: 46, y: -42 },
      { x: 52, y: -28 }, { x: 30, y: -26 }, { x: 16, y: -26 },
    ].map((v) => ({ ...v, weights: {} })),
  });
  sk.autoWeightMesh(sk.meshes[0]);

  sk.addConstraint({
    id: 'ik_brazo', type: 'twoBone', bones: ['arm_upper', 'arm_fore'],
    targetBoneId: 'hand_target', mix: 1, bend: 1, iterations: 12,
  });
  const attack = sk.addClip({ name: 'attack', duration: 40, fps: 30, loop: false });
  // El objetivo del ataque queda dentro del alcance del brazo (hombro en
  // (12, -48) y alcance 28 + 26 = 54 px) para que la IK lo alcance de verdad.
  sk.setKey('attack', 'hand_target', 'x', 0, 58);
  sk.setKey('attack', 'hand_target', 'y', 0, -32);
  sk.setKey('attack', 'hand_target', 'x', 10, 63);
  sk.setKey('attack', 'hand_target', 'y', 10, -54);
  sk.setKey('attack', 'hand_target', 'x', 20, 55);
  sk.setKey('attack', 'hand_target', 'y', 20, -27);
  sk.setKey('attack', 'hand_target', 'x', 30, 58);
  sk.setKey('attack', 'hand_target', 'y', 30, -32);
  sk.addEvent('attack', 10, 'golpe');
  sk.addEvent('attack', 20, 'impacto');
  sk.saveRestPose();
  sk.resetToRest(true);
  return sk;
}
