// Orientación horizontal de Probon: al entrar al motor en un teléfono vertical
// la interfaz se gira 90° a la derecha para trabajar en horizontal. Incluye la
// clase y el tamaño del escenario girado, el bloqueo de orientación del
// navegador (si lo permite) y la conversión de punteros al espacio girado.
const ROTATED = 'force-landscape';
const PHONE_MAX = 620; // lado menor máximo de un teléfono (px)

// ¿Está #app girado para trabajar en horizontal? Con un elemento concreto,
// solo si está dentro de #app (los stubs de las pruebas no lo están).
export function isForcedLandscape(el = null) {
  if (typeof document === 'undefined') return false;
  const app = document.getElementById('app');
  if (!app || !app.classList.contains(ROTATED)) return false;
  if (el && typeof app.contains === 'function') {
    if (!el.nodeType || !app.contains(el)) return false;
  }
  return true;
}

// Coordenadas locales de un elemento a partir de un puntero de pantalla.
// Con #app girado 90° a la derecha, el eje X local crece hacia abajo en la
// pantalla y el eje Y local hacia la izquierda.
export function localPointer(el, clientX, clientY, rotated = isForcedLandscape(el)) {
  const rect = el && typeof el.getBoundingClientRect === 'function'
    ? el.getBoundingClientRect()
    : { left: 0, top: 0, width: 0, height: 0 };
  if (rotated) return { x: clientY - rect.top, y: rect.left + rect.width - clientX };
  return { x: clientX - rect.left, y: clientY - rect.top };
}

// Desplazamiento de pantalla (dx, dy) pasado al espacio local girado.
export function localDelta(dx, dy, el = null, rotated = isForcedLandscape(el)) {
  if (rotated) return { x: dy, y: -dx };
  return { x: dx, y: dy };
}

// Centro de un elemento en coordenadas locales de #app (foco por mando y
// navegación espacial), con o sin giro.
export function localCenter(el, rotated = isForcedLandscape(el)) {
  const r = el && typeof el.getBoundingClientRect === 'function'
    ? el.getBoundingClientRect()
    : { left: 0, top: 0, width: 0, height: 0 };
  if (rotated) {
    const app = typeof document !== 'undefined' ? document.getElementById('app') : null;
    const H = app ? app.clientHeight : 0;
    return { x: r.top + r.height / 2, y: H - (r.left + r.width / 2) };
  }
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Borde inferior (eje Y local) de un elemento en coordenadas de #app, para
// colocar avisos bajo la barra visible aunque la interfaz esté girada.
export function localBottom(el, rotated = isForcedLandscape(el)) {
  const r = el && typeof el.getBoundingClientRect === 'function'
    ? el.getBoundingClientRect()
    : { left: 0, top: 0, width: 0, height: 0 };
  if (rotated) {
    const app = typeof document !== 'undefined' ? document.getElementById('app') : null;
    const H = app ? app.clientHeight : 0;
    return H - r.left;
  }
  return r.bottom;
}

// Posición de un punto de pantalla dentro de un elemento (cables y nodos del
// Shader Graph), con o sin giro de #app.
export function localOffset(el, visualX, visualY, rotated = isForcedLandscape(el)) {
  const r = el && typeof el.getBoundingClientRect === 'function'
    ? el.getBoundingClientRect()
    : { left: 0, top: 0, width: 0, height: 0 };
  if (rotated) return { x: visualY - r.top, y: r.left + r.width - visualX };
  return { x: visualX - r.left, y: visualY - r.top };
}

// Decide si toca girar la interfaz: teléfono táctil en vertical (lado menor
// pequeño) mientras el motor está abierto. Aplica la clase, fija el escenario
// girado al tamaño visible y quita lo que sobra al volver a vertical normal.
export function syncForcedLandscape() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const app = document.getElementById('app');
  if (!app) return false;
  const w = Math.max(0, Math.round(window.innerWidth || 0));
  const h = Math.max(0, Math.round(window.innerHeight || 0));
  let coarse = false;
  try { coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (err) { coarse = false; }
  const phone = Math.min(w, h) <= PHONE_MAX && Math.max(w, h) >= 480;
  const want = coarse && phone && h > w;
  app.classList.toggle(ROTATED, want);
  if (want) {
    app.style.width = `${h}px`;
    app.style.height = `${w}px`;
  } else {
    app.style.width = '';
    app.style.height = '';
  }
  return want;
}

// Pide al navegador la orientación horizontal (si la permite: PWA, pantalla
// completa…). Si falla, la clase force-landscape ya deja el motor en
// horizontal igualmente.
export async function lockLandscape() {
  try {
    const so = typeof screen !== 'undefined' ? screen.orientation : null;
    if (!so || typeof so.lock !== 'function') return false;
    await so.lock('landscape');
    return true;
  } catch (err) { return false; }
}

// Prepara la orientación horizontal al entrar al motor: aplica el giro y el
// bloqueo del navegador ahora y en el primer toque; escucha cambios de
// tamaño y de orientación para mantenerla al día.
export function initForcedLandscape(onResize = null) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const sync = () => {
    syncForcedLandscape();
    if (typeof onResize === 'function') onResize();
  };
  sync();
  lockLandscape();
  const unlockOnce = () => { lockLandscape(); };
  window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', () => { sync(); setTimeout(sync, 260); });
  try {
    const mq = window.matchMedia('(orientation: portrait)');
    if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', sync);
  } catch (err) { /* sin matchMedia: solo resize */ }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
