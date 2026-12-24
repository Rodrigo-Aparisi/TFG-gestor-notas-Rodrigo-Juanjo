/**
 * Se publica como `/sw.js` al volver a una versión de la web anterior a la copia del teléfono: esa
 * versión no tiene `/sw.js`, y sin esto los teléfonos seguirían abriendo la app nueva guardada.
 * Quita los ficheros de la app y se da de baja. La base de datos con lo que falta por subir no se toca.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      for (const key of await caches.keys())
        if (key.startsWith('olympus-app-')) await caches.delete(key);
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: 'window' }))
        await client.navigate(client.url);
    })()
  );
});
