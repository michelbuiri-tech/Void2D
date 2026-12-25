// Sesión de rendimiento reproducible del perfilador: mide con semilla fija,
// calentamiento y duración definida una escena de 10 000 sprites, cambios de
// escena y ciclos de carga; guarda FPS, tiempos de cuadro mediano y p95,
// llamadas de dibujo, memoria cuando está disponible y excepciones, y exporta
// y compara informes por dispositivo, resolución y versión.
import { World } from './chunks.js';
import { APP_VERSION } from '../ui/app-install.js';

export const PERF_SESSION_FORMAT = 'probon-perf-report';
export const PERF_SESSION_VERSION = 1;
export const PERF_SESSION_SEED = 1337;
export const PERF_SPRITE_COUNT = 10000;
export const PERF_SCENE_SPRITES = 2000;
export const PERF_SCENE_CHANGE_INTERVAL_S = 0.5;
export const PERF_LOAD_INTERVAL_S = 0.25;
export const PERF_LOAD_RADIUS = 1;
export const PERF_SESSION_WARMUP_S = 2;
export const PERF_SESSION_DURATION_S = 4;
export const PERF_FPS_TARGET = 60;
export const PERF_DRAW_CALL_BUDGET = 30;

export const PERF_DEVICE_LABELS = {
  android: 'Android',
  ios: 'iPhone',
  laptop: 'Portátil',
  unknown: 'sin medir',
};

export const PERF_DEVICE_TARGETS = [
  { id: 'android', label: PERF_DEVICE_LABELS.android },
  { id: 'ios', label: PERF_DEVICE_LABELS.ios },
  { id: 'laptop', label: PERF_DEVICE_LABELS.laptop },
];

const SPRITE_STAGE_FIELDS = [
  'spriteCount', 'requestedSprites', 'samples', 'fps', 'frameMedianMs', 'frameP95Ms',
  'frameMaxMs', 'drawCalls', 'drawCallsAvg', 'memoryMB', 'exceptions',
];
const SCENE_STAGE_FIELDS = [
  'sceneSprites', 'sceneChanges', 'sceneChangeAvgMs', 'sceneChangeMaxMs', 'samples', 'fps',
  'frameMedianMs', 'frameP95Ms', 'frameMaxMs', 'drawCalls', 'drawCallsAvg', 'memoryMB', 'exceptions',
];
const LOAD_STAGE_FIELDS = [
  'cycles', 'loadAvgMs', 'loadMaxMs', 'chunksPerCycle', 'samples', 'fps',
  'frameMedianMs', 'frameP95Ms', 'frameMaxMs', 'drawCalls', 'drawCallsAvg', 'memoryMB', 'exceptions',
];

function defaultNow() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function intOr(v, fallback, min, max) {
  const n = Number(v);
  const base = Number.isFinite(n) ? Math.trunc(n) : fallback;
  return Math.max(min, Math.min(max, base));
}

