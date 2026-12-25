// Perfiles de rendimiento por tipo de móvil: el optimizador elige uno según la
// memoria y los núcleos del dispositivo y aplica calidad, luces, chunks y
// partículas de una vez.
export const MOBILE_PROFILES = Object.freeze({
  low: Object.freeze({ quality: 'low', lightBudget: 4, chunkRadius: 2, maxParticles: 520, cameraZoom: 1.35, label: 'Móvil básico' }),
  medium: Object.freeze({ quality: 'medium', lightBudget: 6, chunkRadius: 3, maxParticles: 780, cameraZoom: 1.45, label: 'Móvil medio' }),
  high: Object.freeze({ quality: 'high', lightBudget: 8, chunkRadius: 3, maxParticles: 1200, cameraZoom: 1.55, label: 'Móvil alto' }),
});

export function detectMobileProfile(device = {}) {
  const src = device && typeof device === 'object' ? device : {};
  const text = `${src.platform || ''} ${src.os || ''} ${src.userAgent || ''}`.toLowerCase();
  const mobile = src.mobile === true || src.touch === true || /android|iphone|ipad|ios/.test(text);
  if (!mobile) return 'high';
  const memory = Number(src.memoryGB ?? src.deviceMemory ?? 0);
  const cores = Number(src.cores ?? src.hardwareConcurrency ?? 0);
  if ((memory > 0 && memory < 2.5) || (cores > 0 && cores <= 3)) return 'low';
  if (memory >= 6 && cores >= 8) return 'high';
  return 'medium';
}

// Optimizador de Probon: analiza el frame, el render, los chunks y la memoria,
// sugiere ajustes y aplica un perfil que favorece 60 FPS estables.
export class Optimizer {
  constructor(options = {}) {
    this.autoEnabled = options.auto !== false;
    this.autoTimer = 0;
    this.lastReport = null;
    this.lastAction = '';
    this.lastGrade = 'high';
    this.onLog = options.onLog || (() => {});
    this.onChange = options.onChange || (() => {});
    this.stableFrames = 0;
    this.lastAuto = 0;
  }

  analyze(engine, game) {
    const rep = engine?.profiler?.report?.({
      fps: engine.fps,
      drawCalls: engine.renderer?.drawCalls || 0,
      visibleSprites: engine.renderer?.visibleSpriteCount || 0,
      entities: engine.ecs?.aliveCount || 0,
      chunks: engine.stream?.stats.loaded || 0,
      memoryMB: 0,
    }) || { frameAvg: 16.7, frameP95: 16.7, frameMax: 16.7, systems: [], memoryMB: 0 };
    const drawCalls = engine?.renderer?.drawCalls || 0;
    const visibleSprites = engine?.renderer?.visibleSpriteCount || 0;
    const chunks = engine?.stream?.stats.loaded || 0;
    const entities = engine?.ecs?.aliveCount || 0;
    const lights = engine?.ecs ? engine.ecs.query(['light']).length : 0;
    const particles = engine?.particles?.count || 0;
    const quality = engine?.renderer?.quality || 'high';
    const issues = [];
    const suggestions = [];
    let score = 100;

    if (rep.frameAvg > 16.9 || rep.frameP95 > 20) {
      issues.push(`Frame ${rep.frameAvg.toFixed(1)} ms medios, p95 ${rep.frameP95.toFixed(1)} ms: por encima de 16.7 ms.`);
      suggestions.push('Bajar la calidad de render o reducir el radio de chunks.');
      score -= Math.min(35, Math.max(6, (rep.frameP95 - 19) * 3));
    }
    if (drawCalls > 30) {
      issues.push(`${drawCalls} draw calls: el contrato pide ≤ 30.`);
      suggestions.push('Revisar materiales/efectos que rompan el batch; el mundo base usa un batch.');
      score -= 12;
    }
    if (visibleSprites > 9000 && quality === 'high') {
      issues.push(`${visibleSprites} sprites visibles con calidad alta.`);
      suggestions.push('Usar calidad media/baja en el stress de 10 000 sprites.');
      score -= 4;
    }
    if (particles > 850) {
      issues.push(`${particles} partículas activas.`);
      suggestions.push('Limitar maxParticles o reducir la emisión de clima.');
      score -= 8;
    }
    if (chunks > 81) {
      issues.push(`${chunks} chunks cargados simultáneamente.`);
      suggestions.push('Reducir el radio de streaming a 3 o 2.');
      score -= 6;
    }
    if (lights > 8) {
      issues.push(`${lights} luces en escena; el shader solo procesa las más cercanas.`);
      suggestions.push('Limitar luces activas o bajar el presupuesto de luces.');
      score -= 5;
    }
    if (rep.memoryMB > 380) {
      issues.push(`Memoria JS ${rep.memoryMB.toFixed(0)} MB.`);
      suggestions.push('Limpiar stress de sprites y liberar partículas.');
      score -= 8;
    }
    if (!issues.length) suggestions.push('El presupuesto actual está dentro del objetivo de 60 FPS.');
    score = Math.max(0, Math.min(100, Math.round(score)));
    const out = {
      score, quality, frameAvg: rep.frameAvg, frameP95: rep.frameP95, frameMax: rep.frameMax,
      fps: engine?.fps || 0, drawCalls, visibleSprites, entities, chunks, lights, particles,
      memoryMB: rep.memoryMB || 0, issues, suggestions,
      systems: rep.systems || [],
      timestamp: Date.now(),
    };
    this.lastReport = out;
    return out;
  }

