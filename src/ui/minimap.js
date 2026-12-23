// Marcadores de los jugadores de la sala en el minimapa: punto de color con
// su nombre si están dentro del radio, y flecha en el borde apuntando hacia
// ellos si quedan fuera. Las posiciones que llegan ya están interpoladas
// entre snapshots para que los puntos no salten.

export const MINIMAP_MARKER_COLORS = [
  '#ff7a7a', '#7fd3ff', '#ffd166', '#a5e98a', '#d7a6ff', '#ff9e6b', '#7ff0e0', '#f7a8d8',
];

export const MINIMAP_MARKER_EDGE = 8;

// Color estable por jugador (según su id) para el punto, el nombre y la flecha.
export function minimapPlayerColor(id) {
  const n = Math.abs(Math.trunc(Number(id) || 0));
  return MINIMAP_MARKER_COLORS[n % MINIMAP_MARKER_COLORS.length];
}

// Proyecta una posición del mundo (en tiles) al píxel del minimapa.
export function minimapPoint(worldX, worldY, centerTile, width, height, step) {
  const tx = Number(centerTile && centerTile.tx) || 0;
  const ty = Number(centerTile && centerTile.ty) || 0;
  return {
    x: Math.floor(width / 2) + (worldX - tx) * step,
    y: Math.floor(height / 2) + (worldY - ty) * step,
  };
}

// Marcador de un jugador: si está dentro del radio del minimapa devuelve su
// punto; si queda fuera, la posición de la flecha en el borde y su dirección.
export function minimapMarker(worldX, worldY, centerTile, width, height, step, edge = MINIMAP_MARKER_EDGE) {
  const point = minimapPoint(worldX, worldY, centerTile, width, height, step);
  const cx = Math.floor(width / 2), cy = Math.floor(height / 2);
  const dx = point.x - cx, dy = point.y - cy;
  const distance = Math.hypot(dx, dy);
  const radius = Math.min(width, height) / 2;
  if (distance <= radius) {
    return { inside: true, x: point.x, y: point.y, dx, dy, distance, angle: 0 };
  }
  const angle = Math.atan2(dy, dx);
  const margin = Math.max(2, Math.min(edge, Math.min(width, height) / 4));
  const maxX = Math.max(0, width / 2 - margin);
  const maxY = Math.max(0, height / 2 - margin);
  let t = 1;
  if (Math.abs(dx) > 1e-9) t = Math.min(t, maxX / Math.abs(dx));
  if (Math.abs(dy) > 1e-9) t = Math.min(t, maxY / Math.abs(dy));
  return { inside: false, x: cx + dx * t, y: cy + dy * t, dx, dy, distance, angle };
}

function measureName(ctx, text) {
  if (ctx && typeof ctx.measureText === 'function') {
    const m = ctx.measureText(text);
    if (m && Number.isFinite(m.width)) return m.width;
  }
  return String(text).length * 5;
}

function fitPlayerName(ctx, name, maxWidth) {
  const text = String(name ?? '').trim();
  if (!text || !(maxWidth > 0)) return '';
  if (measureName(ctx, text) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && measureName(ctx, `${cut}…`) > maxWidth) cut = cut.slice(0, -1);
  return cut.length ? `${cut}…` : '';
}

function drawPlayerDot(ctx, x, y, color) {
  ctx.beginPath();
  ctx.arc(x, y, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(4, 16, 12, 0.92)';
  ctx.stroke();
}

function drawEdgeArrow(ctx, x, y, angle, color) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const tipX = x + cos * 6, tipY = y + sin * 6;
  const baseX = x - cos * 5, baseY = y - sin * 5;
  const perpX = -sin * 4.2, perpY = cos * 4.2;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(baseX + perpX, baseY + perpY);
  ctx.lineTo(baseX - perpX, baseY - perpY);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(4, 16, 12, 0.92)';
  ctx.stroke();
}

function drawPlayerName(ctx, name, x, y, width, height, color) {
  const size = 8;
  const gap = 7;
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textBaseline = 'middle';
  let align = 'left';
  let tx = x + gap;
  let maxW = width - 2 - tx;
  if (maxW < 22 && x - gap - 2 > maxW) {
    align = 'right';
    tx = x - gap;
    maxW = tx - 2;
  }
  const label = fitPlayerName(ctx, name, maxW);
  if (!label) return;
  const ty = Math.max(size / 2 + 2, Math.min(height - size / 2 - 2, y));
  ctx.textAlign = align;
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(4, 16, 12, 0.92)';
  if (typeof ctx.strokeText === 'function') ctx.strokeText(label, tx, ty);
  ctx.fillStyle = color;
  ctx.fillText(label, tx, ty);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// Dibuja a los jugadores de la sala sobre el minimapa. Devuelve cuántos
// jugadores dibujó (sin contar al propio). `peers` trae { id, name, x, y } con
// la posición interpolada de cada jugador.
export function drawMinimapPlayers(ctx, width, height, centerTile, step, peers, options = {}) {
  if (!ctx || !Array.isArray(peers) || !peers.length) return 0;
  const ownId = Number(options.ownId) || 0;
  const withNames = options.names !== false;
  const edge = Number.isFinite(options.edge) ? options.edge : MINIMAP_MARKER_EDGE;
  const list = [];
  for (const p of peers) {
    if (!p || typeof p !== 'object') continue;
    const id = Number(p.id) || 0;
    if (ownId && id === ownId) continue;
    const wx = Number(p.x), wy = Number(p.y);
    if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
    const name = String(p.name || `Jugador ${id}`).slice(0, 16).trim();
    list.push({ id, name, x: wx, y: wy });
  }
  if (!list.length) return 0;
  ctx.save();
  for (const p of list) {
    const color = minimapPlayerColor(p.id);
    const marker = minimapMarker(p.x, p.y, centerTile, width, height, step, edge);
    if (marker.inside) drawPlayerDot(ctx, marker.x, marker.y, color);
    else drawEdgeArrow(ctx, marker.x, marker.y, marker.angle, color);
    if (withNames) drawPlayerName(ctx, p.name, marker.x, marker.y, width, height, color);
  }
  ctx.restore();
  return list.length;
}