function clampNum(v, fallback, min, max) {
  const n = Number(v);
  const base = Number.isFinite(n) ? n : fallback;
  return Math.max(min, Math.min(max, base));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

// PRNG determinista (mulberry32) para que la misma semilla produzca la misma
// escena de sprites en cualquier dispositivo.
export function createSeededRandom(seed = PERF_SESSION_SEED) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function perfSpritePositions(count = PERF_SPRITE_COUNT, seed = PERF_SESSION_SEED, center = null) {
  const total = Math.max(1, Math.trunc(Number(count) || 1));
  const cols = Math.ceil(Math.sqrt(total));
  const spacing = 0.27;
  const rows = Math.ceil(total / cols);
  const cx = Number.isFinite(Number(center?.x)) ? Number(center.x) : 0;
  const cy = Number.isFinite(Number(center?.y)) ? Number(center.y) : 0;
  const x0 = cx - (cols * spacing) / 2;
  const y0 = cy - (rows * spacing) / 2;
  const rnd = createSeededRandom(seed);
  const out = [];
  for (let i = 0; i < total; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const jx = (rnd() - 0.5) * spacing * 0.35;
    const jy = (rnd() - 0.5) * spacing * 0.35;
    out.push({
      x: Math.round((x0 + col * spacing + jx) * 1000) / 1000,
      y: Math.round((y0 + row * spacing + jy) * 1000) / 1000,
    });
  }
  return out;
}

export function median(values = []) {
  const arr = Array.from(values || []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

export function percentile(values = [], p = 95) {
  const arr = Array.from(values || []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const q = Math.max(0, Math.min(1, Number(p) / 100));
  const idx = Math.min(arr.length - 1, Math.max(0, Math.ceil(q * arr.length) - 1));
  return arr[idx];
}

export function readMemoryMB(perf = (typeof performance !== 'undefined' ? performance : null)) {
  const used = perf && perf.memory ? perf.memory.usedJSHeapSize : null;
  const n = numOrNull(used);
  if (n === null || n <= 0) return null;
  return round2(n / (1024 * 1024));
}

export function summarizeFrameSamples(samples = [], fallbackSec = 0) {
  const list = Array.isArray(samples) ? samples : [];
  const frameTimes = [];
  const drawCalls = [];
  const memories = [];
  for (const sample of list) {
    if (!sample) continue;
    const f = numOrNull(sample.frameMs);
    if (f !== null && f >= 0) frameTimes.push(f);
    const d = numOrNull(sample.drawCalls);
    if (d !== null) drawCalls.push(d);
    const m = numOrNull(sample.memoryMB);
    if (m !== null) memories.push(m);
  }
  const sumFrames = frameTimes.reduce((a, b) => a + b, 0);
  const elapsed = sumFrames > 0 ? sumFrames / 1000 : Math.max(0, Number(fallbackSec) || 0);
  const fps = elapsed > 0 && frameTimes.length ? round1(frameTimes.length / elapsed) : null;
  return {
    samples: list.length,
    fps,
    frameMedianMs: frameTimes.length ? round2(median(frameTimes)) : null,
    frameP95Ms: frameTimes.length ? round2(percentile(frameTimes, 95)) : null,
    frameMaxMs: frameTimes.length ? round2(Math.max(...frameTimes)) : null,
    drawCalls: drawCalls.length ? Math.max(...drawCalls) : null,
    drawCallsAvg: drawCalls.length ? round2(drawCalls.reduce((a, b) => a + b, 0) / drawCalls.length) : null,
    memoryMB: memories.length ? round1(Math.max(...memories)) : null,
  };
}

export function detectPerfDevice(nav = (typeof navigator !== 'undefined' ? navigator : null)) {
  const ua = String(nav?.userAgent || '');
  const platform = String(nav?.platform || '');
  const touch = Number(nav?.maxTouchPoints) || 0;
  const base = { userAgent: ua, platform };
  if (/Android/i.test(ua)) return { id: 'android', label: PERF_DEVICE_LABELS.android, ...base };
  if (/iPhone|iPad|iPod/i.test(ua)) return { id: 'ios', label: PERF_DEVICE_LABELS.ios, ...base };
  if ((/Macintosh/i.test(ua) || platform === 'MacIntel') && touch > 1) {
    return { id: 'ios', label: PERF_DEVICE_LABELS.ios, ...base };
  }
  return { id: 'laptop', label: PERF_DEVICE_LABELS.laptop, ...base };
}

function firstPositive(...values) {
  for (const v of values) {
    const n = numOrNull(v);
    if (n !== null && n > 0) return n;
  }
  return null;
}

export function collectPerfContext(engine = null, options = {}) {
  const nav = options.navigator !== undefined
    ? options.navigator
    : (typeof navigator !== 'undefined' ? navigator : null);
  const win = options.window !== undefined
    ? options.window
    : (typeof window !== 'undefined' ? window : null);
  const renderer = engine?.renderer || null;
  const canvas = engine?.canvas || renderer?.canvas || null;
  return {
    appVersion: options.appVersion !== undefined ? options.appVersion : APP_VERSION,
    device: detectPerfDevice(nav),
    resolution: {
      width: firstPositive(renderer?.cssWidth, canvas?.clientWidth, win?.innerWidth),
      height: firstPositive(renderer?.cssHeight, canvas?.clientHeight, win?.innerHeight),
      dpr: firstPositive(renderer?.dpr, win?.devicePixelRatio),
      canvasWidth: firstPositive(canvas?.width),
      canvasHeight: firstPositive(canvas?.height),
    },
    quality: renderer?.quality ? String(renderer.quality) : null,
  };
}

export function resolutionText(resolution) {
  const w = numOrNull(resolution?.width);
  const h = numOrNull(resolution?.height);
  if (w === null || h === null) return 'resolución sin medir';
  const dpr = numOrNull(resolution?.dpr);
  const base = `${Math.round(w)}×${Math.round(h)}`;
  return dpr && dpr > 0 ? `${base} @${round2(dpr)}x` : base;
}

export function formatPerfValue(value, digits = 1, unit = '') {
  const n = numOrNull(value);
  if (n === null) return 'sin medir';
  const d = Math.max(0, Math.min(3, Math.trunc(Number(digits) || 0)));
  const text = n.toFixed(d);
  return unit ? `${text} ${unit}` : text;
}

export function perfSpriteBudget(stage, thresholds = {}) {
  const target = numOrNull(thresholds?.fps) ?? PERF_FPS_TARGET;
  const budget = numOrNull(thresholds?.drawCalls) ?? PERF_DRAW_CALL_BUDGET;
  const measured = !!(stage && stage.measured);
  const fps = measured ? numOrNull(stage.fps) : null;
  const medianMs = measured ? numOrNull(stage.frameMedianMs) : null;
  const drawCalls = measured ? numOrNull(stage.drawCalls) : null;
  let fpsOk = null;
  if (fps !== null) fpsOk = fps >= target || (medianMs !== null && medianMs <= 1000 / target + 0.2);
  else if (medianMs !== null) fpsOk = medianMs <= 1000 / target + 0.2;
  const drawCallsOk = drawCalls === null ? null : drawCalls <= budget;
  let pass = null;
  if (fpsOk === false || drawCallsOk === false) pass = false;
  else if (fpsOk === true && drawCallsOk === true) pass = true;
  return { fps: target, drawCalls: budget, fpsOk, drawCallsOk, pass };
}

function normalizeStage(raw, fields) {
  const out = { measured: false };
  for (const field of fields) out[field] = null;
  if (!raw || typeof raw !== 'object') return out;
  for (const field of fields) out[field] = numOrNull(raw[field]);
  if (raw.measured === true) out.measured = true;
  else if (raw.measured === undefined) out.measured = fields.some((field) => out[field] !== null);
  return out;
}

export function normalizePerfReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'El archivo no contiene un informe de rendimiento.', report: null };
  }
  if (raw.format !== PERF_SESSION_FORMAT) {
    return { ok: false, error: 'El archivo no es un informe de rendimiento de Void2D.', report: null };
  }
  const version = numOrNull(raw.version);
  if (version !== null && version > PERF_SESSION_VERSION) {
    return { ok: false, error: `Versión de informe no compatible (${version}).`, report: null };
  }
  const deviceRaw = raw.device && typeof raw.device === 'object' ? raw.device : {};
  const deviceId = Object.prototype.hasOwnProperty.call(PERF_DEVICE_LABELS, deviceRaw.id) && deviceRaw.id !== 'unknown'
    ? deviceRaw.id
    : 'unknown';
  const device = {
    id: deviceId,
    label: deviceRaw.label ? String(deviceRaw.label) : PERF_DEVICE_LABELS[deviceId],
    userAgent: typeof deviceRaw.userAgent === 'string' ? deviceRaw.userAgent : '',
    platform: typeof deviceRaw.platform === 'string' ? deviceRaw.platform : '',
  };
  const resRaw = raw.resolution && typeof raw.resolution === 'object' ? raw.resolution : {};
  const resolution = {
    width: numOrNull(resRaw.width),
    height: numOrNull(resRaw.height),
    dpr: numOrNull(resRaw.dpr),
    canvasWidth: numOrNull(resRaw.canvasWidth),
    canvasHeight: numOrNull(resRaw.canvasHeight),
  };
  const stagesRaw = raw.stages && typeof raw.stages === 'object' ? raw.stages : {};
  const stages = {
    sprites: normalizeStage(stagesRaw.sprites, SPRITE_STAGE_FIELDS),
    scenes: normalizeStage(stagesRaw.scenes, SCENE_STAGE_FIELDS),
    loads: normalizeStage(stagesRaw.loads, LOAD_STAGE_FIELDS),
  };
  const thRaw = raw.thresholds && typeof raw.thresholds === 'object' ? raw.thresholds : {};
  const thresholds = {
    fps: numOrNull(thRaw.fps) ?? PERF_FPS_TARGET,
    drawCalls: numOrNull(thRaw.drawCalls) ?? PERF_DRAW_CALL_BUDGET,
  };
  const exceptions = Array.isArray(raw.exceptions)
    ? raw.exceptions
      .filter((entry) => entry && typeof entry === 'object')
      .slice(0, 50)
      .map((entry) => ({ stage: String(entry.stage || ''), message: String(entry.message || '') }))
    : [];
  let exceptionCount = numOrNull(raw.exceptionCount);
  if (exceptionCount === null && Array.isArray(raw.exceptions)) exceptionCount = raw.exceptions.length;
  const report = {
    format: PERF_SESSION_FORMAT,
    version: PERF_SESSION_VERSION,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : null,
    appVersion: typeof raw.appVersion === 'string' && raw.appVersion ? raw.appVersion : null,
    device,
    resolution,
    quality: typeof raw.quality === 'string' && raw.quality ? raw.quality : null,
    seed: numOrNull(raw.seed),
    warmupSec: numOrNull(raw.warmupSec),
    durationSec: numOrNull(raw.durationSec),
    thresholds,
    stages,
    spriteBudget: perfSpriteBudget(stages.sprites, thresholds),
    exceptions,
    exceptionCount,
  };
  return { ok: true, error: '', report };
}

export function serializePerfReport(report) {
  return JSON.stringify(report, null, 2);
}

export function parsePerfReports(input) {
  let data = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch (err) {
      return { ok: false, error: 'El archivo no es JSON válido.', reports: [] };
    }
  }
  const list = Array.isArray(data)
    ? data
    : (data && Array.isArray(data.reports) ? data.reports : [data]);
  const reports = [];
  for (const item of list) {
    const res = normalizePerfReport(item);
    if (!res.ok) return { ok: false, error: res.error, reports: [] };
    reports.push(res.report);
  }
  if (!reports.length) return { ok: false, error: 'El archivo no contiene informes de rendimiento.', reports: [] };
  return { ok: true, error: '', reports };
}

