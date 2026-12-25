import { Rng, hash2 } from '../core/rng.js';
import { AUTOTILE_GROUPS, canonicalAutotileMasks } from '../core/autotile.js';
import { wangFrameName, WANG_TILE_KINDS } from '../core/wang.js';

export const ATLAS_SIZE = 1024;

function fill(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
}

function circlePixels(ctx, cx, cy, r, color) {
  ctx.fillStyle = color;
  const r2 = r * r;
  for (let y = -Math.ceil(r); y <= Math.ceil(r); y++) {
    const w = Math.floor(Math.sqrt(Math.max(0, r2 - y * y)));
    ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
  }
}

function ellipsePixels(ctx, cx, cy, rx, ry, color) {
  ctx.fillStyle = color;
  for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) {
    const t = 1 - (y * y) / (ry * ry);
    if (t < 0) continue;
    const w = Math.floor(Math.sqrt(t) * rx);
    ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
  }
}

function speckles(ctx, rng, count, x, y, w, h, colors, min = 1, max = 2) {
  for (let i = 0; i < count; i++) {
    const px = x + Math.floor(rng.next() * w);
    const py = y + Math.floor(rng.next() * h);
    const size = min + Math.floor(rng.next() * (max - min + 1));
    fill(ctx, px, py, size, size, colors[Math.floor(rng.next() * colors.length)]);
  }
}

function leafCluster(ctx, cx, cy, r, dark, mid, light, rng) {
  circlePixels(ctx, cx + 1, cy + 2, r, dark);
  circlePixels(ctx, cx, cy, Math.floor(r * 0.86), mid);
  const n = Math.max(5, Math.floor(r / 2));
  for (let i = 0; i < n; i++) {
    const a = rng.next() * Math.PI * 2;
    const rr = rng.next() * r * 0.72;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    fill(ctx, px - 1, py - 1, 2 + (rng.next() < 0.3 ? 1 : 0), 1 + (rng.next() < 0.2 ? 1 : 0), light);
  }
}

function drawTile(ctx, kind, frame, rng, opts = {}) {
  const palette = {
    deep: ['#0b3042', '#0e3a4d', '#123f53', '#15495a', '#1b5663'],
    water: ['#155e70', '#196b7e', '#23818d', '#2e9198', '#5db8b4'],
    sand: ['#c9b579', '#d8c58b', '#e4d39c', '#b9a36c', '#f0e0ae'],
    grass: ['#438c59', '#4f9d64', '#59aa6d', '#3a7d50', '#72bd7e'],
    forest: ['#326c4a', '#3d7e55', '#478c5d', '#2a5c41', '#76a86a'],
    stone: ['#717d84', '#87939a', '#9ba6a9', '#5f6d75', '#b9c1c0'],
    snow: ['#d6e5e4', '#e5f0ed', '#c3d9da', '#aec9cf', '#ffffff'],
    path: ['#8f7c59', '#a28d66', '#b19b72', '#7e6c4b', '#c5ae82'],
    wood: ['#805e3c', '#957046', '#a57d50', '#6e5033', '#bf9563'],
    flagstone: ['#6e7d79', '#7d8d88', '#8e9c96', '#5d6c68', '#a1ada4'],
    wall: ['#646a6d', '#787f82', '#8a9293', '#565c60', '#a6adaa'],
    mud: ['#4b3a28', '#5b4430', '#6a513a', '#3f3022', '#7d6045'],
    lava: ['#7a1f0d', '#b83412', '#e05a1c', '#f59a2e', '#ffd166'],
    swamp: ['#2c4634', '#37573c', '#446a4a', '#223828', '#5f8a5b'],
  }[kind];
  fill(ctx, 0, 0, 32, 32, palette[0]);
  if (kind === 'water' || kind === 'deep') {
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const wave = Math.sin((x + frame * 7 + rng.next() * 0.01) * 0.38) + Math.sin((x + y * 0.12 + frame * 9) * 0.24);
        if (wave > (kind === 'deep' ? 1.55 : 1.35)) {
          fill(ctx, x, y, 1, 1, kind === 'deep' ? palette[2] : palette[4]);
        }
      }
    }
    speckles(ctx, rng, kind === 'deep' ? 18 : 26, 0, 0, 32, 32, kind === 'deep' ? [palette[1], palette[2]] : [palette[2], palette[3]], 1, 2);
    if (kind === 'water') {
      for (let i = 0; i < 4; i++) fill(ctx, 4 + i * 7, 5 + ((i * 11) % 21), 4, 1, '#8fd3ca');
    }
  } else if (kind === 'grass' || kind === 'forest') {
    speckles(ctx, rng, kind === 'forest' ? 85 : 65, 1, 1, 30, 30, [palette[1], palette[2], palette[3], palette[4]], 1, 2);
    for (let i = 0; i < 12; i++) {
      const x = 2 + Math.floor(rng.next() * 28);
      const y = 3 + Math.floor(rng.next() * 25);
      fill(ctx, x, y, 1, 3, palette[4]);
      fill(ctx, x + 1, y + 1, 1, 2, palette[2]);
    }
    if (kind === 'forest') {
      speckles(ctx, rng, 20, 1, 1, 29, 29, [palette[3], palette[1]], 2, 3);
      for (let i = 0; i < 5; i++) {
        const x = Math.floor(rng.next() * 29);
        const y = Math.floor(rng.next() * 29);
        fill(ctx, x, y, 3, 1, '#6d9c67');
        fill(ctx, x + 1, y + 1, 2, 1, '#497b57');
      }
    }
    if (frame >= 2 && kind === 'grass') {
      for (let i = 0; i < 3; i++) {
        const x = 4 + Math.floor(rng.next() * 23);
        const y = 5 + Math.floor(rng.next() * 22);
        fill(ctx, x, y, 2, 2, i === 0 ? '#f0d062' : '#e7e1c8');
        fill(ctx, x, y + 2, 1, 2, palette[3]);
      }
    }
  } else if (kind === 'stone' || kind === 'flagstone') {
    speckles(ctx, rng, 75, 1, 1, 30, 30, [palette[1], palette[2], palette[3], palette[4]], 1, 3);
    for (let i = 0; i < 4; i++) {
      const x = Math.floor(rng.next() * 27) + 1;
      const y = Math.floor(rng.next() * 27) + 1;
      fill(ctx, x, y, 1, 5, palette[3]);
      fill(ctx, x + 1, y + 4, 4, 1, palette[3]);
      fill(ctx, x + 2, y + 1, 1, 2, palette[4]);
    }
    if (kind === 'flagstone') {
      for (let y = 0; y < 32; y += 16) fill(ctx, 0, y, 32, 1, '#4e5e5a');
      for (let x = 0; x < 32; x += 16) fill(ctx, x, 0, 1, 32, '#4e5e5a');
      speckles(ctx, rng, 15, 1, 1, 29, 29, ['#a4b1a7', '#95a49c'], 1, 2);
    }
  } else if (kind === 'mud' || kind === 'lava' || kind === 'swamp') {
    speckles(ctx, rng, kind === 'lava' ? 30 : 55, 1, 1, 30, 30, [palette[1], palette[2], palette[3], palette[4]], 1, 2);
    if (kind === 'lava') {
      for (let i = 0; i < 6; i++) {
        const x = 2 + Math.floor(rng.next() * 24);
        const y = 2 + Math.floor(rng.next() * 24);
        fill(ctx, x, y, 5, 1, palette[4]);
        fill(ctx, x + 1, y + 1, 2, 1, palette[3]);
      }
      fill(ctx, 0, 0, 32, 32, 'rgba(255,90,20,0.10)');
    } else if (kind === 'swamp') {
      for (let i = 0; i < 5; i++) fill(ctx, 3 + ((i * 7 + frame * 3) % 24), 5 + ((i * 11) % 22), 3, 2, palette[4]);
      for (let i = 0; i < 4; i++) fill(ctx, 4 + ((i * 9) % 22), 6 + ((i * 13) % 20), 2, 1, '#9fbf7a');
    } else {
      for (let i = 0; i < 7; i++) fill(ctx, 3 + ((i * 8) % 24), 4 + ((i * 9) % 24), 3, 2, palette[3]);
      for (let i = 0; i < 3; i++) fill(ctx, 5 + ((i * 11) % 20), 6 + ((i * 7) % 20), 2, 1, palette[4]);
    }
  } else if (kind === 'sand') {
    speckles(ctx, rng, 60, 0, 0, 32, 32, [palette[1], palette[2], palette[3], palette[4]], 1, 2);
    for (let i = 0; i < 4; i++) {
      const x = 3 + i * 7;
      const y = 5 + ((i * 9) % 20);
      fill(ctx, x, y, 3, 1, palette[3]);
    }
  } else if (kind === 'snow') {
    speckles(ctx, rng, 42, 0, 0, 32, 32, [palette[1], palette[2], palette[3], palette[4]], 1, 2);
    for (let i = 0; i < 5; i++) fill(ctx, 4 + ((i * 9) % 24), 5 + ((i * 11) % 22), 2, 1, '#f7ffff');
  } else if (kind === 'path' || kind === 'wood') {
    speckles(ctx, rng, 30, 0, 0, 32, 32, [palette[1], palette[2], palette[3]], 1, 2);
    for (let y = 7; y < 32; y += 8) fill(ctx, 1, y, 30, 1, palette[3]);
    if (kind === 'wood') {
      for (let y = 3; y < 32; y += 8) fill(ctx, 1, y, 30, 1, '#5d432c');
      for (let x = 4; x < 32; x += 11) fill(ctx, x, 0, 1, 32, 'rgba(0,0,0,0.12)');
    }
  } else if (kind === 'wall') {
    for (let y = 0; y < 32; y += 8) {
      fill(ctx, 0, y, 32, 1, '#464e51');
      for (let x = (y / 8) % 2 ? 0 : 8; x < 32; x += 16) fill(ctx, x, y + 1, 1, 7, '#4d5558');
    }
    speckles(ctx, rng, 30, 1, 1, 30, 30, [palette[1], palette[2], palette[4]], 1, 2);
    fill(ctx, 0, 0, 32, 1, '#9aa3a2');
    fill(ctx, 0, 31, 32, 1, '#3e4649');
  }
  // borde de tile sutil: da separación legible en mapas grandes
  if (opts.border !== false) {
    ctx.strokeStyle = 'rgba(0,0,0,0.14)';
    ctx.strokeRect(0.5, 0.5, 31, 31);
  }
}

