// Instalación de Probon como app: botón para instalar la PWA en la pantalla
// de inicio, enlace a la APK de Android que compila GitHub Actions, estado de
// la versión y pasos/avisos para móvil (incluido el certificado que falte).
export const APP_VERSION = '0.1.0';
export const APP_GITHUB_REPO = 'michelbuiri-tech/probon';
export const APP_APK_URL = `https://github.com/${APP_GITHUB_REPO}/releases/download/android-latest/probon-android.apk`;
export const APP_APK_INFO_URL = `https://github.com/${APP_GITHUB_REPO}/releases/download/android-latest/probon-android.json`;
export const APP_WORKFLOW_URL = `https://github.com/${APP_GITHUB_REPO}/actions/workflows/android-apk.yml`;
export const APP_RELEASE_URL = `https://github.com/${APP_GITHUB_REPO}/releases/tag/android-latest`;
export const APP_RELEASE_API = `https://api.github.com/repos/${APP_GITHUB_REPO}/releases/tags/android-latest`;

const APK_INFO_TTL_MS = 5 * 60 * 1000;
let apkInfoCache = null;
let apkInfoCacheAt = 0;

export function resetApkInfoCache() {
  apkInfoCache = null;
  apkInfoCacheAt = 0;
}

export function detectMobilePlatform(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '');
  const platform = String(nav?.platform || '');
  const touch = Number(nav?.maxTouchPoints) || 0;
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if ((/Macintosh/i.test(ua) || platform === 'MacIntel') && touch > 1) return 'ios';
  return 'other';
}

export function isEmbeddedAndroidApp(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '');
  return /Android/i.test(ua) && /;\s*wv\)/i.test(ua);
}

export function isStandaloneMode(win = globalThis.window, nav = globalThis.navigator) {
  try {
    if (win && typeof win.matchMedia === 'function') {
      if (win.matchMedia('(display-mode: standalone)').matches) return true;
      if (win.matchMedia('(display-mode: fullscreen)').matches) return true;
    }
  } catch (err) { /* sin matchMedia */ }
  return nav?.standalone === true;
}

export function isSecurePwaContext(loc = globalThis.location) {
  const protocol = String(loc?.protocol || '').toLowerCase();
  const host = String(loc?.hostname || '').toLowerCase();
  if (protocol === 'https:') return true;
  if (protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]')) return true;
  return false;
}

export function appInstallState({
  location = globalThis.location,
  navigator = globalThis.navigator,
  window = globalThis.window,
  promptAvailable = false,
} = {}) {
  const platform = detectMobilePlatform(navigator);
  const mobile = platform === 'ios' || platform === 'android';
  const embedded = isEmbeddedAndroidApp(navigator);
  const standalone = isStandaloneMode(window, navigator);
  const secure = isSecurePwaContext(location);
  const installed = standalone || embedded;
  return {
    version: APP_VERSION,
    platform,
    mobile,
    embedded,
    standalone,
    secure,
    installed,
    canPrompt: !!promptAvailable && secure && !installed,
  };
}

export function installSteps(platform, standalone = false, embedded = false) {
  if (embedded) {
    return [
      'Probon ya está abierta como app Android instalada.',
      'Para actualizarla, descarga e instala la última APK desde Ajustes → App.',
    ];
  }
  if (standalone) {
    return [
      'Probon ya está instalada en la pantalla de inicio.',
      'Si quieres reinstalarla, quita el icono anterior y repite los pasos.',
    ];
  }
  if (platform === 'ios') {
    return [
      'Abre esta página en Safari.',
      'Toca el botón Compartir (cuadrado con flecha).',
      'Elige «Añadir a pantalla de inicio».',
      'Pulsa «Añadir» y abre Probon desde su icono.',
    ];
  }
  if (platform === 'android') {
    return [
      'Abre esta página en Chrome.',
      'Pulsa «Instalar app» si aparece, o abre el menú ⋮.',
      'Elige «Instalar app» o «Añadir a pantalla de inicio».',
      'Confirma y abre Probon desde su icono.',
    ];
  }
  return [
    'Abre Probon en Chrome o Edge.',
    'Pulsa el icono de instalar de la barra de direcciones o el menú del navegador.',
    'Elige «Instalar Probon».',
    'Ábrela desde el icono de la app.',
  ];
}

export function apkCertificateWarning(certificate, detail = '') {
  const kind = String(certificate || '').toLowerCase();
  if (!kind) return 'El APK de Android no indica su certificado de firma: descarga la última compilación de Actions y comprueba la firma.';
  if (kind === 'debug') return 'El APK de Android usa un certificado de depuración: falta el certificado de publicación (configura los secretos ANDROID_KEYSTORE_* en Actions).';
  if (kind === 'release') return '';
  return `Certificado del APK Android: ${detail || kind}.`;
}

