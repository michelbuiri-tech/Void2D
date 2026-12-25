// Audio de Probon con WebAudio: buses, efectos en tiempo real, música
// dinámica por capas, audio posicional 2D y síntesis procedural de efectos.
const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

export class AudioSystem {
  constructor(options = {}) {
    this.ctx = null;
    this.ready = false;
    this.musicEnabled = options.music !== false;
    this.sfxEnabled = options.sfx !== false;
    this.volumes = { master: 0.78, music: 0.55, sfx: 0.82, ui: 0.55, ambient: 0.5 };
    this.buses = {};
    this.noiseBuffer = null;
    this.musicTimer = 0;
    this.musicStep = 0;
    this.nextStepTime = 0;
    this.musicLayers = null;
    this.musicFilter = null;
    this.musicTrack = null;
    this.musicTrackWanted = null;
    this.buffers = new Map();
    this.pendingSources = new Map();
    this.decodeCache = new Map();
    this.decodePromises = new Map();
    this.voices = new Map();
    this.voiceLimit = Math.max(1, Math.round(Number(options.voiceLimit) || 8));
    this.libraryMap = new Map();
    this.mood = { dayness: 1, danger: 0.2 };
    this.moodClock = 0;
    this._tone = this._tone.bind(this);
    this._noise = this._noise.bind(this);
    this._scheduleMusic = this._scheduleMusic.bind(this);
  }