function drawAutotileFrame(ctx, group, mask) {
  const kind = group === 'path' ? 'path' : group === 'water' ? 'water' : group === 'wall' ? 'wall' : group;
  const rng = new Rng((0xa0701e + mask * 31 + group.charCodeAt(0) * 977) | 0);
  drawTile(ctx, kind, group === 'water' ? mask % 4 : 0, rng, { border: false });
  const border = {
    grass: '#2d6a43',
    forest: '#1d4b34',
    path: '#4f8b55',
    water: '#c9b579',
    wall: '#353d40',
  }[group] || '#2d6a43';
  const b = 4;
  const edgeN = !!(mask & 1), edgeE = !!(mask & 2), edgeS = !!(mask & 4), edgeW = !!(mask & 8);
  const cornerNE = !!(mask & 16), cornerSE = !!(mask & 32), cornerSW = !!(mask & 64), cornerNW = !!(mask & 128);
  if (!edgeN) fill(ctx, 0, 0, 32, b, border);
  if (!edgeE) fill(ctx, 32 - b, 0, b, 32, border);
  if (!edgeS) fill(ctx, 0, 32 - b, 32, b, border);
  if (!edgeW) fill(ctx, 0, 0, b, 32, border);
  // Esquinas interiores: ambos lados conectados pero el vecino diagonal no.
  if (edgeN && edgeE && !cornerNE) fill(ctx, 24, 0, 8, 8, border);
  if (edgeE && edgeS && !cornerSE) fill(ctx, 24, 24, 8, 8, border);
  if (edgeS && edgeW && !cornerSW) fill(ctx, 0, 24, 8, 8, border);
  if (edgeW && edgeN && !cornerNW) fill(ctx, 0, 0, 8, 8, border);
  // Pequeño brillo interior para que la conexión se lea como una pieza continua.
  if (group === 'water') {
    for (let i = 0; i < 3; i++) fill(ctx, 5 + ((mask * 7 + i * 11) % 20), 6 + ((mask * 5 + i * 9) % 18), 4, 1, 'rgba(255,255,255,0.28)');
  } else if (group === 'path' || group === 'wall') {
    fill(ctx, 6, 6, 20, 1, 'rgba(255,255,255,0.08)');
  }
}

// Pieza Wang de dos terrenos: base + borde que entra por los lados marcados
// en la máscara (N=1, E=2, S=4, W=8), con esquinas redondeadas y borde
// orgánico determinista para que las transiciones no se vean como una línea dura.
function drawWangFrame(ctx, baseKind, edgeKind, mask) {
  const base = document.createElement('canvas');
  base.width = 32;
  base.height = 32;
  const bctx = base.getContext('2d');
  bctx.imageSmoothingEnabled = false;
  drawTile(bctx, baseKind, 0, new Rng((0x5a17 + baseKind.charCodeAt(0) * 131 + mask * 17) | 0), { border: false });
  const edge = document.createElement('canvas');
  edge.width = 32;
  edge.height = 32;
  const ectx = edge.getContext('2d');
  ectx.imageSmoothingEnabled = false;
  drawTile(ectx, edgeKind, mask % 4, new Rng((0x6b29 + edgeKind.charCodeAt(0) * 733 + mask * 31) | 0), { border: false });
  const img = bctx.getImageData(0, 0, 32, 32);
  const ed = ectx.getImageData(0, 0, 32, 32).data;
  const dst = img.data;
  const n = !!(mask & 1), e = !!(mask & 2), s = !!(mask & 4), w = !!(mask & 8);
  const T = 11;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const jitter = (hash2(0x9a71 + mask * 97, x, y) % 5) - 2;
      const lim = T + jitter;
      let covered = false;
      if (n) {
        const l = w ? lim : lim * Math.min(1, (x + 1) / T);
        const r = e ? lim : lim * Math.min(1, (32 - x) / T);
        if (y < Math.min(l, r)) covered = true;
      }
      if (s) {
        const l = w ? lim : lim * Math.min(1, (x + 1) / T);
        const r = e ? lim : lim * Math.min(1, (32 - x) / T);
        if (y >= 32 - Math.min(l, r)) covered = true;
      }
      if (w) {
        const t = n ? lim : lim * Math.min(1, (y + 1) / T);
        const b = s ? lim : lim * Math.min(1, (32 - y) / T);
        if (x < Math.min(t, b)) covered = true;
      }
      if (e) {
        const t = n ? lim : lim * Math.min(1, (y + 1) / T);
        const b = s ? lim : lim * Math.min(1, (32 - y) / T);
        if (x >= 32 - Math.min(t, b)) covered = true;
      }
      if (covered) {
        const p = (y * 32 + x) * 4;
        dst[p] = ed[p];
        dst[p + 1] = ed[p + 1];
        dst[p + 2] = ed[p + 2];
        dst[p + 3] = ed[p + 3];
      }
    }
  }
  bctx.putImageData(img, 0, 0);
  ctx.drawImage(base, 0, 0);
}

function drawTree(ctx, rng, pine = false) {
  if (pine) {
    fill(ctx, 27, 45, 8, 23, '#5a3e2b');
    fill(ctx, 29, 45, 2, 23, '#725239');
    for (let i = 0; i < 5; i++) {
      const top = 11 + i * 9;
      const half = 12 + i * 4;
      ctx.fillStyle = i % 2 ? '#1f6153' : '#28715d';
      ctx.beginPath();
      ctx.moveTo(31, top);
      ctx.lineTo(31 - half, top + 24);
      ctx.lineTo(31 + half, top + 24);
      ctx.closePath();
      ctx.fill();
      fill(ctx, 31 - half + 4, top + 21, half * 2 - 8, 2, '#3d8a6e');
      fill(ctx, 27, top + 7, 2, 11, '#3c8d70');
    }
    speckles(ctx, rng, 28, 13, 25, 36, 48, ['#164d45', '#3b917a', '#5ba98d', '#0f403a'], 1, 2);
    fill(ctx, 24, 66, 14, 3, '#4b3527');
  } else {
    fill(ctx, 25, 43, 10, 25, '#60422d');
    fill(ctx, 28, 43, 3, 25, '#805b40');
    fill(ctx, 24, 64, 12, 4, '#523726');
    fill(ctx, 19, 59, 6, 4, '#523726');
    leafCluster(ctx, 28, 30, 24, '#1f5a3f', '#2d774f', '#4b9b63', rng);
    leafCluster(ctx, 15, 35, 13, '#225d42', '#347e55', '#5aa96c', rng);
    leafCluster(ctx, 42, 34, 14, '#225d42', '#327a52', '#57a56a', rng);
    leafCluster(ctx, 30, 17, 14, '#215b40', '#337e55', '#5eaf6f', rng);
    leafCluster(ctx, 24, 42, 11, '#1f543c', '#2c714d', '#4c9b65', rng);
    speckles(ctx, rng, 42, 9, 12, 45, 45, ['#174e35', '#61b977', '#7bcf87', '#2a6e4a'], 1, 2);
    fill(ctx, 20, 63, 22, 2, 'rgba(0,0,0,0.16)');
  }
}

