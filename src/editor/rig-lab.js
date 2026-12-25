// Laboratorio visual de rigging y animación esquelética 2D de Void2D.
// Editor de huesos, pintado de pesos, IK, timeline Bézier, eventos y poses.
import { Skeleton, createDefaultSkeleton, QUANT } from '../animation/skeleton.js';
import { localPointer } from '../ui/orientation.js';
import { gridAtlas } from './importers.js';

export const RIG_BAKE_DIRECTIONS = Object.freeze({
  1: [{ name: 'base', angle: 0 }],
  4: [
    { name: 'down', angle: 0 },
    { name: 'left', angle: Math.PI / 2 },
    { name: 'up', angle: Math.PI },
    { name: 'right', angle: -Math.PI / 2 },
  ],
  8: [
    { name: 'down', angle: 0 },
    { name: 'down_left', angle: Math.PI / 4 },
    { name: 'left', angle: Math.PI / 2 },
    { name: 'up_left', angle: (Math.PI * 3) / 4 },
    { name: 'up', angle: Math.PI },
    { name: 'up_right', angle: -(Math.PI * 3) / 4 },
    { name: 'right', angle: -Math.PI / 2 },
    { name: 'down_right', angle: -Math.PI / 4 },
  ],
});

export function rigBakeDirections(count) {
  const n = Number(count);
  return RIG_BAKE_DIRECTIONS[n === 4 || n === 8 ? n : 1];
}

function bakePrefix(text) {
  const slug = String(text || 'rig')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  const value = slug || 'rig';
  return /^[a-z_]/.test(value) ? value : `rig_${value}`;
}

