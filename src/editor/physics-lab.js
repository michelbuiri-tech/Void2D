// Laboratorio de física de Probon: puerta motorizada (revolute), deslizador
// (prismatic), tela/cuerda (soft body) y fluido aproximado.
import { RevoluteJoint, PrismaticJoint, SoftBody, FluidField, LAB_DT } from '../core/joints.js';
import { localPointer } from '../ui/orientation.js';

const W = 360, H = 180;

export class PhysicsLab {
  constructor(options = {}) {
    this.options = options;
    this.active = false;
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.mode = 'door';
    this.door = null;
    this.slider = null;
    this.cloth = null;
    this.rope = null;
    this.fluid = null;
    this.acc = 0;
    this.pointer = null;
    this.wind = true;
    this.bounds = { x: 14, y: 22, w: W - 28, h: H - 32 };
    this._initDoor();
    this._initSlider();
    this._initCloth();
    this._initRope();
    this._initFluid();
  }

  _initDoor() {
    const body = { x: 80, y: 90, vx: 0, vy: 0, angle: 0, angularVelocity: 0, fixed: true };
    this.door = {
      anchorX: 72, anchorY: 92,
      joint: new RevoluteJoint(body, 72, 92, { minAngle: -0.15, maxAngle: 1.55, length: 92, startAngle: 0.55, damping: 3 }),
      motor: 0,
    };
  }

