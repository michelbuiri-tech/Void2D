// Entrada de Probon: teclado remapeable, ratón, táctil y mando.
import { localPointer } from '../ui/orientation.js';
import {
  PROJECT_ACTIONS, defaultProjectActions, normalizeActionBindings,
} from './actions.js';
const DEFAULT_BINDINGS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  interact: ['KeyE'],
  attack: ['Space'],
  craft: ['Tab'],
  build: ['KeyB'],
  pause: ['KeyP'],
  console: ['Backquote'],
  save: ['F5'],
};

const GAMEPAD_ACTIONS = {
  0: 'interact',
  1: 'build',
  2: 'attack',
  3: 'craft',
  9: 'pause',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};

const ACTION_LABELS = {
  up: 'Arriba',
  down: 'Abajo',
  left: 'Izquierda',
  right: 'Derecha',
  jump: 'Saltar',
  interact: 'Interactuar',
  attack: 'Atacar / cavar',
  craft: 'Crafteo',
  build: 'Construir',
  pause: 'Pausa',
  console: 'Consola',
  save: 'Guardar',
};

export class Input {
  constructor(canvas, renderer = null) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.bindings = {};
    for (const [action, keys] of Object.entries(DEFAULT_BINDINGS)) this.bindings[action] = keys.slice();
    this.projectActions = defaultProjectActions();
    this.gamepadBindings = {};
    for (const [idxStr, action] of Object.entries(GAMEPAD_ACTIONS)) {
      if (!this.gamepadBindings[action]) this.gamepadBindings[action] = [];
      this.gamepadBindings[action].push(Number(idxStr));
    }
    this.touchBindings = {};
    for (const action of PROJECT_ACTIONS) {
      this.gamepadBindings[action] = this.projectActions[action].buttons.slice();
      this.touchBindings[action] = this.projectActions[action].touch;
    }
    this.virtualDown = new Set();
    this.virtualPressed = new Set();
    this.down = new Set();
    this.pressedSet = new Set();
    this.releasedSet = new Set();
    this.mouse = { x: 0, y: 0, down: false, button: 0, inside: false };
    this.clicks = [];
    this.capturing = null;
    this.blockGameInput = false;
    this.touchMove = { active: false, id: -1, startX: 0, startY: 0, dx: 0, dy: 0 };
    this.gamepadIndex = null;
    this.gamepadDown = new Set();
    this.gamepadPressed = new Set();
    this._boundKeyDown = (e) => this._onKeyDown(e);
    this._boundKeyUp = (e) => this._onKeyUp(e);
    this._boundBlur = () => this._onBlur();
    this._boundPointerMove = (e) => this._onPointerMove(e);
    this._boundPointerDown = (e) => this._onPointerDown(e);
    this._boundPointerUp = (e) => this._onPointerUp(e);
    this._boundContext = (e) => e.preventDefault();
    window.addEventListener('keydown', this._boundKeyDown);
    window.addEventListener('keyup', this._boundKeyUp);
    window.addEventListener('blur', this._boundBlur);
    if (canvas) {
      canvas.addEventListener('pointermove', this._boundPointerMove);
      canvas.addEventListener('pointerdown', this._boundPointerDown);
      canvas.addEventListener('pointerup', this._boundPointerUp);
      canvas.addEventListener('pointercancel', this._boundPointerUp);
      canvas.addEventListener('contextmenu', this._boundContext);
    }
    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadIndex = null;
    });
  }

  setBindings(bindings) {
    if (!bindings) return;
    for (const action of Object.keys(this.bindings)) {
      if (Array.isArray(bindings[action]) && bindings[action].length) {
        this.bindings[action] = bindings[action].slice();
      }
    }
  }

  exportBindings() {
    const out = {};
    for (const [action, keys] of Object.entries(this.bindings)) out[action] = keys.slice();
    return out;
  }

  // Vincula las acciones del proyecto a teclado, mando y controles táctiles.
  setActionBindings(raw) {
    const actions = normalizeActionBindings(raw);
    for (const action of PROJECT_ACTIONS) {
      this.bindings[action] = actions[action].keys.slice();
      this.gamepadBindings[action] = actions[action].buttons.slice();
      this.touchBindings[action] = actions[action].touch;
    }
    this.projectActions = actions;
    return actions;
  }

  exportActionBindings() {
    const out = {};
    for (const action of PROJECT_ACTIONS) {
      out[action] = {
        keys: (this.bindings[action] || []).slice(),
        buttons: (this.gamepadBindings[action] || []).slice(),
        touch: this.touchBindings[action] || '',
      };
    }
    return normalizeActionBindings(out);
  }

  touchJoystickEnabled() {
    for (const action of ['left', 'right', 'up', 'down']) {
      if (this.touchBindings[action] === 'joystick') return true;
    }
    return false;
  }

  touchButtonEnabled(action) {
    return this.touchBindings[action] === 'button';
  }

  // Botones táctiles (como Saltar): mantienen la acción pulsada y generan un
  // flanco de pulsación hasta el siguiente tick.
  virtualAction(action, down) {
    const name = String(action || '');
    if (!name) return false;
    if (down) {
      if (!this.virtualDown.has(name)) {
        this.virtualDown.add(name);
        this.virtualPressed.add(name);
      }
    } else {
      this.virtualDown.delete(name);
    }
    return true;
  }

  rebind(action, code) {
    if (!this.bindings[action]) return false;
    // Evita que dos acciones compartan la misma tecla principal.
    for (const [other, keys] of Object.entries(this.bindings)) {
      if (other !== action) {
        const i = keys.indexOf(code);
        if (i >= 0) keys.splice(i, 1);
      }
    }
    this.bindings[action] = [code];
    return true;
  }

  captureKey(callback) {
    this.capturing = callback;
    this.blockGameInput = true;
  }

  _isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  _onKeyDown(e) {
    if (this.capturing) {
      const target = e.target;
      if (this._isTypingTarget(target)) return;
      if (e.code === 'Escape') {
        const cb = this.capturing;
        this.capturing = null;
        this.blockGameInput = false;
        if (cb) cb(null);
        e.preventDefault();
        return;
      }
      const cb = this.capturing;
      this.capturing = null;
      this.blockGameInput = false;
      if (cb) cb(e.code);
      e.preventDefault();
      return;
    }
    if (this._isTypingTarget(e.target)) return;
    if (e.repeat) return;
    this.down.add(e.code);
    this.pressedSet.add(e.code);
    // Evita que Tab cambie el foco, que Space haga scroll o que las flechas
    // desplacen la página cuando la interfaz de juego no está bloqueada.
    if (!this.blockGameInput && (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'F5' || e.code === 'Backquote')) {
      e.preventDefault();
    }
  }

  _onKeyUp(e) {
    if (this._isTypingTarget(e.target)) return;
    this.down.delete(e.code);
    this.releasedSet.add(e.code);
  }

  _onBlur() {
    this.down.clear();
    this.mouse.down = false;
    this.touchMove.active = false;
  }

  _pointerPos(e) {
    return localPointer(this.canvas, e.clientX, e.clientY);
  }

  _onPointerMove(e) {
    if (!this.canvas) return;
    const p = this._pointerPos(e);
    this.mouse.x = p.x;
    this.mouse.y = p.y;
    this.mouse.inside = p.x >= 0 && p.y >= 0 && p.x <= this.canvas.clientWidth && p.y <= this.canvas.clientHeight;
    if (e.pointerType === 'touch' && this.touchMove.active && e.pointerId === this.touchMove.id) {
      this.touchMove.dx = p.x - this.touchMove.startX;
      this.touchMove.dy = p.y - this.touchMove.startY;
      if (e.cancelable) e.preventDefault();
    }
  }

  _onPointerDown(e) {
    if (!this.canvas) return;
    const p = this._pointerPos(e);
    this.mouse.x = p.x;
    this.mouse.y = p.y;
    this.mouse.button = e.button;
    if (e.pointerType === 'touch') {
      if (!this.touchMove.active && p.x < this.canvas.clientWidth * 0.48) {
        this.touchMove.active = true;
        this.touchMove.id = e.pointerId;
        this.touchMove.startX = p.x;
        this.touchMove.startY = p.y;
        this.touchMove.dx = 0;
        this.touchMove.dy = 0;
        try { this.canvas.setPointerCapture?.(e.pointerId); } catch (err) { /* ignorar */ }
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (e.cancelable) e.preventDefault();
    }
    this.mouse.down = true;
    let wx = 0, wy = 0;
    if (this.renderer) {
      const w = this.renderer.screenToWorld(p.x, p.y);
      wx = w.x; wy = w.y;
    }
    this.clicks.push({ x: p.x, y: p.y, worldX: wx, worldY: wy, button: e.button, shift: e.shiftKey, ctrl: e.ctrlKey });
    if (this.clicks.length > 8) this.clicks.shift();
  }

  _onPointerUp(e) {
    if (e.pointerType === 'touch' && this.touchMove.active && e.pointerId === this.touchMove.id) {
      this.touchMove.active = false;
      this.touchMove.dx = 0;
      this.touchMove.dy = 0;
      try { if (this.canvas?.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignorar */ }
    }
    this.mouse.down = false;
  }

  consumeClick() {
    return this.clicks.shift() || null;
  }

  clearClicks() {
    this.clicks.length = 0;
  }

  isDown(action) {
    if (this.blockGameInput) return false;
    const keys = this.bindings[action] || [];
    for (const code of keys) if (this.down.has(code)) return true;
    if (this.gamepadDown.has(action)) return true;
    if (this.virtualDown.has(action)) return true;
    return false;
  }

  pressed(action) {
    if (this.blockGameInput) return false;
    const keys = this.bindings[action] || [];
    for (const code of keys) if (this.pressedSet.has(code)) return true;
    if (this.gamepadPressed.has(action)) return true;
    if (this.virtualPressed.has(action)) return true;
    return false;
  }

  released(action) {
    const keys = this.bindings[action] || [];
    for (const code of keys) if (this.releasedSet.has(code)) return true;
    return false;
  }

  moveVector() {
    if (this.blockGameInput) return { x: 0, y: 0 };
    let x = 0, y = 0;
    if (this.isDown('left')) x -= 1;
    if (this.isDown('right')) x += 1;
    if (this.isDown('up')) y -= 1;
    if (this.isDown('down')) y += 1;
    // táctil: joystick virtual en la mitad izquierda
    if (this.touchMove.active && this.touchJoystickEnabled()) {
      const dz = 12;
      if (Math.abs(this.touchMove.dx) > dz) x += Math.sign(this.touchMove.dx);
      if (Math.abs(this.touchMove.dy) > dz) y += Math.sign(this.touchMove.dy);
    }
    // mando: stick izquierdo
    const gp = this.gamepad();
    if (gp) {
      const ax = gp.axes[0] || 0;
      const ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.25) x += Math.sign(ax);
      if (Math.abs(ay) > 0.25) y += Math.sign(ay);
    }
    x = Math.max(-1, Math.min(1, x));
    y = Math.max(-1, Math.min(1, y));
    return { x, y };
  }

  gamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (this.gamepadIndex !== null && pads[this.gamepadIndex]) return pads[this.gamepadIndex];
    for (const p of pads) if (p && p.connected) {
      this.gamepadIndex = p.index;
      return p;
    }
    return null;
  }

  update() {
    // El mando se muestrea antes de que la lógica consulte isDown/pressed.
    this.gamepadPressed.clear();
    const gp = this.gamepad();
    if (gp) {
      const nowDown = new Set();
      for (const [action, buttons] of Object.entries(this.gamepadBindings)) {
        for (const idx of buttons) {
          const b = gp.buttons[Number(idx)];
          if (b && (b.pressed || b.value > 0.5)) { nowDown.add(action); break; }
        }
      }
      for (const action of nowDown) if (!this.gamepadDown.has(action)) this.gamepadPressed.add(action);
      for (const action of this.gamepadDown) if (!nowDown.has(action)) this.releasedSet.add(action);
      this.gamepadDown = nowDown;
    } else {
      this.gamepadDown.clear();
    }
  }

  endTick() {
    this.pressedSet.clear();
    this.releasedSet.clear();
    this.gamepadPressed.clear();
    this.virtualPressed.clear();
  }

  // ---- utilidades para la interfaz de remapeo ----
  bindingCode(action) {
    return (this.bindings[action] && this.bindings[action][0]) || '—';
  }

  bindingLabel(action) {
    const code = this.bindingCode(action);
    return code === '—' ? 'Sin asignar' : code.replace('Key', '').replace('Digit', '').replace('Arrow', 'Flecha ');
  }

  dispose() {
    window.removeEventListener('keydown', this._boundKeyDown);
    window.removeEventListener('keyup', this._boundKeyUp);
    window.removeEventListener('blur', this._boundBlur);
    if (this.canvas) {
      this.canvas.removeEventListener('pointermove', this._boundPointerMove);
      this.canvas.removeEventListener('pointerdown', this._boundPointerDown);
      this.canvas.removeEventListener('pointerup', this._boundPointerUp);
      this.canvas.removeEventListener('pointercancel', this._boundPointerUp);
      this.canvas.removeEventListener('contextmenu', this._boundContext);
    }
  }
}

export { DEFAULT_BINDINGS, ACTION_LABELS };