export function perfReportKey(report) {
  const r = report || {};
  const res = r.resolution || {};
  return [
    r.createdAt || '',
    r.device?.id || '',
    r.device?.label || '',
    res.width ?? '',
    res.height ?? '',
    res.dpr ?? '',
    r.appVersion || '',
    r.seed ?? '',
  ].join('|');
}

export function perfReportFilename(report) {
  const device = report?.device?.id || 'dispositivo';
  const w = numOrNull(report?.resolution?.width);
  const h = numOrNull(report?.resolution?.height);
  const res = w !== null && h !== null ? `${Math.round(w)}x${Math.round(h)}` : 'sin-resolucion';
  const version = String(report?.appVersion || 'sin-version').replace(/[^a-z0-9._-]+/gi, '-');
  return `probon-rendimiento-${device}-${res}-${version}.json`;
}

export function downloadPerfReport(report, doc = (typeof document !== 'undefined' ? document : null)) {
  if (!report) return null;
  const filename = perfReportFilename(report);
  if (!doc) return { filename, downloaded: false };
  try {
    const blob = new Blob([serializePerfReport(report)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (err) { /* ya revocada */ } }, 1500);
    return { filename, downloaded: true };
  } catch (err) {
    return { filename, downloaded: false, error: String(err?.message || err || 'error') };
  }
}

