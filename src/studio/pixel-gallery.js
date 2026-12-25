// Galería Pixel de Void2D Studio: editor de sprites pixel art con capas
// (visibilidad y opacidad), huesos con pesos por píxel, varios timelines
// por sprite, vista previa de la animación y exportación PNG.
import { localPointer } from '../ui/orientation.js';
import { renderSpriteCells } from '../ui/sprite-cells.js';
import { hexToRgb, rgbDistance } from '../core/image-tools.js';
const PALETTE = [
  '#1b1d2b', '#3d405b', '#6b7280', '#d9e2e8', '#7a4b2a',
  '#b57a45', '#2e7d4f', '#4caf50', '#9ccc65', '#4a90d9',
  '#7fc8f8', '#d63d4a', '#f2b758', '#9b6bd6', '#e8b98a',
];

function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function celToHex(cel) {
  let s = '';
  for (let i = 0; i < cel.length; i++) s += (cel[i] & 15).toString(16).padStart(2, '0');
  return s;
}

function hexToCel(hex, length) {
  const out = new Uint8Array(length);
  const s = String(hex || '');
  for (let i = 0; i < length && i * 2 < s.length; i++) out[i] = (parseInt(s.slice(i * 2, i * 2 + 2), 16) || 0) & 15;
  return out;
}

function weightsToHex(weights) {
  if (!weights) return '';
  let s = '';
  for (let i = 0; i < weights.length; i++) s += Math.max(0, Math.min(255, Math.round(clamp01(weights[i]) * 255))).toString(16).padStart(2, '0');
  return s;
}

function clonePose(pose) {
  const out = {};
  if (!pose || typeof pose !== 'object') return out;
  for (const [id, p] of Object.entries(pose)) {
    if (!p || typeof p !== 'object') continue;
    const dx = Math.round((Number(p.dx) || 0) * 100) / 100;
    const dy = Math.round((Number(p.dy) || 0) * 100) / 100;
    const da = Math.round((Number(p.da) || 0) * 100) / 100;
    if (dx || dy || da) out[id] = { dx, dy, da };
  }
  return out;
}

export class PixelGallery {
  constructor(options = {}) {
    this.width = options.width || 16;
    this.height = options.height || 16;
    this.palette = (options.palette || PALETTE).slice(0, 15);
    this.layers = [{ id: 'layer_1', name: 'Capa 1', visible: true, opacity: 1 }];
    this.currentLayer = 0;
    this.bones = [];
    this.currentBone = -1;
    this.timelines = [];
    this.currentTimeline = 0;
    this.current = 0;
    this.tool = 'pencil';
    this.wandTolerance = 24;
    this.colorIndex = 8;
    this.mirror = false;
    this.undo = [];
    this.redo = [];
    this.dom = null;
    this.canvas = null;
    this.ctx = null;
    this.onToast = options.onToast || (() => {});
    this.onSaveProject = options.onSaveProject || null;
    this.onUseInUI = options.onUseInUI || null;
    this.gridSheets = [];
    this.onChange = options.onChange || null;
    this.exportScale = 16;
    this.weightValue = 1;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = 0;
    this._initFrames();
  }

  get frames() {
    const t = this.timelines[this.currentTimeline];
    return t ? t.frames : [];
  }

  _blank() { return new Uint8Array(this.width * this.height); }

