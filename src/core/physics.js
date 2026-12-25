// Física 2D determinista para la simulación de Probon.
// Todas las coordenadas están en Q10: 1 tile = FP unidades.
import { FP, floorDiv, clamp, fdist, fdist2, fsqrt, fmul, normTurn, turnFromVec, cosTurn, sinTurn } from './fixed.js';
import { isSolidTile } from './worldgen.js';

export const ACTOR_RADIUS = 330; // ~0.32 tile

function resolveCircleTile(px, py, radius, bx, by) {
  const nx = clamp(px, bx, bx + FP);
  const ny = clamp(py, by, by + FP);
  let dx = px - nx;
  let dy = py - ny;
  const r2 = radius * radius;
  let d2 = dx * dx + dy * dy;
  if (d2 >= r2) return null;

  if (d2 === 0) {
    // El centro quedó dentro del tile: salimos por el lado más cercano.
    const left = px - bx;
    const right = bx + FP - px;
    const top = py - by;
    const bottom = by + FP - py;
    const m = Math.min(left, right, top, bottom);
    if (m === left) px = bx - radius;
    else if (m === right) px = bx + FP + radius;
    else if (m === top) py = by - radius;
    else py = by + FP + radius;
    return { x: px, y: py, hit: true };
  }

  const d = fsqrt(d2); // Q20 -> Q10
  if (d <= 0) return null;
  const push = radius - d;
  // dx/dy son Q10; el empuje se reparte con aritmética entera.
  px += Math.trunc((dx * push) / d);
  py += Math.trunc((dy * push) / d);
  return { x: px, y: py, hit: true };
}

// Resuelve el círculo contra todos los tiles sólidos cercanos. Devuelve una
// posición corregida; se repite unas pocas veces para esquinas.
export function collideCircleWorld(world, x, y, radius = ACTOR_RADIUS, options = {}) {
  const passable = typeof options?.passable === 'function' ? options.passable : null;
  let px = x | 0;
  let py = y | 0;
  for (let iter = 0; iter < 3; iter++) {
    const minTx = floorDiv(px - radius - 1, FP);
    const maxTx = floorDiv(px + radius + 1, FP);
    const minTy = floorDiv(py - radius - 1, FP);
    const maxTy = floorDiv(py + radius + 1, FP);
    let moved = false;
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = world.tileForPhysics(tx, ty);
        if (!isSolidTile(tile)) continue;
        if (passable && passable(tile, tx, ty)) continue;
        const res = resolveCircleTile(px, py, radius, tx * FP, ty * FP);
        if (res) {
          px = res.x;
          py = res.y;
          moved = true;
        }
        if (!moved && tile === 10) {
          // Los muros se comportan igual que los tiles sólidos.
        }
      }
    }
    if (!moved) break;
  }
  return { x: px, y: py };
}

export function resolveCircleCircle(ax, ay, ar, bx, by, br) {
  const minD = ar + br;
  const d2 = fdist2(ax, ay, bx, by);
  if (d2 >= minD * minD) return null;
  const d = fsqrt(d2);
  if (d === 0) {
    return { ax: ax - minD, ay: ay, bx: bx + minD, by: by };
  }
  const overlap = minD - d;
  const nx = Math.trunc(((bx - ax) * FP) / d);
  const ny = Math.trunc(((by - ay) * FP) / d);
  const push = Math.trunc(overlap / 2);
  return {
    ax: ax - Math.trunc((nx * push) / FP),
    ay: ay - Math.trunc((ny * push) / FP),
    bx: bx + Math.trunc((nx * push) / FP),
    by: by + Math.trunc((ny * push) / FP),
  };
}

export function circleVsAABB(cx, cy, r, bx, by, bw, bh) {
  const nx = clamp(cx, bx, bx + bw);
  const ny = clamp(cy, by, by + bh);
  return fdist2(cx, cy, nx, ny) < r * r;
}

export function raycastTiles(world, x, y, dx, dy, maxTiles = 12, solidCheck = null) {
  // Muestreo determinista con paso de 0.25 tile. Devuelve el primer impacto
  // o el punto final si no encuentra nada.
  const len = Math.trunc(Math.sqrt(dx * dx + dy * dy));
  if (len === 0) return { hit: false, x, y };
  const nx = Math.trunc((dx * FP) / len);
  const ny = Math.trunc((dy * FP) / len);
  const step = Math.max(1, Math.trunc(FP / 4));
  const maxSteps = Math.min(256, Math.trunc((maxTiles * FP) / step));
  for (let i = 1; i <= maxSteps; i++) {
    const px = x + Math.trunc((nx * i * step) / FP);
    const py = y + Math.trunc((ny * i * step) / FP);
    const tx = floorDiv(px, FP);
    const ty = floorDiv(py, FP);
    const tile = world.tileForPhysics(tx, ty);
    const solid = solidCheck ? solidCheck(tx, ty, tile) : isSolidTile(tile);
    if (solid) return { hit: true, x: px, y: py, tx, ty, tile };
  }
  return { hit: false, x: x + nx * maxTiles, y: y + ny * maxTiles };
}

// Línea de visión para IA y path smoothing. Muestrea a 0.2 tile.
export function lineOfSight(world, x0, y0, x1, y1, maxTiles = 20) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d2 = dx * dx + dy * dy;
  const max = maxTiles * FP;
  if (d2 > max * max) return false;
  if (d2 === 0) return true;
  const steps = Math.max(1, Math.ceil(Math.sqrt(d2) / (FP * 0.2)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    const tx = floorDiv(Math.round(px), FP);
    const ty = floorDiv(Math.round(py), FP);
    if (world.isSolidAt(tx, ty)) return false;
  }
  return true;
}

export function rotatePoint(px, py, angleTurn) {
  return {
    x: fmul(px, cosTurn(angleTurn)) - fmul(py, sinTurn(angleTurn)),
    y: fmul(px, sinTurn(angleTurn)) + fmul(py, cosTurn(angleTurn)),
  };
}

export function facingTurn(dx, dy) {
  return turnFromVec(dx, dy);
}

export function speedForDirection(dx, dy, speed) {
  if (dx === 0 && dy === 0) return { vx: 0, vy: 0 };
  if (dx !== 0 && dy !== 0) {
    // diagonal a 0.7071 para no correr más rápido en diagonal
    const s = Math.trunc(fmul(speed, 724)); // 0.70703125
    return { vx: dx * s, vy: dy * s };
  }
  return { vx: dx * speed, vy: dy * speed };
}

export function turnTowards(current, target, maxTurn) {
  current = normTurn(current);
  target = normTurn(target);
  let d = target - current;
  if (d > 2048) d -= 4096;
  if (d < -2048) d += 4096;
  if (Math.abs(d) <= maxTurn) return target;
  return normTurn(current + Math.sign(d) * maxTurn);
}

export function normalize(x, y) {
  const d = Math.sqrt(x * x + y * y);
  if (d === 0) return { x: 0, y: 0 };
  return { x: x / d, y: y / d };
}

export { clamp, floorDiv };