function drawRock(ctx, rng, ore = false) {
  ellipsePixels(ctx, 22, 28, 17, 10, '#3d4649');
  ellipsePixels(ctx, 21, 24, 15, 12, '#707d84');
  ellipsePixels(ctx, 19, 20, 11, 10, '#8e999d');
  ellipsePixels(ctx, 16, 17, 6, 5, '#b1b9b8');
  ellipsePixels(ctx, 27, 27, 6, 4, '#5e6a70');
  fill(ctx, 6, 32, 34, 3, 'rgba(0,0,0,0.17)');
  speckles(ctx, rng, 18, 8, 10, 28, 24, ['#5f6b72', '#98a2a3', '#3f4b51'], 1, 2);
  if (ore) {
    for (let i = 0; i < 12; i++) {
      const x = 10 + Math.floor(rng.next() * 24);
      const y = 10 + Math.floor(rng.next() * 18);
      fill(ctx, x, y, 3, 2, i % 3 ? '#d48c58' : '#f3b46a');
      fill(ctx, x + 1, y, 1, 1, '#ffe0a2');
    }
  }
}

function drawBush(ctx, rng) {
  fill(ctx, 11, 28, 18, 6, '#2f6141');
  leafCluster(ctx, 20, 22, 16, '#245438', '#327347', '#559c5f', rng);
  speckles(ctx, rng, 12, 5, 8, 30, 24, ['#bb5157', '#e06a64', '#7f2d42', '#f5a079'], 2, 3);
  fill(ctx, 8, 31, 26, 2, 'rgba(0,0,0,0.13)');
}

function drawFiber(ctx, rng) {
  for (let i = 0; i < 7; i++) {
    const x = 9 + i * 4;
    const h = 14 + Math.floor(rng.next() * 8);
    fill(ctx, x, 35 - h, 2, h, '#608b4d');
    fill(ctx, x + 1, 35 - h, 1, 3, '#a5c36a');
  }
  fill(ctx, 8, 33, 30, 3, '#3f6b3e');
  speckles(ctx, rng, 7, 10, 18, 24, 13, ['#d5c567', '#88ad5e'], 1, 2);
}

function drawFlower(ctx, rng) {
  fill(ctx, 17, 20, 2, 12, '#3f7e4c');
  fill(ctx, 13, 24, 5, 2, '#4a8d57');
  darkFlower(ctx, rng);
}
function darkFlower(ctx, rng) {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    circlePixels(ctx, 18 + Math.cos(a) * 6, 15 + Math.sin(a) * 6, 4, '#e9d06b');
  }
  circlePixels(ctx, 18, 15, 4, '#f0b55d');
  circlePixels(ctx, 18, 15, 2, '#fff2b3');
}

function drawMushroom(ctx, rng) {
  fill(ctx, 17, 22, 4, 11, '#c8bda6');
  ellipsePixels(ctx, 19, 19, 11, 8, '#a94f4a');
  ellipsePixels(ctx, 16, 16, 6, 4, '#d57565');
  for (let i = 0; i < 5; i++) {
    const x = 10 + Math.floor(rng.next() * 18);
    const y = 14 + Math.floor(rng.next() * 9);
    fill(ctx, x, y, 2, 2, '#f7e6cc');
  }
  fill(ctx, 9, 32, 22, 2, 'rgba(0,0,0,0.12)');
}

function drawHumanoid(ctx, palette, dir, step, elder = false) {
  const legShift = step ? (dir === 1 ? -1 : dir === 2 ? 1 : 0) : 0;
  // sombra de contacto integrada en el frame de personaje
  ellipsePixels(ctx, 16, 29, 10, 3, 'rgba(0,0,0,0.22)');
  // piernas
  fill(ctx, 11, 22 + legShift, 4, 7, palette.dark);
  fill(ctx, 17, 22 - legShift, 4, 7, palette.dark);
  fill(ctx, 11, 26 + legShift, 4, 2, palette.boot);
  fill(ctx, 17, 26 - legShift, 4, 2, palette.boot);
  // torso / túnica
  fill(ctx, 10, 13, 12, 10, palette.body);
  fill(ctx, 12, 14, 8, 8, palette.bodyLight);
  fill(ctx, 10, 20, 12, 3, palette.belt || palette.bodyDark);
  if (elder) {
    fill(ctx, 9, 17, 14, 8, palette.bodyDark);
    fill(ctx, 12, 14, 8, 2, palette.body);
  }
  // brazos
  if (dir === 1) {
    fill(ctx, 7, 15 + legShift, 4, 8, palette.bodyLight);
    fill(ctx, 6, 21 + legShift, 4, 3, palette.skin);
  } else if (dir === 2) {
    fill(ctx, 21, 15 - legShift, 4, 8, palette.bodyLight);
    fill(ctx, 22, 21 - legShift, 4, 3, palette.skin);
  } else if (dir === 3) {
    fill(ctx, 8, 16, 3, 8, palette.bodyLight);
    fill(ctx, 21, 16, 3, 8, palette.bodyLight);
  } else {
    fill(ctx, 8, 15 + legShift, 4, 9, palette.bodyLight);
    fill(ctx, 20, 15 - legShift, 4, 9, palette.bodyLight);
    fill(ctx, 8, 22 + legShift, 4, 3, palette.skin);
    fill(ctx, 20, 22 - legShift, 4, 3, palette.skin);
  }
  // cabeza
  circlePixels(ctx, 16, 10, 7, palette.hair);
  if (dir === 3) {
    circlePixels(ctx, 16, 11, 6, palette.hairDark);
    fill(ctx, 12, 13, 8, 2, palette.hairLight);
  } else {
    circlePixels(ctx, 16, 11, 6, palette.skin);
    fill(ctx, 11, 8, 10, 3, palette.hair);
    if (dir === 1) {
      fill(ctx, 10, 11, 2, 2, palette.eye);
      fill(ctx, 10, 15, 2, 1, palette.hairDark);
    } else if (dir === 2) {
      fill(ctx, 20, 11, 2, 2, palette.eye);
      fill(ctx, 20, 15, 2, 1, palette.hairDark);
    } else {
      fill(ctx, 13, 11, 2, 2, palette.eye);
      fill(ctx, 18, 11, 2, 2, palette.eye);
      fill(ctx, 13, 14, 6, 1, palette.hairDark);
    }
    // pelo extra lateral
    fill(ctx, 10, 9, 3, 2, palette.hairLight);
    fill(ctx, 19, 9, 3, 2, palette.hairLight);
  }
  if (elder) {
    // bastón
    fill(ctx, 23, 12, 2, 18, '#6e5138');
    fill(ctx, 21, 11, 6, 3, '#c6ad6d');
    fill(ctx, 14, 17, 4, 3, '#d8d0e2');
  }
  if (palette.backpack) {
    if (dir === 3) fill(ctx, 12, 13, 8, 8, palette.backpack);
    else fill(ctx, 20, 14, 3, 6, palette.backpack);
  }
}

function drawSlime(ctx, frame) {
  const squash = frame ? 2 : 0;
  ellipsePixels(ctx, 16, 25 - squash, 12, 9 + squash, 'rgba(0,0,0,0.18)');
  ellipsePixels(ctx, 16, 20, 12, 11 - squash, '#6d4fc4');
  ellipsePixels(ctx, 15, 18, 9, 8, '#8a6ce2');
  ellipsePixels(ctx, 13, 15, 4, 3, '#c1a7ff');
  fill(ctx, 11, 18, 3, 4, '#f7f0ff');
  fill(ctx, 20, 18, 3, 4, '#f7f0ff');
  fill(ctx, 12, 19, 2, 3, '#241b48');
  fill(ctx, 21, 19, 2, 3, '#241b48');
  fill(ctx, 15, 23, 5, 2, '#3a2868');
  if (frame) {
    fill(ctx, 7, 13, 2, 3, '#bda2ff');
    fill(ctx, 25, 12, 2, 3, '#bda2ff');
  }
}

