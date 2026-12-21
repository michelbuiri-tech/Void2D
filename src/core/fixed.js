// Probon · punto fijo Q10. La simulación trabaja en "unidades de tile":
// 1 tile = FP unidades. El render convierte a píxeles.
export const FP = 1024;
export const FP_SHIFT = 10;
export const FP_HALF = FP >> 1;
export const TURNS = 4096;
export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// Multiplicación Q10 con truncamiento hacia cero: estable y repetible.
export function fmul(a, b) {
  return Math.trunc((a * b) / FP);
}

export function fdiv(a, b) {
  return b === 0 ? 0 : Math.trunc((a * FP) / b);
}

// Raíz de una distancia al cuadrado Q20 que devuelve Q10.
export function fsqrt(a) {
  if (a <= 0) return 0;
  return Math.trunc(Math.sqrt(a));
}

export function fdist2(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function fdist(ax, ay, bx, by) {
  return Math.trunc(Math.sqrt(fdist2(ax, ay, bx, by)));
}

export function fnormalize(x, y) {
  const d = Math.trunc(Math.sqrt(x * x + y * y));
  if (d === 0) return { x: 0, y: 0 };
  return { x: Math.trunc((x * FP) / d), y: Math.trunc((y * FP) / d) };
}

// Tabla de seno/coseno cuantizada a Q10. El índice es un "turno" 0..4095.
const SIN_TABLE = new Int32Array(TURNS + 1);
const COS_TABLE = new Int32Array(TURNS + 1);
for (let i = 0; i <= TURNS; i++) {
  const a = (i / TURNS) * TAU;
  SIN_TABLE[i] = Math.round(Math.sin(a) * FP);
  COS_TABLE[i] = Math.round(Math.cos(a) * FP);
}

export function normTurn(t) {
  t = Math.trunc(t) % TURNS;
  return t < 0 ? t + TURNS : t;
}

export function sinTurn(t) {
  t = normTurn(t);
  const i = Math.floor(t);
  const f = t - i;
  return lerp(SIN_TABLE[i], SIN_TABLE[i + 1], f) | 0;
}

export function cosTurn(t) {
  t = normTurn(t);
  const i = Math.floor(t);
  const f = t - i;
  return lerp(COS_TABLE[i], COS_TABLE[i + 1], f) | 0;
}

// Convierte una dirección en un turno 0..4095. Se cuantiza para que el
// resultado sea estable entre motores y clientes.
export function turnFromVec(x, y) {
  if (x === 0 && y === 0) return 0;
  let t = Math.round((Math.atan2(y, x) / TAU) * TURNS);
  return normTurn(t);
}

export function vecFromTurn(t, length) {
  return {
    x: Math.trunc((cosTurn(t) * length) / FP),
    y: Math.trunc((sinTurn(t) * length) / FP),
  };
}

export function rotateVec(x, y, turn) {
  const c = cosTurn(turn);
  const s = sinTurn(turn);
  return {
    x: fmul(x, c) - fmul(y, s),
    y: fmul(x, s) + fmul(y, c),
  };
}

// Interpolación angular por el camino corto (grados de turno).
export function lerpTurn(a, b, t) {
  a = normTurn(a);
  b = normTurn(b);
  let d = b - a;
  if (d > TURNS / 2) d -= TURNS;
  if (d < -TURNS / 2) d += TURNS;
  const r = a + d * t;
  return r < 0 ? r + TURNS : r >= TURNS ? r - TURNS : r;
}

export const floorDiv = (a, b) => Math.floor(a / b);
export const mod = (a, b) => ((a % b) + b) % b;

export function pointInRect(px, py, rx, ry, rw, rh) {
  return px >= rx && py >= ry && px < rx + rw && py < ry + rh;
}

export function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

export function hash32(x) {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

export function tintToRgba(tint, alpha = 1) {
  const r = ((tint >>> 24) & 255) / 255;
  const g = ((tint >>> 16) & 255) / 255;
  const b = ((tint >>> 8) & 255) / 255;
  const a = ((tint & 255) / 255) * alpha;
  return [r, g, b, a];
}

export function rgbaToTint(r, g, b, a = 255) {
  return (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

export function mixTint(a, b, t) {
  const ar = (a >>> 24) & 255, ag = (a >>> 16) & 255, ab = (a >>> 8) & 255, aa = a & 255;
  const br = (b >>> 24) & 255, bg = (b >>> 16) & 255, bb = (b >>> 8) & 255, ba = b & 255;
  return rgbaToTint(
    ar + (br - ar) * t,
    ag + (bg - ag) * t,
    ab + (bb - ab) * t,
    aa + (ba - aa) * t
  );
}