  _uid(prefix, list) {
    let max = 0;
    const re = new RegExp(`^${prefix}(\\d+)$`);
    for (const item of list || []) {
      const m = String(item?.id || '').match(re);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${prefix}${max + 1}`;
  }

  _makeFrame() {
    return { cels: this.layers.map(() => this._blank()), pose: {} };
  }

  _initFrames() {
    this.layers = [{ id: 'layer_1', name: 'Capa 1', visible: true, opacity: 1 }];
    this.currentLayer = 0;
    this.bones = [];
    this.currentBone = -1;
    const frames = [];
    for (let i = 0; i < 4; i++) frames.push(this._makeFrame());
    this._drawTemplate(frames[0].cels[0], 'slime');
    this.timelines = [{ id: 'timeline_1', name: 'Timeline 1', fps: 6, frames }];
    this.currentTimeline = 0;
    this.current = 0;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = 0;
    this.undo = [];
    this.redo = [];
  }

  // Garantiza capas, huesos, timelines y fotogramas coherentes tras cargar o editar.
  _ensureContent() {
    if (!Array.isArray(this.layers) || !this.layers.length) {
      this.layers = [{ id: 'layer_1', name: 'Capa 1', visible: true, opacity: 1 }];
    }
    this.currentLayer = Math.max(0, Math.min(this.layers.length - 1, this.currentLayer | 0));
    if (!Array.isArray(this.bones)) this.bones = [];
    if (!this.bones.length) this.currentBone = -1;
    else this.currentBone = Math.max(0, Math.min(this.bones.length - 1, this.currentBone | 0));
    if (!Array.isArray(this.timelines) || !this.timelines.length) {
      this.timelines = [{ id: 'timeline_1', name: 'Timeline 1', fps: 6, frames: [] }];
      this.currentTimeline = 0;
    }
    for (const t of this.timelines) {
      if (!Array.isArray(t.frames)) t.frames = [];
      if (!t.frames.length) t.frames.push(this._makeFrame());
      t.fps = Math.round(clampNum(t.fps, 1, 24, 6));
      for (const f of t.frames) {
        if (!Array.isArray(f.cels)) f.cels = [];
        while (f.cels.length < this.layers.length) f.cels.push(this._blank());
        if (f.cels.length > this.layers.length) f.cels.length = this.layers.length;
        if (!f.pose || typeof f.pose !== 'object') f.pose = {};
      }
    }
    this.currentTimeline = Math.max(0, Math.min(this.timelines.length - 1, this.currentTimeline | 0));
    this.current = Math.max(0, Math.min(this.frames.length - 1, this.current | 0));
    this.previewFrame = Math.max(0, Math.min(this.frames.length - 1, this.previewFrame | 0));
  }

  _pushUndo() {
    const f = this.frames[this.current];
    if (!f) return;
    this.undo.push({
      timeline: this.currentTimeline,
      frame: this.current,
      cels: f.cels.map((c) => c.slice()),
      pose: JSON.parse(JSON.stringify(f.pose || {})),
    });
    if (this.undo.length > 40) this.undo.shift();
    this.redo.length = 0;
  }

  undoLast() {
    const u = this.undo.pop();
    if (!u) return;
    const t = this.timelines[u.timeline] || this.timelines[this.currentTimeline];
    const target = t?.frames?.[u.frame];
    if (target) {
      this.redo.push({
        timeline: u.timeline,
        frame: u.frame,
        cels: target.cels.map((c) => c.slice()),
        pose: JSON.parse(JSON.stringify(target.pose || {})),
      });
      target.cels = u.cels.map((c) => c.slice());
      target.pose = JSON.parse(JSON.stringify(u.pose || {}));
    }
    this.currentTimeline = Math.max(0, this.timelines.indexOf(t));
    this.current = u.frame;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = this.current;
    this._refresh();
    this._changed('Galería: deshacer trazo');
  }

  redoLast() {
    const r = this.redo.pop();
    if (!r) return;
    const t = this.timelines[r.timeline] || this.timelines[this.currentTimeline];
    const target = t?.frames?.[r.frame];
    if (target) {
      this.undo.push({
        timeline: r.timeline,
        frame: r.frame,
        cels: target.cels.map((c) => c.slice()),
        pose: JSON.parse(JSON.stringify(target.pose || {})),
      });
      target.cels = r.cels.map((c) => c.slice());
      target.pose = JSON.parse(JSON.stringify(r.pose || {}));
    }
    this.currentTimeline = Math.max(0, this.timelines.indexOf(t));
    this.current = r.frame;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = this.current;
    this._refresh();
    this._changed('Galería: rehacer trazo');
  }

  _rawCel() {
    const f = this.frames[this.current];
    if (!f) return this._blank();
    if (!f.cels[this.currentLayer]) f.cels[this.currentLayer] = this._blank();
    return f.cels[this.currentLayer];
  }

  _rawIndex() { return this._rawCel(); }

  _rawIndexAt(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this._rawCel()[y * this.width + x];
  }

  _setPixel(x, y, index) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const f = this._rawCel();
    f[y * this.width + x] = index;
    if (this.mirror) f[y * this.width + (this.width - 1 - x)] = index;
  }

  _floodFill(x, y, value) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const f = this._rawCel();
    const from = f[y * this.width + x];
    if (from === value) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) continue;
      const i = cy * this.width + cx;
      if (f[i] !== from) continue;
      f[i] = value;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  setTool(tool) {
    this.tool = ['pencil', 'eraser', 'bucket', 'pick', 'weight', 'wand'].includes(tool) ? tool : 'pencil';
    this._refreshTools();
    this._renderCanvas();
  }

  setWandTolerance(value) {
    this.wandTolerance = Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
    if (this.dom?.wandTol) this.dom.wandTol.value = String(this.wandTolerance);
    this._refreshTools();
  }

  _paletteRgb(index) {
    if (index <= 0) return null;
    const hex = this.palette[index - 1];
    return hexToRgb(hex) || { r: 255, g: 255, b: 255 };
  }

  // Varita mágica: borra la zona conectada de píxeles cuyo color de paleta está
  // a distancia <= tolerancia del píxel pulsado. Devuelve cuántos borró.
  _wandErase(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    const cel = this._rawCel();
    const start = y * this.width + x;
    const from = cel[start];
    if (!from) return 0;
    const reference = this._paletteRgb(from);
    const tolerance = this.wandTolerance;
    const matches = (idx) => {
      if (!idx) return false;
      if (idx === from) return true;
      const rgb = this._paletteRgb(idx);
      return !!rgb && rgbDistance(rgb, reference) <= tolerance;
    };
    const seen = new Uint8Array(this.width * this.height);
    const stack = [[x, y]];
    const targets = [];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) continue;
      const i = cy * this.width + cx;
      if (seen[i]) continue;
      seen[i] = 1;
      if (!matches(cel[i])) continue;
      targets.push(i);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    if (!targets.length) return 0;
    this._pushUndo();
    for (const i of targets) cel[i] = 0;
    return targets.length;
  }

  setColor(index) {
    this.colorIndex = Math.max(0, Math.min(this.palette.length, index | 0));
    this._refreshPalette();
  }

  setWeightValue(value) {
    this.weightValue = Math.round(clamp01(Number(value) / 100) * 100) / 100;
    if (this.dom?.weightRange) this.dom.weightRange.value = String(Math.round(this.weightValue * 100));
    this._refreshWeightLabel();
    this._refreshModeHint();
  }

  paintAt(x, y) {
    if (this.tool === 'pick') {
      const v = this._rawIndexAt(x, y);
      if (v > 0) this.setColor(v);
      this.tool = 'pencil';
      this._refreshTools();
      return;
    }
    if (this.tool === 'weight') {
      const bone = this.bones[this.currentBone];
      if (!bone) { this._toast('Añade un hueso (+ Hueso) para pintar pesos.'); return; }
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
      bone.weights[y * this.width + x] = this.weightValue;
      if (this.mirror) bone.weights[y * this.width + (this.width - 1 - x)] = this.weightValue;
      this._renderCanvas();
      if (!this.playing) this._renderPreview();
      this._changed('Galería: pintar pesos', `gallery:weight:${this.currentBone}`);
      return;
    }
    if (this.tool === 'wand') {
      const removed = this._wandErase(x, y);
      if (!removed) { this._toast('La varita no encontró píxeles de ese color con esa tolerancia.'); return; }
      this._redrawCanvasData();
      this._changed('Galería: varita quitar fondo', 'gallery:wand');
      return;
    }
    this._pushUndo();
    if (this.tool === 'eraser') this._setPixel(x, y, 0);
    else if (this.tool === 'bucket') this._floodFill(x, y, this.colorIndex);
    else this._setPixel(x, y, this.colorIndex);
    this._redrawCanvasData();
    this._changed('Galería: pintar píxel', 'gallery:paint');
  }

  selectFrame(index) {
    if (index < 0 || index >= this.frames.length) return;
    this.current = index;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = index;
    this.undo = [];
    this.redo = [];
    this._refresh();
  }

  addFrame() {
    this._ensureContent();
    this.frames.push(this._makeFrame());
    this.selectFrame(this.frames.length - 1);
    this._toast('Fotograma vacío añadido.');
    this._changed('Galería: añadir fotograma');
  }

  duplicateFrame() {
    this._ensureContent();
    const src = this.frames[this.current];
    const f = { cels: src.cels.map((c) => c.slice()), pose: JSON.parse(JSON.stringify(src.pose || {})) };
    this.frames.splice(this.current + 1, 0, f);
    this.selectFrame(this.current + 1);
    this._toast('Fotograma duplicado.');
    this._changed('Galería: duplicar fotograma');
  }

  deleteFrame() {
    this._ensureContent();
    if (this.frames.length <= 1) { this._toast('Debe quedar al menos un fotograma.'); return; }
    this.frames.splice(this.current, 1);
    this.current = Math.max(0, Math.min(this.current, this.frames.length - 1));
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = this.current;
    this._refresh();
    this._changed('Galería: borrar fotograma');
  }

  clearFrame() {
    this._ensureContent();
    this._pushUndo();
    this._rawCel().fill(0);
    this._refresh();
    this._changed('Galería: limpiar fotograma');
  }

  // ---------- Capas ----------
  selectLayer(index) {
    if (index < 0 || index >= this.layers.length) return;
    this.currentLayer = index;
    this._refresh();
  }

  addLayer(name = null) {
    this._ensureContent();
    const id = this._uid('layer', this.layers);
    const layer = {
      id,
      name: String(name || `Capa ${this.layers.length + 1}`).slice(0, 24),
      visible: true,
      opacity: 1,
    };
    this.layers.push(layer);
    for (const t of this.timelines) for (const f of t.frames) f.cels.push(this._blank());
    this.currentLayer = this.layers.length - 1;
    this._refresh();
    this._toast(`Capa añadida: ${layer.name}.`);
    this._changed('Galería: añadir capa');
    return layer;
  }

  duplicateLayer(index = this.currentLayer) {
    this._ensureContent();
    if (index < 0 || index >= this.layers.length) return null;
    const src = this.layers[index];
    const id = this._uid('layer', this.layers);
    const layer = {
      id,
      name: `${src.name} copia`.slice(0, 24),
      visible: src.visible !== false,
      opacity: src.opacity === undefined ? 1 : src.opacity,
    };
    this.layers.splice(index + 1, 0, layer);
    for (const t of this.timelines) {
      for (const f of t.frames) {
        const copy = (f.cels[index] || this._blank()).slice();
        f.cels.splice(index + 1, 0, copy);
      }
    }
    this.currentLayer = index + 1;
    this._refresh();
    this._toast(`Capa duplicada: ${layer.name}.`);
    this._changed('Galería: duplicar capa');
    return layer;
  }

  deleteLayer(index = this.currentLayer) {
    this._ensureContent();
    if (this.layers.length <= 1) { this._toast('Debe quedar al menos una capa.'); return false; }
    if (index < 0 || index >= this.layers.length) return false;
    const [removed] = this.layers.splice(index, 1);
    for (const t of this.timelines) for (const f of t.frames) f.cels.splice(index, 1);
    this.currentLayer = Math.max(0, Math.min(index, this.layers.length - 1));
    this._refresh();
    this._toast(`Capa eliminada: ${removed.name}.`);
    this._changed('Galería: borrar capa');
    return true;
  }

  setLayerVisible(index, visible) {
    const layer = this.layers[index];
    if (!layer) return false;
    layer.visible = !!visible;
    this._refresh();
    this._changed('Galería: visibilidad de capa');
    return true;
  }

  setLayerOpacity(index, opacity, options = {}) {
    const layer = this.layers[index];
    if (!layer) return false;
    layer.opacity = Math.round(clamp01(opacity) * 100) / 100;
    if (options.refresh === false) {
      this._renderCanvas();
      this._renderFrames();
      if (!this.playing) this._renderPreview();
    } else this._refresh();
    this._changed('Galería: opacidad de capa', `gallery:opacity:${index}`);
    return true;
  }

  renameLayer(index, name) {
    const layer = this.layers[index];
    if (!layer) return false;
    const v = String(name ?? '').trim().slice(0, 24);
    if (!v) return false;
    layer.name = v;
    this._changed('Galería: renombrar capa', `gallery:rename:${index}`);
    return true;
  }

  // ---------- Huesos y pesos ----------
  selectBone(index) {
    this.currentBone = index >= 0 && index < this.bones.length ? index : (this.bones.length ? 0 : -1);
    this._refreshBones();
    this._renderCanvas();
    if (!this.playing) this._renderPreview();
  }

  addBone() {
    this._ensureContent();
    const id = this._uid('bone', this.bones);
    const bone = {
      id,
      name: `Hueso ${this.bones.length + 1}`,
      x: (this.width - 1) / 2,
      y: (this.height - 1) / 2,
      angle: 0,
      length: 6,
      weights: new Float32Array(this.width * this.height),
    };
    this.bones.push(bone);
    this.currentBone = this.bones.length - 1;
    this.tool = 'weight';
    this._refresh();
    this._toast(`Hueso añadido: ${bone.name}. Pinta sus pesos en el lienzo.`);
    this._changed('Galería: añadir hueso');
    return bone;
  }

  deleteBone(index = this.currentBone) {
    if (index < 0 || index >= this.bones.length) return false;
    const [removed] = this.bones.splice(index, 1);
    for (const t of this.timelines) {
      for (const f of t.frames) {
        if (f.pose && Object.prototype.hasOwnProperty.call(f.pose, removed.id)) delete f.pose[removed.id];
      }
    }
    this.currentBone = this.bones.length ? Math.max(0, Math.min(index, this.bones.length - 1)) : -1;
    this._refresh();
    this._toast(`Hueso eliminado: ${removed.name}.`);
    this._changed('Galería: borrar hueso');
    return true;
  }

  setBoneRest(index, patch = {}) {
    const bone = this.bones[index];
    if (!bone) return false;
    if (patch.name !== undefined) {
      const v = String(patch.name).trim().slice(0, 24);
      if (v) bone.name = v;
    }
    if (patch.x !== undefined) bone.x = clampNum(patch.x, -this.width, this.width * 2, bone.x);
    if (patch.y !== undefined) bone.y = clampNum(patch.y, -this.height, this.height * 2, bone.y);
    if (patch.angle !== undefined) bone.angle = ((clampNum(patch.angle, -720, 720, bone.angle) % 360) + 360) % 360;
    if (patch.length !== undefined) bone.length = clampNum(patch.length, 1, 64, bone.length);
    this._renderCanvas();
    if (!this.playing) this._renderPreview();
    this._changed('Galería: editar hueso', `gallery:bonerest:${index}`);
    return true;
  }

  _poseFor(frame, boneId, create = false) {
    if (!frame.pose || typeof frame.pose !== 'object') frame.pose = {};
    let p = frame.pose[boneId];
    if (!p && create) { p = { dx: 0, dy: 0, da: 0 }; frame.pose[boneId] = p; }
    return p || null;
  }

  setBonePose(boneIndex = this.currentBone, patch = {}) {
    const bone = this.bones[boneIndex];
    const frame = this.frames[this.current];
    if (!bone || !frame) return false;
    const cur = this._poseFor(frame, bone.id, true);
    if (patch.dx !== undefined) cur.dx = clampNum(patch.dx, -16, 16, cur.dx || 0);
    if (patch.dy !== undefined) cur.dy = clampNum(patch.dy, -16, 16, cur.dy || 0);
    if (patch.da !== undefined) cur.da = clampNum(patch.da, -180, 180, cur.da || 0);
    if (!cur.dx && !cur.dy && !cur.da) delete frame.pose[bone.id];
    if (!this.playing) this._renderPreview();
    this._changed('Galería: pose de hueso', `gallery:pose:${boneIndex}`);
    return true;
  }

  resetPose(boneIndex = this.currentBone) {
    const frame = this.frames[this.current];
    if (!frame) return false;
    const bone = this.bones[boneIndex];
    if (bone) delete frame.pose[bone.id];
    else frame.pose = {};
    if (!this.playing) this._renderPreview();
    this._refreshBones();
    this._changed('Galería: pose a reposo');
    return true;
  }

  // ---------- Timelines (clips) ----------
  selectTimeline(index) {
    if (index < 0 || index >= this.timelines.length) return false;
    this.currentTimeline = index;
    this.current = 0;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = 0;
    this.undo = [];
    this.redo = [];
    this._refresh();
    return true;
  }

  addTimeline(name = null) {
    this._ensureContent();
    const id = this._uid('timeline', this.timelines);
    const timeline = {
      id,
      name: String(name || `Timeline ${this.timelines.length + 1}`).slice(0, 24),
      fps: 6,
      frames: [this._makeFrame()],
    };
    this.timelines.push(timeline);
    this.currentTimeline = this.timelines.length - 1;
    this.current = 0;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = 0;
    this.undo = [];
    this.redo = [];
    this._refresh();
    this._toast(`Timeline añadido: ${timeline.name}.`);
    this._changed('Galería: añadir timeline');
    return timeline;
  }

  deleteTimeline(index = this.currentTimeline) {
    if (this.timelines.length <= 1) { this._toast('Debe quedar al menos un timeline.'); return false; }
    if (index < 0 || index >= this.timelines.length) return false;
    const [removed] = this.timelines.splice(index, 1);
    this.currentTimeline = Math.max(0, Math.min(index, this.timelines.length - 1));
    this.current = 0;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = 0;
    this.undo = [];
    this.redo = [];
    this._refresh();
    this._toast(`Timeline eliminado: ${removed.name}.`);
    this._changed('Galería: borrar timeline');
    return true;
  }

  setTimelineFps(fps) {
    const timeline = this.timelines[this.currentTimeline];
    if (!timeline) return false;
    timeline.fps = Math.round(clampNum(fps, 1, 24, timeline.fps || 6));
    this._refreshAnimStatus();
    this._changed('Galería: FPS del timeline', `gallery:fps:${this.currentTimeline}`);
    return true;
  }

  play() {
    const timeline = this.timelines[this.currentTimeline];
    if (!timeline || !timeline.frames.length) return false;
    this.playing = true;
    this.previewTime = 0;
    this.previewFrame = this.current;
    this._refreshPlayButton();
    this._refreshAnimStatus();
    this._renderPreview();
    return true;
  }

  stop() {
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = this.current;
    this._refreshPlayButton();
    this._refreshAnimStatus();
    this._renderPreview();
    return true;
  }

  // Avanza la vista previa de la animación (llamado desde Studio.frame).
  frame(dt = 0) {
    if (!this.playing) return false;
    const timeline = this.timelines[this.currentTimeline];
    if (!timeline || !timeline.frames.length) { this.playing = false; return false; }
    const fps = Math.max(1, Math.min(24, Number(timeline.fps) || 6));
    this.previewTime += Math.max(0, Math.min(0.25, Number(dt) || 0));
    let idx = Math.floor(this.previewTime * fps);
    if (idx >= timeline.frames.length) {
      const loops = Math.floor(idx / timeline.frames.length);
      this.previewTime -= (loops * timeline.frames.length) / fps;
      idx = Math.floor(this.previewTime * fps);
    }
    idx = Math.max(0, Math.min(timeline.frames.length - 1, idx));
    if (idx !== this.previewFrame) {
      this.previewFrame = idx;
      this._renderPreview();
      this._refreshAnimStatus();
    }
    return true;
  }

  // ---------- Deformación por huesos y pesos ----------
  _boneOffset(x, y, frame, bones) {
    const px = x, py = y;
    let sumW = 0;
    let ox = 0;
    let oy = 0;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      const w = bone.weights ? bone.weights[y * this.width + x] : 0;
      if (!w || w <= 0) continue;
      sumW += w;
      const p = frame.pose ? frame.pose[bone.id] : null;
      if (!p || (!p.dx && !p.dy && !p.da)) continue;
      const rad = (Number(bone.angle) || 0) * Math.PI / 180;
      const prad = rad + (Number(p.da) || 0) * Math.PI / 180;
      const vx = px - bone.x;
      const vy = py - bone.y;
      const cosR = Math.cos(-rad), sinR = Math.sin(-rad);
      const rx = vx * cosR - vy * sinR;
      const ry = vx * sinR + vy * cosR;
      const cosP = Math.cos(prad), sinP = Math.sin(prad);
      const nx = rx * cosP - ry * sinP + bone.x + (Number(p.dx) || 0);
      const ny = rx * sinP + ry * cosP + bone.y + (Number(p.dy) || 0);
      ox += w * (nx - px);
      oy += w * (ny - py);
    }
    if (sumW <= 0) return null;
    return { dx: ox / sumW, dy: oy / sumW };
  }

  _frameOffsets(frame) {
    if (!frame || !frame.pose || !Object.keys(frame.pose).length || !this.bones.length) return null;
    const n = this.width * this.height;
    const out = new Float32Array(n * 2);
    let any = false;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const off = this._boneOffset(x, y, frame, this.bones);
        if (off && (off.dx || off.dy)) {
          const i = (y * this.width + x) * 2;
          out[i] = off.dx;
          out[i + 1] = off.dy;
          any = true;
        }
      }
    }
    return any ? out : null;
  }

  // Dibuja un fotograma en un canvas: capas visibles con su opacidad y, si
  // corresponde, píxeles deformados por la pose y los pesos de los huesos.
  _drawFrame(ctx, frame, options = {}) {
    if (!ctx || !frame) return;
    const scale = options.scale || 1;
    const offX = options.offX || 0;
    const offY = options.offY || 0;
    const gap = options.gap || 0;
    const offsets = options.pose !== false ? this._frameOffsets(frame) : null;
    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li];
      if (!layer || layer.visible === false) continue;
      const alpha = clamp01(layer.opacity === undefined ? 1 : layer.opacity);
      if (alpha <= 0) continue;
      ctx.globalAlpha = alpha;
      const cel = frame.cels ? frame.cels[li] : null;
      if (!cel) continue;
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          const v = cel[y * this.width + x];
          if (!v) continue;
          let gx = x, gy = y;
          if (offsets) {
            const i = (y * this.width + x) * 2;
            const dx = offsets[i], dy = offsets[i + 1];
            if (dx || dy) {
              gx += options.snap ? Math.round(dx) : dx;
              gy += options.snap ? Math.round(dy) : dy;
            }
          }
          ctx.fillStyle = this.palette[v - 1] || '#ffffff';
          ctx.fillRect(offX + gx * scale, offY + gy * scale, scale + gap, scale + gap);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  _toast(msg) { this.onToast(msg); }

  _changed(label, coalesceKey = '') {
    if (typeof this.onChange === 'function') this.onChange(label, coalesceKey || '');
  }

  _drawTemplate(frame, name) {
    const w = this.width, h = this.height;
    const set = (x, y, c) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      frame[y * w + x] = c;
    };
    const rect = (x, y, rw, rh, c) => { for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) set(xx, yy, c); };
    const ell = (cx, cy, rx, ry, c) => {
      for (let y2 = -Math.ceil(ry); y2 <= Math.ceil(ry); y2++) {
        for (let x2 = -Math.ceil(rx); x2 <= Math.ceil(rx); x2++) {
          if ((x2 * x2) / (rx * rx) + (y2 * y2) / (ry * ry) <= 1) set(cx + x2, cy + y2, c);
        }
      }
    };
    if (name === 'slime') {
      ell(8, 9, 6, 5, 14); ell(8, 9, 5, 4, 14); ell(7, 7, 3, 2, 10);
      rect(5, 8, 2, 3, 3); rect(10, 8, 2, 3, 3); rect(6, 9, 1, 2, 1); rect(11, 9, 1, 2, 1);
      rect(7, 12, 3, 1, 5); rect(4, 14, 9, 1, 5);
      set(2, 5, 8); set(14, 5, 8); set(3, 4, 9); set(13, 4, 9);
    } else if (name === 'tree') {
      rect(7, 9, 3, 6, 5); rect(8, 9, 1, 6, 6); rect(6, 14, 5, 1, 5);
      ell(8, 6, 5, 4, 7); ell(7, 5, 4, 3, 8); ell(5, 7, 3, 3, 8); ell(11, 7, 3, 3, 8);
      rect(5, 3, 2, 2, 9); rect(10, 3, 2, 2, 9); rect(8, 2, 2, 2, 9); rect(7, 7, 2, 1, 9);
    } else if (name === 'sword') {
      rect(3, 12, 5, 2, 5); rect(6, 10, 2, 4, 13); rect(7, 2, 2, 9, 4); rect(8, 3, 1, 8, 11);
      rect(9, 1, 1, 3, 4); set(11, 2, 13);
    } else if (name === 'house') {
      rect(3, 8, 10, 6, 5); rect(4, 8, 8, 2, 6); rect(6, 11, 3, 3, 1); rect(10, 10, 2, 2, 10);
      for (let i = 0; i < 6; i++) rect(8 - i, 7 - i, i * 2 + 1, 1, 12);
      rect(12, 4, 2, 3, 3); rect(12, 3, 2, 1, 4);
    } else if (name === 'player') {
      rect(6, 10, 4, 5, 10); rect(5, 14, 3, 2, 1); rect(9, 14, 3, 2, 1);
      rect(5, 5, 6, 5, 15); rect(4, 6, 2, 3, 15); rect(10, 6, 2, 3, 15);
      rect(6, 1, 4, 4, 1); rect(6, 2, 4, 2, 5); rect(7, 2, 2, 2, 3); rect(6, 4, 4, 1, 15);
      rect(8, 11, 1, 3, 13);
    } else if (name === 'heart') {
      const rows = [
        '..##.##..', '.#..#..#.', '##...#..#', '#........#', '#........#',
        '.#......#.', '..#....#..', '...#..#...', '....##....', '..........',
      ];
      for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (rows[y][x] === '#') {
        set(4 + x, 3 + y, 12); set(5 + x, 4 + y, 12);
      }
      rect(5, 5, 2, 2, 11);
    } else if (name === 'flower') {
      rect(7, 9, 2, 6, 8); rect(5, 11, 3, 1, 9); rect(9, 12, 3, 1, 9);
      ell(8, 6, 4, 3, 12); ell(8, 6, 2, 2, 13); rect(7, 6, 3, 2, 9);
    } else if (name === 'star') {
      const rows = ['.......#.......', '.......#.......', '......###......', '.....#####.....', '#############', '..###########..', '...#########...', '....#######....', '...####.####...', '..###....###..'];
      for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (rows[y][x] === '#') set(x, y + 3, 13);
    } else if (name === 'mushroom') {
      rect(7, 9, 2, 5, 3); rect(6, 14, 4, 1, 4); ell(8, 6, 5, 4, 12); ell(6, 5, 2, 1, 13);
      rect(4, 7, 2, 1, 4); rect(11, 6, 2, 1, 4); rect(8, 3, 2, 1, 13);
    }
  }

  generate(template) {
    this._ensureContent();
    this._pushUndo();
    const layer = this.layers[this.currentLayer];
    if (layer && layer.visible === false) layer.visible = true;
    const cel = this._rawCel();
    cel.fill(0);
    this._drawTemplate(cel, template);
    this._refresh();
    this._toast(`Plantilla pixel aplicada: ${template}.`);
    this._changed(`Galería: plantilla ${template}`);
  }

  onPointer(e, down) {
    if (!this.canvas) return;
    const p = localPointer(this.canvas, e.clientX, e.clientY);
    const r = this.canvas.getBoundingClientRect();
    const cw = Number(this.canvas.clientWidth) > 0 ? Number(this.canvas.clientWidth) : r.width;
    const ch = Number(this.canvas.clientHeight) > 0 ? Number(this.canvas.clientHeight) : r.height;
    const x = Math.floor((p.x / Math.max(1, cw)) * this.width);
    const y = Math.floor((p.y / Math.max(1, ch)) * this.height);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    if (down) this.paintAt(x, y);
    else if (e.buttons) this.paintAt(x, y);
  }

  // Los PNG se guardan una sola vez en atlasImports. Se muestran como recursos
  // independientes para no cuantizar el color ni redimensionar las celdas al
  // tamaño y la paleta del dibujo activo.
  setGridSheets(atlas, sheets, onUse) {
    this.gridSheets = sheets;
    this.gridAtlas = atlas;
    this.onUseGridFrame = onUse;
    this._renderGridSheets();
  }

  _renderGridSheets() {
    const root = this.dom?.root.querySelector('#pxSheets');
    if (!root) return;
    root.replaceChildren();
    for (const sheet of this.gridSheets || []) {
      const frames = sheet.frameNames.map((name) => this.gridAtlas.frames[name]).filter(Boolean);
      const section = document.createElement('section');
      section.className = 'px-section px-sheets';
      const title = document.createElement('h4');
      title.textContent = `${sheet.grid.prefix} · ${frames.length} frames`;
      const cells = document.createElement('div');
      cells.className = 'sheet-cells';
      const use = document.createElement('button');
      use.type = 'button';
      use.className = 'btn accent small';
      use.textContent = 'Crear sprite en el juego';
      let selected;
      // Cada frame se recorta de su propia página del atlas (los frames
      // importados pueden repartirse entre varias páginas).
      const sourceFor = (frame) => (
        this.gridAtlas && typeof this.gridAtlas.frameCanvas === 'function'
          ? this.gridAtlas.frameCanvas(frame)
          : this.gridAtlas.canvas
      );
      renderSpriteCells(cells, sourceFor, frames, sheet.grid.columns, (name) => { selected = name; });
      use.addEventListener('click', () => this.onUseGridFrame(selected));
      section.append(title, cells, use);
      root.appendChild(section);
    }
  }

  mount(container, options = {}) {
    if (!container) return;
    this.onSaveProject = options.onSaveProject || this.onSaveProject;
    this.onUseInUI = options.onUseInUI || this.onUseInUI;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = this.current;
    const palette = this.palette.map((c, i) => `<button type="button" class="px-swatch" data-pxcolor="${i + 1}" style="background:${c}" aria-label="Color ${i + 1}" data-focusable></button>`).join('');
    container.innerHTML = `
      <div class="pixel-gallery">
        <div id="pxSheets"></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small px-tool" data-pxtool="pencil" data-focusable>Lápiz</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="eraser" data-focusable>Borrador</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="bucket" data-focusable>Balde</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="pick" data-focusable>Gotero</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="weight" data-focusable>Peso</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="wand" data-focusable>Varita</button>
        </div>
        <div class="field-row"><label for="pxWandTol">Tolerancia de la varita</label><input type="range" id="pxWandTol" min="0" max="255" step="1" value="${this.wandTolerance}"><span class="muted" id="pxWandTolLabel">${this.wandTolerance}</span></div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="pxUndo" data-focusable>↶</button>
          <button type="button" class="btn ghost small" id="pxRedo" data-focusable>↷</button>
          <button type="button" class="btn ghost small" id="pxMirror" data-focusable>Espejo: off</button>
          <button type="button" class="btn ghost small" id="pxClear" data-focusable>Limpiar</button>
        </div>
        <div class="px-stage-wrap"><canvas id="pxCanvas" width="320" height="320" class="px-canvas" aria-label="Lienzo pixel art"></canvas></div>
        <p class="muted" id="pxModeHint"></p>
        <div id="pxFrames" class="px-frames"></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="pxNew" data-focusable>+ Fotograma</button><button type="button" class="btn ghost small" id="pxDup" data-focusable>Duplicar</button><button type="button" class="btn ghost small" id="pxDel" data-focusable>Borrar</button></div>
        <div class="field-row"><label>Plantilla</label><select id="pxTemplate"><option value="slime">Limo</option><option value="tree">Árbol</option><option value="sword">Espada</option><option value="house">Casa</option><option value="player">Personaje</option><option value="heart">Corazón</option><option value="flower">Flor</option><option value="star">Estrella</option><option value="mushroom">Hongo</option></select></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="pxGen" data-focusable>Generar plantilla</button></div>
        <div id="pxPalette" class="px-palette">${palette}</div>

        <div class="px-section">
          <h4>Capas</h4>
          <div id="pxLayers" class="px-layers"></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="pxLayerAdd" data-focusable>+ Capa</button>
            <button type="button" class="btn ghost small" id="pxLayerDup" data-focusable>Duplicar capa</button>
            <button type="button" class="btn ghost small" id="pxLayerDel" data-focusable>Borrar capa</button>
          </div>
        </div>

        <div class="px-section">
          <h4>Timelines</h4>
          <div class="field-row"><label>Timeline</label><select id="pxTimeline" aria-label="Timeline del sprite"></select></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="pxTimelineAdd" data-focusable>+ Timeline</button>
            <button type="button" class="btn ghost small" id="pxTimelineDel" data-focusable>Borrar timeline</button>
          </div>
          <div class="field-row"><label>FPS</label><input type="number" id="pxFps" min="1" max="24" step="1" value="6"></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="pxPlay" data-focusable>Reproducir</button>
            <span class="muted" id="pxAnimStatus"></span>
          </div>
          <div class="px-preview-wrap"><canvas id="pxPreview" class="px-preview" width="160" height="160" aria-label="Vista previa de la animación"></canvas></div>
        </div>

        <div class="px-section">
          <h4>Huesos y pesos</h4>
          <div class="field-row"><label>Hueso</label><select id="pxBoneSel" aria-label="Hueso"></select></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="pxBoneAdd" data-focusable>+ Hueso</button>
            <button type="button" class="btn ghost small" id="pxBoneDel" data-focusable>Borrar hueso</button>
          </div>
          <div class="editor-grid">
            <div class="field-row"><label>X</label><input type="number" id="pxBoneX" step="0.5"></div>
            <div class="field-row"><label>Y</label><input type="number" id="pxBoneY" step="0.5"></div>
            <div class="field-row"><label>Ángulo</label><input type="number" id="pxBoneAngle" step="1" min="0" max="359"></div>
            <div class="field-row"><label>Largo</label><input type="number" id="pxBoneLen" step="1" min="1" max="64"></div>
          </div>
          <div class="field-row"><label>Peso</label><input type="range" id="pxWeightVal" min="0" max="100" step="1" value="100"></div>
          <span class="muted" id="pxWeightValLabel"></span>
          <div class="editor-grid">
            <div class="field-row"><label>Pose ΔX</label><input type="number" id="pxPoseDx" step="0.5" min="-16" max="16"></div>
            <div class="field-row"><label>Pose ΔY</label><input type="number" id="pxPoseDy" step="0.5" min="-16" max="16"></div>
            <div class="field-row"><label>Pose ΔÁng</label><input type="number" id="pxPoseDa" step="1" min="-180" max="180"></div>
          </div>
          <div class="tool-row"><button type="button" class="btn ghost small" id="pxPoseReset" data-focusable>Pose a reposo</button></div>
          <p class="muted">La pose se aplica al fotograma actual del timeline; los pesos se pintan por píxel para el hueso activo.</p>
        </div>

        <div class="tool-row">
          <button type="button" class="btn ghost small" id="pxSave" data-focusable>Guardar en proyecto</button>
          <button type="button" class="btn ghost small" id="pxExport" data-focusable>Exportar PNG</button>
          <button type="button" class="btn ghost small" id="pxExportAnim" data-focusable>Exportar timeline PNG</button>
        </div>
        <p class="muted">Pinta en la rejilla; capas, huesos con pesos y timelines se guardan en el proyecto Void2D.</p>
      </div>
    `;
    const q = (sel) => container.querySelector(sel);
    const preview = q('#pxPreview');
    this.dom = {
      root: container,
      canvas: q('#pxCanvas'),
      frames: q('#pxFrames'),
      layers: q('#pxLayers'),
      paletteBox: q('#pxPalette'),
      boneSel: q('#pxBoneSel'),
      boneX: q('#pxBoneX'),
      boneY: q('#pxBoneY'),
      boneAngle: q('#pxBoneAngle'),
      boneLen: q('#pxBoneLen'),
      poseDx: q('#pxPoseDx'),
      poseDy: q('#pxPoseDy'),
      poseDa: q('#pxPoseDa'),
      poseReset: q('#pxPoseReset'),
      weightRange: q('#pxWeightVal'),
      weightLabel: q('#pxWeightValLabel'),
      wandTol: q('#pxWandTol'),
      wandTolLabel: q('#pxWandTolLabel'),
      preview,
      timelineSel: q('#pxTimeline'),
      fps: q('#pxFps'),
      play: q('#pxPlay'),
      animStatus: q('#pxAnimStatus'),
      modeHint: q('#pxModeHint'),
    };
    if (preview) {
      const dpr = Math.max(1, Math.min(2, Number(globalThis.devicePixelRatio) || 1));
      preview.width = 160 * dpr;
      preview.height = 160 * dpr;
      preview.style.maxWidth = '160px';
    }
    this.canvas = this.dom.canvas;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.canvas.setPointerCapture) { try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ } }
        this.onPointer(e, true);
      });
      this.canvas.addEventListener('pointermove', (e) => { if (e.buttons) this.onPointer(e, false); });
      this.canvas.addEventListener('pointerup', (e) => { this.onPointer(e, false); });
    }
    for (const b of container.querySelectorAll('[data-pxtool]')) b.addEventListener('click', () => this.setTool(b.dataset.pxtool));
    for (const b of container.querySelectorAll('[data-pxcolor]')) b.addEventListener('click', () => this.setColor(Number(b.dataset.pxcolor)));
    q('#pxUndo')?.addEventListener('click', () => this.undoLast());
    q('#pxRedo')?.addEventListener('click', () => this.redoLast());
    q('#pxMirror')?.addEventListener('click', () => { this.mirror = !this.mirror; this._refreshTools(); });
    q('#pxClear')?.addEventListener('click', () => this.clearFrame());
    q('#pxNew')?.addEventListener('click', () => this.addFrame());
    q('#pxDup')?.addEventListener('click', () => this.duplicateFrame());
    q('#pxDel')?.addEventListener('click', () => this.deleteFrame());
    q('#pxGen')?.addEventListener('click', () => this.generate(q('#pxTemplate')?.value || 'slime'));
    q('#pxLayerAdd')?.addEventListener('click', () => this.addLayer());
    q('#pxLayerDup')?.addEventListener('click', () => this.duplicateLayer());
    q('#pxLayerDel')?.addEventListener('click', () => this.deleteLayer());
    q('#pxTimelineAdd')?.addEventListener('click', () => this.addTimeline());
    q('#pxTimelineDel')?.addEventListener('click', () => this.deleteTimeline());
    this.dom.timelineSel?.addEventListener('change', () => this.selectTimeline(Number(this.dom.timelineSel.value)));
    this.dom.fps?.addEventListener('input', () => this.setTimelineFps(this.dom.fps.value));
    this.dom.fps?.addEventListener('change', () => { this.setTimelineFps(this.dom.fps.value); this._renderTimelines(); });
    this.dom.play?.addEventListener('click', () => { if (this.playing) this.stop(); else this.play(); });
    q('#pxBoneAdd')?.addEventListener('click', () => this.addBone());
    q('#pxBoneDel')?.addEventListener('click', () => this.deleteBone());
    this.dom.boneSel?.addEventListener('change', () => this.selectBone(Number(this.dom.boneSel.value)));
    const bindRest = (el, key) => {
      el?.addEventListener('input', () => this.setBoneRest(this.currentBone, { [key]: el.value }));
      el?.addEventListener('change', () => { this.setBoneRest(this.currentBone, { [key]: el.value }); this._refreshBones(); });
    };
    bindRest(this.dom.boneX, 'x');
    bindRest(this.dom.boneY, 'y');
    bindRest(this.dom.boneAngle, 'angle');
    bindRest(this.dom.boneLen, 'length');
    const bindPose = (el, key) => {
      el?.addEventListener('input', () => this.setBonePose(this.currentBone, { [key]: el.value }));
      el?.addEventListener('change', () => { this.setBonePose(this.currentBone, { [key]: el.value }); this._refreshBones(); });
    };
    bindPose(this.dom.poseDx, 'dx');
    bindPose(this.dom.poseDy, 'dy');
    bindPose(this.dom.poseDa, 'da');
    this.dom.poseReset?.addEventListener('click', () => this.resetPose());
    this.dom.weightRange?.addEventListener('input', () => this.setWeightValue(this.dom.weightRange.value));
    this.dom.wandTol?.addEventListener('input', () => this.setWandTolerance(this.dom.wandTol.value));
    q('#pxSave')?.addEventListener('click', () => {
      if (this.onSaveProject) this.onSaveProject();
      else this._toast('Proyecto guardado en este navegador.');
    });
    q('#pxExport')?.addEventListener('click', () => this.downloadPNG());
    q('#pxExportAnim')?.addEventListener('click', () => this.downloadTimelinePNG());
    this._renderGridSheets();
    this._refresh();
  }

  _refresh() {
    if (!this.dom || !this.ctx) return;
    this._ensureContent();
    this._refreshTools();
    this._refreshPalette();
    this._renderCanvas();
    this._renderFrames();
    this._renderLayers();
    this._renderTimelines();
    this._refreshBones();
    this._refreshPlayButton();
    this._renderPreview();
    this._refreshAnimStatus();
  }

  _redrawCanvasData() {
    this._ensureContent();
    this._renderCanvas();
    this._renderFrames();
    if (!this.playing) this._renderPreview();
    this._refreshAnimStatus();
  }

  _refreshTools() {
    if (!this.dom) return;
    const root = this.dom.root;
    for (const b of root.querySelectorAll('[data-pxtool]')) b.classList.toggle('accent', b.dataset.pxtool === this.tool);
    const mirror = root.querySelector('#pxMirror');
    if (mirror) mirror.textContent = `Espejo: ${this.mirror ? 'on' : 'off'}`;
    const tolLabel = root.querySelector('#pxWandTolLabel');
    if (tolLabel) tolLabel.textContent = String(this.wandTolerance);
    this._refreshModeHint();
  }

  _refreshModeHint() {
    const el = this.dom?.modeHint;
    if (!el) return;
    if (this.tool === 'weight') {
      const bone = this.bones[this.currentBone];
      el.textContent = bone
        ? `Peso del hueso «${bone.name}» al ${Math.round(clamp01(this.weightValue) * 100)}%: pinta en el lienzo los píxeles que lo siguen.`
        : 'Añade un hueso (+ Hueso) para pintar pesos por píxel.';
    } else if (this.tool === 'wand') {
      el.textContent = `Varita (tolerancia ${this.wandTolerance}): toca un píxel para quitar el fondo conectado de ese color.`;
    } else {
      el.textContent = 'El lienzo edita el fotograma en reposo; la vista previa aplica la pose, los huesos y los pesos.';
    }
  }

  _refreshWeightLabel() {
    const el = this.dom?.weightLabel;
    if (el) el.textContent = `${Math.round(clamp01(this.weightValue) * 100)}% · pinta con la herramienta Peso`;
  }

  _refreshPlayButton() {
    if (this.dom?.play) this.dom.play.textContent = this.playing ? 'Detener' : 'Reproducir';
  }

  _refreshAnimStatus() {
    const el = this.dom?.animStatus;
    if (!el) return;
    const timeline = this.timelines[this.currentTimeline];
    const total = timeline ? timeline.frames.length : 1;
    const idx = this.playing ? this.previewFrame : this.current;
    el.textContent = `${this.playing ? 'Reproduciendo' : 'Detenido'} · fotograma ${Math.min(idx + 1, Math.max(1, total))}/${Math.max(1, total)} · ${timeline?.fps || 6} FPS`;
  }

  _refreshPalette() {
    if (!this.dom) return;
    for (const b of this.dom.root.querySelectorAll('[data-pxcolor]')) {
      b.classList.toggle('active', Number(b.dataset.pxcolor) === this.colorIndex);
    }
  }

  _renderLayers() {
    const wrap = this.dom?.layers;
    if (!wrap) return;
    wrap.innerHTML = '';
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      const row = document.createElement('div');
      row.className = `px-layer-row${i === this.currentLayer ? ' active' : ''}`;
      const visible = layer.visible !== false;
      const vis = document.createElement('button');
      vis.type = 'button';
      vis.className = `btn ghost small px-vis${visible ? '' : ' off'}`;
      vis.textContent = visible ? '●' : '○';
      vis.title = visible ? 'Ocultar capa' : 'Mostrar capa';
      vis.setAttribute('aria-label', `${visible ? 'Ocultar' : 'Mostrar'} ${layer.name}`);
      vis.dataset.focusable = '';
      vis.addEventListener('click', () => this.setLayerVisible(i, !visible));
      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'px-layer-name';
      name.textContent = layer.name;
      name.title = 'Seleccionar capa';
      name.dataset.focusable = '';
      name.addEventListener('click', () => this.selectLayer(i));
      const op = document.createElement('input');
      op.type = 'range';
      op.min = '0';
      op.max = '100';
      op.step = '1';
      op.value = String(Math.round(clamp01(layer.opacity) * 100));
      op.setAttribute('aria-label', `Opacidad de ${layer.name}`);
      const pct = document.createElement('span');
      pct.className = 'muted px-layer-pct';
      pct.textContent = `${op.value}%`;
      op.addEventListener('input', () => {
        this.setLayerOpacity(i, Number(op.value) / 100, { refresh: false });
        pct.textContent = `${op.value}%`;
      });
      row.append(vis, name, op, pct);
      wrap.appendChild(row);
    }
  }

  _renderTimelines() {
    const sel = this.dom?.timelineSel;
    if (!sel) return;
    sel.innerHTML = '';
    this.timelines.forEach((timeline, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = `${timeline.name} · ${timeline.frames.length} fot. · ${timeline.fps} FPS`;
      if (i === this.currentTimeline) o.selected = true;
      sel.appendChild(o);
    });
    if (this.dom.fps) this.dom.fps.value = String(this.timelines[this.currentTimeline]?.fps || 6);
  }

  _refreshBones() {
    const d = this.dom;
    if (!d) return;
    if (d.boneSel) {
      d.boneSel.innerHTML = '';
      if (!this.bones.length) {
        const o = document.createElement('option');
        o.value = '';
        o.textContent = 'Sin huesos';
        d.boneSel.appendChild(o);
      } else {
        this.bones.forEach((bone, i) => {
          const o = document.createElement('option');
          o.value = String(i);
          o.textContent = bone.name;
          if (i === this.currentBone) o.selected = true;
          d.boneSel.appendChild(o);
        });
      }
    }
    const bone = this.bones[this.currentBone];
    const frame = this.frames[this.current];
    const pose = bone && frame?.pose ? frame.pose[bone.id] : null;
    const setVal = (el, v) => { if (el) el.value = String(v); };
    setVal(d.boneX, bone ? bone.x : '');
    setVal(d.boneY, bone ? bone.y : '');
    setVal(d.boneAngle, bone ? bone.angle : '');
    setVal(d.boneLen, bone ? bone.length : '');
    setVal(d.poseDx, pose ? pose.dx : 0);
    setVal(d.poseDy, pose ? pose.dy : 0);
    setVal(d.poseDa, pose ? pose.da : 0);
    for (const el of [d.boneX, d.boneY, d.boneAngle, d.boneLen, d.poseDx, d.poseDy, d.poseDa, d.poseReset]) {
      if (el) el.disabled = !bone;
    }
    this._refreshWeightLabel();
    this._refreshModeHint();
  }

  _renderCanvas() {
    if (!this.dom || !this.ctx) return;
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    const cell = W / this.width;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const even = (x + y) % 2 === 0;
        ctx.fillStyle = even ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.16)';
        ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
      }
    }
    const frame = this.frames[this.current];
    if (frame) {
      this._drawFrame(ctx, frame, { scale: cell, offX: 0, offY: 0, pose: false, gap: 0.3 });
    }
    if (this.tool === 'weight') {
      const bone = this.bones[this.currentBone];
      if (bone) {
        for (let y = 0; y < this.height; y++) {
          for (let x = 0; x < this.width; x++) {
            const w = bone.weights ? bone.weights[y * this.width + x] : 0;
            if (!w) continue;
            ctx.globalAlpha = Math.min(0.85, w * 0.8);
            ctx.fillStyle = '#ff9a3c';
            ctx.fillRect(x * cell, y * cell, cell + 0.3, cell + 0.3);
          }
        }
        ctx.globalAlpha = 1;
      }
      for (let i = 0; i < this.bones.length; i++) {
        const b = this.bones[i];
        const rad = (Number(b.angle) || 0) * Math.PI / 180;
        const len = Number(b.length) || 6;
        const x0 = (Number(b.x) + 0.5) * cell;
        const y0 = (Number(b.y) + 0.5) * cell;
        const x1 = (Number(b.x) + Math.cos(rad) * len + 0.5) * cell;
        const y1 = (Number(b.y) + Math.sin(rad) * len + 0.5) * cell;
        const current = i === this.currentBone;
        ctx.strokeStyle = current ? '#ffd27d' : 'rgba(120,220,255,.65)';
        ctx.lineWidth = current ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.fillStyle = current ? '#ffd27d' : 'rgba(120,220,255,.85)';
        ctx.beginPath();
        ctx.arc(x0, y0, Math.max(2, cell * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = 'rgba(153,202,177,.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= this.width; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell + 0.5, 0); ctx.lineTo(i * cell + 0.5, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell + 0.5); ctx.lineTo(W, i * cell + 0.5); ctx.stroke();
    }
  }

  _renderFrames() {
    const wrap = this.dom?.frames;
    if (!wrap) return;
    wrap.innerHTML = '';
    this.frames.forEach((frame, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `px-frame${i === this.current ? ' active' : ''}`;
      b.dataset.pxframe = String(i);
      b.setAttribute('aria-label', `Fotograma ${i + 1}`);
      b.dataset.focusable = '';
      const c = document.createElement('canvas');
      c.width = this.width;
      c.height = this.height;
      const ctx = c.getContext('2d');
      if (ctx) this._drawFrame(ctx, frame, { scale: 1, offX: 0, offY: 0, pose: false });
      b.appendChild(c);
      b.addEventListener('click', () => this.selectFrame(i));
      wrap.appendChild(b);
    });
  }

  _renderPreview() {
    const cv = this.dom?.preview;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const W = cv.width, H = cv.height;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    const cell = Math.min(W / this.width, H / this.height);
    const offX = (W - cell * this.width) / 2;
    const offY = (H - cell * this.height) / 2;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.16)';
        ctx.fillRect(offX + x * cell, offY + y * cell, cell + 0.4, cell + 0.4);
      }
    }
    const timeline = this.timelines[this.currentTimeline];
    if (!timeline || !timeline.frames.length) return;
    const idx = this.playing ? this.previewFrame : this.current;
    const frame = timeline.frames[Math.max(0, Math.min(timeline.frames.length - 1, idx))];
    if (!frame) return;
    this._drawFrame(ctx, frame, { scale: cell, offX, offY, pose: true, gap: 0.3 });
  }

  dataURLFor(frameIndex = this.current) {
    const frame = this.frames[frameIndex];
    if (!frame) return null;
    const c = document.createElement('canvas');
    c.width = this.width; c.height = this.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    this._drawFrame(ctx, frame, { scale: 1, offX: 0, offY: 0, pose: false });
    return c.toDataURL('image/png');
  }

  scaledDataURL(frameIndex = this.current, scale = this.exportScale, posed = true) {
    const frame = this.frames[frameIndex];
    if (!frame) return null;
    const s = Math.max(1, Math.min(32, Math.round(Number(scale) || this.exportScale)));
    const c = document.createElement('canvas');
    c.width = this.width * s; c.height = this.height * s;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    this._drawFrame(ctx, frame, { scale: s, offX: 0, offY: 0, pose: posed, snap: true });
    return c.toDataURL('image/png');
  }

  timelineCanvas(scale = this.exportScale) {
    const timeline = this.timelines[this.currentTimeline];
    if (!timeline || !timeline.frames.length) return null;
    const s = Math.max(1, Math.min(32, Math.round(Number(scale) || this.exportScale)));
    const c = document.createElement('canvas');
    c.width = this.width * s * timeline.frames.length;
    c.height = this.height * s;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    timeline.frames.forEach((frame, i) => {
      this._drawFrame(ctx, frame, { scale: s, offX: i * this.width * s, offY: 0, pose: true, snap: true });
    });
    return c;
  }

  timelineDataURL(scale = this.exportScale) {
    const c = this.timelineCanvas(scale);
    return c ? c.toDataURL('image/png') : null;
  }

  downloadPNG() {
    const url = this.scaledDataURL(this.current, this.exportScale, true);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `void2d-pixel-${this.current + 1}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this._toast('PNG exportado.');
  }

  downloadTimelinePNG() {
    const url = this.timelineDataURL(this.exportScale);
    if (!url) return;
    const timeline = this.timelines[this.currentTimeline];
    const slug = String(timeline?.id || 'timeline').replace(/[^a-z0-9_]+/gi, '_');
    const a = document.createElement('a');
    a.href = url;
    a.download = `void2d-${slug}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this._toast(`PNG de la animación exportado (${timeline?.frames.length || 0} fotogramas).`);
  }

  toJSON() {
    return {
      version: 2,
      width: this.width,
      height: this.height,
      current: this.current,
      currentLayer: this.currentLayer,
      currentTimeline: this.currentTimeline,
      currentBone: this.currentBone,
      palette: this.palette.slice(),
      layers: this.layers.map((l) => ({
        id: l.id,
        name: l.name,
        visible: l.visible !== false,
        opacity: Math.round(clamp01(l.opacity) * 100) / 100,
      })),
      timelines: this.timelines.map((t) => ({
        id: t.id,
        name: t.name,
        fps: Math.round(clampNum(t.fps, 1, 24, 6)),
        frames: t.frames.map((f) => ({
          cels: f.cels.map((cel) => celToHex(cel)),
          pose: clonePose(f.pose),
        })),
      })),
      bones: this.bones.map((b) => ({
        id: b.id,
        name: b.name,
        x: b.x,
        y: b.y,
        angle: b.angle,
        length: b.length,
        weights: weightsToHex(b.weights),
      })),
    };
  }

  fromJSON(data) {
    if (!data || typeof data !== 'object') return;
    const w = Math.max(4, Math.min(64, Math.round(Number(data.width) || this.width)));
    const h = Math.max(4, Math.min(64, Math.round(Number(data.height) || this.height)));
    this.width = w;
    this.height = h;
    const n = w * h;
    if (Array.isArray(data.palette) && data.palette.length) this.palette = data.palette.slice(0, 15);
    if (Array.isArray(data.layers) && data.layers.length) {
      this.layers = data.layers.slice(0, 16).map((l, i) => ({
        id: String((l && l.id) || `layer_${i + 1}`),
        name: String((l && l.name) || `Capa ${i + 1}`).slice(0, 24),
        visible: !(l && l.visible === false),
        opacity: Math.round(clamp01(l && l.opacity !== undefined ? l.opacity : 1) * 100) / 100,
      }));
    } else {
      this.layers = [{ id: 'layer_1', name: 'Capa 1', visible: true, opacity: 1 }];
    }
    this.bones = [];
    if (Array.isArray(data.bones)) {
      for (const b of data.bones) {
        if (!b || typeof b !== 'object') continue;
        const weights = new Float32Array(n);
        const raw = b.weights;
        if (typeof raw === 'string') {
          for (let i = 0; i < n && i * 2 < raw.length; i++) {
            weights[i] = clamp01((parseInt(raw.slice(i * 2, i * 2 + 2), 16) || 0) / 255);
          }
        } else if (Array.isArray(raw)) {
          for (let i = 0; i < n && i < raw.length; i++) weights[i] = clamp01(raw[i]);
        }
        this.bones.push({
          id: String(b.id || this._uid('bone', this.bones)),
          name: String(b.name || `Hueso ${this.bones.length + 1}`).slice(0, 24),
          x: clampNum(b.x, -w, w * 2, (w - 1) / 2),
          y: clampNum(b.y, -h, h * 2, (h - 1) / 2),
          angle: clampNum(b.angle, -720, 720, 0),
          length: clampNum(b.length, 1, 64, 6),
          weights,
        });
      }
    }
    const parseCels = (frameData) => {
      const cels = this.layers.map(() => this._blank());
      let rawCels = null;
      if (typeof frameData === 'string') rawCels = [frameData];
      else if (frameData && Array.isArray(frameData.cels)) rawCels = frameData.cels;
      else if (frameData && typeof frameData.hex === 'string') rawCels = [frameData.hex];
      if (rawCels) {
        for (let li = 0; li < cels.length && li < rawCels.length; li++) {
          cels[li] = hexToCel(rawCels[li], n);
        }
      }
      return cels;
    };
    const parsePose = (rawPose) => {
      const pose = {};
      if (!rawPose || typeof rawPose !== 'object') return pose;
      for (const [id, p] of Object.entries(rawPose)) {
        if (!p || typeof p !== 'object') continue;
        const dx = clampNum(p.dx, -16, 16, 0);
        const dy = clampNum(p.dy, -16, 16, 0);
        const da = clampNum(p.da, -180, 180, 0);
        if (dx || dy || da) pose[id] = { dx, dy, da };
      }
      return pose;
    };
    this.timelines = [];
    if (Array.isArray(data.timelines) && data.timelines.length) {
      for (const t of data.timelines) {
        if (!t || typeof t !== 'object') continue;
        const frames = Array.isArray(t.frames)
          ? t.frames.slice(0, 120).map((f) => ({ cels: parseCels(f), pose: parsePose(f && f.pose) }))
          : [];
        this.timelines.push({
          id: String(t.id || this._uid('timeline', this.timelines)),
          name: String(t.name || `Timeline ${this.timelines.length + 1}`).slice(0, 24),
          fps: Math.round(clampNum(t.fps, 1, 24, 6)),
          frames,
        });
      }
    } else if (Array.isArray(data.frames)) {
      const frames = data.frames.slice(0, 120).map((f) => ({ cels: parseCels(f), pose: {} }));
      this.timelines.push({ id: 'timeline_1', name: 'Timeline 1', fps: 6, frames });
    }
    const boneIds = new Set(this.bones.map((b) => b.id));
    for (const t of this.timelines) {
      for (const f of t.frames) {
        for (const id of Object.keys(f.pose)) if (!boneIds.has(id)) delete f.pose[id];
      }
    }
    this.currentTimeline = Math.max(0, Math.min(this.timelines.length - 1, Math.round(Number(data.currentTimeline) || 0)));
    const activeFrames = this.timelines[this.currentTimeline] ? this.timelines[this.currentTimeline].frames.length : 0;
    this.current = Math.max(0, Math.min(Math.max(0, activeFrames - 1), Math.round(Number(data.current) || 0)));
    this.currentLayer = Math.max(0, Math.min(this.layers.length - 1, Math.round(Number(data.currentLayer) || 0)));
    this.currentBone = this.bones.length ? Math.max(0, Math.min(this.bones.length - 1, Math.round(Number(data.currentBone) || 0))) : -1;
    this.playing = false;
    this.previewTime = 0;
    this.previewFrame = this.current;
    this.undo = [];
    this.redo = [];
    this._ensureContent();
    this._refresh();
  }

  refitForDock() {
    if (this.canvas) {
      const size = Math.min(300, this.canvas.parentElement?.clientWidth || 300);
      this.canvas.width = Math.max(160, size);
      this.canvas.height = this.canvas.width;
      this._renderCanvas();
    }
  }
}