function entryFromReport(report, thresholds) {
  const stage = report.stages?.sprites || null;
  const measured = !!stage?.measured;
  const fps = measured ? numOrNull(stage.fps) : null;
  const frameMedianMs = measured ? numOrNull(stage.frameMedianMs) : null;
  const frameP95Ms = measured ? numOrNull(stage.frameP95Ms) : null;
  const drawCalls = measured ? numOrNull(stage.drawCalls) : null;
  const fpsOk = fps === null ? null : (fps >= thresholds.fps || (frameMedianMs !== null && frameMedianMs <= 1000 / thresholds.fps + 0.2));
  const drawCallsOk = drawCalls === null ? null : drawCalls <= thresholds.drawCalls;
  let pass = null;
  if (fpsOk === false || drawCallsOk === false) pass = false;
  else if (fpsOk === true && drawCallsOk === true) pass = true;
  const deviceLabel = report.device?.label && report.device.id !== 'unknown'
    ? report.device.label
    : (PERF_DEVICE_LABELS[report.device?.id] || PERF_DEVICE_LABELS.unknown);
  return {
    device: report.device?.id || 'unknown',
    deviceLabel,
    resolution: report.resolution,
    resolutionText: resolutionText(report.resolution),
    version: report.appVersion,
    versionText: report.appVersion || 'sin medir',
    createdAt: report.createdAt,
    createdAtText: report.createdAt || 'fecha sin medir',
    fps,
    frameMedianMs,
    frameP95Ms,
    drawCalls,
    memoryMB: measured ? numOrNull(stage.memoryMB) : null,
    exceptions: measured ? numOrNull(stage.exceptions) : null,
    fpsOk,
    drawCallsOk,
    pass,
    stageMeasured: measured,
  };
}

export function comparePerfReports(reports = [], options = {}) {
  const normalized = [];
  for (const raw of Array.isArray(reports) ? reports : []) {
    const res = normalizePerfReport(raw);
    if (res.ok) normalized.push(res.report);
  }
  const thresholds = {
    fps: numOrNull(options.fps) ?? PERF_FPS_TARGET,
    drawCalls: numOrNull(options.drawCalls) ?? PERF_DRAW_CALL_BUDGET,
  };
  const entries = normalized.map((report) => entryFromReport(report, thresholds));
  const ordered = entries
    .map((entry, idx) => ({ entry, idx, time: Date.parse(entry.createdAt || '') || 0 }))
    .sort((a, b) => (b.time - a.time) || (b.idx - a.idx));
  const matrix = PERF_DEVICE_TARGETS.map((target) => {
    const found = ordered.find((item) => item.entry.device === target.id);
    if (!found) {
      return {
        device: target.id,
        label: target.label,
        found: false,
        entry: null,
        fps: null,
        frameMedianMs: null,
        frameP95Ms: null,
        drawCalls: null,
        memoryMB: null,
        exceptions: null,
        resolution: null,
        resolutionText: 'resolución sin medir',
        version: null,
        versionText: 'sin medir',
        createdAt: null,
        createdAtText: 'fecha sin medir',
        pass: null,
      };
    }
    const entry = found.entry;
    return {
      device: target.id,
      label: target.label,
      found: true,
      entry,
      fps: entry.fps,
      frameMedianMs: entry.frameMedianMs,
      frameP95Ms: entry.frameP95Ms,
      drawCalls: entry.drawCalls,
      memoryMB: entry.memoryMB,
      exceptions: entry.exceptions,
      resolution: entry.resolution,
      resolutionText: entry.resolutionText,
      version: entry.version,
      versionText: entry.versionText,
      createdAt: entry.createdAt,
      createdAtText: entry.createdAtText,
      pass: entry.pass,
    };
  });
  return { thresholds, entries, matrix };
}

export function perfCompareRows(comparison) {
  const rows = [];
  const t = comparison?.thresholds || { fps: PERF_FPS_TARGET, drawCalls: PERF_DRAW_CALL_BUDGET };
  rows.push({ text: `Presupuesto en la escena de sprites: ${t.fps} FPS y ≤${t.drawCalls} llamadas de dibujo`, kind: '' });
  for (const row of comparison?.matrix || []) {
    if (!row.found) {
      rows.push({ text: `${row.label} · sin medir (sin informe para este dispositivo)`, kind: 'warn' });
      continue;
    }
    const fpsOk = row.fps === null ? null : (row.fps >= t.fps || (row.frameMedianMs !== null && row.frameMedianMs <= 1000 / t.fps + 0.2));
    const dcOk = row.drawCalls === null ? null : row.drawCalls <= t.drawCalls;
    const verdict = row.pass === true
      ? 'dentro de presupuesto'
      : row.pass === false
        ? 'fuera de presupuesto'
        : 'presupuesto sin medir';
    const text = [
      row.label,
      `FPS ${formatPerfValue(row.fps, 1)}${fpsOk === null ? '' : `/${t.fps} ${fpsOk ? 'OK' : 'NO'}`}`,
      `mediano ${formatPerfValue(row.frameMedianMs, 2, 'ms')}`,
      `p95 ${formatPerfValue(row.frameP95Ms, 2, 'ms')}`,
      `draw calls ${formatPerfValue(row.drawCalls, 0)}${dcOk === null ? '' : `/${t.drawCalls} ${dcOk ? 'OK' : 'NO'}`}`,
      `memoria ${formatPerfValue(row.memoryMB, 1, 'MB')}`,
      `excepciones ${formatPerfValue(row.exceptions, 0)}`,
      row.resolutionText,
      `versión ${row.versionText}`,
      verdict,
    ].join(' · ');
    rows.push({ text, kind: row.pass === true ? 'ok' : row.pass === false ? 'err' : '' });
  }
  const entries = comparison?.entries || [];
  if (entries.length) {
    rows.push({ text: `Informes cargados: ${entries.length}`, kind: '' });
    for (const e of entries) {
      const verdict = e.pass === true
        ? 'dentro de presupuesto'
        : e.pass === false
          ? 'fuera de presupuesto'
          : 'presupuesto sin medir';
      const text = [
        `Informe ${e.deviceLabel}`,
        `FPS ${formatPerfValue(e.fps, 1)}`,
        `mediano ${formatPerfValue(e.frameMedianMs, 2, 'ms')}`,
        `p95 ${formatPerfValue(e.frameP95Ms, 2, 'ms')}`,
        `draw calls ${formatPerfValue(e.drawCalls, 0)}`,
        `memoria ${formatPerfValue(e.memoryMB, 1, 'MB')}`,
        `excepciones ${formatPerfValue(e.exceptions, 0)}`,
        e.resolutionText,
        `versión ${e.versionText}`,
        e.createdAtText,
        verdict,
      ].join(' · ');
      rows.push({ text, kind: e.pass === true ? 'ok' : e.pass === false ? 'err' : '' });
    }
  }
  return rows;
}