  unlock() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
      this._buildGraph();
      this.ready = true;
      this._buildMusic();
      this.musicTimer = setInterval(this._scheduleMusic, 40);
      if (this.musicEnabled) this._applyMusicMood();
      this._flushPendingSounds();
    } catch (err) {
      console.warn('Void2D audio:', err);
      this.ctx = null;
      this.ready = false;
    }
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volumes.master;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 5;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.18;
    this.master.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    this.buses.music = ctx.createGain();
    this.buses.musicTrack = ctx.createGain();
    this.buses.sfx = ctx.createGain();
    this.buses.ui = ctx.createGain();
    this.buses.ambient = ctx.createGain();
    this.buses.music.gain.value = this.volumes.music;
    this.buses.musicTrack.gain.value = this.musicEnabled ? this.volumes.music : 0;
    this.buses.sfx.gain.value = this.volumes.sfx;
    this.buses.ui.gain.value = this.volumes.ui;
    this.buses.ambient.gain.value = this.volumes.ambient;

    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 2600;
    this.musicFilter.Q.value = 0.4;
    this.buses.music.connect(this.musicFilter);
    this.musicFilter.connect(this.master);
    this.buses.musicTrack.connect(this.master);
    this.buses.sfx.connect(this.master);
    this.buses.ui.connect(this.master);
    this.buses.ambient.connect(this.master);

    // Reverb procedural por convolución con una cola de ruido que decae.
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.8);
    const imp = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = imp.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2);
      }
    }
    this.reverb.buffer = imp;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.14;
    this.buses.music.connect(this.reverbSend);
    this.buses.sfx.connect(this.reverbSend);
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.master);

    // Buffer de ruido blanco reutilizable para percusión y efectos.
    const nLen = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  _buildMusic() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const mk = (gain) => {
      const g = ctx.createGain();
      g.gain.value = gain;
      g.connect(this.buses.music);
      return g;
    };
    this.musicLayers = {
      pad: mk(0.15),
      arp: mk(0.08),
      bass: mk(0.2),
      perc: mk(0.05),
    };
    this.nextStepTime = ctx.currentTime + 0.2;
  }

  _tone(freq, dur, type = 'sine', gain = 0.08, pan = 0, dest = null, when = 0, attack = 0.008) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      node = p;
    }
    osc.connect(g);
    node.connect(dest || this.buses.sfx);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  _noise(dur, gain = 0.08, filterType = 'bandpass', freq = 800, pan = 0, dest = null, when = 0, Q = 0.8) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = Q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    let node = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      node = p;
    }
    node.connect(dest || this.buses.sfx);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.04);
  }

  play(name, pan = 0, gain = 1) {
    if (!this.sfxEnabled) return;
    if (!this.ready) this.unlock();
    if (!this.ready && !this.buffers.has(name) && !this.pendingSources.has(name)) return;
    const g = Math.max(0, Math.min(1.4, gain));
    // Sonidos cargados de archivo: sustituyen al sonido sintetizado del mismo nombre.
    if (this.buffers.has(name)) {
      if (this._playBuffer(name, pan, gain)) return true;
      return false;
    }
    if (this.pendingSources.has(name)) {
      const src = this.pendingSources.get(name);
      this.pendingSources.delete(name);
      this.loadSound(name, src).then((buf) => { if (buf && this.sfxEnabled) this._playBuffer(name, pan, gain); });
      return true;
    }
    if (this.decodePromises.has(name)) {
      this.decodePromises.get(name).then((buf) => { if (buf && this.sfxEnabled) this._playBuffer(name, pan, gain); });
      return true;
    }
    if (!this.ready) return;
    switch (name) {
      case 'chop':
        this._noise(0.075, 0.08 * g, 'bandpass', 700, pan, null, 0, 1.2);
        this._tone(148, 0.08, 'triangle', 0.05 * g, pan);
        break;
      case 'mine':
        this._noise(0.08, 0.09 * g, 'bandpass', 1150, pan, null, 0, 1.6);
        this._tone(92, 0.075, 'square', 0.025 * g, pan);
        break;
      case 'break':
        this._noise(0.2, 0.11 * g, 'lowpass', 620, pan);
        this._tone(76, 0.16, 'triangle', 0.06 * g, pan);
        break;
      case 'swing':
        this._noise(0.065, 0.035 * g, 'highpass', 1600, pan);
        break;
      case 'hit':
        this._noise(0.07, 0.09 * g, 'bandpass', 520, pan, null, 0, 1.4);
        this._tone(105, 0.1, 'square', 0.04 * g, pan);
        break;
      case 'hurt':
        this._tone(190, 0.16, 'sawtooth', 0.075 * g, pan);
        this._tone(132, 0.2, 'triangle', 0.06 * g, pan, null, 0.04);
        this._noise(0.1, 0.04 * g, 'lowpass', 420, pan);
        break;
      case 'eat':
        this._noise(0.09, 0.06 * g, 'bandpass', 360, pan);
        this._noise(0.08, 0.04 * g, 'bandpass', 300, pan, null, 0.12);
        break;
      case 'craft':
        this._tone(330, 0.08, 'triangle', 0.055 * g, pan);
        this._tone(440, 0.12, 'triangle', 0.055 * g, pan, null, 0.07);
        this._tone(660, 0.16, 'sine', 0.045 * g, pan, null, 0.14);
        this._noise(0.08, 0.025 * g, 'bandpass', 1800, pan);
        break;
      case 'place':
        this._tone(175, 0.09, 'triangle', 0.07 * g, pan);
        this._noise(0.06, 0.05 * g, 'lowpass', 520, pan);
        break;
      case 'deposit':
        this._tone(520, 0.07, 'sine', 0.045 * g, pan);
        this._tone(700, 0.09, 'sine', 0.035 * g, pan, null, 0.04);
        break;
      case 'door':
        this._tone(95, 0.25, 'sawtooth', 0.025 * g, pan);
        this._noise(0.12, 0.04 * g, 'bandpass', 480, pan);
        break;
      case 'quest':
        this._tone(523.25, 0.2, 'triangle', 0.05 * g, pan);
        this._tone(659.25, 0.24, 'triangle', 0.05 * g, pan, null, 0.11);
        this._tone(783.99, 0.35, 'triangle', 0.045 * g, pan, null, 0.22);
        break;
      case 'save':
        this._tone(660, 0.09, 'sine', 0.045 * g, pan);
        this._tone(880, 0.14, 'sine', 0.04 * g, pan, null, 0.08);
        break;
      case 'error':
        this._tone(140, 0.16, 'sawtooth', 0.055 * g, pan);
        this._tone(120, 0.18, 'square', 0.025 * g, pan, null, 0.1);
        break;
      case 'spawn':
        this._tone(105, 0.18, 'sawtooth', 0.015 * g, pan);
        this._noise(0.12, 0.025 * g, 'bandpass', 350, pan);
        break;
      case 'enemyDie':
        this._tone(210, 0.35, 'sawtooth', 0.045 * g, pan);
        this._noise(0.24, 0.05 * g, 'lowpass', 520, pan);
        break;
      case 'sleep':
        this._tone(164.81, 0.8, 'sine', 0.04 * g, pan);
        this._tone(196, 1.0, 'sine', 0.03 * g, pan, null, 0.2);
        break;
      case 'dialogue':
        this._tone(330, 0.045, 'square', 0.02 * g, pan);
        this._tone(392, 0.055, 'triangle', 0.025 * g, pan, null, 0.04);
        break;
      case 'thunder':
        this._noise(1.4, 0.15 * g, 'lowpass', 130, pan, null, 0, 0.7);
        this._noise(0.3, 0.08 * g, 'bandpass', 280, pan);
        break;
      case 'rain':
        this._noise(0.9, 0.035 * g, 'bandpass', 950, pan, this.buses.ambient);
        break;
      case 'wind':
        this._noise(1.0, 0.035 * g, 'lowpass', 380, pan, this.buses.ambient);
        break;
      default:
        this._tone(420, 0.04, 'sine', 0.02 * g, pan);
        break;
    }
  }

  // Audio 3D posicional dentro de un mundo 2D: paneo estéreo y atenuación.
  playAt(name, x, y, listenerX, listenerY, options = {}) {
    if (!this.sfxEnabled) return;
    const dx = x - listenerX;
    const dy = y - listenerY;
    const dist = Math.hypot(dx, dy);
    const maxDist = Number(options.maxDist) > 0 ? Number(options.maxDist) : 24;
    if (dist > maxDist) return;
    const refDist = Number(options.refDist) > 0 ? Number(options.refDist) : 9;
    const falloff = Number.isFinite(Number(options.falloff)) ? Math.max(0, Number(options.falloff)) : 0.12;
    const pan = Math.max(-0.9, Math.min(0.9, dx / refDist));
    const gain = (Number(options.gain) > 0 ? Number(options.gain) : 1) / (1 + dist * falloff);
    this.play(name, pan, gain);
  }

  // --- Sonidos y música de archivo -------------------------------------------
  // Carga un sonido desde un dataURL, ArrayBuffer, Blob o URL. Si el audio aún
  // no está desbloqueado, la fuente queda en cola y se decodifica al desbloquear.
  loadSound(name, src, aliases = []) {
    const key = String(name ?? '').trim();
    if (!key || src === null || src === undefined || src === '') return Promise.resolve(null);
    const extra = Array.isArray(aliases) ? aliases.map((a) => String(a ?? '').trim()).filter((a) => a && a !== key) : [];
    if (!this.ready) {
      this.pendingSources.set(key, src);
      for (const alias of extra) this.pendingSources.set(alias, src);
      return Promise.resolve(null);
    }
    const promise = this._decodeSource(src).then((buffer) => {
      if (!buffer) return null;
      this.buffers.set(key, buffer);
      for (const alias of extra) this.buffers.set(alias, buffer);
      if (this.musicTrackWanted && this.musicTrackWanted.name === key) {
        const wanted = this.musicTrackWanted;
        this.playMusicTrack(wanted.name, wanted.options);
      }
      return buffer;
    }).catch(() => null);
    this.decodePromises.set(key, promise);
    return promise.then((buf) => {
      if (this.decodePromises.get(key) === promise) this.decodePromises.delete(key);
      return buf;
    });
  }

  unloadSound(name) {
    const key = String(name ?? '');
    this.buffers.delete(key);
    this.pendingSources.delete(key);
  }

  // Sustituye la biblioteca de sonidos cargados: decodifica los nuevos y quita
  // los que ya no están. Acepta los recursos de sonido del proyecto.
  setSoundLibrary(items) {
    const next = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || typeof item !== 'object' || item.type !== 'sound') continue;
      const url = typeof item.dataUrl === 'string' ? item.dataUrl : '';
      if (!url) continue;
      if (item.id) next.set(String(item.id), url);
      if (item.name) next.set(String(item.name), url);
    }
    let loaded = 0;
    for (const [key, url] of next) {
      if (this.libraryMap.get(key) === url) continue;
      loaded++;
      this.loadSound(key, url);
    }
    for (const key of [...this.libraryMap.keys()]) {
      if (!next.has(key)) this.unloadSound(key);
    }
    this.libraryMap = next;
    return loaded;
  }

  hasSound(name) { return this.buffers.has(String(name ?? '')); }

  _flushPendingSounds() {
    if (!this.ready || !this.pendingSources.size) return;
    const pending = [...this.pendingSources.entries()];
    this.pendingSources.clear();
    for (const [name, src] of pending) this.loadSound(name, src);
  }

  async _decodeSource(src) {
    if (!this.ctx) return null;
    if (src && typeof src === 'object' && typeof src.getChannelData === 'function' && Number.isFinite(Number(src.duration))) {
      return src; // ya es un AudioBuffer
    }
    if (typeof src === 'string') {
      const url = src.trim();
      if (!url) return null;
      if (this.decodeCache.has(url)) return this.decodeCache.get(url);
      const promise = (async () => {
        const bytes = await this._sourceToArrayBuffer(url);
        return this._decodeArrayBuffer(bytes);
      })().catch(() => null);
      this.decodeCache.set(url, promise);
      return promise;
    }
    let data = src;
    if (typeof Blob !== 'undefined' && src instanceof Blob) {
      try { data = await src.arrayBuffer(); } catch (err) { return null; }
    }
    return this._decodeArrayBuffer(data);
  }

  async _sourceToArrayBuffer(url) {
    const match = /^data:([^,]*?),(.*)$/s.exec(url);
    if (match) {
      const meta = match[1] || '';
      const body = match[2] || '';
      if (/;base64/i.test(meta)) {
        const binary = atob(body);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
        return out.buffer;
      }
      return new TextEncoder().encode(decodeURIComponent(body)).buffer;
    }
    if (typeof fetch === 'function') {
      const res = await fetch(url);
      if (res && res.ok) return res.arrayBuffer();
    }
    return null;
  }

  _decodeArrayBuffer(bytes) {
    return new Promise((resolve) => {
      if (!this.ctx || typeof this.ctx.decodeAudioData !== 'function') { resolve(null); return; }
      if (!bytes) { resolve(null); return; }
      let buf = null;
      if (bytes instanceof ArrayBuffer) buf = bytes.slice(0);
      else if (bytes.buffer instanceof ArrayBuffer) buf = bytes.buffer.slice(bytes.byteOffset || 0, (bytes.byteOffset || 0) + bytes.byteLength);
      if (!buf || !buf.byteLength) { resolve(null); return; }
      let settled = false;
      const ok = (b) => { if (!settled) { settled = true; resolve(b || null); } };
      const fail = () => { if (!settled) { settled = true; resolve(null); } };
      try {
        const ret = this.ctx.decodeAudioData(buf, ok, fail);
        if (ret && typeof ret.then === 'function') ret.then(ok, fail);
      } catch (err) { fail(); }
    });
  }

  // Reproduce un sonido de archivo con pool por nombre (voces simultáneas limitadas).
  _playBuffer(name, pan = 0, gain = 1, options = {}) {
    if (!this.ready) return false;
    const buffer = this.buffers.get(name);
    if (!buffer) return false;
    const ctx = this.ctx;
    const key = String(name);
    let voices = this.voices.get(key);
    if (!voices) { voices = new Set(); this.voices.set(key, voices); }
    const limit = Math.max(1, Math.round(Number(options.maxVoices) || this.voiceLimit));
    if (voices.size >= limit) return false;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = !!options.loop;
    const rate = Number(options.playbackRate);
    if (Number.isFinite(rate) && rate > 0) src.playbackRate.value = rate;
    else if (Number(options.randomPitch) > 0) src.playbackRate.value = 1 - Math.min(0.5, Number(options.randomPitch)) * Math.random();
    const g = ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1.6, Number(gain) || 0));
    let node = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, Number(pan) || 0));
      g.connect(p);
      node = p;
    }
    src.connect(g);
    const bus = options.bus && this.buses[options.bus] ? this.buses[options.bus] : this.buses.sfx;
    node.connect(bus);
    const entry = { source: src, gain: g };
    voices.add(entry);
    const cleanup = () => { voices.delete(entry); };
    src.onended = cleanup;
    try {
      const t = ctx.currentTime;
      const when = Number(options.delay) > 0 ? t + Number(options.delay) : t;
      if (Number(options.offset) > 0) src.start(when, Number(options.offset));
      else src.start(when);
      if (Number(options.duration) > 0 && !src.loop) src.stop(when + Number(options.duration));
    } catch (err) { cleanup(); return false; }
    return true;
  }

  // Música de archivo con crossfade: la pista anterior se desvanece y la nueva
  // entra con rampa de volumen. La música procedural se silencia mientras dura.
  playMusicTrack(name, options = {}) {
    const key = String(name ?? '').trim();
    if (!key) { this.stopMusicTrack(options.fade); return false; }
    const fade = Math.max(0, Number(options.fade ?? 1.2) || 0);
    const gainValue = Math.max(0, Math.min(1.5, Number(options.gain ?? 1) || 1));
    this.musicTrackWanted = { name: key, options: { ...options, fade, gain: gainValue } };
    if (!this.ready) { this.unlock(); if (!this.ready) return false; }
    const buffer = this.buffers.get(key);
    if (!buffer) return false;
    if (this.musicTrack && this.musicTrack.name === key) {
      this.musicTrack.gain.gain.setTargetAtTime(gainValue, this.ctx.currentTime, Math.max(0.01, fade / 3));
      return true;
    }
    if (this.musicTrack) this._fadeOutMusicTrack(this.musicTrack, fade);
    this._muteProceduralMusic(true);
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = options.loop !== false;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    if (fade > 0) {
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainValue, t + fade);
    } else {
      gain.gain.value = gainValue;
    }
    src.connect(gain);
    gain.connect(this.buses.musicTrack || this.buses.music);
    const track = { name: key, source: src, gain, loop: src.loop, startedAt: t };
    this.musicTrack = track;
    src.onended = () => { if (this.musicTrack === track) this.musicTrack = null; };
    try {
      const offset = Math.max(0, Number(options.offset) || 0);
      if (offset > 0) src.start(t, offset);
      else src.start(t);
    } catch (err) { this.musicTrack = null; return false; }
    return true;
  }

  _fadeOutMusicTrack(track, fade = 1) {
    if (!track) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = Math.max(0, Number(fade) || 0);
    try {
      if (f > 0) {
        if (track.gain.gain.cancelScheduledValues) track.gain.gain.cancelScheduledValues(t);
        if (track.gain.gain.setValueAtTime) track.gain.gain.setValueAtTime(track.gain.gain.value ?? 1, t);
        if (track.gain.gain.linearRampToValueAtTime) track.gain.gain.linearRampToValueAtTime(0.0001, t + f);
        if (track.source.stop) track.source.stop(t + f + 0.05);
      } else if (track.source.stop) {
        track.source.stop(t);
      }
    } catch (err) { /* la pista ya había terminado */ }
    if (this.musicTrack === track) this.musicTrack = null;
  }

  stopMusicTrack(fade = 0.6) {
    this.musicTrackWanted = null;
    if (this.musicTrack) this._fadeOutMusicTrack(this.musicTrack, fade);
    if (this.ready) {
      this.nextStepTime = this.ctx.currentTime + 0.15;
      this._muteProceduralMusic(false);
      if (this.musicEnabled) this._applyMusicMood();
    }
  }

  _muteProceduralMusic(muted) {
    if (!this.ready || !this.musicLayers) return;
    const t = this.ctx.currentTime;
    for (const layer of Object.values(this.musicLayers)) {
      if (!layer?.gain) continue;
      if (muted) {
        if (layer.gain.cancelScheduledValues) layer.gain.cancelScheduledValues(t);
        layer.gain.setTargetAtTime(0, t, 0.35);
      }
    }
  }

  ui(name = 'click') {
    if (!this.ready) this.unlock();
    if (!this.ready) return;
    if (name === 'click') this._tone(600, 0.035, 'triangle', 0.025, 0, this.buses.ui);
    else if (name === 'open') this._tone(420, 0.07, 'sine', 0.03, 0, this.buses.ui);
    else if (name === 'close') this._tone(300, 0.07, 'sine', 0.025, 0, this.buses.ui);
    else if (name === 'error') this._tone(160, 0.1, 'sawtooth', 0.04, 0, this.buses.ui);
    else this._tone(520, 0.045, 'sine', 0.025, 0, this.buses.ui);
  }

  setVolume(kind, value) {
    if (!(kind in this.volumes)) return;
    this.volumes[kind] = Math.max(0, Math.min(1, Number(value) || 0));
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (kind === 'music') {
      this.buses.music.gain.setTargetAtTime(this.musicEnabled ? this.volumes.music : 0, t, 0.06);
      this.buses.musicTrack?.gain.setTargetAtTime(this.musicEnabled ? this.volumes.music : 0, t, 0.06);
      return;
    }
    const bus = kind === 'master' ? this.master : this.buses[kind];
    if (bus) bus.gain.setTargetAtTime(this.volumes[kind], t, 0.06);
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = !!enabled;
    if (!this.ready) return;
    const g = this.musicEnabled ? this.volumes.music : 0;
    this.buses.music.gain.setTargetAtTime(g, this.ctx.currentTime, 0.15);
    this.buses.musicTrack?.gain.setTargetAtTime(g, this.ctx.currentTime, 0.15);
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = !!enabled;
    if (!this.ready) return;
    const g = this.sfxEnabled ? this.volumes.sfx : 0;
    this.buses.sfx.gain.setTargetAtTime(g, this.ctx.currentTime, 0.04);
    this.buses.ui.gain.setTargetAtTime(this.sfxEnabled ? this.volumes.ui : 0, this.ctx.currentTime, 0.04);
  }

  setMood(mood) {
    if (!mood) return;
    this.mood = {
      dayness: Math.max(0, Math.min(1, Number(mood.dayness ?? this.mood.dayness))),
      danger: Math.max(0, Math.min(1, Number(mood.danger ?? this.mood.danger))),
    };
    if (!this.ready || !this.musicEnabled) return;
    this._applyMusicMood();
  }

  _applyMusicMood() {
    if (!this.ready || !this.musicLayers) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const day = this.mood.dayness;
    const danger = this.mood.danger;
    this.musicLayers.pad.gain.setTargetAtTime(0.12 + 0.04 * (1 - day), t, 1.2);
    this.musicLayers.arp.gain.setTargetAtTime(0.055 + day * 0.045 + danger * 0.025, t, 1.2);
    this.musicLayers.bass.gain.setTargetAtTime(0.13 + danger * 0.04, t, 1.2);
    this.musicLayers.perc.gain.setTargetAtTime(0.025 + danger * 0.075, t, 1.2);
    this.musicFilter.frequency.setTargetAtTime(1500 + day * 2600 + danger * 500, t, 1.4);
    this.buses.music.gain.setTargetAtTime(this.musicEnabled ? this.volumes.music : 0, t, 0.1);
    this.buses.musicTrack?.gain.setTargetAtTime(this.musicEnabled ? this.volumes.music : 0, t, 0.1);
  }

  _scheduleMusic() {
    if (!this.ready || !this.musicEnabled || !this.musicLayers) return;
    if (this.musicTrack) return; // una pista de archivo sustituye a la música procedural
    if (this.ctx.state === 'suspended') return;
    const ctx = this.ctx;
    const stepDur = 60 / 84 / 2; // corcheas a 84 BPM
    const horizon = ctx.currentTime + 0.22;
    if (this.nextStepTime < ctx.currentTime) this.nextStepTime = ctx.currentTime + 0.06;
    while (this.nextStepTime < horizon) {
      this._scheduleStep(this.musicStep, this.nextStepTime, stepDur);
      this.musicStep = (this.musicStep + 1) % 64;
      this.nextStepTime += stepDur;
    }
  }

  _scheduleStep(step, when, stepDur) {
    const layers = this.musicLayers;
    if (!layers) return;
    const day = this.mood.dayness;
    const chords = [
      [57, 64, 69], // A3 E4 A4
      [60, 67, 72], // C4 G4 C5
      [62, 69, 74], // D4 A4 D5
      [55, 62, 67], // G3 D4 G4
    ];
    const arpNotes = [69, 72, 74, 76, 79, 81, 84, 79, 76, 74];
    const bar = Math.floor(step / 16) % 4;
    if (step % 16 === 0) {
      const chord = chords[bar];
      for (let i = 0; i < chord.length; i++) {
        const f = NOTE(chord[i] - (i === 0 ? 0 : 0));
        this._musicTone(f, stepDur * 15.0, 'triangle', 0.05, maybeDetune(i), layers.pad, when, 1.2);
      }
    }
    // bajo: raíz del acorde en los pulsos fuertes
    if (step % 8 === 0) {
      const root = chords[bar][0] - 12;
      this._musicTone(NOTE(root), stepDur * 5.0, 'sine', 0.075, 0, layers.bass, when, 0.03);
    }
    // arpegio pentatónico: más densidad de día, más silencioso de noche
    const arpChance = 0.26 + day * 0.32;
    if ((step % 2 === 0) && Math.random() < arpChance) {
      const n = arpNotes[Math.floor(Math.random() * arpNotes.length)];
      this._musicTone(NOTE(n + (bar === 3 ? -2 : 0)), stepDur * 1.8, 'triangle', 0.038, (Math.random() - 0.5) * 0.7, layers.arp, when, 0.012);
    }
    // percusión: aumenta con la amenaza y con tormenta
    const percChance = 0.12 + this.mood.danger * 0.4;
    if (step % 4 === 2 && Math.random() < percChance) {
      this._musicNoise(0.08, 0.055, 'bandpass', 1900, (Math.random() - 0.5) * 0.5, layers.perc, when);
    }
    if (step % 8 === 0 && Math.random() < 0.35 + this.mood.danger * 0.2) {
      this._musicTone(62, 0.16, 'sine', 0.075, 0, layers.perc, when, 0.005);
    }
    void stepDur;
  }

  _musicTone(freq, dur, type, gain, pan, dest, when, attack) {
    this._tone(freq, dur, type, gain, pan, dest, when, attack);
  }

  _musicNoise(dur, gain, filterType, freq, pan, dest, when) {
    this._noise(dur, gain, filterType, freq, pan, dest, when, 0.9);
  }
}

function maybeDetune(i) {
  return (i - 1) * 0.16;
}
