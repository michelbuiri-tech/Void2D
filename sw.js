// Service worker de Probon para instalar la PWA en la pantalla de inicio y
// poder abrir la app aunque falle la red. Las peticiones normales van primero
// a la red (para recibir siempre la última versión) y caen a la caché si no
// hay conexión; /api, /ws y /saves no se cachean.
const CACHE = 'void2d-app-v1';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './styles.css',
  './theme-godot.css',
  './theme-probon.css',
  './theme-void.css',
  './src/ui/horizon.svg',
  './src/editor/tabs.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function shouldCache(request, url) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws') || url.pathname.startsWith('/saves')) return false;
  return true;
}

function store(request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  let url;
  try { url = new URL(request.url); } catch (err) { return; }
  if (!shouldCache(request, url)) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        store(request, response);
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const shell = await caches.match('./index.html') || await caches.match('./');
          if (shell) return shell;
        }
        return Response.error();
      })
  );
});