export function perfCompareToLines(comparison) {
  return perfCompareRows(comparison).map((row) => row.text);
}

export function perfReportToLines(report) {
  if (!report || typeof report !== 'object') return ['Informe sin medir'];
  const lines = [];
  const device = report.device?.label || PERF_DEVICE_LABELS.unknown;
  const version = report.appVersion ? `v${report.appVersion}` : 'versión sin medir';
  lines.push(`Informe · ${device} · ${resolutionText(report.resolution)} · ${version} · calidad ${report.quality || 'sin medir'}`);
  lines.push(`Semilla ${report.seed === null || report.seed === undefined ? 'sin medir' : report.seed} · calentamiento ${formatPerfValue(report.warmupSec, 0, 's')} · duración ${formatPerfValue(report.durationSec, 0, 's')} por fase`);
  const sp = report.stages?.sprites;
  if (sp?.measured) {
    const budget = perfSpriteBudget(sp, report.thresholds);
    lines.push(`Sprites (${formatPerfValue(sp.spriteCount, 0)}): FPS ${formatPerfValue(sp.fps, 1)} · mediano ${formatPerfValue(sp.frameMedianMs, 2, 'ms')} · p95 ${formatPerfValue(sp.frameP95Ms, 2, 'ms')} · máx ${formatPerfValue(sp.frameMaxMs, 2, 'ms')}`);
    lines.push(`  draw calls ${formatPerfValue(sp.drawCalls, 0)} (media ${formatPerfValue(sp.drawCallsAvg, 2)}) · memoria ${formatPerfValue(sp.memoryMB, 1, 'MB')} · excepciones ${formatPerfValue(sp.exceptions, 0)}`);
    lines.push(`  Presupuesto ${report.thresholds?.fps ?? PERF_FPS_TARGET} FPS y ≤${report.thresholds?.drawCalls ?? PERF_DRAW_CALL_BUDGET} draw calls: ${budget.pass === true ? 'dentro' : budget.pass === false ? 'fuera de presupuesto' : 'sin medir'}`);
  } else {
    lines.push('Sprites: sin medir');
  }
  const sc = report.stages?.scenes;
  if (sc?.measured) {
    lines.push(`Cambios de escena (${formatPerfValue(sc.sceneChanges, 0)} cambios, ${formatPerfValue(sc.sceneSprites, 0)} sprites/escena): media ${formatPerfValue(sc.sceneChangeAvgMs, 2, 'ms')} · máx ${formatPerfValue(sc.sceneChangeMaxMs, 2, 'ms')} · FPS ${formatPerfValue(sc.fps, 1)} · p95 ${formatPerfValue(sc.frameP95Ms, 2, 'ms')} · draw calls ${formatPerfValue(sc.drawCalls, 0)} · memoria ${formatPerfValue(sc.memoryMB, 1, 'MB')} · excepciones ${formatPerfValue(sc.exceptions, 0)}`);
  } else {
    lines.push('Cambios de escena: sin medir');
  }
  const ld = report.stages?.loads;
  if (ld?.measured) {
    lines.push(`Ciclos de carga (${formatPerfValue(ld.cycles, 0)} ciclos, ${formatPerfValue(ld.chunksPerCycle, 0)} chunks/ciclo): media ${formatPerfValue(ld.loadAvgMs, 2, 'ms')} · máx ${formatPerfValue(ld.loadMaxMs, 2, 'ms')} · FPS ${formatPerfValue(ld.fps, 1)} · p95 ${formatPerfValue(ld.frameP95Ms, 2, 'ms')} · draw calls ${formatPerfValue(ld.drawCalls, 0)} · memoria ${formatPerfValue(ld.memoryMB, 1, 'MB')} · excepciones ${formatPerfValue(ld.exceptions, 0)}`);
  } else {
    lines.push('Ciclos de carga: sin medir');
  }
  const exCount = numOrNull(report.exceptionCount);
  if (exCount === null) {
    lines.push('Excepciones: sin medir');
  } else {
    lines.push(`Excepciones: ${exCount}`);
    for (const ex of (report.exceptions || []).slice(0, 3)) {
      lines.push(`  ${ex.stage || 'sesión'}: ${ex.message}`);
    }
  }
  return lines;
}

