// Acciones del jugador de un proyecto 2D y su vínculo con teclado, mando y
// controles táctiles. Se guardan en el proyecto .probon.
export const PROJECT_ACTIONS = ['left', 'right', 'up', 'down', 'jump'];
export const PROJECT_ACTION_LABELS = {
  left: 'Izquierda',
  right: 'Derecha',
  up: 'Arriba',
  down: 'Abajo',
  jump: 'Saltar',
};
export const GAMEPAD_BUTTON_LABELS = {
  0: 'A',
  1: 'B',
  2: 'X',
  3: 'Y',
  4: 'LB',
  5: 'RB',
  6: 'LT',
  7: 'RT',
  8: 'Back',
  9: 'Start',
  12: 'Cruceta arriba',
  13: 'Cruceta abajo',
  14: 'Cruceta izquierda',
  15: 'Cruceta derecha',
};
export const GAMEPAD_BUTTON_IDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15];
export const TOUCH_CONTROL_LABELS = {
  joystick: 'Joystick táctil',
  button: 'Botón táctil',
  '': 'Sin control táctil',
};

const DEFAULT_ACTIONS = {
  left: { keys: ['KeyA', 'ArrowLeft'], buttons: [14], touch: 'joystick' },
  right: { keys: ['KeyD', 'ArrowRight'], buttons: [15], touch: 'joystick' },
  up: { keys: ['KeyW', 'ArrowUp'], buttons: [12], touch: 'joystick' },
  down: { keys: ['KeyS', 'ArrowDown'], buttons: [13], touch: 'joystick' },
  jump: { keys: ['Space'], buttons: [0], touch: 'button' },
};

// Segundo jugador local: teclas propias (IJKL + Enter) y controles táctiles
// separados de los del jugador 1.
const DEFAULT_PLAYER2_ACTIONS = {
  left: { keys: ['KeyJ'], buttons: [], touch: 'joystick' },
  right: { keys: ['KeyL'], buttons: [], touch: 'joystick' },
  up: { keys: ['KeyI'], buttons: [], touch: 'joystick' },
  down: { keys: ['KeyK'], buttons: [], touch: 'joystick' },
  jump: { keys: ['Enter'], buttons: [], touch: 'button' },
};

function copyActionDef(def) {
  return {
    keys: Array.isArray(def.keys) ? def.keys.slice() : [],
    buttons: Array.isArray(def.buttons) ? def.buttons.slice() : [],
    touch: typeof def.touch === 'string' ? def.touch : '',
  };
}

export function defaultProjectActions() {
  const out = {};
  for (const action of PROJECT_ACTIONS) out[action] = copyActionDef(DEFAULT_ACTIONS[action]);
  return out;
}

export function defaultProjectActions2() {
  const out = {};
  for (const action of PROJECT_ACTIONS) out[action] = copyActionDef(DEFAULT_PLAYER2_ACTIONS[action]);
  return out;
}

export function cleanKeyCode(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > 24) return '';
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(raw)) return '';
  return raw;
}

export function cleanGamepadButton(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isInteger(n) || n < 0 || n > 15) return null;
  return n;
}

function normalizeActionSet(raw, defaults) {
  const out = {};
  for (const action of PROJECT_ACTIONS) out[action] = copyActionDef(defaults[action]);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const action of PROJECT_ACTIONS) {
    const src = raw[action];
    if (!src || typeof src !== 'object') continue;
    if (Array.isArray(src.keys)) {
      const keys = [];
      for (const item of src.keys) {
        const code = cleanKeyCode(item);
        if (code && !keys.includes(code)) keys.push(code);
        if (keys.length >= 4) break;
      }
      out[action].keys = keys;
    }
    if (Array.isArray(src.buttons)) {
      const buttons = [];
      for (const item of src.buttons) {
        const n = cleanGamepadButton(item);
        if (n !== null && !buttons.includes(n)) buttons.push(n);
        if (buttons.length >= 4) break;
      }
      out[action].buttons = buttons;
    }
    if (src.touch !== undefined) {
      const touch = String(src.touch || '').toLowerCase();
      if (action === 'jump') out[action].touch = touch === 'button' ? 'button' : '';
      else out[action].touch = touch === 'joystick' ? 'joystick' : '';
    }
  }
  return out;
}

export function normalizeActionBindings(raw) {
  return normalizeActionSet(raw, DEFAULT_ACTIONS);
}

export function normalizePlayer2Bindings(raw) {
  return normalizeActionSet(raw, DEFAULT_PLAYER2_ACTIONS);
}

export function actionKeyLabel(code) {
  const value = String(code || '');
  if (!value) return 'Sin tecla';
  const arrows = { ArrowUp: 'Flecha arriba', ArrowDown: 'Flecha abajo', ArrowLeft: 'Flecha izquierda', ArrowRight: 'Flecha derecha' };
  if (arrows[value]) return arrows[value];
  if (value === 'Space') return 'Espacio';
  if (value === 'Enter') return 'Enter';
  if (value === 'ShiftLeft' || value === 'ShiftRight') return 'Shift';
  if (value === 'ControlLeft' || value === 'ControlRight') return 'Ctrl';
  if (value === 'AltLeft' || value === 'AltRight') return 'Alt';
  if (value.startsWith('Key')) return value.slice(3);
  if (value.startsWith('Digit')) return value.slice(5);
  if (value.startsWith('Numpad')) return `Num ${value.slice(6)}`;
  return value;
}

export function gamepadButtonLabel(index) {
  if (index === null || index === undefined || index === '') return 'Sin mando';
  const label = GAMEPAD_BUTTON_LABELS[Number(index)];
  return label ? label : `Botón ${index}`;
}

export function touchControlLabel(mode) {
  return TOUCH_CONTROL_LABELS[String(mode ?? '')] || TOUCH_CONTROL_LABELS[''];
}