export function appInstallWarnings(env, apkInfo = null) {
  const out = [];
  if (env && !env.secure) out.push('Falta certificado HTTPS: la PWA solo se puede instalar desde https:// (o localhost).');
  if (apkInfo && apkInfo.ok) {
    const warning = apkCertificateWarning(apkInfo.certificate, apkInfo.certificateSha256);
    if (warning) out.push(warning);
  }
  return out;
}

export function parseApkRelease(release) {
  const body = String(release?.body || '');
  const fields = {};
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^\s*([a-zA-Z0-9_]+)\s*=\s*(.+?)\s*$/);
    if (m) fields[m[1].toLowerCase()] = m[2];
  }
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const apkAsset = assets.find((a) => /\.apk(\?|$)/i.test(String(a?.name || ''))) || assets.find((a) => /\.apk(\?|$)/i.test(String(a?.browser_download_url || '')));
  const jsonAsset = assets.find((a) => /\.json(\?|$)/i.test(String(a?.name || '')));
  const version = fields.version || '';
  const versionCode = Math.max(0, Math.floor(Number(fields.versioncode) || 0));
  const certificate = fields.certificate || '';
  const certificateSha256 = fields.certificatesha256 || '';
  return {
    ok: !!(version || certificate || apkAsset),
    version,
    versionCode,
    certificate,
    certificateSha256,
    apkUrl: apkAsset?.browser_download_url || APP_APK_URL,
    infoUrl: jsonAsset?.browser_download_url || APP_APK_INFO_URL,
    releaseUrl: release?.html_url || APP_RELEASE_URL,
    publishedAt: release?.published_at || '',
  };
}

export async function fetchLatestApkInfo(fetchImpl = globalThis.fetch, options = {}) {
  const now = Date.now();
  if (!options.force && apkInfoCache && now - apkInfoCacheAt < APK_INFO_TTL_MS) return apkInfoCache;
  if (typeof fetchImpl !== 'function') return { ok: false, error: 'fetch no disponible' };
  try {
    const res = await fetchImpl(APP_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res || !res.ok) return { ok: false, error: res ? `HTTP ${res.status}` : 'sin respuesta' };
    const data = await res.json();
    const info = parseApkRelease(data);
    if (info.ok) {
      apkInfoCache = info;
      apkInfoCacheAt = now;
    }
    return info;
  } catch (err) {
    return { ok: false, error: String(err?.message || err || 'error de red') };
  }
}

export function versionStatusText(env, apkInfo = null) {
  const parts = [`Versión ${APP_VERSION}`];
  if (env?.embedded) parts.push('APK Android instalada');
  else if (env?.standalone) parts.push('instalada en la pantalla de inicio');
  else parts.push('web / PWA');
  let text = `${parts.join(' · ')}.`;
  if (apkInfo && apkInfo.ok && apkInfo.version) {
    const code = apkInfo.versionCode ? ` (código ${apkInfo.versionCode})` : '';
    text += ` Última APK en Actions: ${apkInfo.version}${code}.`;
    if (apkInfo.version !== APP_VERSION) text += ` La web está en ${APP_VERSION}.`;
  }
  return text;
}

export function apkStatusText(apkInfo = null, loading = false) {
  if (!apkInfo || loading) return 'APK Android: comprobando la última compilación de Actions…';
  if (!apkInfo.ok) {
    const detail = apkInfo.error ? ` (${apkInfo.error})` : '';
    return `APK Android: todavía no hay una compilación publicada${detail}. Puedes generarla en Actions y descargar la última APK.`;
  }
  const version = apkInfo.version || APP_VERSION;
  const code = apkInfo.versionCode ? ` · código ${apkInfo.versionCode}` : '';
  return `APK Android: versión ${version}${code} disponible en GitHub para descargar.`;
}

export function appInstallSectionHtml() {
  return `
    <section class="editor-section app-install" id="settingsApp">
      <h3>App</h3>
      <p class="muted">Instala Probon en la pantalla de inicio como PWA o descarga la APK de Android que compila GitHub Actions.</p>
      <div class="app-install-head">
        <span id="appInstallStatus" class="badge warn">Comprobando…</span>
        <span id="appVersionStatus" class="muted">Versión ${APP_VERSION}</span>
      </div>
      <div class="app-install-actions">
        <button type="button" class="btn accent small" id="appInstallPwa" data-focusable>Instalar en la pantalla de inicio</button>
        <a class="btn ghost small" id="appDownloadApk" href="${APP_APK_URL}" download rel="noopener" data-focusable>Descargar APK de Android</a>
        <a class="btn ghost small" id="appActionsLink" href="${APP_WORKFLOW_URL}" rel="noopener" data-focusable>Compilar en Actions</a>
      </div>
      <p class="muted" id="appApkStatus">APK Android: comprobando la última compilación de Actions…</p>
      <p class="app-warning hidden" id="appCertificateWarning" role="status"></p>
      <div class="app-install-steps hidden" id="appInstallSteps">
        <strong>Pasos para instalar la app</strong>
        <ol id="appInstallStepsList"></ol>
      </div>
    </section>
  `;
}

