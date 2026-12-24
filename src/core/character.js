// Componentes configurables de personaje, colisión y seguimiento de cámara
// para los proyectos 2D de Probon. Se guardan dentro de cada objeto de escena.
export const CHARACTER_MODES = ['topdown', 'platformer', 'none'];
export const CHARACTER_MODE_LABELS = {
  topdown: 'Cenital',
  platformer: 'Plataformas',
  none: 'Sin movimiento',
};
export const DEFAULT_CHARACTER = Object.freeze({
  mode: 'topdown',
  speed: 4.5,
  gravity: 24,
  jump: 8.5,
});
export const DEFAULT_COLLIDER = Object.freeze({
  enabled: true,
  solid: false,
  width: 1,
  height: 1,
});
export const DEFAULT_CAMERA_FOLLOW = Object.freeze({
  enabled: true,
  smooth: 9,
  offsetX: 0,
  offsetY: 0,
});
export const CHARACTER_LIMITS = Object.freeze({
  speed: [0.1, 30],
  gravity: [0, 120],
  jump: [0, 40],
  collider: [0.1, 8],
  cameraSmooth: [0, 40],
  cameraOffset: [-32, 32],
});

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round3(value, fallback = 0) {
  return Math.round(finite(value, fallback) * 1000) / 1000;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function flag(value, fallback) {
  if (value === undefined || value === null) return !!fallback;
  return !(value === false || value === 0 || value === '0' || value === 'false');
}

export function normalizeCharacter(raw, base = DEFAULT_CHARACTER) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const b = base && typeof base === 'object' ? base : DEFAULT_CHARACTER;
  const rawMode = String(src.mode ?? b.mode ?? DEFAULT_CHARACTER.mode).toLowerCase();
  let mode = 'topdown';
  if (rawMode === 'platformer' || rawMode === 'plataformas') mode = 'platformer';
  else if (rawMode === 'none' || rawMode === 'ninguno') mode = 'none';
  else if (rawMode === 'topdown' || rawMode === 'cenital') mode = 'topdown';
  else if (b.mode === 'platformer' || b.mode === 'none') mode = b.mode;
  return {
    mode,
    speed: clamp(round3(src.speed, finite(b.speed, DEFAULT_CHARACTER.speed)), ...CHARACTER_LIMITS.speed),
    gravity: clamp(round3(src.gravity, finite(b.gravity, DEFAULT_CHARACTER.gravity)), ...CHARACTER_LIMITS.gravity),
    jump: clamp(round3(src.jump, finite(b.jump, DEFAULT_CHARACTER.jump)), ...CHARACTER_LIMITS.jump),
  };
}

export function normalizeCollider(raw, base = DEFAULT_COLLIDER) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const b = base && typeof base === 'object' ? base : DEFAULT_COLLIDER;
  return {
    enabled: flag(src.enabled, b.enabled),
    solid: flag(src.solid, b.solid),
    width: clamp(round3(src.width, finite(b.width, DEFAULT_COLLIDER.width)), ...CHARACTER_LIMITS.collider),
    height: clamp(round3(src.height, finite(b.height, DEFAULT_COLLIDER.height)), ...CHARACTER_LIMITS.collider),
  };
}

export function normalizeCameraFollow(raw, base = DEFAULT_CAMERA_FOLLOW) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const b = base && typeof base === 'object' ? base : DEFAULT_CAMERA_FOLLOW;
  return {
    enabled: flag(src.enabled, b.enabled),
    smooth: clamp(round3(src.smooth, finite(b.smooth, DEFAULT_CAMERA_FOLLOW.smooth)), ...CHARACTER_LIMITS.cameraSmooth),
    offsetX: clamp(round3(src.offsetX, finite(b.offsetX, DEFAULT_CAMERA_FOLLOW.offsetX)), ...CHARACTER_LIMITS.cameraOffset),
    offsetY: clamp(round3(src.offsetY, finite(b.offsetY, DEFAULT_CAMERA_FOLLOW.offsetY)), ...CHARACTER_LIMITS.cameraOffset),
  };
}

export function characterModeLabel(mode) {
  return CHARACTER_MODE_LABELS[mode] || CHARACTER_MODE_LABELS.topdown;
}
