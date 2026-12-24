/**
 * La app sin conexión: sirve sus propios ficheros desde el teléfono. Solo la app, nunca los datos:
 * lo de `/api` y las imágenes pasan de largo. `VERSION` y `FILES` los pone `sw/plugin.ts`.
 */
/* global VERSION, FILES */
const PREFIX = 'olympus-app-';
const CACHE = PREFIX + VERSION;
/** Rutas que son del servidor aunque se abran como una página. */
const SERVER = /^\/(api|uploads|note-images|profile-images|group-note-images)(\/|$)/;

const stored = path => caches.match(path, { ignoreVary: true });

/** Los ficheros con hash que ya se tenían de la versión anterior no se vuelven a bajar. */
async function keep(cache, path) {
  const fixed = path.startsWith('/assets/');
  const response =
    (fixed && (await stored(path))) || (await fetch(path, fixed ? {} : { cache: 'reload' }));
  if (!response.ok || response.redirected) throw new Error(`No se pudo guardar ${path}`);
  await cache.put(path, response);
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => Promise.all(FILES.map(path => keep(cache, path))))
  );
});

// Se conserva también la versión anterior: otra ventana puede seguir en ella y pedirle una página.
self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const others = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE);
      await Promise.all(others.slice(0, -1).map(key => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

// La versión nueva espera a que se pulse "Actualizar" o a que se cierre la app.
self.addEventListener('message', event => {
  if (event.data === 'actualizar') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (SERVER.test(url.pathname) || /\.[^/]*$/.test(url.pathname)) return;
    event.respondWith(
      caches
        .open(CACHE)
        .then(cache => cache.match('/index.html', { ignoreVary: true }))
        .then(page => page || fetch(request))
    );
  } else if (FILES.includes(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(stored(url.pathname).then(file => file || fetch(request)));
  }
});
