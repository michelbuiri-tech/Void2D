// Medición real de FPS en el dispositivo: muestrea los FPS del motor durante
// unos segundos, resume medio/mínimo/máximo/mediana/p95, adjunta el perfil
// móvil aplicado y los datos del dispositivo, y formatea el informe para la
// interfaz y la consola.
export const FPS_MEASURE_SECONDS = 3;
export const FPS_SAMPLE_MS = 100;

function round1(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

function finiteOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Resume una lista de muestras de FPS (vacía → todo null).
export function summarizeFpsSamples(samples) {
  const list = (Array.isArray(samples) ? samples : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (!list.length) return { count: 0, fps: null, fpsMin: null, fpsMax: null, fpsMedian: null, fpsP95: null };
  const avg = list.reduce((sum, value) => sum + value, 0) / list.length;
  const median = list[Math.floor((list.length - 1) / 2)];
  const p95Index = Math.min(list.length - 1, Math.max(0, Math.ceil(list.length * 0.95) - 1));
  return {
    count: list.length,
    fps: round1(avg),
    fpsMin: round1(list[0]),
    fpsMax: round1(list[list.length - 1]),
    fpsMedian: round1(median),
    fpsP95: round1(list[p95Index]),
  };
}

// Datos del dispositivo que importan al perfil de rendimiento.
export function deviceInfoFromNavigator(nav = globalThis.navigator, win = globalThis.window) {
  const src = nav && typeof nav === 'object' ? nav : {};
  const ua = String(src.userAgent || '');
  const platform = String(src.platform || '');
  const touch = Math.max(0, Number(src.maxTouchPoints) || 0);
  const uaMobile = src.userAgentData && typeof src.userAgentData === 'object' ? !!src.userAgentData.mobile : false;
  const mobile = uaMobile || touch > 0 || /android|iphone|ipad|ipod|mobile/i.test(`${ua} ${platform}`);
  return {
    platform,
    userAgent: ua,
    touch: touch > 0,
    mobile,
    cores: Math.max(0, Math.trunc(Number(src.hardwareConcurrency) || 0)),
    memoryGB: Math.max(0, Number(src.deviceMemory) || 0),
    dpr: Math.max(1, Number(win?.devicePixelRatio) || 1),
    screen: win?.screen ? `${Math.trunc(Number(win.screen.width) || 0)}×${Math.trunc(Number(win.screen.height) || 0)}` : '',
  };
}

// Normaliza un informe guardado o recibido (para leerlo de nuevo desde disco).
export function normalizeFpsReport(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const fps = Number(raw.fps);
  if (!Number.isFinite(fps) || fps <= 0) return null;
  return {
    timestamp: Math.max(0, Number(raw.timestamp) || 0),
    fps: round1(fps),
    fpsMin: round1(raw.fpsMin),
    fpsMax: round1(raw.fpsMax),
    fpsMedian: round1(raw.fpsMedian),
    fpsP95: round1(raw.fpsP95),
    samples: Math.max(0, Math.trunc(Number(raw.samples) || 0)),
    seconds: Math.max(0, Number(raw.seconds) || 0),
    frameAvg: Number.isFinite(Number(raw.frameAvg)) ? Number(raw.frameAvg) : null,
    frameP95: Number.isFinite(Number(raw.frameP95)) ? Number(raw.frameP95) : null,
    drawCalls: Math.max(0, Math.trunc(Number(raw.drawCalls) || 0)),
    quality: String(raw.quality || ''),
    profile: String(raw.profile || ''),
    profileLabel: String(raw.profileLabel || ''),
    device: raw.device && typeof raw.device === 'object' ? {
      platform: String(raw.device.platform || ''),
      touch: !!raw.device.touch,
      mobile: !!raw.device.mobile,
      cores: Math.max(0, Math.trunc(Number(raw.device.cores) || 0)),
      memoryGB: Math.max(0, Number(raw.device.memoryGB) || 0),
      dpr: Math.max(1, Number(raw.device.dpr) || 1),
      screen: String(raw.device.screen || ''),
    } : null,
  };
}

// Crea el informe a partir de las muestras y el estado del motor.
export function buildFpsReport(samples, options = {}) {
  const summary = summarizeFpsSamples(samples);
  const engine = options.engine || null;
  const profiler = engine && typeof engine.profiler?.report === 'function'
    ? engine.profiler.report({ fps: summary.fps || 0, drawCalls: engine.renderer?.drawCalls || 0 })
    : null;
  const report = {
    timestamp: Date.now(),
    fps: summary.fps,
    fpsMin: summary.fpsMin,
    fpsMax: summary.fpsMax,
    fpsMedian: summary.fpsMedian,
    fpsP95: summary.fpsP95,
    samples: summary.count,
    seconds: Math.max(0, Number(options.seconds) || 0),
    frameAvg: profiler ? Number(profiler.frameAvg) : null,
    frameP95: profiler ? Number(profiler.frameP95) : null,
    drawCalls: engine ? Math.max(0, Math.trunc(Number(engine.renderer?.drawCalls) || 0)) : 0,
    quality: engine?.renderer?.quality || '',
    profile: String(options.profile || ''),
    profileLabel: String(options.profileLabel || ''),
    device: options.device && typeof options.device === 'object' ? { ...options.device } : null,
  };
  return normalizeFpsReport(report);
}

// Mide los FPS del motor durante `seconds` segundos (muestreo cada `sampleMs`).
export function measureFpsSamples(engine, options = {}) {
  const seconds = Math.max(0.2, Math.min(30, Number(options.seconds) || FPS_MEASURE_SECONDS));
  const sampleMs = Math.max(20, Math.min(1000, Number(options.sampleMs) || FPS_SAMPLE_MS));
  const setIntervalImpl = options.setIntervalImpl || setInterval;
  const clearIntervalImpl = options.clearIntervalImpl || clearInterval;
  const setTimeoutImpl = options.setTimeoutImpl || setTimeout;
  const clearTimeoutImpl = options.clearTimeoutImpl || clearTimeout;
  return new Promise((resolve) => {
    const samples = [];
    const push = () => {
      const fps = Number(engine?.fps);
      if (Number.isFinite(fps) && fps > 0 && fps <= 1000) samples.push(fps);
    };
    push();
    const timer = setIntervalImpl(push, sampleMs);
    const done = setTimeoutImpl(() => {
      try { clearIntervalImpl(timer); } catch (err) { /* ignorar */ }
      clearTimeoutImpl(done);
      push();
      resolve(buildFpsReport(samples, { ...options, engine, seconds }));
    }, seconds * 1000);
    if (done && typeof done.unref === 'function') done.unref();
  });
}

export function formatFpsReport(report) {
  const r = normalizeFpsReport(report);
  if (!r) return 'Sin medición de FPS todavía.';
  const lines = [];
  const profile = r.profileLabel || r.profile || 'sin perfil';
  lines.push(`FPS ${r.fps} (mediana ${r.fpsMedian} · p95 ${r.fpsP95} · mínimo ${r.fpsMin} · máximo ${r.fpsMax}) en ${r.seconds} s · ${r.samples} muestras`);
  const parts = [];
  if (r.frameAvg !== null) parts.push(`frame medio ${r.frameAvg.toFixed(2)} ms`);
  if (r.frameP95 !== null) parts.push(`p95 ${r.frameP95.toFixed(2)} ms`);
  parts.push(`draw calls ${r.drawCalls}`);
  if (r.quality) parts.push(`calidad ${r.quality}`);
  parts.push(`perfil ${profile}`);
  lines.push(parts.join(' · '));
  if (r.device) {
    const d = r.device;
    const bits = [];
    if (d.platform) bits.push(d.platform);
    if (d.screen) bits.push(d.screen);
    bits.push(`${d.cores || '?'} núcleos`);
    bits.push(`${d.memoryGB || '?'} GB`);
    bits.push(`DPR ${d.dpr}`);
    if (d.touch) bits.push('táctil');
    lines.push(`Dispositivo: ${bits.join(' · ')}`);
  }
  return lines.join('\n');
}
