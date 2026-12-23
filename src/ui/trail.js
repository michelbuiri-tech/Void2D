// Rastro de los jugadores remotos: guarda sus últimas posiciones interpoladas
// (unos 3 segundos) para dibujar detrás de su sprite puntos que se desvanecen
// hacia atrás, también en el minimapa con un color más tenue. Un salto grande
// o salir de la sala limpia el rastro.
import { minimapPlayerColor, minimapPoint } from './minimap.js';

export const TRAIL_MS = 3000;        // vida de un punto del rastro (3 s)
export const TRAIL_STEP_MS = 100;    // separación mínima entre puntos
export const TRAIL_MAX_POINTS = 30;  // tope de puntos por jugador
export const TRAIL_WORLD_ALPHA = 0.62;
export const TRAIL_MINIMAP_ALPHA = 0.28; // en el minimapa el color es más tenue
export const TRAIL_WORLD_MIN_RADIUS = 1;
export const TRAIL_WORLD_MAX_RADIUS = 2.6;
export const TRAIL_MINIMAP_MIN_RADIUS = 0.8;
export const TRAIL_MINIMAP_MAX_RADIUS = 2.2;
export const TRAIL_SKIP_TILES = 0.5; // no se pinta el punto pegado al sprite

const TAU = Math.PI * 2;

// Opacidad de un punto según su antigüedad: 1 recién puesto, 0.5 a mitad de
// su vida y 0 al cumplirla; así el rastro se desvanece hacia atrás.
export function trailAlpha(ageMs, lifeMs = TRAIL_MS) {
  const life = Number.isFinite(lifeMs) && lifeMs > 0 ? lifeMs : TRAIL_MS;
  const age = Number.isFinite(ageMs) ? ageMs : 0;
  if (age <= 0) return 1;
  if (age >= life) return 0;
  return 1 - age / life;
}

// Crea un rastro vacío para un jugador remoto.
export function createTrail(id, name = '') {
  return { id: Number(id) || 0, name: String(name || ''), points: [] };
}

// Quita del rastro los puntos que ya cumplieron su vida (unos 3 segundos).
export function pruneTrail(trail, now, lifeMs = TRAIL_MS) {
  if (!trail || !Array.isArray(trail.points)) return trail;
  const life = Number.isFinite(lifeMs) && lifeMs > 0 ? lifeMs : TRAIL_MS;
  const t = Number.isFinite(now) ? now : 0;
  const pts = trail.points;
  let cut = 0;
  while (cut < pts.length && t - pts[cut].t >= life) cut++;
  if (cut > 0) pts.splice(0, cut);
  return trail;
}

// Añade una posición interpolada al rastro: como mucho un punto cada
// TRAIL_STEP_MS y nunca más de TRAIL_MAX_POINTS; devuelve si lo añadió.
export function addTrailPoint(trail, x, y, t) {
  if (!trail || !Array.isArray(trail.points)) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(t)) return false;
  pruneTrail(trail, t);
  const pts = trail.points;
  const last = pts[pts.length - 1];
  if (last && t - last.t < TRAIL_STEP_MS) return false;
  pts.push({ t, x, y });
  while (pts.length > TRAIL_MAX_POINTS) pts.shift();
  return true;
}

function trailDotRadius(alpha, minRadius, maxRadius) {
  return minRadius + (maxRadius - minRadius) * alpha;
}

// Dibuja el rastro de cada jugador remoto en el mapa: puntos de su color,
// más pequeños y transparentes cuanto más viejos (alpha 1 → 0); el punto
// pegado al sprite actual no se pinta para no taparlo. Devuelve cuántos
// puntos dibujó.
export function drawWorldTrails(ctx, width, height, trails, toScreen, options = {}) {
  if (!ctx || !Array.isArray(trails) || !trails.length || typeof toScreen !== 'function') return 0;
  const maxAlpha = Number.isFinite(options.alpha) ? options.alpha : TRAIL_WORLD_ALPHA;
  const skip = Number.isFinite(options.skipTiles) ? options.skipTiles : TRAIL_SKIP_TILES;
  const minRadius = Number.isFinite(options.minRadius) ? options.minRadius : TRAIL_WORLD_MIN_RADIUS;
  const maxRadius = Number.isFinite(options.maxRadius) ? options.maxRadius : TRAIL_WORLD_MAX_RADIUS;
  let drawn = 0;
  ctx.save();
  for (const trail of trails) {
    if (!trail || !Array.isArray(trail.points)) continue;
    const color = minimapPlayerColor(trail.id);
    const cx = Number(trail.x), cy = Number(trail.y);
    for (const p of trail.points) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const alpha = Math.max(0, Math.min(1, Number(p.alpha) || 0));
      if (!(alpha > 0)) continue;
      if (skip > 0 && Number.isFinite(cx) && Number.isFinite(cy) && Math.hypot(p.x - cx, p.y - cy) < skip) continue;
      const s = toScreen(p.x, p.y);
      if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      if (s.x < -8 || s.y < -8 || s.x > width + 8 || s.y > height + 8) continue;
      ctx.globalAlpha = alpha * maxAlpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, trailDotRadius(alpha, minRadius, maxRadius), 0, TAU);
      ctx.fill();
      drawn++;
    }
  }
  ctx.restore();
  return drawn;
}

// Dibuja el rastro de los jugadores remotos en el minimapa con un color más
// tenue y el mismo desvanecido hacia atrás; los puntos fuera del minimapa no
// se pintan.
export function drawMinimapTrails(ctx, width, height, centerTile, step, trails, options = {}) {
  if (!ctx || !Array.isArray(trails) || !trails.length) return 0;
  const maxAlpha = Number.isFinite(options.alpha) ? options.alpha : TRAIL_MINIMAP_ALPHA;
  const skip = Number.isFinite(options.skipTiles) ? options.skipTiles : TRAIL_SKIP_TILES;
  const minRadius = Number.isFinite(options.minRadius) ? options.minRadius : TRAIL_MINIMAP_MIN_RADIUS;
  const maxRadius = Number.isFinite(options.maxRadius) ? options.maxRadius : TRAIL_MINIMAP_MAX_RADIUS;
  let drawn = 0;
  ctx.save();
  for (const trail of trails) {
    if (!trail || !Array.isArray(trail.points)) continue;
    const color = minimapPlayerColor(trail.id);
    const cx = Number(trail.x), cy = Number(trail.y);
    for (const p of trail.points) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const alpha = Math.max(0, Math.min(1, Number(p.alpha) || 0));
      if (!(alpha > 0)) continue;
      if (skip > 0 && Number.isFinite(cx) && Number.isFinite(cy) && Math.hypot(p.x - cx, p.y - cy) < skip) continue;
      const s = minimapPoint(p.x, p.y, centerTile, width, height, step);
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      if (s.x < 0 || s.y < 0 || s.x > width || s.y > height) continue;
      ctx.globalAlpha = alpha * maxAlpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, trailDotRadius(alpha, minRadius, maxRadius), 0, TAU);
      ctx.fill();
      drawn++;
    }
  }
  ctx.restore();
  return drawn;
}