function drawItem(ctx, item) {
  const c = {
    wood: ['#6a4a31', '#8c6644', '#b18359'],
    stone: ['#727e85', '#9aa5a8', '#c0c8c6'],
    fiber: ['#4e7e43', '#75a45e', '#b8d08d'],
    berry: ['#7a2e46', '#d45468', '#ff9c9c'],
    mushroom: ['#c4b7a0', '#a94f4a', '#f1d6c4'],
    copperOre: ['#8b6a55', '#d58c57', '#ffd097'],
    plank: ['#7e5938', '#a77c52', '#cfad7f'],
    workbench: ['#61472f', '#9f7b51', '#d1ae7e'],
    campfire: ['#5c4733', '#dd7e3a', '#ffd179'],
    wall: ['#5d665c', '#89918a', '#b9beb5'],
    floor: ['#725537', '#9d7951', '#c5a27a'],
    door: ['#68492f', '#a1794b', '#d4ad79'],
    bed: ['#5d5066', '#8d80a8', '#eee4fa'],
    sword: ['#535e66', '#95a5ad', '#e1e8e8'],
    pickaxe: ['#5e4b37', '#8f98a0', '#d8e0de'],
    axe: ['#5e4b37', '#8f98a0', '#e0b284'],
    torch: ['#56412e', '#e7a24b', '#ffe4a2'],
    berryStew: ['#5d4b3e', '#b65d53', '#ffd39e'],
    slimeGel: ['#554293', '#8c72dd', '#d4c4ff'],
    lunaBerry: ['#426099', '#86b5ff', '#e9f4ff'],
    questCharm: ['#6d5b3a', '#f0be58', '#fff0b8'],
    lantern: ['#4f5b52', '#f0ba5a', '#fff0a7'],
  }[item] || ['#555', '#888', '#bbb'];
  fill(ctx, 0, 0, 16, 16, 'rgba(0,0,0,0.02)');
  if (item === 'wood') {
    fill(ctx, 2, 4, 12, 8, c[0]); fill(ctx, 1, 6, 14, 4, c[1]); fill(ctx, 3, 5, 8, 2, c[2]);
    fill(ctx, 12, 5, 2, 2, '#d9b182'); fill(ctx, 12, 9, 2, 2, '#d9b182');
    fill(ctx, 0, 8, 2, 2, '#4b3221'); fill(ctx, 14, 5, 2, 2, '#4b3221');
  } else if (item === 'stone') {
    ellipsePixels(ctx, 8, 10, 6, 4, c[0]); ellipsePixels(ctx, 7, 8, 5, 4, c[1]); fill(ctx, 5, 6, 3, 2, c[2]); fill(ctx, 9, 11, 4, 2, '#515d64');
  } else if (item === 'fiber') {
    for (let i = 0; i < 5; i++) { fill(ctx, 3 + i * 2, 12 - i, 2, 7, c[0]); fill(ctx, 3 + i * 2, 10 - i, 1, 3, c[2]); } fill(ctx, 2, 11, 12, 2, c[1]);
  } else if (item === 'berry') {
    circlePixels(ctx, 8, 8, 6, c[0]); circlePixels(ctx, 7, 7, 5, c[1]); fill(ctx, 5, 5, 3, 2, c[2]); fill(ctx, 8, 2, 2, 3, '#4e7e43'); fill(ctx, 10, 3, 3, 2, '#75a45e');
  } else if (item === 'mushroom') {
    fill(ctx, 7, 8, 3, 7, c[0]); ellipsePixels(ctx, 8, 7, 6, 4, c[1]); fill(ctx, 5, 5, 3, 2, c[2]); fill(ctx, 10, 4, 2, 2, c[2]);
  } else if (item === 'copperOre') {
    ellipsePixels(ctx, 8, 9, 7, 6, c[0]); ellipsePixels(ctx, 7, 8, 5, 4, '#a69588'); fill(ctx, 5, 6, 3, 2, c[1]); fill(ctx, 9, 9, 3, 2, c[2]); fill(ctx, 4, 10, 2, 2, c[1]);
  } else if (item === 'plank') {
    fill(ctx, 1, 4, 14, 9, c[0]); fill(ctx, 2, 5, 12, 3, c[1]); fill(ctx, 2, 9, 12, 3, c[1]); fill(ctx, 4, 5, 1, 7, '#5d432b'); fill(ctx, 10, 5, 1, 7, '#5d432b'); fill(ctx, 3, 6, 5, 1, c[2]);
  } else if (item === 'workbench') {
    fill(ctx, 2, 6, 12, 3, c[1]); fill(ctx, 3, 9, 2, 6, c[0]); fill(ctx, 11, 9, 2, 6, c[0]); fill(ctx, 5, 3, 6, 3, c[0]); fill(ctx, 6, 4, 4, 1, c[2]);
  } else if (item === 'campfire') {
    fill(ctx, 3, 10, 10, 2, c[0]); fill(ctx, 4, 6, 2, 5, '#765231'); fill(ctx, 10, 6, 2, 5, '#765231');
    fill(ctx, 6, 2, 4, 5, c[1]); fill(ctx, 7, 3, 2, 3, c[2]); fill(ctx, 4, 4, 2, 2, '#e26c38'); fill(ctx, 10, 4, 2, 2, '#e26c38');
  } else if (item === 'wall') {
    fill(ctx, 2, 2, 12, 12, c[0]); for (let y = 4; y < 14; y += 4) fill(ctx, 2, y, 12, 1, '#414a44'); for (let x = 5; x < 14; x += 5) fill(ctx, x, 2, 1, 12, '#414a44'); fill(ctx, 3, 3, 4, 2, c[2]);
  } else if (item === 'floor') {
    fill(ctx, 2, 3, 12, 10, c[0]); for (let y = 6; y < 13; y += 4) fill(ctx, 2, y, 12, 1, '#513922'); fill(ctx, 4, 4, 1, 2, c[2]);
  } else if (item === 'door') {
    fill(ctx, 4, 2, 8, 12, c[0]); fill(ctx, 5, 3, 6, 4, c[1]); fill(ctx, 5, 8, 6, 4, c[1]); fill(ctx, 10, 8, 2, 2, '#f1d189'); fill(ctx, 3, 13, 10, 1, '#4e3522');
  } else if (item === 'bed') {
    fill(ctx, 2, 2, 12, 12, '#60444d'); fill(ctx, 3, 3, 10, 5, c[2]); fill(ctx, 3, 9, 10, 4, c[1]); fill(ctx, 4, 4, 5, 3, '#fff7ff'); fill(ctx, 2, 12, 2, 2, '#4b342a'); fill(ctx, 12, 12, 2, 2, '#4b342a');
  } else if (item === 'sword') {
    fill(ctx, 2, 12, 4, 3, c[0]); fill(ctx, 5, 10, 2, 4, '#9f7c47'); fill(ctx, 7, 2, 3, 9, c[1]); fill(ctx, 8, 3, 2, 7, c[2]); fill(ctx, 10, 1, 2, 3, c[0]);
  } else if (item === 'pickaxe') {
    fill(ctx, 3, 11, 2, 4, c[0]); fill(ctx, 4, 9, 9, 2, c[0]); fill(ctx, 4, 4, 9, 3, c[1]); fill(ctx, 5, 5, 7, 1, c[2]); fill(ctx, 12, 10, 3, 2, '#4a4f52');
  } else if (item === 'axe') {
    fill(ctx, 4, 10, 2, 5, c[0]); fill(ctx, 5, 8, 7, 2, c[0]); fill(ctx, 8, 2, 6, 6, c[1]); fill(ctx, 9, 3, 4, 3, c[2]); fill(ctx, 6, 5, 5, 2, '#dcc1a3');
  } else if (item === 'torch') {
    fill(ctx, 7, 6, 2, 9, '#6c4e32'); fill(ctx, 5, 2, 6, 5, c[1]); fill(ctx, 6, 3, 3, 3, c[2]); fill(ctx, 4, 3, 2, 2, '#f7c56a');
  } else if (item === 'berryStew') {
    ellipsePixels(ctx, 8, 9, 7, 5, c[0]); ellipsePixels(ctx, 8, 8, 5, 3, c[1]); fill(ctx, 5, 7, 3, 2, c[2]); fill(ctx, 6, 3, 1, 3, '#e7dfd0'); fill(ctx, 10, 3, 1, 3, '#e7dfd0');
  } else if (item === 'slimeGel') {
    ellipsePixels(ctx, 8, 9, 6, 6, c[0]); ellipsePixels(ctx, 7, 7, 4, 4, c[1]); fill(ctx, 5, 5, 3, 2, c[2]); fill(ctx, 9, 10, 2, 2, '#6e58ce');
  } else if (item === 'lunaBerry') {
    circlePixels(ctx, 8, 8, 6, c[0]); circlePixels(ctx, 7, 7, 5, c[1]); circlePixels(ctx, 6, 6, 3, c[2]); fill(ctx, 10, 4, 2, 2, '#d4eaff'); fill(ctx, 3, 8, 2, 2, '#b6d4ff');
  } else if (item === 'questCharm') {
    ellipsePixels(ctx, 8, 8, 6, 6, c[0]); ellipsePixels(ctx, 8, 8, 4, 4, c[2]); circlePixels(ctx, 8, 8, 2, '#8b6d42');
  } else if (item === 'lantern') {
    fill(ctx, 6, 3, 4, 2, c[0]); fill(ctx, 5, 5, 6, 8, c[1]); fill(ctx, 7, 6, 2, 5, c[2]); fill(ctx, 6, 13, 4, 2, c[0]);
  } else {
    fill(ctx, 3, 3, 10, 10, c[0]); fill(ctx, 5, 5, 6, 6, c[1]); fill(ctx, 7, 7, 2, 2, c[2]);
  }
}