// Captura el evento beforeinstallprompt del navegador y avisa a la interfaz
// cuando la PWA se puede instalar o se acaba de instalar.
export function createPwaInstaller(win = globalThis.window, nav = globalThis.navigator) {
  let deferred = null;
  let installedNow = false;
  const listeners = new Set();
  const notify = () => {
    for (const fn of [...listeners]) {
      try { fn(); } catch (err) { /* un panel roto no rompe la instalación */ }
    }
  };
  const onBefore = (ev) => {
    try { ev.preventDefault(); } catch (err) { /* evento sin preventDefault */ }
    deferred = ev;
    notify();
  };
  const onInstalled = () => {
    deferred = null;
    installedNow = true;
    notify();
  };
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('beforeinstallprompt', onBefore);
    win.addEventListener('appinstalled', onInstalled);
  }
  return {
    canInstall() { return !!deferred; },
    isInstalled() { return installedNow || isStandaloneMode(win, nav); },
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async prompt() {
      if (!deferred) return { ok: false, outcome: 'unavailable' };
      const ev = deferred;
      deferred = null;
      notify();
      try {
        if (typeof ev.prompt === 'function') ev.prompt();
        const choice = ev.userChoice && typeof ev.userChoice.then === 'function'
          ? await ev.userChoice
          : (ev.userChoice || { outcome: 'accepted' });
        const outcome = String(choice?.outcome || 'accepted');
        if (outcome === 'accepted') installedNow = true;
        notify();
        return { ok: outcome === 'accepted', outcome };
      } catch (err) {
        return { ok: false, outcome: 'error', error: String(err?.message || err) };
      }
    },
    dispose() {
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('beforeinstallprompt', onBefore);
        win.removeEventListener('appinstalled', onInstalled);
      }
      listeners.clear();
      deferred = null;
    },
  };
}