  apply60(engine, game, mode = 'auto') {
    if (!engine) return null;
    let report = this.analyze(engine, game);
    let target = engine.renderer?.quality || 'high';
    if (mode === 'low' || report.frameP95 > 26 || report.frameAvg > 22) target = 'low';
    else if (mode === 'medium' || report.frameP95 > 20.5 || report.frameAvg > 17.4 || report.drawCalls > 30) target = 'medium';
    if (mode === 'auto' && target === 'high' && report.frameP95 > 18.5) target = 'medium';
    if (target === 'high' && report.quality === 'low') target = 'medium';
    engine.renderer.setQuality(target);
    engine.renderer.setLightBudget(target === 'low' ? 4 : target === 'medium' ? 6 : 8);
    if (engine.stream) engine.stream.setRadius(target === 'low' ? 2 : 3);
    if (engine.particles) engine.particles.maxParticles = target === 'low' ? 520 : target === 'medium' ? 780 : 1200;
    if (game) game.cameraZoom = target === 'low' ? 1.35 : target === 'medium' ? 1.45 : 1.55;
    this.lastGrade = target;
    this.lastAction = `Calidad ${target} · luces ${target === 'low' ? 4 : target === 'medium' ? 6 : 8} · chunks radio ${target === 'low' ? 2 : 3}`;
    report = this.analyze(engine, game);
    this.onLog(`Optimizador: ${this.lastAction}.`);
    this.onChange();
    return { target, report, action: this.lastAction };
  }

  // Aplica un perfil concreto ('low' | 'medium' | 'high') a motor y juego.
  applyProfile(engine, game, profileName = 'medium') {
    if (!engine) return null;
    const name = Object.prototype.hasOwnProperty.call(MOBILE_PROFILES, profileName) ? profileName : 'medium';
    const profile = MOBILE_PROFILES[name];
    engine.renderer?.setQuality?.(profile.quality);
    engine.renderer?.setLightBudget?.(profile.lightBudget);
    if (engine.stream) engine.stream.setRadius(profile.chunkRadius);
    if (engine.particles) engine.particles.maxParticles = profile.maxParticles;
    if (game) game.cameraZoom = profile.cameraZoom;
    this.lastGrade = profile.quality;
    this.lastAction = `${profile.label} · calidad ${profile.quality} · luces ${profile.lightBudget} · chunks radio ${profile.chunkRadius}`;
    const report = this.analyze(engine, game);
    this.onLog(`Optimizador: ${this.lastAction}.`);
    this.onChange();
    return { target: profile.quality, profile: name, report, action: this.lastAction };
  }

  applyMobileProfile(engine, game, device = {}) {
    return this.applyProfile(engine, game, detectMobileProfile(device));
  }

  auto(engine, game, dt) {
    if (!this.autoEnabled || !engine) return null;
    this.autoTimer -= dt;
    if (this.autoTimer > 0) return null;
    this.autoTimer = 2.2;
    const r = this.analyze(engine, game);
    const now = performance.now();
    if ((r.frameP95 > 21.5 || r.frameAvg > 18.4) && now - this.lastAuto > 6000) {
      const res = this.apply60(engine, game, 'auto');
      if (res) {
        this.lastAuto = now;
        return res;
      }
    }
    if (r.frameP95 < 16.4 && r.frameAvg < 15.5 && (engine.renderer?.quality || 'high') !== 'high') {
      this.stableFrames++;
      if (this.stableFrames > 8) {
        this.stableFrames = 0;
        const res = this.apply60(engine, game, 'high');
        if (res) return res;
      }
    } else {
      this.stableFrames = 0;
    }
    return null;
  }

  setAuto(enabled) {
    this.autoEnabled = !!enabled;
    this.autoTimer = 0;
    this.onChange();
  }
}