function drawBuilding(ctx, kind, frame) {
  if (kind === 'workbench') {
    fill(ctx, 8, 44, 48, 4, 'rgba(0,0,0,0.16)');
    fill(ctx, 12, 16, 40, 28, '#765432');
    fill(ctx, 15, 18, 34, 12, '#b18a5e');
    fill(ctx, 15, 32, 6, 22, '#5b3f29');
    fill(ctx, 43, 32, 6, 22, '#5b3f29');
    fill(ctx, 28, 6, 8, 16, '#6f6f6f');
    fill(ctx, 30, 8, 4, 10, '#b4b8b8');
    fill(ctx, 22, 32, 20, 8, '#4f3827');
    fill(ctx, 35, 21, 7, 5, '#d6bd78');
  } else if (kind === 'campfire') {
    fill(ctx, 12, 44, 40, 5, 'rgba(0,0,0,0.16)');
    for (let i = 0; i < 4; i++) {
      fill(ctx, 18 + i * 7, 36, 6, 8, '#725238');
      fill(ctx, 20 + i * 7, 34, 4, 3, '#a0784e');
    }
    ellipsePixels(ctx, 32, 33, 20, 8, '#4d3a29');
    ellipsePixels(ctx, 32, 31, 16, 6, '#7c5230');
    const h = 17 + frame * 3;
    fill(ctx, 28, 31 - h, 8, h, '#e57a3e');
    fill(ctx, 30, 33 - h, 4, h - 3, '#ffd477');
    fill(ctx, 27, 15 - frame * 2, 2, 5, '#f4a24e');
    fill(ctx, 36, 11 + frame * 2, 2, 4, '#f2b15c');
  } else if (kind === 'wall') {
    fill(ctx, 4, 44, 56, 5, 'rgba(0,0,0,0.16)');
    fill(ctx, 6, 10, 12, 38, '#6c5a47');
    fill(ctx, 8, 8, 8, 10, '#a08566');
    fill(ctx, 22, 8, 12, 40, '#75614d');
    fill(ctx, 24, 6, 8, 10, '#ae9270');
    fill(ctx, 38, 10, 12, 38, '#6c5a47');
    fill(ctx, 40, 8, 8, 10, '#a08566');
    fill(ctx, 10, 14, 2, 30, '#8d7358');
    fill(ctx, 26, 12, 2, 30, '#947958');
    fill(ctx, 42, 14, 2, 30, '#8d7358');
  } else if (kind === 'door') {
    const open = !!frame;
    fill(ctx, 8, 44, 48, 5, 'rgba(0,0,0,0.16)');
    fill(ctx, 8, 4, 8, 44, '#6a533d');
    fill(ctx, 48, 4, 8, 44, '#6a533d');
    fill(ctx, 10, 2, 44, 6, '#a08260');
    if (!open) {
      fill(ctx, 16, 8, 28, 38, '#806142');
      fill(ctx, 19, 11, 22, 12, '#b18b60');
      fill(ctx, 19, 27, 22, 12, '#b18b60');
      fill(ctx, 37, 27, 4, 4, '#f1cb74');
    } else {
      fill(ctx, 16, 8, 8, 38, '#806142');
      fill(ctx, 18, 11, 4, 12, '#b18b60');
      fill(ctx, 18, 27, 4, 12, '#b18b60');
    }
  } else if (kind === 'bed') {
    fill(ctx, 8, 46, 48, 4, 'rgba(0,0,0,0.16)');
    fill(ctx, 12, 26, 40, 20, '#6c4f3a');
    fill(ctx, 16, 30, 32, 12, '#d7d0e9');
    fill(ctx, 18, 12, 28, 18, '#8f82b5');
    fill(ctx, 22, 15, 20, 10, '#f0ebff');
    fill(ctx, 18, 44, 6, 8, '#513b2c');
    fill(ctx, 42, 44, 6, 8, '#513b2c');
  } else if (kind === 'storage') {
    fill(ctx, 8, 46, 48, 4, 'rgba(0,0,0,0.16)');
    fill(ctx, 12, 14, 40, 34, '#765638');
    fill(ctx, 15, 17, 34, 13, '#a98154');
    fill(ctx, 26, 28, 12, 6, '#e8bf60');
    fill(ctx, 29, 30, 6, 2, '#5f472d');
    fill(ctx, 18, 20, 3, 18, '#5b412b');
    fill(ctx, 43, 20, 3, 18, '#5b412b');
  } else if (kind === 'torch') {
    fill(ctx, 12, 48, 8, 4, 'rgba(0,0,0,0.15)');
    fill(ctx, 14, 22, 4, 26, '#725237');
    fill(ctx, 11, 16, 10, 9, '#e69a45');
    fill(ctx, 8, 18, 3, 4, '#f6b95f');
    fill(ctx, 21, 14 + frame * 2, 3, 4, '#ffd57f');
    fill(ctx, 14, 12, 4, 6, '#ffe7a5');
  } else if (kind === 'blueprint') {
    ctx.strokeStyle = 'rgba(125, 214, 177, 0.75)';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, 40, 36);
    fill(ctx, 16, 16, 6, 6, 'rgba(125,214,177,0.35)');
    fill(ctx, 38, 16, 6, 6, 'rgba(125,214,177,0.35)');
    fill(ctx, 16, 38, 6, 6, 'rgba(125,214,177,0.35)');
    fill(ctx, 38, 38, 6, 6, 'rgba(125,214,177,0.35)');
  }
}

function drawParticle(ctx, kind) {
  if (kind === 'dot') {
    const g = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
  } else if (kind === 'smoke') {
    ellipsePixels(ctx, 12, 14, 10, 9, 'rgba(180,190,186,0.22)');
    ellipsePixels(ctx, 14, 10, 8, 7, 'rgba(220,230,226,0.28)');
    ellipsePixels(ctx, 10, 9, 6, 5, 'rgba(255,255,255,0.12)');
  } else if (kind === 'rain') {
    fill(ctx, 2, 0, 2, 14, 'rgba(160,220,255,0.75)');
    fill(ctx, 2, 0, 1, 8, 'rgba(230,250,255,0.9)');
  } else if (kind === 'snow') {
    fill(ctx, 2, 2, 3, 3, '#eefcff');
    fill(ctx, 3, 1, 1, 5, '#ffffff');
    fill(ctx, 1, 3, 5, 1, '#ffffff');
  } else if (kind === 'leaf') {
    fill(ctx, 2, 2, 4, 3, '#6fa75e');
    fill(ctx, 3, 1, 1, 5, '#b6cf7d');
    fill(ctx, 1, 3, 2, 1, '#9cbe70');
  } else if (kind === 'spark') {
    fill(ctx, 3, 0, 2, 8, '#ffe6a1');
    fill(ctx, 0, 3, 8, 2, '#ffe6a1');
    fill(ctx, 3, 3, 2, 2, '#ffffff');
  }
}