  _initSlider() {
    const body = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, angularVelocity: 0, fixed: true };
    this.slider = {
      joint: new PrismaticJoint(body, 74, 96, { minDistance: 0, maxDistance: 190, startDistance: 40, axis: { x: 1, y: 0 }, damping: 4 }),
      motor: 0,
    };
  }

  _initCloth() {
    const sb = new SoftBody();
    sb.bounds = { ...this.bounds };
    sb.addCloth(84, 28, 168, 96, 7, 5, true);
    this.cloth = sb;
  }

  _initRope() {
    const sb = new SoftBody();
    sb.bounds = { ...this.bounds };
    sb.addRope(64, 38, 160, 12, Math.PI / 2);
    this.rope = sb;
  }

  _initFluid() {
    this.fluid = new FluidField(115, { ...this.bounds });
  }

  mount(container) {
    if (!container) return;
    this.active = true;
    this.root = container;
    container.innerHTML = `
      <div class="tool-row">
        <button type="button" class="btn ghost small" data-phymode="door" data-focusable>Puerta · revolute</button>
        <button type="button" class="btn ghost small" data-phymode="slider" data-focusable>Deslizador · prismatic</button>
        <button type="button" class="btn ghost small" data-phymode="cloth" data-focusable>Tela</button>
        <button type="button" class="btn ghost small" data-phymode="rope" data-focusable>Cuerda</button>
        <button type="button" class="btn ghost small" data-phymode="fluid" data-focusable>Fluido</button>
      </div>
      <canvas class="physics-stage" id="physicsStage" width="${W}" height="${H}" style="width:100%;border:1px solid var(--border);border-radius:9px;background:#071c16;margin:7px 0;touch-action:none"></canvas>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="phyReset" data-focusable>Reiniciar laboratorio</button>
        <button type="button" class="btn ghost small" id="phyWind" data-focusable>Viento: on</button>
        <span class="muted" id="phyInfo">Motor, límites, resortes y amortiguación en tiempo real.</span>
      </div>
      <div class="tool-row">
        <button type="button" class="btn ghost small" id="phyMotorMinus" data-focusable>Motor −</button>
        <button type="button" class="btn ghost small" id="phyMotorStop" data-focusable>Parar</button>
        <button type="button" class="btn ghost small" id="phyMotorPlus" data-focusable>Motor +</button>
      </div>
    `;
    this.canvas = container.querySelector('#physicsStage');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    const modes = [...container.querySelectorAll('[data-phymode]')];
    for (const b of modes) b.addEventListener('click', () => this.setMode(b.dataset.phymode));
    const reset = container.querySelector('#phyReset');
    if (reset) reset.addEventListener('click', () => this.reset());
    const wind = container.querySelector('#phyWind');
    if (wind) wind.addEventListener('click', () => { this.wind = !this.wind; wind.textContent = `Viento: ${this.wind ? 'on' : 'off'}`; });
    const minus = container.querySelector('#phyMotorMinus');
    if (minus) minus.addEventListener('click', () => this.motor(-1));
    const stop = container.querySelector('#phyMotorStop');
    if (stop) stop.addEventListener('click', () => this.motor(0));
    const plus = container.querySelector('#phyMotorPlus');
    if (plus) plus.addEventListener('click', () => this.motor(1));
    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', (e) => this._down(e));
      this.canvas.addEventListener('pointermove', (e) => this._move(e));
      this.canvas.addEventListener('pointerup', () => { this.pointer = null; });
      this.canvas.addEventListener('pointercancel', () => { this.pointer = null; });
    }
    this._setModeUi();
    this.render();
  }

  unmount() {
    this.active = false;
    this.root = null;
    this.canvas = null;
    this.ctx = null;
    this.pointer = null;
  }

  setMode(mode) {
    this.mode = mode;
    this._setModeUi();
    this.render();
  }

  _setModeUi() {
    if (!this.root) return;
    for (const b of this.root.querySelectorAll('[data-phymode]')) b.classList.toggle('accent', b.dataset.phymode === this.mode);
  }

  motor(dir) {
    if (this.mode === 'door') {
      this.door.motor = dir;
      this.door.joint.drive(dir * 2.2, 30);
    } else if (this.mode === 'slider') {
      this.slider.motor = dir;
      this.slider.joint.drive(dir * 2.2, 45);
    } else {
      const info = this.root?.querySelector('#phyInfo');
      if (info) info.textContent = 'El motor sólo aplica a puerta y deslizador.';
    }
  }

  _resetDoor() { this._initDoor(); }
  _resetSlider() { this._initSlider(); }

  reset() {
    if (this.mode === 'door') this._resetDoor();
    else if (this.mode === 'slider') this._resetSlider();
    else if (this.mode === 'cloth') this._initCloth();
    else if (this.mode === 'rope') this._initRope();
    else if (this.mode === 'fluid') this._initFluid();
    this.render();
  }

  _pos(e) {
    const p = localPointer(this.canvas, e.clientX, e.clientY);
    const r = this.canvas.getBoundingClientRect();
    const cw = Number(this.canvas.clientWidth) > 0 ? Number(this.canvas.clientWidth) : r.width;
    const ch = Number(this.canvas.clientHeight) > 0 ? Number(this.canvas.clientHeight) : r.height;
    return {
      x: p.x * (W / Math.max(1, cw)),
      y: p.y * (H / Math.max(1, ch)),
    };
  }

  _down(e) {
    if (!this.canvas) return;
    const p = this._pos(e);
    if (this.mode === 'door' || this.mode === 'slider') {
      this.pointer = p;
      this._drag(p);
    }
  }

  _move(e) {
    if (!this.pointer || !this.canvas) return;
    const p = this._pos(e);
    this.pointer = p;
    this._drag(p);
  }

  _drag(p) {
    if (this.mode === 'door') {
      const ang = Math.atan2(p.y - this.door.anchorY, p.x - this.door.anchorX);
      const j = this.door.joint;
      j.body.angle = Math.max(j.minAngle, Math.min(j.maxAngle, ang));
      j.body.angularVelocity = 0;
      j.body.x = j.anchorX + Math.cos(j.body.angle) * j.length * 0.5;
      j.body.y = j.anchorY + Math.sin(j.body.angle) * j.length * 0.5;
    } else if (this.mode === 'slider') {
      const j = this.slider.joint;
      j.distance = Math.max(j.minDistance, Math.min(j.maxDistance, p.x - j.anchorX));
      j.velocity = 0;
      j._positionBody();
    }
    this.render();
  }

  update(dt) {
    if (!this.active || !this.ctx) return;
    this.acc = Math.min(0.05, this.acc + dt);
    while (this.acc >= LAB_DT) {
      this.acc -= LAB_DT;
      if (this.mode === 'door') this.door.joint.update(LAB_DT);
      else if (this.mode === 'slider') this.slider.joint.update(LAB_DT);
      else if (this.mode === 'cloth') this.cloth.update(LAB_DT, { x: this.wind ? 85 : 0, y: 0 });
      else if (this.mode === 'rope') this.rope.update(LAB_DT, { x: this.wind ? 110 : 0, y: 0 });
      else if (this.mode === 'fluid') this.fluid.update(LAB_DT);
    }
    this.render();
  }

  render() {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#08231c');
    g.addColorStop(1, '#05130f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(153,202,177,0.11)';
    for (let x = 0; x < W; x += 20) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 20) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
    if (this.mode === 'door') {
      const j = this.door.joint;
      const a = j.body.angle;
      ctx.fillStyle = '#c7a16e';
      ctx.save();
      ctx.translate(j.anchorX, j.anchorY);
      ctx.rotate(a);
      ctx.fillRect(0, -7, j.length, 14);
      ctx.fillStyle = '#8c6644';
      ctx.fillRect(0, 4, j.length, 3);
      ctx.fillStyle = '#f2b758';
      ctx.fillRect(j.length - 14, -3, 5, 6);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(j.anchorX, j.anchorY, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#f2b758';
      ctx.fill();
      ctx.fillStyle = 'rgba(233,245,238,.65)';
      ctx.font = '9px monospace';
      ctx.fillText(`revolute · límites ${j.minAngle.toFixed(2)}..${j.maxAngle.toFixed(2)} rad`, 10, 15);
    } else if (this.mode === 'slider') {
      const j = this.slider.joint;
      ctx.strokeStyle = 'rgba(242,183,88,.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(j.anchorX + j.minDistance, j.anchorY); ctx.lineTo(j.anchorX + j.maxDistance, j.anchorY); ctx.stroke();
      ctx.fillStyle = '#8fe5bf';
      ctx.fillRect(j.body.x - 20, j.body.y - 18, 40, 36);
      ctx.fillStyle = '#f2b758';
      ctx.fillRect(j.body.x - 5, j.body.y - 18, 10, 5);
      ctx.fillStyle = 'rgba(233,245,238,.65)';
      ctx.font = '9px monospace';
      ctx.fillText(`prismatic · distancia ${j.distance.toFixed(1)} · motor ${j.motorSpeed.toFixed(0)}`, 10, 15);
    } else if (this.mode === 'cloth' || this.mode === 'rope') {
      const sb = this.mode === 'cloth' ? this.cloth : this.rope;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(sb.bounds.x, sb.bounds.y, sb.bounds.w, sb.bounds.h);
      ctx.strokeStyle = 'rgba(123,211,171,0.58)';
      ctx.lineWidth = 1;
      for (const s of sb.sticks) {
        ctx.beginPath(); ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); ctx.stroke();
      }
      for (const p of sb.points) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.pinned ? 4 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = p.pinned ? '#f2b758' : '#d6f4e5';
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(233,245,238,.65)';
      ctx.font = '9px monospace';
      ctx.fillText(`${this.mode === 'cloth' ? 'tela' : 'cuerda'} · Verlet · viento ${this.wind ? 'on' : 'off'}`, 10, 14);
    } else if (this.mode === 'fluid') {
      const f = this.fluid;
      ctx.strokeStyle = 'rgba(103,183,255,.32)';
      ctx.strokeRect(f.bounds.x, f.bounds.y, f.bounds.w, f.bounds.h);
      for (const p of f.particles) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(103,183,255,0.6)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(210,240,255,0.25)';
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(233,245,238,.65)';
      ctx.font = '9px monospace';
      ctx.fillText('fluido · presión por densidad · aproximación ligera', 10, 14);
    }
  }
}