function destroyEntityIds(ecs, ids) {
  if (!ecs || !Array.isArray(ids)) return;
  for (const id of ids) {
    if (!id) continue;
    const alive = ecs.alive;
    const isAlive = (Array.isArray(alive) || ArrayBuffer.isView(alive)) ? !!alive[id] : true;
    if (!isAlive) continue;
    try { ecs.destroy(id); } catch (err) { /* la entidad ya no existe */ }
  }
}

export class PerfSession {
  constructor(options = {}) {
    this.engine = options.engine || null;
    this.game = options.game || null;
    this.seed = intOr(options.seed, PERF_SESSION_SEED, -2147483648, 2147483647);
    this.spriteCount = intOr(options.spriteCount, PERF_SPRITE_COUNT, 1, 20000);
    this.sceneSprites = intOr(options.sceneSprites, PERF_SCENE_SPRITES, 1, 20000);
    this.warmupSec = clampNum(options.warmupSec, PERF_SESSION_WARMUP_S, 0, 60);
    this.durationSec = clampNum(options.durationSec, PERF_SESSION_DURATION_S, 0.05, 120);
    this.sceneChangeInterval = clampNum(options.sceneChangeInterval, PERF_SCENE_CHANGE_INTERVAL_S, 0.05, 10);
    this.loadInterval = clampNum(options.loadInterval, PERF_LOAD_INTERVAL_S, 0.05, 10);
    this.loadRadius = intOr(options.loadRadius, PERF_LOAD_RADIUS, 0, 4);
    this.now = typeof options.now === 'function' ? options.now : defaultNow;
    this.readMemory = typeof options.readMemory === 'function' ? options.readMemory : readMemoryMB;
    this.navigator = options.navigator;
    this.window = options.window;
    this.appVersion = options.appVersion;
    this.onDone = typeof options.onDone === 'function' ? options.onDone : (() => {});
    this.onChange = typeof options.onChange === 'function' ? options.onChange : (() => {});
    this.state = 'idle';
    this.error = '';
    this.report = null;
    this._resetRun();
  }

  _resetRun() {
    this.stage = '';
    this.stageElapsed = 0;
    this.totalElapsed = 0;
    this.totalPlanned = this.warmupSec + this.durationSec * 3;
    this.stageSamples = [];
    this.spriteIds = [];
    this.sceneIds = [];
    this.createdSprites = 0;
    this.createdSceneSprites = 0;
    this.sceneShortWarned = false;
    this.sceneIndex = 0;
    this.sceneChangeTimes = [];
    this.nextSceneChangeAt = 0;
    this.loadTimes = [];
    this.nextLoadAt = 0;
    this.loadedPerCycle = 0;
    this.loadWorld = null;
    this.exceptions = [];
    this.exceptionTotal = 0;
    this.exceptionCounts = { sprites: 0, scenes: 0, loads: 0, general: 0 };
    this.lastErrorCount = 0;
    this.stageResults = { sprites: null, scenes: null, loads: null };
    this.report = null;
    this.error = '';
  }

  _isActive() {
    return this.state === 'warmup' || this.state === 'sprites' || this.state === 'scenes' || this.state === 'loads';
  }

  start() {
    if (!this.engine || !this.engine.ecs || typeof this.engine.spawnSprite !== 'function') return false;
    try {
      this._cleanupEntities();
      this._resetRun();
      this.lastErrorCount = Number(this.engine.errorCount) || 0;
      this.loadWorld = new World(this.seed);
      this.state = this.warmupSec > 0 ? 'warmup' : 'sprites';
      this.stage = 'sprites';
      this.stageElapsed = 0;
      this._spawnStressSprites();
      this.onChange();
      return true;
    } catch (err) {
      this._recordException(err, 'general');
      this.error = String(err?.message || err || 'error');
      this._cleanupEntities();
      this.state = 'error';
      this.onChange();
      return false;
    }
  }

  _spawnStressSprites() {
    const positions = perfSpritePositions(this.spriteCount, this.seed, this.engine.camera);
    let made = 0;
    for (const pos of positions) {
      const id = this.engine.spawnSprite({
        x: pos.x, y: pos.y, frame: 'item_wood', layer: 2, alpha: 190,
        unlit: 1, shadow: 0, outline: 0, glow: 0.25,
      });
      if (id) {
        this.spriteIds.push(id);
        made++;
      }
    }
    this.createdSprites = made;
    if (made < this.spriteCount) {
      this._recordException(`Solo se crearon ${made} de ${this.spriteCount} sprites (límite del ECS).`, 'sprites');
    }
  }

  _spawnSceneLayout(index) {
    const seed = (this.seed + 7919 * (index + 1)) | 0;
    const positions = perfSpritePositions(this.sceneSprites, seed, this.engine.camera);
    const ids = [];
    for (const pos of positions) {
      const id = this.engine.spawnSprite({
        x: pos.x, y: pos.y, frame: 'item_wood', layer: 2, alpha: 190,
        unlit: 1, shadow: 0, outline: 0, glow: 0.25,
      });
      if (id) ids.push(id);
    }
    this.createdSceneSprites = Math.max(this.createdSceneSprites, ids.length);
    if (ids.length < this.sceneSprites && !this.sceneShortWarned) {
      this.sceneShortWarned = true;
      this._recordException(`Solo se crearon ${ids.length} de ${this.sceneSprites} sprites de escena.`, 'scenes');
    }
    return ids;
  }