export function mountAppInstallControls(container, options = {}) {
  if (!container) return null;
  const doc = container.ownerDocument || document;
  const find = (id) => container.querySelector(`#${id}`) || doc.getElementById(id);
  const installer = options.installer || null;
  const onToast = typeof options.onToast === 'function' ? options.onToast : () => {};
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const state = { apkInfo: options.info !== undefined ? options.info : null, loading: false, showSteps: false, disposed: false };
  let unsubscribe = null;

  const computeEnv = () => {
    if (options.env) {
      const base = options.env;
      const canPrompt = installer && typeof installer.canInstall === 'function' ? installer.canInstall() : !!base.canPrompt;
      const installed = base.installed || (installer && typeof installer.isInstalled === 'function' ? installer.isInstalled() : false);
      return {
        ...base,
        installed,
        canPrompt: !!canPrompt && base.secure !== false && !installed && !base.embedded,
      };
    }
    return appInstallState({
      location: options.location || globalThis.location,
      navigator: options.navigator || globalThis.navigator,
      window: options.window || globalThis.window,
      promptAvailable: !!(installer && typeof installer.canInstall === 'function' && installer.canInstall()),
    });
  };

  const render = () => {
    if (state.disposed) return;
    const env = computeEnv();
    const status = find('appInstallStatus');
    const version = find('appVersionStatus');
    const pwaBtn = find('appInstallPwa');
    const apkLink = find('appDownloadApk');
    const actionsLink = find('appActionsLink');
    const apkStatus = find('appApkStatus');
    const warning = find('appCertificateWarning');
    const stepsBox = find('appInstallSteps');
    const stepsList = find('appInstallStepsList');

    if (status) {
      if (env.installed) {
        status.textContent = env.embedded ? 'Instalada (APK Android)' : 'Instalada en la pantalla de inicio';
        status.className = 'badge';
      } else if (env.canPrompt) {
        status.textContent = 'Lista para instalar';
        status.className = 'badge';
      } else if (!env.secure) {
        status.textContent = 'Sin certificado HTTPS';
        status.className = 'badge err';
      } else {
        status.textContent = env.mobile ? 'Instalación manual' : 'PWA disponible';
        status.className = 'badge warn';
      }
    }
    if (version) version.textContent = versionStatusText(env, state.apkInfo);
    if (apkStatus) apkStatus.textContent = apkStatusText(state.apkInfo, state.loading);
    if (pwaBtn) {
      pwaBtn.disabled = !!env.installed;
      pwaBtn.textContent = env.installed
        ? (env.embedded ? 'App Android instalada' : 'Instalada en la pantalla de inicio')
        : env.canPrompt
          ? 'Instalar en la pantalla de inicio'
          : env.mobile ? 'Cómo instalar en la pantalla de inicio' : 'Instalar PWA';
    }
    if (apkLink) {
      const href = state.apkInfo && state.apkInfo.ok && state.apkInfo.apkUrl ? state.apkInfo.apkUrl : APP_APK_URL;
      apkLink.setAttribute('href', href);
      apkLink.textContent = state.apkInfo && state.apkInfo.ok && state.apkInfo.version
        ? `Descargar APK ${state.apkInfo.version}`
        : 'Descargar APK de Android';
    }
    if (actionsLink) actionsLink.setAttribute('href', APP_WORKFLOW_URL);
    const warnings = appInstallWarnings(env, state.apkInfo);
    if (warning) {
      warning.textContent = warnings.join(' ');
      warning.classList.toggle('hidden', !warnings.length);
    }
    const showSteps = !!(env.mobile || state.showSteps);
    if (stepsBox) stepsBox.classList.toggle('hidden', !showSteps);
    if (stepsList && showSteps) {
      stepsList.innerHTML = '';
      for (const step of installSteps(env.platform, env.installed, env.embedded)) {
        const li = doc.createElement('li');
        li.textContent = step;
        stepsList.appendChild(li);
      }
    }
  };

  const finishPrompt = (res) => {
    if (state.disposed) return;
    const outcome = String(res?.outcome || '');
    if (outcome === 'accepted') {
      state.showSteps = false;
      onToast('Instalando Probon en la pantalla de inicio…');
    } else if (outcome === 'dismissed') {
      onToast('Instalación cancelada.');
    } else {
      state.showSteps = true;
      onToast('Sigue los pasos para añadir Probon a la pantalla de inicio.');
    }
    render();
  };

  const onInstallClick = () => {
    const env = computeEnv();
    if (env.installed) {
      onToast(env.embedded ? 'Ya estás usando la app Android de Probon.' : 'Probon ya está instalada en la pantalla de inicio.');
      return;
    }
    if (!env.canPrompt || !installer || typeof installer.prompt !== 'function') {
      state.showSteps = true;
      render();
      onToast(env.mobile ? 'Sigue los pasos para añadir Probon a la pantalla de inicio.' : 'Usa el menú del navegador para instalar Probon.');
      return;
    }
    let pending;
    try { pending = installer.prompt(); }
    catch (err) {
      state.showSteps = true;
      render();
      onToast('No se pudo abrir la instalación; sigue los pasos.');
      return;
    }
    if (pending && typeof pending.then === 'function') {
      pending.then(finishPrompt, () => {
        if (state.disposed) return;
        state.showSteps = true;
        render();
        onToast('No se pudo abrir la instalación; sigue los pasos.');
      });
    } else {
      finishPrompt(pending);
    }
  };

  const pwaBtn = find('appInstallPwa');
  if (pwaBtn) pwaBtn.addEventListener('click', onInstallClick);
  if (installer && typeof installer.subscribe === 'function') {
    unsubscribe = installer.subscribe(() => render());
  }

  const loadApk = () => {
    if (options.autoFetch === false) return;
    if (options.info !== undefined) { render(); return; }
    state.loading = true;
    render();
    let pending;
    try { pending = fetchLatestApkInfo(fetchImpl, { force: !!options.force }); }
    catch (err) { pending = { ok: false, error: String(err?.message || err) }; }
    const finish = (info) => {
      if (state.disposed) return;
      state.loading = false;
      state.apkInfo = info || { ok: false };
      render();
    };
    if (pending && typeof pending.then === 'function') {
      pending.then(finish, (err) => finish({ ok: false, error: String(err?.message || err) }));
    } else {
      finish(pending);
    }
  };

  render();
  loadApk();

  return {
    refresh() { loadApk(); },
    setApkInfo(info) { state.apkInfo = info || null; render(); },
    getState() { return { ...state, env: computeEnv() }; },
    dispose() {
      state.disposed = true;
      if (pwaBtn) pwaBtn.removeEventListener('click', onInstallClick);
      if (typeof unsubscribe === 'function') unsubscribe();
      unsubscribe = null;
    },
  };
}