function rotatePoint(x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

const CANVAS_W = 360;
const CANVAS_H = 320;
const ORIGIN_X = 180;
const ORIGIN_Y = 196;

const clip2 = (v) => Math.max(0, Math.min(1, v));

function weightColor(w) {
  // azul (0) -> cian -> ámbar -> rojo (1)
  const t = clip2(w);
  const r = Math.round(40 + 215 * Math.max(0, t * 1.4 - 0.2));
  const g = Math.round(170 - 90 * Math.abs(t - 0.5) * 2);
  const b = Math.round(230 - 190 * t);
  return `rgb(${r},${g},${b})`;
}

function convexHull(points) {
  const pts = points.map((p) => ({ x: p.x, y: p.y })).sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

export class RigLab {
  constructor(options = {}) {
    this.options = options;
    this.audio = options.audio || null;
    this.skeleton = createDefaultSkeleton();
    this.mode = 'rig';
    this.selectedBoneId = this.skeleton.bones[0]?.id || null;
    this.selectedMeshId = this.skeleton.meshes[0]?.id || null;
    this.selectedConstraint = 0;
    this.clipName = this.skeleton.clips[0]?.name || 'attack';
    this.frame = 0;
    this.playing = false;
    this.loop = false;
    this.onion = false;
    this.brush = 1.0;
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.timeline = null;
    this.timelineCtx = null;
    this.active = false;
    this.solverMs = 0;
    this.drag = null;
    this.pointer = { x: 0, y: 0, inside: false };
    this.lastFrame = 0;
    this.mountedMode = 'rig';
    this._bound = {};
  }

  getSkeleton() { return this.skeleton; }

  applySkeleton(sk) {
    if (!sk) return;
    this.skeleton = sk;
    this.selectedBoneId = sk.bones.find((b) => !b.hidden)?.id || sk.bones[0]?.id || null;
    this.selectedMeshId = sk.meshes[0]?.id || null;
    this.selectedConstraint = 0;
    this.clipName = sk.clips[0]?.name || '';
    this.frame = 0;
    this.playing = false;
    this._refreshAll();
    this.mountedMode = this.mode;
    this.render();
  }

  exportJSON() {
    return JSON.stringify(this.skeleton.toJSON(), null, 2);
  }

  importJSON(text) {
    const sk = Skeleton.fromJSON(JSON.parse(text));
    this.applySkeleton(sk);
    return true;
  }

  importSpine(text) {
    const sk = Skeleton.fromSpineJSON(JSON.parse(text));
    sk.saveRestPose();
    this.applySkeleton(sk);
    return true;
  }

  importDragonBones(text) {
    const sk = Skeleton.fromDragonBonesJSON(JSON.parse(text));
    sk.saveRestPose();
    this.applySkeleton(sk);
    return true;
  }

  // Proyecto .probon: huesos, mallas, clips, eventos y poses del RigLab.
  toProjectJSON() {
    let skeleton = null;
    try { skeleton = JSON.parse(JSON.stringify(this.skeleton.toJSON())); }
    catch (err) { skeleton = this.skeleton.toJSON(); }
    return {
      version: 2,
      clip: this.clipName || '',
      skeleton,
    };
  }

  fromProjectJSON(data) {
    const raw = data && typeof data === 'object' ? (data.skeleton || data) : null;
    if (!raw || !Array.isArray(raw.bones) || !raw.bones.length) {
      this.resetProjectSkeleton();
      return false;
    }
    try {
      const sk = Skeleton.fromJSON(JSON.parse(JSON.stringify(raw)));
      if (!sk.bones.length) throw new Error('El esqueleto guardado no tiene huesos.');
      this.applySkeleton(sk);
      if (typeof data.clip === 'string' && sk.clipByName(data.clip)) this.clipName = data.clip;
      this.frame = Math.max(0, Math.min(this.frame, this.currentClip()?.duration || 0));
      if (this.dom) {
        this._refreshClipSelect();
        this._refreshAnimUi();
      }
      this.render();
      return true;
    } catch (err) {
      this.resetProjectSkeleton();
      return false;
    }
  }

  resetProjectSkeleton() {
    this.applySkeleton(createDefaultSkeleton());
    return true;
  }

  // Hornear el clip actual cuadro a cuadro en una hoja para la importación por
  // cuadrícula: una fila por dirección y una columna por fotograma.
  bakeSheet(options = {}) {
    if (typeof document === 'undefined') throw new Error('No hay lienzo para hornear la hoja.');
    const clip = options.clip || this.currentClip();
    if (!clip) throw new Error('No hay ningún clip para hornear.');
    const dirs = rigBakeDirections(options.directions ?? 1);
    const directions = dirs.length;
    const frameCount = Math.max(1, Math.floor(Number(clip.duration) || 1));
    const prefix = bakePrefix(options.prefix || `${this.skeleton.name || 'rig'}_${clip.name || 'clip'}`);
    const savedBones = this.skeleton.bones.map((b) => ({ id: b.id, x: b.x, y: b.y, rotation: b.rotation, scale: b.scale }));
    const savedClip = this.clipName;
    const savedFrame = this.frame;
    const savedPlaying = this.playing;
    const savedMode = this.mode;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    try {
      for (let f = 0; f < frameCount; f++) {
        this.skeleton.applyClip(clip, f);
        this.skeleton.updateFK();
        const pts = this._bakeArtPoints(this.skeleton);
        for (const dir of dirs) {
          for (const p of pts) {
            const r = rotatePoint(p.x, p.y, dir.angle);
            if (r.x < minX) minX = r.x;
            if (r.x > maxX) maxX = r.x;
            if (r.y < minY) minY = r.y;
            if (r.y > maxY) maxY = r.y;
          }
        }
      }
      if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
        minX = -32; minY = -32; maxX = 32; maxY = 32;
      }
      const pad = 4;
      const cellW = Math.max(8, Math.ceil(maxX - minX) + pad * 2);
      const cellH = Math.max(8, Math.ceil(maxY - minY) + pad * 2);
      const sheetW = cellW * frameCount;
      const sheetH = cellH * directions;
      if (sheetW > 16384 || sheetH > 16384 || sheetW * sheetH > 64 * 1024 * 1024) {
        throw new Error(`La hoja de ${sheetW}×${sheetH} es demasiado grande; acorta el clip o usa menos direcciones.`);
      }
      const canvas = document.createElement('canvas');
      canvas.width = sheetW;
      canvas.height = sheetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo crear el lienzo de la hoja.');
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, sheetW, sheetH);
      for (let row = 0; row < directions; row++) {
        const angle = dirs[row].angle;
        for (let f = 0; f < frameCount; f++) {
          this.skeleton.applyClip(clip, f);
          this.skeleton.updateFK();
          const cellX = f * cellW;
          const cellY = row * cellH;
          ctx.save();
          ctx.beginPath();
          ctx.rect(cellX, cellY, cellW, cellH);
          ctx.clip();
          ctx.translate(cellX + pad - minX, cellY + pad - minY);
          ctx.rotate(angle);
          this._drawBakedArt(ctx, this.skeleton);
          ctx.restore();
        }
      }
      const grid = { prefix, columns: frameCount, rows: directions, margin: 0, spacing: 0 };
      const json = gridAtlas(canvas, grid);
      const fps = Math.max(1, Math.min(60, Math.round(Number(clip.fps) || 12)));
      const animation = {
        name: clip.name || prefix,
        clip: clip.name || '',
        fps,
        loop: options.loop !== undefined ? !!options.loop : (!!clip.loop || !!this.loop),
        columns: frameCount,
        rows: directions,
        framesPerDirection: frameCount,
        directionCount: directions,
        directions: dirs.map((d) => d.name),
        events: (clip.events || []).map((e) => ({ frame: Number(e.frame) || 0, name: String(e.name || '') })),
        skeleton: this.skeleton.name || '',
        source: 'rig',
      };
      json.meta.animation = animation;
      const frameNames = json.frames.map((entry) => entry.filename);
      const imageDataURL = canvas.toDataURL('image/png');
      return {
        canvas,
        imageDataURL,
        dataUrl: imageDataURL,
        json,
        jsonText: JSON.stringify(json),
        grid,
        animation,
        frameNames,
        width: sheetW,
        height: sheetH,
        frameWidth: cellW,
        frameHeight: cellH,
        columns: frameCount,
        rows: directions,
        directions: dirs.map((d) => d.name),
        fps,
        clipName: clip.name || '',
        frameCount,
      };
    } finally {
      for (const saved of savedBones) {
        const bone = this.skeleton.byId.get(saved.id);
        if (!bone) continue;
        bone.x = saved.x; bone.y = saved.y; bone.rotation = saved.rotation; bone.scale = saved.scale;
      }
      this.clipName = savedClip;
      this.frame = savedFrame;
      this.playing = savedPlaying;
      this.mode = savedMode;
      this.skeleton.updateFK();
      if (this.mode === 'ik' || this.mode === 'anim') this.skeleton.solveIK();
      if (this.dom) {
        this._refreshAnimUi();
        this.render();
      }
    }
  }

  _bakeArtPoints(sk) {
    const pts = [];
    const push = (x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y }); };
    for (const mesh of sk.meshes) {
      const skinned = sk.skinnedMesh(mesh);
      for (const p of skinned) push(p.x, p.y);
    }
    for (const slot of sk.slots) {
      if (!slot.visible) continue;
      const g = sk.globals.get(slot.boneId);
      if (!g) continue;
      const local = [];
      if (slot.type === 'circle') {
        const r = Math.max(0, Number(slot.radius) || 0);
        local.push([-r, -r], [r, -r], [r, r], [-r, r]);
      } else if (slot.type === 'sword') {
        const len = slot.attachment === 'daga' ? slot.length * 0.55 : slot.length;
        local.push([-9, -6], [len + 2, -6], [len + 2, 6], [-9, 6]);
      } else {
        const w = Math.max(0, Number(slot.width) || 0) / 2;
        const h = Math.max(0, Number(slot.height) || 0) / 2;
        local.push([-w, -h], [w, -h], [w, h], [-w, h]);
      }
      const scale = Number(g.scale) || 1;
      const cos = Math.cos(g.rot), sin = Math.sin(g.rot);
      for (const [lx, ly] of local) {
        const sx = (lx + (Number(slot.offsetX) || 0)) * scale;
        const sy = (ly + (Number(slot.offsetY) || 0)) * scale;
        push(g.x + sx * cos - sy * sin, g.y + sx * sin + sy * cos);
      }
    }
    if (!pts.length) {
      for (const bone of sk.bones) {
        if (bone.hidden) continue;
        const g = sk.globals.get(bone.id);
        if (g) push(g.x, g.y);
        const tip = sk.boneTip(bone.id);
        push(tip.x, tip.y);
      }
    }
    return pts;
  }

  _drawBakedArt(ctx, sk) {
    for (const mesh of sk.meshes) {
      const skinned = sk.skinnedMesh(mesh);
      const hull = convexHull(skinned);
      if (hull.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(hull[0].x, hull[0].y);
      for (let i = 1; i < hull.length; i++) ctx.lineTo(hull[i].x, hull[i].y);
      ctx.closePath();
      ctx.fillStyle = mesh.color || '#7bd3ab';
      ctx.globalAlpha = 0.82;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const slot of sk.slots) {
      if (!slot.visible) continue;
      const g = sk.globals.get(slot.boneId);
      if (!g) continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      ctx.scale(g.scale, g.scale);
      ctx.translate(slot.offsetX, slot.offsetY);
      if (slot.type === 'rect') {
        ctx.fillStyle = slot.color;
        ctx.fillRect(-slot.width / 2, -slot.height / 2, slot.width, slot.height);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(-slot.width / 2, slot.height / 2 - 3, slot.width, 3);
      } else if (slot.type === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, slot.radius, 0, Math.PI * 2);
        ctx.fillStyle = slot.color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.34)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (slot.id.includes('head_slot')) {
          ctx.fillStyle = '#2d1f19';
          ctx.fillRect(-2, 2, 4, 2);
        }
      } else if (slot.type === 'sword') {
        const len = slot.attachment === 'daga' ? slot.length * 0.55 : slot.length;
        ctx.fillStyle = '#d8e0de';
        ctx.fillRect(-3, -2.5, len, 5);
        ctx.fillStyle = '#fff';
        ctx.fillRect(len - 5, -2.5, 4, 2);
        ctx.fillStyle = slot.color;
        ctx.fillRect(-4, -6, 3, 12);
        ctx.fillStyle = '#6d4c31';
        ctx.fillRect(-9, -2, 6, 4);
      }
      ctx.restore();
    }
  }

  bakeCurrentClip() {
    const directions = Number(this.dom?.bakeDirs?.value) || 1;
    try {
      const sheet = this.bakeSheet({ directions });
      if (typeof this.options.onBakeSheet === 'function') this.options.onBakeSheet(sheet);
      else if (this.dom?.json) this.dom.json.value = sheet.jsonText;
      if (this.dom?.bakeInfo) {
        this.dom.bakeInfo.textContent = `${sheet.width}×${sheet.height} · ${sheet.columns}×${sheet.rows} cuadros · ${sheet.fps} FPS`;
      }
      this._toast(`Hoja horneada: ${sheet.frameNames.length} cuadros (${sheet.columns} columnas × ${sheet.rows} filas) a ${sheet.fps} FPS.`);
      this.render();
      return sheet;
    } catch (err) {
      this._toast(`No se pudo hornear la hoja: ${err.message}`);
      return null;
    }
  }

  mount(container, initialMode = null) {
    if (!container) return;
    this.active = true;
    const mode = initialMode || this.mode || 'rig';
    container.innerHTML = `
      <div class="rig-lab">
        <div class="tool-row" id="rigModes">
          <button type="button" class="btn ghost small" data-rigmode="rig" data-focusable>Rig</button>
          <button type="button" class="btn ghost small" data-rigmode="weight" data-focusable>Pesos</button>
          <button type="button" class="btn ghost small" data-rigmode="ik" data-focusable>IK</button>
          <button type="button" class="btn ghost small" data-rigmode="anim" data-focusable>Animación</button>
          <span class="badge" id="rigTiming">FK+IK — ms</span>
        </div>
        <div style="position:relative">
          <canvas class="rig-stage" id="rigStage" width="${CANVAS_W}" height="${CANVAS_H}" aria-label="Escena de rigging"></canvas>
          <div id="rigStageHint" style="position:absolute;left:8px;bottom:7px;font-size:9px;color:rgba(233,245,238,.72);pointer-events:none;text-shadow:0 1px 4px #000"></div>
        </div>
        <div class="editor-section" id="rigBoneSection">
          <div class="field-row"><label>Hueso</label><select id="rigBoneSel"></select></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="rigAddBone" data-focusable>Añadir hijo</button>
            <button type="button" class="btn danger small" id="rigDelBone" data-focusable>Eliminar</button>
            <button type="button" class="btn accent small" id="rigRest" data-focusable>Guardar rest</button>
            <button type="button" class="btn ghost small" id="rigReset" data-focusable>Volver al rest</button>
          </div>
        </div>
        <div class="editor-section" id="rigWeightSection" hidden>
          <div class="field-row"><label>Malla</label><select id="rigMeshSel"></select></div>
          <div class="field-row"><label>Peso</label><input type="range" id="rigBrush" min="0" max="1" step="0.02" value="${this.brush}"></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="rigAutoWeight" data-focusable>Auto pesos</button>
            <span class="muted">Arrastra sobre la malla para pintar el hueso seleccionado.</span>
          </div>
        </div>
        <div class="editor-section" id="rigIkSection" hidden>
          <div class="tool-row" id="rigIkList"></div>
          <div class="field-row"><label>Tipo IK</label><select id="rigIkType"><option value="twoBone">TwoBoneIK</option><option value="ccdik">CCDIK</option><option value="fabrik">FABRIK</option></select></div>
          <div class="field-row"><label>Mezcla</label><input type="range" id="rigIkMix" min="0" max="1" step="0.02" value="1"></div>
          <div class="field-row"><label>Dobleces</label><input type="range" id="rigIkBend" min="-1" max="1" step="0.1" value="1"></div>
          <div class="field-row"><label>Iteraciones</label><input type="range" id="rigIkIter" min="2" max="30" step="1" value="12"></div>
          <div class="tool-row">
            <button type="button" class="btn accent small" id="rigAddIk" data-focusable>Añadir IK (hueso + padre)</button>
            <span class="muted">Haz clic en la escena para mover el objetivo IK.</span>
          </div>
        </div>
        <div class="editor-section" id="rigAnimSection" hidden>
          <div class="field-row"><label>Clip</label><select id="rigClipSel"></select></div>
          <canvas id="rigTimeline" width="${CANVAS_W}" height="32" style="width:100%;border:1px solid var(--border);border-radius:7px;background:#071c16;display:block;margin:6px 0"></canvas>
          <div class="tool-row">
            <button type="button" class="btn accent small" id="rigPlay" data-focusable>Reproducir</button>
            <button type="button" class="btn ghost small" id="rigLoop" data-focusable>Loop: off</button>
            <button type="button" class="btn ghost small" id="rigOnion" data-focusable>Onion: off</button>
            <span class="badge" id="rigFrameLabel">frame 0</span>
          </div>
          <div class="field-row"><label>Fotograma</label><input type="range" id="rigFrame" min="0" max="40" step="1" value="0"></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="rigAddKey" data-focusable>Añadir clave (pose del hueso)</button>
            <button type="button" class="btn ghost small" id="rigDelKey" data-focusable>Quitar clave</button>
          </div>
          <div class="field-row"><label>Evento</label><input type="text" id="rigEventName" placeholder="golpe, sonido..." value="golpe"></div>
          <div class="tool-row"><button type="button" class="btn ghost small" id="rigAddEvent" data-focusable>Añadir evento en este fotograma</button></div>
          <div class="field-row"><label>Pose</label><input type="text" id="rigPoseName" placeholder="Nombre de pose" value="Pose"></div>
          <div class="tool-row">
            <button type="button" class="btn ghost small" id="rigSavePose" data-focusable>Guardar pose</button>
            <div id="rigPoseList" class="tool-row"></div>
          </div>
          <div class="field-row"><label>Direcciones al hornear</label><select id="rigBakeDirs" aria-label="Direcciones al hornear">
            <option value="1">1 · sin dirección</option>
            <option value="4">4 direcciones</option>
            <option value="8">8 direcciones</option>
          </select></div>
          <div class="tool-row">
            <button type="button" class="btn accent small" id="rigBake" data-focusable>Hornear a hoja</button>
            <span class="muted" id="rigBakeInfo">Cuadros del clip en una hoja PNG para cuadrícula</span>
          </div>
          <div class="muted">Curvas Bézier cúbicas (Hermite/Catmull-Rom) por canal de hueso. Los eventos se disparan al reproducir.</div>
        </div>
        <details class="editor-section">
          <summary style="cursor:pointer;color:var(--ink);font-size:11px">Exportar / importar esqueleto</summary>
          <div class="tool-row" style="margin-top:7px">
            <button type="button" class="btn ghost small" id="rigExport" data-focusable>Exportar JSON</button>
            <button type="button" class="btn ghost small" id="rigImport" data-focusable>Importar JSON</button>
            <button type="button" class="btn ghost small" id="rigSpine" data-focusable>Importar Spine</button>
            <button type="button" class="btn ghost small" id="rigDragon" data-focusable>Importar DragonBones</button>
          </div>
          <textarea id="rigJSON" class="json-editor" style="min-height:90px;margin-top:6px" spellcheck="false"></textarea>
        </details>
      </div>
    `;

    const q = (sel) => container.querySelector(sel);
    this.root = q('.rig-lab');
    this.canvas = q('#rigStage');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.timeline = q('#rigTimeline');
    this.timelineCtx = this.timeline ? this.timeline.getContext('2d') : null;
    this.dom = {
      modes: [...container.querySelectorAll('[data-rigmode]')],
      boneSel: q('#rigBoneSel'), meshSel: q('#rigMeshSel'),
      brush: q('#rigBrush'), pace: q('#rigFrame'),
      ikList: q('#rigIkList'), ikType: q('#rigIkType'), ikMix: q('#rigIkMix'), ikBend: q('#rigIkBend'), ikIter: q('#rigIkIter'),
      clipSel: q('#rigClipSel'), frame: q('#rigFrame'), frameLabel: q('#rigFrameLabel'),
      play: q('#rigPlay'), loop: q('#rigLoop'), onion: q('#rigOnion'),
      poseList: q('#rigPoseList'), json: q('#rigJSON'), timing: q('#rigTiming'),
      hint: q('#rigStageHint'), eventName: q('#rigEventName'), poseName: q('#rigPoseName'),
      bakeDirs: q('#rigBakeDirs'), bakeInfo: q('#rigBakeInfo'),
    };
    const bind = (sel, ev, fn) => { const el = q(sel); if (el) el.addEventListener(ev, fn); };
    for (const b of this.dom.modes) b.addEventListener('click', () => this.setMode(b.dataset.rigmode));
    if (this.dom.boneSel) this.dom.boneSel.addEventListener('change', () => { this.selectedBoneId = this.dom.boneSel.value; this.render(); });
    if (this.dom.meshSel) this.dom.meshSel.addEventListener('change', () => { this.selectedMeshId = this.dom.meshSel.value; this.render(); });
    if (this.dom.brush) this.dom.brush.addEventListener('input', () => { this.brush = Number(this.dom.brush.value); });
    if (this.dom.ikType) this.dom.ikType.addEventListener('change', () => { const c = this.currentConstraint(); if (c) { c.type = this.dom.ikType.value; this._solveAndRender(); } });
    if (this.dom.ikMix) this.dom.ikMix.addEventListener('input', () => { const c = this.currentConstraint(); if (c) { c.mix = Number(this.dom.ikMix.value); this._solveAndRender(); } });
    if (this.dom.ikBend) this.dom.ikBend.addEventListener('input', () => { const c = this.currentConstraint(); if (c) { c.bend = Number(this.dom.ikBend.value); this._solveAndRender(); } });
    if (this.dom.ikIter) this.dom.ikIter.addEventListener('input', () => { const c = this.currentConstraint(); if (c) { c.iterations = Number(this.dom.ikIter.value); this._solveAndRender(); } });
    if (this.dom.clipSel) this.dom.clipSel.addEventListener('change', () => { this.clipName = this.dom.clipSel.value; this.frame = 0; this.playing = false; this._applyAnimFrame(); this._refreshAnimUi(); this.render(); });
    if (this.dom.frame) this.dom.frame.addEventListener('input', () => { this.frame = Number(this.dom.frame.value); this.playing = false; this._applyAnimFrame(); this._refreshAnimUi(); this.render(); });
    bind('#rigAddBone', 'click', () => this.addChildBone());
    bind('#rigDelBone', 'click', () => this.deleteSelectedBone());
    bind('#rigRest', 'click', () => this.saveRest());
    bind('#rigReset', 'click', () => { this.skeleton.resetToRest(this.mode === 'ik' || this.mode === 'anim'); this.drag = null; this.render(); });
    bind('#rigAutoWeight', 'click', () => this.autoWeights());
    bind('#rigAddIk', 'click', () => this.addIk());
    bind('#rigPlay', 'click', () => this.togglePlay());
    bind('#rigLoop', 'click', () => { this.loop = !this.loop; this._refreshAnimUi(); this.render(); });
    bind('#rigOnion', 'click', () => { this.onion = !this.onion; this._refreshAnimUi(); this.render(); });
    bind('#rigAddKey', 'click', () => this.addKeyframe());
    bind('#rigDelKey', 'click', () => this.deleteKeyframe());
    bind('#rigAddEvent', 'click', () => this.addEventAtFrame());
    bind('#rigSavePose', 'click', () => this.savePose());
    bind('#rigBake', 'click', () => this.bakeCurrentClip());
    bind('#rigExport', 'click', () => { if (this.dom.json) this.dom.json.value = this.exportJSON(); this._toast('Esqueleto exportado a JSON.'); });
    bind('#rigImport', 'click', () => this.parseAndApply('json'));
    bind('#rigSpine', 'click', () => this.parseAndApply('spine'));
    bind('#rigDragon', 'click', () => this.parseAndApply('dragon'));

    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', (e) => this._onCanvasDown(e));
      this.canvas.addEventListener('pointermove', (e) => this._onCanvasMove(e));
      this.canvas.addEventListener('pointerup', (e) => this._onCanvasUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this._onCanvasUp(e));
      this.canvas.addEventListener('pointerleave', () => { this.pointer.inside = false; });
      this.canvas.addEventListener('pointerenter', () => { this.pointer.inside = true; });
    }
    if (this.timeline) {
      this.timeline.addEventListener('pointerdown', (e) => this._onTimeline(e));
      this.timeline.addEventListener('pointermove', (e) => { if (e.buttons) this._onTimeline(e); });
    }
    this.mountedMode = mode;
    this._refreshAll();
    this.setMode(mode, true);
  }

  unmount() {
    this.active = false;
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.timeline = null;
    this.dom = null;
  }

  currentClip() {
    return this.skeleton.clipByName(this.clipName) || this.skeleton.clips[0] || null;
  }

  currentMesh() {
    return this.skeleton.meshes.find((m) => m.id === this.selectedMeshId) || this.skeleton.meshes[0] || null;
  }

  currentConstraint() {
    return this.skeleton.constraints[this.selectedConstraint] || null;
  }

  selectedBone() {
    return this.skeleton.getBone(this.selectedBoneId);
  }

  setMode(mode, silent = false) {
    if (!['rig', 'weight', 'ik', 'anim'].includes(mode)) return;
    this.mode = mode;
    this.playing = false;
    if (mode === 'anim') {
      this._applyAnimFrame();
    } else if (mode === 'ik') {
      this.skeleton.updateFK();
      this.skeleton.solveIK();
    } else if (mode === 'rig' || mode === 'weight') {
      // En rig/pesos se trabaja sobre la pose actual sin forzar IK.
      this.skeleton.updateFK();
    }
    if (this.dom) {
      const sections = { rig: '#rigBoneSection', weight: '#rigWeightSection', ik: '#rigIkSection', anim: '#rigAnimSection' };
      for (const m of ['rig', 'weight', 'ik', 'anim']) {
        const el = this.root?.querySelector(sections[m]);
        if (el) el.hidden = m !== mode;
      }
      for (const b of this.dom.modes) b.classList.toggle('accent', b.dataset.rigmode === mode);
    }
    if (!silent) this._toast(`Modo ${mode === 'weight' ? 'pintado de pesos' : mode === 'ik' ? 'IK' : mode === 'anim' ? 'animación' : 'rigging'}.`);
    this.render();
  }

  _refreshAll() {
    this._refreshBoneSelect();
    this._refreshMeshSelect();
    this._refreshIkList();
    this._refreshClipSelect();
    this._refreshPoseList();
    this._refreshAnimUi();
  }

  _refreshBoneSelect() {
    if (!this.dom?.boneSel) return;
    this.dom.boneSel.innerHTML = '';
    for (const b of this.skeleton.bones) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = `${b.name}${b.hidden ? ' (oculto)' : ''}`;
      this.dom.boneSel.appendChild(opt);
    }
    if (this.selectedBoneId && this.skeleton.byId.has(this.selectedBoneId)) this.dom.boneSel.value = this.selectedBoneId;
    else if (this.skeleton.bones[0]) this.selectedBoneId = this.skeleton.bones[0].id;
  }

  _refreshMeshSelect() {
    if (!this.dom?.meshSel) return;
    this.dom.meshSel.innerHTML = '';
    for (const m of this.skeleton.meshes) {
      const opt = document.createElement('option');
      opt.value = m.id; opt.textContent = m.name;
      this.dom.meshSel.appendChild(opt);
    }
    if (this.selectedMeshId && this.skeleton.meshes.some((m) => m.id === this.selectedMeshId)) this.dom.meshSel.value = this.selectedMeshId;
    else if (this.skeleton.meshes[0]) this.selectedMeshId = this.skeleton.meshes[0].id;
  }

  _refreshIkList() {
    if (!this.dom?.ikList) return;
    this.dom.ikList.innerHTML = '';
    this.skeleton.constraints.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ghost small${i === this.selectedConstraint ? ' accent' : ''}`;
      b.textContent = c.id;
      b.dataset.focusable = '';
      b.addEventListener('click', () => {
        this.selectedConstraint = i;
        this._readConstraintUi();
        this._refreshIkList();
        this.render();
      });
      this.dom.ikList.appendChild(b);
    });
    this._readConstraintUi();
  }

  _readConstraintUi() {
    if (!this.dom) return;
    const c = this.currentConstraint();
    if (c) {
      if (this.dom.ikType) this.dom.ikType.value = c.type;
      if (this.dom.ikMix) this.dom.ikMix.value = c.mix;
      if (this.dom.ikBend) this.dom.ikBend.value = c.bend;
      if (this.dom.ikIter) this.dom.ikIter.value = c.iterations;
    }
  }

  _refreshClipSelect() {
    if (!this.dom?.clipSel) return;
    this.dom.clipSel.innerHTML = '';
    for (const c of this.skeleton.clips) {
      const opt = document.createElement('option');
      opt.value = c.name; opt.textContent = `${c.name} (${c.duration} f)`;
      this.dom.clipSel.appendChild(opt);
    }
    if (!this.currentClip() && this.skeleton.clips.length) this.clipName = this.skeleton.clips[0].name;
    if (this.dom.clipSel) this.dom.clipSel.value = this.clipName;
    const clip = this.currentClip();
    if (clip && this.dom.frame) {
      this.dom.frame.max = clip.duration;
      this.dom.frame.value = Math.min(this.frame, clip.duration);
    }
  }

  _refreshPoseList() {
    if (!this.dom?.poseList) return;
    this.dom.poseList.innerHTML = '';
    for (const p of this.skeleton.poses) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost small'; b.textContent = p.name; b.dataset.focusable = '';
      b.addEventListener('click', () => {
        this.skeleton.applySavedPose(p.name);
        this._toast(`Pose aplicada: ${p.name}`);
        this.render();
      });
      this.dom.poseList.appendChild(b);
    }
  }

  _refreshAnimUi() {
    if (!this.dom) return;
    if (this.dom.play) this.dom.play.textContent = this.playing ? 'Pausar' : 'Reproducir';
    if (this.dom.loop) this.dom.loop.textContent = `Loop: ${this.loop ? 'on' : 'off'}`;
    if (this.dom.onion) this.dom.onion.textContent = `Onion: ${this.onion ? 'on' : 'off'}`;
    if (this.dom.frameLabel) this.dom.frameLabel.textContent = `frame ${Math.round(this.frame)}`;
    if (this.dom.frame && this.dom.frame !== this.dom.pace) this.dom.frame.value = Math.round(this.frame);
    if (this.dom.pace) this.dom.pace.value = Math.round(this.frame);
  }

  _toast(msg) {
    if (this.options.onToast) this.options.onToast(msg);
  }

  _solveAndRender() {
    this.skeleton.updateFK();
    this.skeleton.solveIK();
    this.render();
  }

  addChildBone() {
    const parent = this.selectedBone();
    if (!parent) return;
    this.skeleton.updateFK();
    const tip = this.skeleton.boneTip(parent.id);
    const id = `bone${this.skeleton.nextId++}`;
    this.skeleton.addBone({
      id, name: `Hueso ${this.skeleton.bones.length + 1}`, parent: parent.id,
      x: parent.length, y: 0, rotation: 0.35, length: 24, color: parent.color,
    });
    this.selectedBoneId = id;
    this.skeleton.updateFK();
    this._refreshBoneSelect();
    this._toast(`Hueso añadido como hijo de ${parent.name} (punta ${Math.round(tip.x)},${Math.round(tip.y)}).`);
    this.render();
  }

  deleteSelectedBone() {
    const b = this.selectedBone();
    if (!b) return;
    const parent = b.parent || this.skeleton.bones.find((x) => x.id !== b.id)?.id || null;
    this.skeleton.removeBone(b.id);
    this.selectedBoneId = parent || this.skeleton.bones[0]?.id || null;
    this.skeleton.updateFK();
    this._refreshBoneSelect();
    this._refreshIkList();
    this._toast(`Hueso eliminado: ${b.name}`);
    this.render();
  }

  saveRest() {
    this.skeleton.saveRestPose();
    if (this.skeleton.meshes.length) this.skeleton.autoWeightMeshes();
    this._toast('Rest pose guardada.');
    this.render();
  }

  autoWeights() {
    const mesh = this.currentMesh();
    if (!mesh) return;
    this.skeleton.saveRestPose();
    this.skeleton.autoWeightMesh(mesh);
    this._toast('Auto-pesos calculados por distancia a huesos.');
    this.render();
  }

  addIk() {
    const selected = this.selectedBone();
    if (!selected) return;
    if (!selected.parent) { this._toast('Selecciona un hueso con padre para crear una cadena IK.'); return; }
    const parent = this.skeleton.getBone(selected.parent);
    if (!parent) return;
    this.skeleton.updateFK();
    const tip = this.skeleton.boneTip(selected.id);
    const tid = `ik_target_${this.skeleton.constraints.length + 1}`;
    this.skeleton.addBone({ id: tid, name: 'Objetivo IK', parent: null, x: tip.x, y: tip.y, rotation: 0, length: 0, hidden: true, color: '#f2b758' });
    this.skeleton.addConstraint({
      id: `ik_${this.skeleton.constraints.length + 1}`, type: this.dom?.ikType?.value || 'twoBone',
      bones: [parent.id, selected.id], targetBoneId: tid,
      mix: Number(this.dom?.ikMix?.value ?? 1), bend: Number(this.dom?.ikBend?.value ?? 1),
      iterations: Number(this.dom?.ikIter?.value ?? 12),
    });
    this.selectedConstraint = this.skeleton.constraints.length - 1;
    this.skeleton.updateFK();
    this.skeleton.solveIK();
    this._refreshIkList();
    this._refreshBoneSelect();
    this._toast('Cadena IK añadida. Clic en la escena para mover el objetivo.');
    this.render();
  }

  togglePlay() {
    if (this.mode !== 'anim') this.setMode('anim', true);
    this.playing = !this.playing;
    if (this.playing) {
      const clip = this.currentClip();
      if (clip && this.frame >= clip.duration) this.frame = 0;
    }
    this._refreshAnimUi();
    this.render();
  }

  addKeyframe() {
    const bone = this.selectedBone();
    const clip = this.currentClip();
    if (!bone || !clip) return;
    const f = Math.round(this.frame);
    this.skeleton.setKey(clip.name, bone.id, 'x', f, bone.x);
    this.skeleton.setKey(clip.name, bone.id, 'y', f, bone.y);
    this.skeleton.setKey(clip.name, bone.id, 'rot', f, bone.rotation);
    this.skeleton.setKey(clip.name, bone.id, 'scale', f, bone.scale);
    this._toast(`Clave añadida en fotograma ${f} para ${bone.name}.`);
    this.render();
  }

  deleteKeyframe() {
    const bone = this.selectedBone();
    const clip = this.currentClip();
    if (!bone || !clip) return;
    const f = Math.round(this.frame);
    for (const ch of ['x', 'y', 'rot', 'scale']) this.skeleton.removeKey(clip.name, bone.id, ch, f);
    this._toast(`Claves quitadas en fotograma ${f}.`);
    this.render();
  }

  addEventAtFrame() {
    const clip = this.currentClip();
    if (!clip) return;
    const name = (this.dom?.eventName?.value || 'evento').trim() || 'evento';
    this.skeleton.addEvent(clip.name, Math.round(this.frame), name);
    this._toast(`Evento '${name}' añadido en fotograma ${Math.round(this.frame)}.`);
    this.render();
  }

  savePose() {
    const name = (this.dom?.poseName?.value || `Pose ${this.skeleton.poses.length + 1}`).trim();
    this.skeleton.savePose(name);
    this._refreshPoseList();
    this._toast(`Pose guardada: ${name}`);
  }

  parseAndApply(kind) {
    const text = this.dom?.json?.value || '';
    if (!text.trim()) { this._toast('Pega un JSON en el cuadro de texto.'); return; }
    try {
      if (kind === 'json') this.importJSON(text);
      else if (kind === 'spine') this.importSpine(text);
      else this.importDragonBones(text);
      this._toast(kind === 'json' ? 'Esqueleto importado.' : kind === 'spine' ? 'Spine importado.' : 'DragonBones importado.');
    } catch (err) {
      this._toast(`Error de importación: ${err.message}`);
    }
  }

  _applyAnimFrame() {
    const clip = this.currentClip();
    const t0 = performance.now();
    if (clip) this.skeleton.applyClip(clip, this.frame);
    else { this.skeleton.resetToRest(false); this.skeleton.updateFK(); }
    this.solverMs = performance.now() - t0;
    if (this.dom?.timing) this.dom.timing.textContent = `FK+IK ${this.solverMs.toFixed(2)} ms`;
  }

  _emitEvents(prev, next, clip) {
    if (!clip || !clip.events.length) return;
    const events = clip.events;
    let crossed = [];
    if (next >= prev) {
      crossed = events.filter((e) => e.frame > prev && e.frame <= next);
    } else {
      crossed = events.filter((e) => e.frame > prev || e.frame <= next);
    }
    for (const e of crossed) {
      if (this.options.onEvent) this.options.onEvent(e.name, e.frame);
      else this._toast(`Evento: ${e.name}`);
      if (this.audio) this.audio.play(e.name === 'golpe' ? 'hit' : e.name === 'impacto' ? 'break' : 'click', 0, 0.7);
    }
  }

  update(dt) {
    if (!this.active || !this.canvas) return;
    if (this.mode === 'anim' && this.playing) {
      const clip = this.currentClip();
      if (clip) {
        const prev = this.frame;
        this.frame += dt * (clip.fps || 30);
        if (this.frame >= clip.duration) {
          if (this.loop) this.frame = this.frame % clip.duration;
          else { this.frame = clip.duration; this.playing = false; }
        }
        this._emitEvents(prev, this.frame, clip);
        this._applyAnimFrame();
        this._refreshAnimUi();
      }
    }
    this.render();
  }

  _mouseLocal(e) {
    if (!this.canvas) return { x: 0, y: 0 };
    const p = localPointer(this.canvas, e.clientX, e.clientY);
    const r = this.canvas.getBoundingClientRect();
    const cw = Number(this.canvas.clientWidth) > 0 ? Number(this.canvas.clientWidth) : r.width;
    const ch = Number(this.canvas.clientHeight) > 0 ? Number(this.canvas.clientHeight) : r.height;
    const x = p.x * (CANVAS_W / Math.max(1, cw));
    const y = p.y * (CANVAS_H / Math.max(1, ch));
    return { x, y, lx: x - ORIGIN_X, ly: y - ORIGIN_Y };
  }

  _hitBone(lx, ly) {
    const sk = this.skeleton;
    sk.updateFK();
    let best = null, bestD = 10;
    for (const b of sk.bones) {
      if (b.hidden) continue;
      const g = sk.globals.get(b.id);
      if (!g) continue;
      const tip = sk.boneTip(b.id);
      const vx = tip.x - g.x, vy = tip.y - g.y;
      const wx = lx - g.x, wy = ly - g.y;
      const len2 = vx * vx + vy * vy || 0.001;
      const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
      const px = g.x + vx * t, py = g.y + vy * t;
      const d = Math.hypot(lx - px, ly - py);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  _nearestVertex(mesh, lx, ly) {
    if (!mesh) return -1;
    let best = -1, bestD = 20 * 20;
    for (let i = 0; i < mesh.vertices.length; i++) {
      const v = mesh.vertices[i];
      const d2 = (v.x - lx) * (v.x - lx) + (v.y - ly) * (v.y - ly);
      if (d2 < bestD) { bestD = d2; best = i; }
    }
    return best;
  }

  _onCanvasDown(e) {
    e.preventDefault();
    if (this.canvas.setPointerCapture) {
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ }
    }
    const p = this._mouseLocal(e);
    this.pointer = { x: p.x, y: p.y, inside: true };
    if (this.mode === 'rig') {
      const b = this._hitBone(p.lx, p.ly);
      if (b) {
        this.selectedBoneId = b.id;
        this.skeleton.updateFK();
        const g = this.skeleton.globals.get(b.id);
        const tip = this.skeleton.boneTip(b.id);
        const nearTip = g ? Math.hypot(p.lx - tip.x, p.ly - tip.y) < 15 : false;
        this.drag = { boneId: b.id, tip: nearTip };
        if (this.dom?.boneSel) this.dom.boneSel.value = b.id;
        this.render();
      }
    } else if (this.mode === 'ik') {
      const c = this.currentConstraint() || this.skeleton.constraints[0];
      if (!c) { this.addIk(); return; }
      this.selectedConstraint = this.skeleton.constraints.indexOf(c);
      this._setIkTargetFromCanvas(c, p.lx, p.ly);
      this.skeleton.updateFK();
      this.skeleton.solveIK();
      this.render();
    } else if (this.mode === 'anim') {
      const b = this._hitBone(p.lx, p.ly);
      if (b) {
        this.selectedBoneId = b.id;
        if (this.dom?.boneSel) this.dom.boneSel.value = b.id;
        this.render();
      }
    } else if (this.mode === 'weight') {
      this._paintWeightAt(p.lx, p.ly);
    }
  }

  _onCanvasMove(e) {
    const p = this._mouseLocal(e);
    this.pointer = { x: p.x, y: p.y, inside: true };
    if (e.buttons && this.mode === 'rig' && this.drag) {
      const b = this.skeleton.getBone(this.drag.boneId);
      if (b) {
        const g = this.skeleton.globals.get(b.id);
        if (g) {
          const ang = Math.atan2(p.ly - g.y, p.lx - g.x);
          const parentG = b.parent ? this.skeleton.globals.get(b.parent) : null;
          b.rotation = ang - (parentG ? parentG.rot : 0);
          if (this.drag.tip) b.length = Math.max(6, Math.min(150, Math.hypot(p.lx - g.x, p.ly - g.y)));
          this.skeleton.updateFK();
          this.render();
        }
      }
    } else if (e.buttons && this.mode === 'ik') {
      const c = this.currentConstraint();
      if (c) {
        this._setIkTargetFromCanvas(c, p.lx, p.ly);
        this.skeleton.updateFK();
        this.skeleton.solveIK();
        this.render();
      }
    } else if (e.buttons && this.mode === 'weight') {
      this._paintWeightAt(p.lx, p.ly);
    } else if (this.mode !== 'anim') {
      this.render();
    }
  }

  _onCanvasUp(e) {
    this.drag = null;
    void e;
  }

  _setIkTargetFromCanvas(c, lx, ly) {
    if (c.targetBoneId) {
      const tb = this.skeleton.getBone(c.targetBoneId);
      if (tb) {
        const p = this.skeleton.globals.get(c.targetBoneId);
        tb.x = lx;
        tb.y = ly;
        if (p) { p.x = lx; p.y = ly; }
      }
    } else {
      c.targetX = lx; c.targetY = ly;
    }
  }

  _paintWeightAt(lx, ly) {
    const mesh = this.currentMesh();
    const bone = this.selectedBone();
    if (!mesh || !bone) return;
    const idx = this._nearestVertex(mesh, lx, ly);
    if (idx < 0) return;
    const v = mesh.vertices[idx];
    const w = Math.max(0, Math.min(1, this.brush));
    if (w <= 0) v.weights.delete(bone.id);
    else v.weights.set(bone.id, w);
    let total = 0;
    for (const [id, val] of v.weights) if (id !== bone.id) total += val;
    if (total > 0) {
      const scale = (1 - w) / total;
      for (const [id, val] of [...v.weights]) if (id !== bone.id) v.weights.set(id, val * scale);
    }
    this.render();
  }

  _onTimeline(e) {
    if (!this.timeline) return;
    const clip = this.currentClip();
    if (!clip) return;
    const p = localPointer(this.timeline, e.clientX, e.clientY);
    const r = this.timeline.getBoundingClientRect();
    const cw = Number(this.timeline.clientWidth) > 0 ? Number(this.timeline.clientWidth) : r.width;
    const x = Math.max(0, Math.min(1, p.x / Math.max(1, cw)));
    this.frame = x * clip.duration;
    this.playing = false;
    this._applyAnimFrame();
    this._refreshAnimUi();
    this.render();
  }

  // ---------- dibujo ----------
  render() {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    bg.addColorStop(0, '#08241d');
    bg.addColorStop(1, '#051510');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.save();
    ctx.strokeStyle = 'rgba(126, 200, 169, 0.08)';
    ctx.lineWidth = 1;
    for (let x = ORIGIN_X % 20; x < CANVAS_W; x += 20) {
      ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, CANVAS_H); ctx.stroke();
    }
    for (let y = ORIGIN_Y % 20; y < CANVAS_H; y += 20) {
      ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(CANVAS_W, y + 0.5); ctx.stroke();
    }
    // suelo
    ctx.strokeStyle = 'rgba(242,183,88,0.25)';
    ctx.beginPath();
    ctx.moveTo(ORIGIN_X - 90, ORIGIN_Y + 68);
    ctx.lineTo(ORIGIN_X + 90, ORIGIN_Y + 68);
    ctx.stroke();
    ctx.restore();

    if (this.skeleton) {
      this.skeleton.updateFK();
      if (this.mode === 'anim' && this.onion) this._renderOnion(ctx);
      this._renderMesh(ctx, this.skeleton, 1);
      this._renderSlots(ctx, this.skeleton, 1);
      this._renderBones(ctx, this.skeleton, 1, true);
      this._renderIkGizmos(ctx);
      if (this.mode === 'weight') this._renderWeightOverlay(ctx);
    }
    this._renderLabels(ctx);
    this._renderTimeline();
    if (this.dom?.hint) {
      const hints = {
        rig: 'Clic: seleccionar hueso · Arrastra: rotar; en la punta: longitud',
        weight: 'Selecciona un hueso y pinta los vértices de la malla',
        ik: 'Clic: mover el objetivo IK · Hueso + padre para nueva cadena',
        anim: 'Clic: seleccionar hueso · timeline: cambiar fotograma · curva Bézier',
      };
      this.dom.hint.textContent = hints[this.mode] || '';
    }
  }

  _renderOnion(ctx) {
    const clip = this.currentClip();
    if (!clip) return;
    const deltas = [-6, 6];
    const current = this.skeleton.bones.map((b) => ({ ...b }));
    for (const d of deltas) {
      const f = ((this.frame + d) % clip.duration + clip.duration) % clip.duration;
      const pose = this.skeleton.sampleClip(clip, f);
      this.skeleton.applyPoseMap(pose);
      ctx.save();
      ctx.globalAlpha = 0.16;
      this._renderSlots(ctx, this.skeleton, 0.6);
      this._renderBones(ctx, this.skeleton, 0.55, false);
      ctx.restore();
    }
    for (let i = 0; i < current.length; i++) {
      const c = current[i], b = this.skeleton.bones[i];
      if (!b) continue;
      b.x = c.x; b.y = c.y; b.rotation = c.rotation; b.scale = c.scale; b.length = c.length;
    }
    this.skeleton.updateFK();
    this.skeleton.solveIK();
  }

  _renderMesh(ctx, sk, alpha) {
    const mesh = this.currentMesh();
    if (!mesh || !mesh.vertices.length) return;
    const skinned = sk.skinnedMesh(mesh);
    if (this.mode === 'weight') {
      for (const p of skinned) {
        const v = mesh.vertices[skinned.indexOf(p)];
        const w = v.weights.get(this.selectedBoneId) || 0;
        ctx.beginPath();
        ctx.arc(ORIGIN_X + p.x, ORIGIN_Y + p.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = weightColor(w);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      return;
    }
    const hull = convexHull(skinned);
    if (hull.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(ORIGIN_X + hull[0].x, ORIGIN_Y + hull[0].y);
      for (let i = 1; i < hull.length; i++) ctx.lineTo(ORIGIN_X + hull[i].x, ORIGIN_Y + hull[i].y);
      ctx.closePath();
      ctx.fillStyle = `rgba(123, 211, 171, ${0.18 * alpha})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(123, 211, 171, ${0.42 * alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const p of skinned) {
      ctx.beginPath();
      ctx.arc(ORIGIN_X + p.x, ORIGIN_Y + p.y, 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220,255,238,0.52)';
      ctx.fill();
    }
  }

  _renderSlots(ctx, sk, alpha) {
    ctx.save();
    for (const slot of sk.slots) {
      if (!slot.visible) continue;
      const g = sk.globals.get(slot.boneId);
      if (!g) continue;
      // La ranura sigue el transform del hueso; la pose actual se deforma.
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ORIGIN_X + g.x, ORIGIN_Y + g.y);
      ctx.rotate(g.rot);
      ctx.scale(g.scale, g.scale);
      ctx.translate(slot.offsetX, slot.offsetY);
      if (slot.type === 'rect') {
        ctx.fillStyle = slot.color;
        ctx.fillRect(-slot.width / 2, -slot.height / 2, slot.width, slot.height);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(-slot.width / 2, slot.height / 2 - 3, slot.width, 3);
      } else if (slot.type === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, slot.radius, 0, Math.PI * 2);
        ctx.fillStyle = slot.color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.34)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (slot.id.includes('head_slot')) {
          ctx.fillStyle = '#2d1f19';
          ctx.fillRect(-2, 2, 4, 2);
        }
      } else if (slot.type === 'sword') {
        const len = slot.attachment === 'daga' ? slot.length * 0.55 : slot.length;
        ctx.fillStyle = '#d8e0de';
        ctx.fillRect(-3, -2.5, len, 5);
        ctx.fillStyle = '#fff';
        ctx.fillRect(len - 5, -2.5, 4, 2);
        ctx.fillStyle = slot.color;
        ctx.fillRect(-4, -6, 3, 12);
        ctx.fillStyle = '#6d4c31';
        ctx.fillRect(-9, -2, 6, 4);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  _renderBones(ctx, sk, alpha, gizmos) {
    ctx.save();
    for (const b of sk.bones) {
      if (b.hidden) continue;
      const g = sk.globals.get(b.id);
      if (!g) continue;
      const tip = sk.boneTip(b.id);
      const selected = b.id === this.selectedBoneId;
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      const x0 = ORIGIN_X + g.x, y0 = ORIGIN_Y + g.y;
      const x1 = ORIGIN_X + tip.x, y1 = ORIGIN_Y + tip.y;
      ctx.strokeStyle = selected ? '#fff4ce' : b.color;
      ctx.lineWidth = selected ? 7 : 5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = 'rgba(4, 18, 14, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.beginPath();
      ctx.arc(x0, y0, selected ? 5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = selected ? '#f2b758' : b.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x1, y1, selected ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e8f5ef';
      ctx.fill();
    }
    ctx.restore();
    void gizmos;
  }

  _renderIkGizmos(ctx) {
    ctx.save();
    for (let i = 0; i < this.skeleton.constraints.length; i++) {
      const c = this.skeleton.constraints[i];
      const target = this.skeleton._targetFor(c);
      const selected = i === this.selectedConstraint;
      const x = ORIGIN_X + target.x, y = ORIGIN_Y + target.y;
      ctx.strokeStyle = selected ? '#f2b758' : 'rgba(242,183,88,0.55)';
      ctx.fillStyle = selected ? '#f2b758' : 'rgba(242,183,88,0.45)';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x + 10, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y - 10); ctx.lineTo(x, y + 10); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
      if (selected) {
        const lastBone = c.bones[c.bones.length - 1];
        const g = this.skeleton.globals.get(lastBone);
        if (g) {
          ctx.setLineDash([3, 5]);
          ctx.strokeStyle = 'rgba(242,183,88,0.25)';
          ctx.beginPath(); ctx.moveTo(ORIGIN_X + g.x, ORIGIN_Y + g.y); ctx.lineTo(x, y); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    ctx.restore();
  }

  _renderWeightOverlay(ctx) {
    const mesh = this.currentMesh();
    if (!mesh) return;
    const skinned = this.skeleton.skinnedMesh(mesh);
    ctx.save();
    for (let i = 0; i < skinned.length; i++) {
      const p = skinned[i];
      const v = mesh.vertices[i];
      const w = v.weights.get(this.selectedBoneId) || 0;
      ctx.beginPath();
      ctx.arc(ORIGIN_X + p.x, ORIGIN_Y + p.y, 7, 0, Math.PI * 2);
      ctx.strokeStyle = weightColor(w);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderLabels(ctx) {
    ctx.save();
    ctx.font = '9px monospace';
    ctx.fillStyle = 'rgba(233,245,238,0.65)';
    ctx.fillText(`Void2D RigLab · ${this.mode}`, 8, 14);
    if (this.mode === 'anim') {
      const clip = this.currentClip();
      ctx.fillStyle = '#f2b758';
      ctx.fillText(`${clip ? clip.name : 'sin clip'} · f ${Math.round(this.frame)}`, 8, 27);
    } else if (this.mode === 'rig' || this.mode === 'weight' || this.mode === 'ik') {
      const b = this.selectedBone();
      if (b) {
        ctx.fillStyle = '#f2b758';
        ctx.fillText(`${b.name}  len ${Math.round(b.length)}`, 8, 27);
      }
    }
    ctx.restore();
  }

  _renderTimeline() {
    const ctx = this.timelineCtx;
    if (!ctx) return;
    const W = CANVAS_W, H = 32;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#071c16';
    ctx.fillRect(0, 0, W, H);
    const clip = this.currentClip();
    if (!clip) {
      ctx.fillStyle = 'rgba(233,245,238,0.4)';
      ctx.font = '9px monospace';
      ctx.fillText('Sin clips', 8, 19);
      return;
    }
    const dur = Math.max(1, clip.duration);
    const y = 16;
    ctx.strokeStyle = 'rgba(153,202,177,0.2)';
    ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(W - 8, y); ctx.stroke();
    for (let f = 0; f <= dur; f += Math.max(1, Math.round(dur / 8))) {
      const x = 8 + (f / dur) * (W - 16);
      ctx.strokeStyle = 'rgba(153,202,177,0.18)';
      ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.stroke();
    }
    const keyFrames = new Set();
    for (const tr of Object.values(clip.tracks)) {
      for (const ch of Object.values(tr)) for (const k of ch) keyFrames.add(k.frame);
    }
    for (const f of keyFrames) {
      const x = 8 + (f / dur) * (W - 16);
      ctx.fillStyle = '#8fe5bf';
      ctx.fillRect(x - 1.5, y - 7, 3, 14);
    }
    for (const e of clip.events) {
      const x = 8 + (e.frame / dur) * (W - 16);
      ctx.fillStyle = '#f2b758';
      ctx.beginPath();
      ctx.moveTo(x, y - 9); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 9); ctx.lineTo(x - 4, y);
      ctx.closePath(); ctx.fill();
    }
    const cx = 8 + ((this.frame % dur) / dur) * (W - 16);
    ctx.strokeStyle = '#fff4ce';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, 2); ctx.lineTo(cx, H - 2); ctx.stroke();
    ctx.fillStyle = 'rgba(233,245,238,0.65)';
    ctx.font = '8px monospace';
    ctx.fillText(`${Math.round(this.frame)}/${dur}`, W - 52, 11);
  }
}
