// Preajustes de partículas del editor visual: datos normalizables que se
// guardan en el proyecto, se previsualizan y se lanzan al mundo o al juego.
export const PARTICLE_PRESET_LIMIT = 32;
export const PARTICLE_PRESET_FIELDS = Object.freeze([
  'count', 'speed', 'life', 'gravity', 'size', 'spread', 'frequency', 'glow', 'color', 'frame',
]);
export const PARTICLE_PRESET_FRAMES = Object.freeze(['fx_spark', 'fx_smoke', 'fx_fire', 'fx_leaf', 'fx_snow', 'fx_rain']);

function cleanText(value, max = 40) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function parseHexColorRgba(hex) {
  const s = String(hex || '').trim().replace(/^#/, '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  if (!/^[0-9a-f]{6}$/i.test(full)) return [1, 0.82, 0.49, 1];
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
    1,
  ];
}

export function defaultParticlePreset(index = 0, id = '') {
  const safe = Math.max(0, Math.trunc(Number(index) || 0));
  return {
    id: cleanText(id, 40) || `particula_${safe + 1}`,
    name: `Partículas ${safe + 1}`,
    count: 28,
    speed: 4.2,
    life: 0.9,
    gravity: 2.2,
    size: 8,
    spread: 180,
    frequency: 0.12,
    glow: 1.5,
    color: '#ffd27d',
    frame: 'fx_spark',
  };
}

export function normalizeParticlePreset(raw, index = 0, usedIds = new Set()) {
  if (!raw || typeof raw !== 'object') return null;
  let id = cleanText(raw.id, 40).replace(/[^a-zA-Z0-9_-]+/g, '_') || `particula_${index + 1}`;
  if (usedIds.has(id)) {
    let n = 2;
    while (usedIds.has(`${id}_${n}`)) n++;
    id = `${id}_${n}`;
  }
  usedIds.add(id);
  const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color).toLowerCase() : '#ffd27d';
  const frame = PARTICLE_PRESET_FRAMES.includes(raw.frame) ? raw.frame : 'fx_spark';
  return {
    id,
    name: cleanText(raw.name, 40) || `Partículas ${index + 1}`,
    count: Math.round(clamp(finite(raw.count, 28), 1, 240)),
    speed: Math.round(clamp(finite(raw.speed, 4.2), 0.1, 16) * 100) / 100,
    life: Math.round(clamp(finite(raw.life, 0.9), 0.05, 8) * 100) / 100,
    gravity: Math.round(clamp(finite(raw.gravity, 2.2), -12, 16) * 100) / 100,
    size: Math.round(clamp(finite(raw.size, 8), 1, 48)),
    spread: Math.round(clamp(finite(raw.spread, 180), 0, 360)),
    frequency: Math.round(clamp(finite(raw.frequency, 0.12), 0.02, 5) * 100) / 100,
    glow: Math.round(clamp(finite(raw.glow, 1.5), 0, 4) * 100) / 100,
    color,
    frame,
  };
}

export function normalizeParticlePresets(raw) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.presets) ? raw.presets : null);
  if (!list || !list.length) return [defaultParticlePreset(0)];
  const used = new Set();
  const out = [];
  for (const entry of list.slice(0, PARTICLE_PRESET_LIMIT)) {
    const preset = normalizeParticlePreset(entry, out.length, used);
    if (preset) out.push(preset);
  }
  return out.length ? out : [defaultParticlePreset(0)];
}

// Opciones listas para ParticleSystem.burst/emit.
export function particlePresetBurstOptions(preset, overrides = {}) {
  const p = normalizeParticlePreset(preset, 0, new Set()) || defaultParticlePreset(0);
  const color = Array.isArray(preset?.rgba) ? preset.rgba.slice(0, 4) : parseHexColorRgba(p.color);
  return {
    count: p.count,
    speed: p.speed,
    life: p.life,
    gravity: p.gravity,
    size: p.size,
    spread: p.spread,
    glow: p.glow,
    frame: p.frame,
    color,
    drag: 2.4,
    collisions: true,
    ...overrides,
  };
}