  _changeScene() {
    const t0 = this.now();
    destroyEntityIds(this.engine.ecs, this.sceneIds);
    this.sceneIds = [];
    this.sceneIndex = this.sceneIndex === 0 ? 1 : 0;
    this.sceneIds = this._spawnSceneLayout(this.sceneIndex);
    const ms = Math.max(0, this.now() - t0);
    this.sceneChangeTimes.push(ms);
  }

  _runLoadCycle() {
    if (!this.loadWorld) this.loadWorld = new World(this.seed);
    const world = this.loadWorld;
    const t0 = this.now();
    world.chunks.clear();
    let loaded = 0;
    const r = this.loadRadius;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        world.ensureChunk(dx, dy);
        loaded++;
      }
    }
    this.loadedPerCycle = loaded;
    const ms = Math.max(0, this.now() - t0);
    this.loadTimes.push(ms);
  }

  advance(dtRaw) {
    if (!this._isActive()) return this.state;
    try {
      return this._advance(dtRaw);
    } catch (err) {
      this._recordException(err, this.stage || 'general');
      this.error = String(err?.message || err || 'error');
      this._cleanupEntities();
      this.state = 'error';
      this.onChange();
      return this.state;
    }
  }

  _advance(dtRaw) {
    const dt = Math.max(0, Math.min(1, Number(dtRaw) || 0));
    this._checkExceptions();
    if (this.state === 'warmup') {
      this.stageElapsed += dt;
      this.totalElapsed += dt;
      if (this.stageElapsed >= this.warmupSec) {
        this.state = 'sprites';
        this.stage = 'sprites';
        this.stageElapsed = 0;
        this.stageSamples = [];
      }
      this.onChange();
      return this.state;
    }
    this._collectFrameSample(dt);
    this.stageElapsed += dt;
    this.totalElapsed += dt;
    if (this.state === 'sprites') {
      if (this.stageElapsed >= this.durationSec) this._finishSpritesStage();
    } else if (this.state === 'scenes') {
      if (this.stageElapsed >= this.nextSceneChangeAt) {
        try {
          this._changeScene();
        } catch (err) {
          this._recordException(err, 'scenes');
        }
        this.nextSceneChangeAt += this.sceneChangeInterval;
      }
      if (this.stageElapsed >= this.durationSec) this._finishScenesStage();
    } else if (this.state === 'loads') {
      if (this.stageElapsed >= this.nextLoadAt) {
        try {
          this._runLoadCycle();
        } catch (err) {
          this._recordException(err, 'loads');
        }
        this.nextLoadAt += this.loadInterval;
      }
      if (this.stageElapsed >= this.durationSec) this._finishLoadsStage();
    }
    this.onChange();
    return this.state;
  }

  _collectFrameSample(dt) {
    const engineMs = numOrNull(this.engine?.frameMs);
    const frameMs = engineMs !== null && engineMs > 0 ? engineMs : dt * 1000;
    const renderer = this.engine?.renderer;
    const drawCalls = renderer && numOrNull(renderer.drawCalls) !== null ? Number(renderer.drawCalls) : null;
    let memoryMB = null;
    try {
      const mem = this.readMemory();
      memoryMB = numOrNull(mem);
    } catch (err) {
      memoryMB = null;
    }
    this.stageSamples.push({ frameMs, drawCalls, memoryMB });
    if (this.stageSamples.length > 30000) this.stageSamples.shift();
  }

  _finishSpritesStage() {
    const summary = summarizeFrameSamples(this.stageSamples, this.stageElapsed);
    this.stageResults.sprites = {
      measured: true,
      spriteCount: this.createdSprites,
      requestedSprites: this.spriteCount,
      ...summary,
      exceptions: this.exceptionCounts.sprites,
    };
    destroyEntityIds(this.engine.ecs, this.spriteIds);
    this.spriteIds = [];
    this.state = 'scenes';
    this.stage = 'scenes';
    this.stageElapsed = 0;
    this.stageSamples = [];
    this.nextSceneChangeAt = this.sceneChangeInterval;
    this.sceneIndex = 0;
    try {
      this.sceneIds = this._spawnSceneLayout(0);
    } catch (err) {
      this._recordException(err, 'scenes');
      this.sceneIds = [];
    }
  }

  _finishScenesStage() {
    const summary = summarizeFrameSamples(this.stageSamples, this.stageElapsed);
    const times = this.sceneChangeTimes.filter((v) => Number.isFinite(v));
    this.stageResults.scenes = {
      measured: true,
      sceneSprites: this.createdSceneSprites,
      sceneChanges: times.length,
      sceneChangeAvgMs: times.length ? round2(times.reduce((a, b) => a + b, 0) / times.length) : null,
      sceneChangeMaxMs: times.length ? round2(Math.max(...times)) : null,
      ...summary,
      exceptions: this.exceptionCounts.scenes,
    };
    destroyEntityIds(this.engine.ecs, this.sceneIds);
    this.sceneIds = [];
    this.state = 'loads';
    this.stage = 'loads';
    this.stageElapsed = 0;
    this.stageSamples = [];
    this.nextLoadAt = 0;
  }

  _finishLoadsStage() {
    const summary = summarizeFrameSamples(this.stageSamples, this.stageElapsed);
    const times = this.loadTimes.filter((v) => Number.isFinite(v));
    const chunksPerCycle = (this.loadRadius * 2 + 1) * (this.loadRadius * 2 + 1);
    this.stageResults.loads = {
      measured: true,
      cycles: times.length,
      loadAvgMs: times.length ? round2(times.reduce((a, b) => a + b, 0) / times.length) : null,
      loadMaxMs: times.length ? round2(Math.max(...times)) : null,
      chunksPerCycle: this.loadedPerCycle || chunksPerCycle,
      ...summary,
      exceptions: this.exceptionCounts.loads,
    };
    this.loadWorld = null;
    this.state = 'done';
    this.stage = '';
    this.error = '';
    let report = null;
    try {
      report = this._buildReport();
    } catch (err) {
      this._recordException(err, 'general');
      this.error = String(err?.message || err || 'error');
      this.state = 'error';
      this.onChange();
      return;
    }
    this.report = report;
    this.onChange();
    try { this.onDone(report); } catch (err) { /* un fallo al avisar no rompe la sesión */ }
  }

  _checkExceptions() {
    const count = Number(this.engine?.errorCount) || 0;
    if (count > this.lastErrorCount) {
      const delta = Math.min(5, count - this.lastErrorCount);
      const message = String(this.engine?.lastError || 'excepción del motor');
      for (let i = 0; i < delta; i++) this._recordException(message, this.stage || 'general');
      this.lastErrorCount = count;
    } else if (count < this.lastErrorCount) {
      this.lastErrorCount = count;
    }
  }

  _recordException(errOrMessage, stage = 'general') {
    const message = String(errOrMessage?.message ? errOrMessage.message : (errOrMessage || 'excepción desconocida')).slice(0, 240);
    const where = stage || 'general';
    this.exceptionTotal = (this.exceptionTotal || 0) + 1;
    if (!this.exceptionCounts) this.exceptionCounts = { sprites: 0, scenes: 0, loads: 0, general: 0 };
    if (Object.prototype.hasOwnProperty.call(this.exceptionCounts, where)) this.exceptionCounts[where]++;
    else this.exceptionCounts.general++;
    if (!Array.isArray(this.exceptions)) this.exceptions = [];
    if (this.exceptions.length < 20) this.exceptions.push({ stage: where, message });
  }

  _buildReport() {
    const context = collectPerfContext(this.engine, {
      navigator: this.navigator,
      window: this.window,
      appVersion: this.appVersion,
    });
    const stages = {
      sprites: this.stageResults.sprites || normalizeStage(null, SPRITE_STAGE_FIELDS),
      scenes: this.stageResults.scenes || normalizeStage(null, SCENE_STAGE_FIELDS),
      loads: this.stageResults.loads || normalizeStage(null, LOAD_STAGE_FIELDS),
    };
    const thresholds = { fps: PERF_FPS_TARGET, drawCalls: PERF_DRAW_CALL_BUDGET };
    return {
      format: PERF_SESSION_FORMAT,
      version: PERF_SESSION_VERSION,
      createdAt: new Date().toISOString(),
      appVersion: context.appVersion || null,
      device: context.device,
      resolution: context.resolution,
      quality: context.quality,
      seed: this.seed,
      warmupSec: this.warmupSec,
      durationSec: this.durationSec,
      thresholds,
      stages,
      spriteBudget: perfSpriteBudget(stages.sprites, thresholds),
      exceptions: this.exceptions.slice(),
      exceptionCount: this.exceptionTotal,
    };
  }

  _cleanupEntities() {
    const ecs = this.engine?.ecs;
    destroyEntityIds(ecs, this.spriteIds);
    destroyEntityIds(ecs, this.sceneIds);
    this.spriteIds = [];
    this.sceneIds = [];
  }

  cancel() {
    this._cleanupEntities();
    this.loadWorld = null;
    if (this.state !== 'done') this.state = 'cancelled';
    this.stage = '';
    this.onChange();
    return true;
  }

  progress() {
    const labels = {
      warmup: 'Calentamiento',
      sprites: 'Escena de sprites',
      scenes: 'Cambios de escena',
      loads: 'Ciclos de carga',
      done: 'Terminada',
      cancelled: 'Detenida',
      error: 'Error',
      idle: 'Sin iniciar',
    };
    const active = this._isActive();
    const remaining = active
      ? Math.max(0, (this.state === 'warmup' ? this.warmupSec : this.durationSec) - this.stageElapsed)
      : 0;
    const total = Math.max(0.001, this.totalPlanned || 1);
    return {
      state: this.state,
      stage: this.stage,
      label: labels[this.state] || this.state,
      stageLabel: labels[this.state === 'warmup' ? 'warmup' : this.stage] || labels[this.state] || '',
      remainingSec: remaining,
      warmupSec: this.warmupSec,
      durationSec: this.durationSec,
      seed: this.seed,
      spriteCount: this.spriteCount,
      stageSamples: Array.isArray(this.stageSamples) ? this.stageSamples.length : 0,
      progress: this.state === 'done' ? 1 : Math.max(0, Math.min(1, this.totalElapsed / total)),
    };
  }
}
