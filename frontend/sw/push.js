/**
 * Los avisos: los enseña, atiende sus botones y abre Olympus al tocarlos. Va detrás de `worker.js`
 * en el mismo `/sw.js`. Funciona con la app cerrada y la sesión caducada: cada recordatorio trae una
 * llave (`token`) que solo sirve para resolver o posponer ese recordatorio.
 */
/** Lo pulsado sin conexión espera aquí, uno por recordatorio: manda lo último que se pulsó. */
const ACTIONS = 'olympus-actions';
const HOUR = 60 * 60_000;
const LOOK = { icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', lang: 'es' };

const show = (title, options) => self.registration.showNotification(title, { ...LOOK, ...options });

/** El mismo aviso, ya sin botones, diciendo qué ha pasado con lo que se pulsó. */
const answer = ({ title, tag, url }, body) =>
  show(title, { body, tag, silent: true, data: { title, tag, url } });

self.addEventListener('push', event => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // El sistema exige enseñar algo por cada aviso que llega, aunque no se entienda.
  }
  const { title = 'Olympus Scribe', body = 'Tienes algo nuevo', tag, url = '/', token } = message;
  const options = { body, data: { title, tag, url, token, reminderId: message.reminderId } };
  // Un aviso con la misma etiqueta sustituye al anterior, pero vuelve a sonar.
  if (tag) Object.assign(options, { tag, renotify: true });
  if (token)
    options.actions = [
      { action: 'done', title: 'Hecho' },
      { action: 'snooze', title: 'En 1 hora' },
    ];
  // Hace lo mismo que tocar el aviso, pero dice qué va a pasar.
  else if (message.kind === 'template') options.actions = [{ action: 'start', title: 'Empezar' }];
  else if (message.kind === 'proposal') options.actions = [{ action: 'see', title: 'Verla' }];
  event.waitUntil(show(title, options));
});

/** `ok`, `later` si no ha contestado el servidor, o `no` si este aviso ya no sirve. */
async function send({ token, action, until }) {
  try {
    const response = await fetch('/api/push/act', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ token, action, until }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return 'ok';
    if (response.status >= 500 || [408, 429].includes(response.status)) return 'later';
    // Ya se resolvió en otro sitio: es lo que se quería, o ya no hace falta.
    return (await response.json()).error?.code === 'REMINDER_RESOLVED' ? 'ok' : 'no';
  } catch {
    return 'later';
  }
}

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
/** Las ventanas abiertas vuelven a pedir los recordatorios. */
const tell = async () => {
  for (const client of await windows()) client.postMessage({ type: 'reminders-changed' });
};
const expired = data => answer(data, 'Este aviso ya no sirve. Tócalo para abrir Olympus');

async function press(data, action) {
  // La hora se fija al pulsar: si se sube más tarde, sigue siendo una hora desde ahora.
  const until = action === 'snooze' ? new Date(Date.now() + HOUR).toISOString() : undefined;
  const pressed = { ...data, action, until };
  const cache = await caches.open(ACTIONS);
  const place = `/actions/${data.reminderId}`;
  // Antes de enviarlo: si el sistema corta a medias, no se pierde.
  await cache.put(place, Response.json(pressed));
  const result = await send(pressed);
  if (result !== 'later') {
    await cache.delete(place);
    if (result === 'no') await expired(data);
    return tell();
  }
  const time = until && new Date(until).toLocaleTimeString('es-ES', { timeStyle: 'short' });
  await answer(data, `${time ? `Para las ${time}` : 'Hecho'}. Se aplica al volver la conexión`);
  // Donde no existe (iPhone), se sube al abrir Olympus.
  await self.registration.sync?.register(ACTIONS).catch(() => undefined);
}

async function upload() {
  const count = { sent: 0, waiting: 0 };
  // Abrir una caché la crea, y borrar la copia no debe dejar nada en el teléfono.
  if (!(await caches.has(ACTIONS))) return count;
  const cache = await caches.open(ACTIONS);
  for (const { url } of await cache.keys()) {
    const pressed = await (await cache.match(url))?.json();
    if (!pressed) continue;
    const result = await send(pressed);
    if (result === 'later') {
      count.waiting++;
      continue;
    }
    // Mientras se enviaba pudo llegar otro aviso del mismo recordatorio y pulsarse.
    const now = await (await cache.match(url))?.json();
    if (now?.token === pressed.token) await cache.delete(url);
    if (result === 'no') await expired(pressed);
    else {
      count.sent++;
      for (const shown of await self.registration.getNotifications({ tag: pressed.tag }))
        if (!shown.data?.token) shown.close();
    }
  }
  if (count.sent) await tell();
  return count;
}
/** Una sola subida a la vez, aunque la pidan el sistema y la app. */
let uploading;
const uploadOnce = () =>
  (uploading ??= upload().finally(() => {
    uploading = undefined;
  }));

self.addEventListener('sync', event => {
  if (event.tag !== ACTIONS) return;
  event.waitUntil(
    uploadOnce().then(({ waiting }) => {
      // Fallar es la forma de pedirle al sistema que lo intente otra vez.
      if (waiting) throw new Error('Sigue sin conexión');
    })
  );
});

self.addEventListener('message', event => {
  if (event.data !== 'subir-acciones') return;
  event.waitUntil(uploadOnce().then(count => event.ports[0]?.postMessage(count)));
});

/** Con Olympus abierta no se recarga: la propia app cambia de pantalla y no pierde lo escrito. */
async function open(url) {
  const [client] = await windows();
  if (!client) return self.clients.openWindow(url);
  await client.focus();
  client.postMessage({ type: 'open', url });
}

self.addEventListener('notificationclick', event => {
  const data = event.notification.data ?? {};
  event.notification.close();
  event.waitUntil(event.action && data.token ? press(data, event.action) : open(data.url ?? '/'));
});