function drawShadow(ctx) {
  const g = ctx.createRadialGradient(40, 10, 2, 40, 10, 34);
  g.addColorStop(0, 'rgba(0,0,0,0.42)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.scale(1, 0.36);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 80, 60);
  ctx.restore();
  ellipsePixels(ctx, 40, 10, 28, 8, 'rgba(0,0,0,0.12)');
}

function buildNormalAtlas(source, targetSize = 512) {
  const c = document.createElement('canvas');
  c.width = targetSize;
  c.height = targetSize;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, targetSize, targetSize);
  const img = ctx.getImageData(0, 0, targetSize, targetSize);
  const src = img.data;
  const out = ctx.createImageData(targetSize, targetSize);
  const dst = out.data;
  const lum = new Float32Array(targetSize * targetSize);
  for (let i = 0; i < lum.length; i++) {
    const p = i * 4;
    const a = src[p + 3] / 255;
    lum[i] = a * (src[p] * 0.3 + src[p + 1] * 0.59 + src[p + 2] * 0.11) / 255;
  }
  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      const i = y * targetSize + x;
      const p = i * 4;
      const a = src[p + 3];
      if (a < 8) {
        dst[p] = 128; dst[p + 1] = 128; dst[p + 2] = 255; dst[p + 3] = 255;
        continue;
      }
      const xl = x > 0 ? lum[i - 1] : lum[i];
      const xr = x < targetSize - 1 ? lum[i + 1] : lum[i];
      const yu = y > 0 ? lum[i - targetSize] : lum[i];
      const yd = y < targetSize - 1 ? lum[i + targetSize] : lum[i];
      let nx = (xl - xr) * 2.2;
      let ny = (yu - yd) * 2.2;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      dst[p] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[p + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

function buildLightTexture() {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(96, 96, 0, 96, 96, 96);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.38, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 192, 192);
  return c;
}

export function createAtlas() {
  const frames = {};
  const byId = [];
  const freeIds = [];
  const pages = [];

  function createPage(kind = 'base') {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    const normalCanvas = document.createElement('canvas');
    normalCanvas.width = ATLAS_SIZE / 2;
    normalCanvas.height = ATLAS_SIZE / 2;
    const nctx = normalCanvas.getContext('2d');
    nctx.imageSmoothingEnabled = false;
    const page = {
      kind,
      canvas,
      ctx,
      normalCanvas,
      nctx,
      cursor: { cx: 2, cy: 2, rowH: 0 },
      extCursor: null,
      extUsed: false,
      dirtyNormal: true,
    };
    pages.push(page);
    return page;
  }

  createPage('base');
  const canvas = pages[0].canvas;
  const normalCanvas = pages[0].normalCanvas;

  function shelfAttempt(cursor, w, h) {
    let cx = cursor.cx;
    let cy = cursor.cy;
    let rowH = cursor.rowH;
    if (cx + w + 2 > ATLAS_SIZE) {
      cx = 2;
      cy += rowH + 2;
      rowH = 0;
    }
    if (cy + h + 2 > ATLAS_SIZE || cx + w + 2 > ATLAS_SIZE) return null;
    return { x: cx, y: cy, cx: cx + w + 2, cy, rowH: Math.max(rowH, h) };
  }

  function commitCursor(cursor, fit) {
    cursor.cx = fit.cx;
    cursor.cy = fit.cy;
    cursor.rowH = fit.rowH;
  }

  // Los frames propios del motor (tiles, personajes, Wang…) usan páginas base.
  function allocatePersistent(w, h) {
    const first = pages[0];
    if (!first.extUsed) {
      const fit = shelfAttempt(first.cursor, w, h);
      if (fit) {
        commitCursor(first.cursor, fit);
        return { page: first, x: fit.x, y: fit.y };
      }
    }
    for (let i = 1; i < pages.length; i++) {
      const page = pages[i];
      if (page.kind !== 'base') continue;
      const fit = shelfAttempt(page.cursor, w, h);
      if (fit) {
        commitCursor(page.cursor, fit);
        return { page, x: fit.x, y: fit.y };
      }
    }
    const page = createPage('base');
    const fit = shelfAttempt(page.cursor, w, h);
    if (!fit) throw new Error(`Atlas: el frame (${w}×${h}) no cabe en una página de ${ATLAS_SIZE}×${ATLAS_SIZE}.`);
    commitCursor(page.cursor, fit);
    return { page, x: fit.x, y: fit.y };
  }

  // Las hojas externas aprovechan el hueco libre de la primera página y, al
  // llenarse, se reparten en páginas adicionales.
  function allocateExternal(w, h) {
    const first = pages[0];
    const firstCursor = first.extCursor || { ...first.cursor };
    const firstFit = shelfAttempt(firstCursor, w, h);
    if (firstFit) {
      commitCursor(firstCursor, firstFit);
      first.extCursor = firstCursor;
      first.extUsed = true;
      return { page: first, x: firstFit.x, y: firstFit.y };
    }
    for (let i = 1; i < pages.length; i++) {
      const page = pages[i];
      if (page.kind !== 'external') continue;
      const fit = shelfAttempt(page.cursor, w, h);
      if (fit) {
        commitCursor(page.cursor, fit);
        return { page, x: fit.x, y: fit.y };
      }
    }
    const page = createPage('external');
    const fit = shelfAttempt(page.cursor, w, h);
    if (!fit) throw new Error(`Atlas externo: el frame (${w}×${h}) no cabe en una página de ${ATLAS_SIZE}×${ATLAS_SIZE}.`);
    commitCursor(page.cursor, fit);
    return { page, x: fit.x, y: fit.y };
  }

  function allocateId() {
    return freeIds.length ? freeIds.shift() : byId.length;
  }

  function pageIndex(page) {
    const idx = pages.indexOf(page);
    return idx >= 0 ? idx : 0;
  }

  function refreshPageNormal(page) {
    if (!page) return;
    const fresh = buildNormalAtlas(page.canvas, page.normalCanvas.width);
    page.nctx.clearRect(0, 0, page.normalCanvas.width, page.normalCanvas.height);
    page.nctx.drawImage(fresh, 0, 0);
    page.dirtyNormal = false;
  }

  function refreshDirtyNormals() {
    for (const page of pages) {
      if (page.dirtyNormal) refreshPageNormal(page);
    }
  }

  function add(name, w, h, ax, ay, draw, options = {}) {
    const external = !!options.external;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const c = tmp.getContext('2d');
    c.imageSmoothingEnabled = false;
    draw(c);
    const place = external ? allocateExternal(w, h) : allocatePersistent(w, h);
    place.page.ctx.drawImage(tmp, place.x, place.y);
    place.page.dirtyNormal = true;
    const frame = {
      id: allocateId(), name, x: place.x, y: place.y, w, h, ax, ay,
      page: pageIndex(place.page), external,
    };
    frames[name] = frame;
    byId[frame.id] = frame;
    return frame;
  }

  // Tiles animados y variantes.
  const tileFrames = {
    deep: 4, water: 4, sand: 2, grass: 4, forest: 4,
    stone: 3, snow: 2, path: 2, wood: 2, flagstone: 2, wall: 1,
    mud: 2, lava: 3, swamp: 2,
  };
  for (const [kind, count] of Object.entries(tileFrames)) {
    for (let f = 0; f < count; f++) {
      const rng = new Rng(hash2(0x71e5, f, kind.charCodeAt(0)) | 0);
      add(`tile_${kind}${f}`, 32, 32, 0, 0, (c) => drawTile(c, kind, f, rng));
    }
  }

  // Variantes de autotiling: 47 máscaras canónicas de 8 vecinos por grupo.
  const autoMasks = canonicalAutotileMasks();
  for (const group of AUTOTILE_GROUPS) {
    for (const mask of autoMasks) {
      add(`auto_${group}_${mask}`, 32, 32, 0, 0, (c) => drawAutotileFrame(c, group, mask));
    }
  }

  // Recursos naturales.
  for (let i = 0; i < 3; i++) {
    const rng = new Rng((0x7ee + i * 977) | 0);
    add(`tree${i}`, 56, 72, 28, 69, (c) => drawTree(c, rng, false));
  }
  for (let i = 0; i < 2; i++) {
    const rng = new Rng((0x91e + i * 733) | 0);
    add(`pine${i}`, 56, 72, 28, 69, (c) => drawTree(c, rng, true));
  }
  for (let i = 0; i < 2; i++) {
    const rng = new Rng((0x40cc + i * 401) | 0);
    add(`rock${i}`, 40, 38, 20, 34, (c) => drawRock(c, rng, false));
  }
  {
    const rng = new Rng(0x0a21);
    add('ore', 40, 38, 20, 34, (c) => drawRock(c, rng, true));
    add('bush', 40, 40, 20, 35, (c) => drawBush(c, rng));
    add('fiber', 38, 38, 19, 33, (c) => drawFiber(c, rng));
    add('flower', 36, 34, 18, 30, (c) => drawFlower(c, rng));
    add('mushroom', 38, 36, 19, 32, (c) => drawMushroom(c, rng));
  }

  // Personajes: 4 direcciones x 2 frames de caminar. Dirección:
  // 0 abajo, 1 izquierda, 2 derecha, 3 arriba.
  const dirNames = ['down', 'left', 'right', 'up'];
  const palettes = {
    player: { body: '#2d8097', bodyLight: '#54a8b8', bodyDark: '#1f5c6d', belt: '#d5a54f', boot: '#49372b', hair: '#3e2b24', hairDark: '#2a1d1b', hairLight: '#65483a', skin: '#d9a87d', eye: '#1d1815', backpack: '#b7864d' },
    colonist: { body: '#c8923e', bodyLight: '#e6b65c', bodyDark: '#8a6129', belt: '#5a442c', boot: '#44342b', hair: '#5f3a2a', hairDark: '#3c251c', hairLight: '#8a5b3e', skin: '#c9926c', eye: '#271c16', backpack: '#7d6a4e' },
    elder: { body: '#77739a', bodyLight: '#a19bbd', bodyDark: '#545071', belt: '#c9c1df', boot: '#3f393d', hair: '#c9c6df', hairDark: '#9691b0', hairLight: '#e9e5ff', skin: '#c6a38d', eye: '#2b2127' },
  };
  for (const [who, pal] of Object.entries(palettes)) {
    for (let d = 0; d < 4; d++) {
      for (let step = 0; step < 2; step++) {
        add(`${who}_${dirNames[d]}${step}`, 32, 32, 16, 30, (c) => drawHumanoid(c, pal, d, step, who === 'elder'));
      }
    }
  }
  add('slime0', 32, 32, 16, 29, (c) => drawSlime(c, 0));
  add('slime1', 32, 32, 16, 29, (c) => drawSlime(c, 1));

  // Iconos de objetos (16x16).
  const items = [
    'wood', 'stone', 'fiber', 'berry', 'mushroom', 'copperOre', 'plank',
    'workbench', 'campfire', 'wall', 'floor', 'door', 'bed', 'sword',
    'pickaxe', 'axe', 'torch', 'berryStew', 'slimeGel', 'lunaBerry', 'questCharm', 'lantern',
  ];
  for (const item of items) add(`item_${item}`, 16, 16, 0, 0, (c) => drawItem(c, item));

  // Edificios y objetos colocables.
  add('workbench', 64, 64, 32, 58, (c) => drawBuilding(c, 'workbench', 0));
  for (let f = 0; f < 4; f++) add(`campfire${f}`, 64, 64, 32, 58, (c) => drawBuilding(c, 'campfire', f));
  add('wall', 64, 64, 32, 58, (c) => drawBuilding(c, 'wall', 0));
  add('door0', 64, 64, 32, 58, (c) => drawBuilding(c, 'door', 0));
  add('door1', 64, 64, 32, 58, (c) => drawBuilding(c, 'door', 1));
  add('bed', 64, 64, 32, 58, (c) => drawBuilding(c, 'bed', 0));
  add('storage', 64, 64, 32, 58, (c) => drawBuilding(c, 'storage', 0));
  add('torch', 32, 64, 16, 58, (c) => drawBuilding(c, 'torch', 0));
  add('blueprint', 64, 64, 32, 58, (c) => drawBuilding(c, 'blueprint', 0));

  // Partículas y sombra.
  add('fx_dot', 16, 16, 8, 8, (c) => drawParticle(c, 'dot'));
  add('fx_smoke', 24, 24, 12, 12, (c) => drawParticle(c, 'smoke'));
  add('fx_rain', 4, 16, 2, 8, (c) => drawParticle(c, 'rain'));
  add('fx_snow', 6, 6, 3, 3, (c) => drawParticle(c, 'snow'));
  add('fx_leaf', 8, 8, 4, 4, (c) => drawParticle(c, 'leaf'));
  add('fx_spark', 8, 8, 4, 4, (c) => drawParticle(c, 'spark'));
  add('shadow', 80, 28, 40, 14, (c) => drawShadow(c));

  // Fondo neutro del proyecto 2D vacío: color plano y cuadrícula tenue.
  add('blank_bg', 8, 8, 4, 4, (c) => fill(c, 0, 0, 8, 8, '#ffffff'));
  add('blank_grid', 32, 32, 0, 0, (c) => {
    c.clearRect(0, 0, 32, 32);
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.fillRect(0, 0, 32, 1);
    c.fillRect(0, 0, 1, 32);
    c.fillStyle = 'rgba(255,255,255,0.045)';
    c.fillRect(16, 0, 1, 32);
    c.fillRect(0, 16, 32, 1);
  });
  // Etiquetas de los dos jugadores locales en cooperativo (J1 y J2).
  const addPlayerTag = (name, text, accent) => add(name, 28, 14, 14, 7, (c) => {
    c.clearRect(0, 0, 28, 14);
    c.fillStyle = 'rgba(4, 17, 13, 0.86)';
    c.fillRect(1, 1, 26, 12);
    c.strokeStyle = accent;
    c.lineWidth = 1;
    c.strokeRect(1.5, 1.5, 25, 11);
    if (typeof c.fillText === 'function') {
      c.fillStyle = '#ffffff';
      c.font = 'bold 9px ui-monospace, monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, 14, 7.5);
    }
  });
  addPlayerTag('blank_tag_j1', 'J1', '#f2b758');
  addPlayerTag('blank_tag_j2', 'J2', '#7bd3a0');

  // Fallback visible si falta un frame.
  add('missing', 16, 16, 0, 0, (c) => {
    for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x += 4) {
      fill(c, x, y, 4, 4, ((x + y) / 4) % 2 ? '#ff54d0' : '#302040');
    }
  });

  refreshDirtyNormals();
  const lightCanvas = buildLightTexture();

  // Nombres de frames por tile precalculados: frameForTile no crea arrays.
  const TILE_FRAMES = [
    ['tile_deep0', 'tile_deep1', 'tile_deep2', 'tile_deep3'],
    ['tile_water0', 'tile_water1', 'tile_water2', 'tile_water3'],
    ['tile_sand0', 'tile_sand1'],
    ['tile_grass0', 'tile_grass1', 'tile_grass2', 'tile_grass3'],
    ['tile_forest0', 'tile_forest1', 'tile_forest2', 'tile_forest3'],
    ['tile_stone0', 'tile_stone1', 'tile_stone2'],
    ['tile_snow0', 'tile_snow1'],
    ['tile_path0', 'tile_path1'],
    ['tile_wood0', 'tile_wood1'],
    ['tile_flagstone0', 'tile_flagstone1'],
    ['tile_wall0'],
    ['tile_mud0', 'tile_mud1'],
    ['tile_lava0', 'tile_lava1', 'tile_lava2'],
    ['tile_swamp0', 'tile_swamp1'],
  ];
  function tileFrameNames(tileId) {
    return TILE_FRAMES[tileId] || TILE_FRAMES[0];
  }

  function frameForTile(tileId, tx, ty, time) {
    const list = tileFrameNames(tileId);
    const h = hash2(0x51a7e, tx, ty);
    if (tileId === 0 || tileId === 1 || tileId === 12) {
      const f = Math.floor(time * 2 + (h & 3)) % list.length;
      return list[f];
    }
    return list[h % list.length];
  }

  function frame(name) {
    return frames[name] || frames.missing;
  }

  function iconFrameName(itemId) {
    return frames[`item_${itemId}`] ? `item_${itemId}` : 'item_wood';
  }

  // Registra o reimporta frames de un PNG externo en el atlas. Reutiliza el id
  // y la región del frame cuando el nombre y el tamaño coinciden, y reparte
  // las hojas entre varias páginas de 1024×1024 cuando la actual se llena.
  function registerExternalFrames(image, specs) {
    if (!image) throw new Error('Atlas externo: falta la imagen PNG.');
    const iw = Math.round(Number(image.naturalWidth ?? image.width ?? 0));
    const ih = Math.round(Number(image.naturalHeight ?? image.height ?? 0));
    if (!(iw > 0) || !(ih > 0)) throw new Error('Atlas externo: el PNG no tiene dimensiones válidas.');
    const list = Array.isArray(specs) ? specs : [];
    if (!list.length) throw new Error('Atlas externo: el JSON no contiene frames.');
    const entries = [];
    const names = new Set();
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') throw new Error('Atlas externo: frame inválido.');
      const name = String(raw.name || '').trim();
      if (!name) throw new Error('Atlas externo: frame sin nombre.');
      if (names.has(name)) throw new Error(`Atlas externo: frame duplicado "${name}".`);
      names.add(name);
      const sx = Number(raw.x), sy = Number(raw.y), sw = Number(raw.w), sh = Number(raw.h);
      if (![sx, sy, sw, sh].every(Number.isInteger) || sw <= 0 || sh <= 0) {
        throw new Error(`Atlas externo: el frame "${name}" tiene un rectángulo inválido.`);
      }
      if (sx < 0 || sy < 0 || sx + sw > iw || sy + sh > ih) {
        throw new Error(`Atlas externo: el frame "${name}" se sale del PNG ${iw}×${ih}; revisa tamaño y márgenes.`);
      }
      if (sw + 4 > ATLAS_SIZE || sh + 4 > ATLAS_SIZE) {
        throw new Error(`Atlas externo: el frame "${name}" (${sw}×${sh}) no cabe en una página de ${ATLAS_SIZE}×${ATLAS_SIZE}.`);
      }
      const existing = Object.prototype.hasOwnProperty.call(frames, name) ? frames[name] : null;
      entries.push({ name, sx, sy, sw, sh, existing });
    }
    const plan = [];
    for (const entry of entries) {
      const existing = entry.existing;
      if (existing && existing.w === entry.sw && existing.h === entry.sh) {
        plan.push({ ...entry, pageIndex: existing.page, dx: existing.x, dy: existing.y, reuse: true });
        continue;
      }
      const place = allocateExternal(entry.sw, entry.sh);
      plan.push({ ...entry, pageIndex: pageIndex(place.page), dx: place.x, dy: place.y, reuse: false });
    }
    let added = 0, updated = 0;
    for (const item of plan) {
      const page = pages[item.pageIndex] || pages[0];
      if (item.existing && !item.reuse) {
        const old = item.existing;
        const oldPage = pages[old.page];
        if (oldPage) {
          oldPage.ctx.clearRect(old.x, old.y, old.w, old.h);
          oldPage.dirtyNormal = true;
        }
      }
      page.ctx.clearRect(item.dx, item.dy, item.sw, item.sh);
      page.ctx.drawImage(image, item.sx, item.sy, item.sw, item.sh, item.dx, item.dy, item.sw, item.sh);
      page.dirtyNormal = true;
      if (item.reuse) {
        updated++;
        continue;
      }
      if (item.existing) {
        const old = item.existing;
        old.page = item.pageIndex;
        old.x = item.dx; old.y = item.dy; old.w = item.sw; old.h = item.sh;
        old.ax = Math.floor(item.sw / 2);
        old.ay = Math.floor(item.sh / 2);
        updated++;
      } else {
        const frame = {
          id: allocateId(), name: item.name, x: item.dx, y: item.dy, w: item.sw, h: item.sh,
          ax: Math.floor(item.sw / 2), ay: Math.floor(item.sh / 2),
          page: item.pageIndex, external: true,
        };
        frames[item.name] = frame;
        byId[frame.id] = frame;
        added++;
      }
    }
    refreshDirtyNormals();
    return { added, updated, names: plan.map((item) => item.name), pages: pages.length };
  }

  // Devuelve el atlas externo a sus frames base: borra los frames de hojas
  // importadas, limpia sus regiones y elimina las páginas que quedaron vacías.
  function resetExternalPages() {
    let removedFrames = 0;
    for (const name of Object.keys(frames)) {
      const frame = frames[name];
      if (!frame || !frame.external) continue;
      const page = pages[frame.page];
      if (page) {
        page.ctx.clearRect(frame.x, frame.y, frame.w, frame.h);
        page.dirtyNormal = true;
      }
      delete frames[name];
      if (byId[frame.id] === frame) {
        byId[frame.id] = null;
        freeIds.push(frame.id);
      }
      removedFrames++;
    }
    const persistentPages = new Set();
    for (const name of Object.keys(frames)) {
      const frame = frames[name];
      if (frame && !frame.external) persistentPages.add(frame.page);
    }
    const oldPages = pages.slice();
    const kept = [];
    const remap = new Map();
    for (let i = 0; i < oldPages.length; i++) {
      const page = oldPages[i];
      if (page.kind === 'external' && i !== 0 && !persistentPages.has(i)) continue;
      remap.set(i, kept.length);
      kept.push(page);
    }
    const removedPages = oldPages.length - kept.length;
    if (removedPages) {
      pages.length = 0;
      for (const page of kept) pages.push(page);
      for (const name of Object.keys(frames)) {
        const frame = frames[name];
        if (!frame) continue;
        const next = remap.get(frame.page);
        if (next !== undefined) frame.page = next;
      }
    }
    const first = pages[0];
    if (first) {
      first.extCursor = null;
      first.extUsed = false;
    }
    refreshDirtyNormals();
    return { removedFrames, removedPages, pages: pages.length };
  }

  function stats() {
    const usedPages = new Set();
    const externalUsedPages = new Set();
    let frameCount = 0;
    let externalFrames = 0;
    for (const name of Object.keys(frames)) {
      const frame = frames[name];
      if (!frame) continue;
      frameCount++;
      usedPages.add(frame.page);
      if (frame.external) {
        externalFrames++;
        externalUsedPages.add(frame.page);
      }
    }
    const pageCount = pages.length;
    const occupiedPages = usedPages.size;
    const pageBytes = ATLAS_SIZE * ATLAS_SIZE * 4 + (ATLAS_SIZE / 2) * (ATLAS_SIZE / 2) * 4;
    const memoryBytes = pageCount * pageBytes;
    const occupiedBytes = occupiedPages * pageBytes;
    return {
      pages: pageCount,
      pageCount,
      occupiedPages,
      externalPages: externalUsedPages.size,
      basePages: Math.max(0, occupiedPages - externalUsedPages.size),
      frames: frameCount,
      externalFrames,
      baseFrames: frameCount - externalFrames,
      pageBytes,
      memoryBytes,
      memoryMB: memoryBytes / (1024 * 1024),
      occupiedBytes,
      occupiedMB: occupiedBytes / (1024 * 1024),
      atlasSize: ATLAS_SIZE,
    };
  }

  function frameCanvas(frame) {
    if (!frame) return canvas;
    const page = pages[frame.page] || pages[0];
    return page ? page.canvas : canvas;
  }

  function frameNormalCanvas(frame) {
    if (!frame) return normalCanvas;
    const page = pages[frame.page] || pages[0];
    return page ? page.normalCanvas : normalCanvas;
  }

  function pageCanvas(index) {
    const page = pages[index] || pages[0];
    return page ? page.canvas : canvas;
  }

  function pageNormalCanvas(index) {
    const page = pages[index] || pages[0];
    return page ? page.normalCanvas : normalCanvas;
  }

  // Genera bajo demanda las 16 piezas Wang de un par base → borde.
  function ensureWangFrames(baseTile, edgeTile) {
    const b = Number(baseTile), e = Number(edgeTile);
    if (!Number.isInteger(b) || !Number.isInteger(e) || b < 0 || e < 0 || b >= WANG_TILE_KINDS.length || e >= WANG_TILE_KINDS.length || b === e) {
      return { ok: false, added: 0, missing: [] };
    }
    const baseKind = WANG_TILE_KINDS[b];
    const edgeKind = WANG_TILE_KINDS[e];
    if (!baseKind || !edgeKind) return { ok: false, added: 0, missing: [] };
    const missing = [];
    for (let mask = 0; mask < 16; mask++) {
      if (!Object.prototype.hasOwnProperty.call(frames, wangFrameName(b, e, mask))) missing.push(mask);
    }
    if (!missing.length) return { ok: true, added: 0, missing: [] };
    for (const mask of missing) {
      add(wangFrameName(b, e, mask), 32, 32, 0, 0, (c) => drawWangFrame(c, baseKind, edgeKind, mask));
    }
    refreshDirtyNormals();
    return { ok: true, added: missing.length, missing: [] };
  }

  return {
    canvas, normalCanvas, lightCanvas, pages, frames, byId,
    frameForTile, frame, iconFrameName, registerExternalFrames, ensureWangFrames,
    resetExternalPages, stats, frameCanvas, frameNormalCanvas, pageCanvas, pageNormalCanvas,
    frameId(name) {
      return frames[name]?.id ?? frames.missing.id;
    },
    frameById(id) {
      return byId[id] || frames.missing;
    },
    width: ATLAS_SIZE, height: ATLAS_SIZE,
  };
}
