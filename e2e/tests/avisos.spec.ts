import { APIRequestContext, BrowserContext, expect, Page, test, Worker } from '@playwright/test';
import { newNoteButton } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';

const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36';

// Chrome no registra un service worker servido con un certificado propio sin esta opción.
test.use({
  // El Chromium ligero de Playwright no tiene avisos: los deniega aunque se le dé permiso.
  channel: 'chromium',
  launchOptions: { args: ['--ignore-certificate-errors'] },
  viewport: { width: 390, height: 844 },
  userAgent: ANDROID,
  isMobile: true,
  hasTouch: true,
});

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/capturas-avisos/${name}.png` });

/**
 * Playwright no instala apps ni habla con el servicio de avisos de Google: la página cree que se ha
 * abierto desde su icono y recibe una suscripción de mentira, con llaves con la forma de las reales.
 */
async function phoneWithPush(context: BrowserContext) {
  await context.grantPermissions(['notifications']);
  await context.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = query =>
      query.includes('display-mode: standalone') ? real('all') : real(query);

    const KEY = 'e2e.push';
    const text = (data: Uint8Array) =>
      btoa(String.fromCharCode(...data))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    interface Saved {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      used: number[];
    }
    const subscription = ({ endpoint, keys, used }: Saved) => ({
      endpoint,
      options: { userVisibleOnly: true, applicationServerKey: new Uint8Array(used).buffer },
      toJSON: () => ({ endpoint, keys }),
      unsubscribe: async () => {
        localStorage.removeItem(KEY);
        return true;
      },
    });
    const fake = {
      async getSubscription() {
        const saved = localStorage.getItem(KEY);
        return saved ? subscription(JSON.parse(saved)) : null;
      },
      async subscribe({ applicationServerKey }: { applicationServerKey: Uint8Array }) {
        const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
          'deriveBits',
        ]);
        const saved: Saved = {
          endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`,
          keys: {
            p256dh: text(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
            auth: text(crypto.getRandomValues(new Uint8Array(16))),
          },
          used: [...new Uint8Array(applicationServerKey)],
        };
        localStorage.setItem(KEY, JSON.stringify(saved));
        return subscription(saved);
      },
    };
    Object.assign(PushManager.prototype, fake);
  });
}

async function enter(page: Page, user: TestUser) {
  await loginUI(page, user);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(newNoteButton(page)).toBeVisible();
}

async function turnOn(page: Page) {
  await page.goto('/phone');
  const settings = page.getByRole('region', { name: 'Avisos' });
  const added = page.waitForResponse(
    r => r.url().endsWith('/api/push/devices') && r.request().method() === 'POST'
  );
  await settings.getByRole('switch', { name: /^Avisos en este teléfono/ }).click();
  expect((await added).ok()).toBe(true);
  await expect(settings.getByRole('heading', { name: 'Dónde suena' })).toBeVisible();
  return settings;
}

async function remind(request: APIRequestContext, user: TestUser, title: string, minutes: number) {
  const headers = auth(await apiToken(request, user));
  const response = await request.post('/api/reminders', {
    data: { title, dateTime: new Date(Date.now() + minutes * 60_000).toISOString() },
    headers,
  });
  expect(response.status()).toBe(201);
  const id = String((await response.json()).reminder.id);
  const read = async () =>
    (await (await request.get(`/api/reminders/${id}`, { headers })).json()).reminder;
  return { id, read };
}

/** Lo que haría Google al llegar el aviso: despertar al service worker con el mensaje. */
async function deliver(context: BrowserContext, page: Page, message: object) {
  const devtools = await context.newCDPSession(page);
  const origin = new URL(page.url()).origin;
  const registration = new Promise<string>(resolve =>
    devtools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const mine = registrations.find(({ scopeURL }) => scopeURL === `${origin}/`);
      if (mine) resolve(mine.registrationId);
    })
  );
  await devtools.send('ServiceWorker.enable');
  await devtools.send('ServiceWorker.deliverPushMessage', {
    origin,
    registrationId: await registration,
    data: JSON.stringify(message),
  });
  await devtools.detach();
}

const shown = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).map(notification => ({
      title: notification.title,
      body: notification.body,
      tag: notification.tag,
      actions: (
        notification as Notification & { actions: { action: string; title: string }[] }
      ).actions.map(({ title }) => title),
    }));
  });

/** Tocar el aviso, o uno de sus botones: el navegador de pruebas no tiene bandeja donde hacerlo. */
async function press(context: BrowserContext, tag: string, action = '') {
  const worker: Worker = context.serviceWorkers()[0];
  await worker.evaluate(
    async ([wanted, button]) => {
      const scope = self as unknown as {
        registration: ServiceWorkerRegistration;
        NotificationEvent: new (type: string, init: object) => Event;
        WindowClient: { prototype: { focus(): Promise<unknown> } };
      };
      const [notification] = await scope.registration.getNotifications({ tag: wanted });
      const event = new scope.NotificationEvent('notificationclick', {
        notification,
        action: button,
      });
      // Fuera de un toque de verdad, `focus` y `waitUntil` lanzan: la ventana ya está delante y lo
      // pendiente se espera aquí.
      scope.WindowClient.prototype.focus = async function () {
        return this;
      };
      const work: Promise<unknown>[] = [];
      Object.defineProperty(event, 'waitUntil', {
        value: (promise: Promise<unknown>) => work.push(promise),
      });
      self.dispatchEvent(event);
      await Promise.allSettled(work);
    },
    [tag, action]
  );
}

test('se activan en este teléfono y un recordatorio nuevo avisa por los dos sitios', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await phoneWithPush(context);
  await enter(page, user);

  await page.goto('/reminders');
  await expect(page.getByRole('region', { name: 'Que te avise este teléfono' })).toBeVisible();
  await shot(page, 'oferta');

  const settings = await turnOn(page);
  await expect(settings.getByText('Android, Chrome')).toBeVisible();
  await expect(settings.getByText('Este aparato. Activo ahora')).toBeVisible();
  for (const [name, on] of [
    [/^Recordatorios/, true],
    [/^Resumen de la mañana/, true],
    [/^Notas nuevas en tus grupos/, true],
    [/^Cambios en notas compartidas/, false],
  ] as const)
    await expect(settings.getByRole('switch', { name })).toBeChecked({ checked: on });
  await shot(page, 'ajustes');
  await settings.getByRole('heading', { name: 'Dónde suena' }).scrollIntoViewIfNeeded();
  await shot(page, 'ajustes-aparatos');

  await page.goto('/reminders');
  await expect(page.getByRole('region', { name: 'Que te avise este teléfono' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Más opciones' }).click();
  const editor = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  await editor.getByRole('textbox', { name: 'Título del recordatorio' }).fill('Llamar al taller');
  await editor.getByRole('button', { name: /^Fecha: / }).click();
  // Un día del mes que viene: con la fecha de hoy, pasadas las 9:00, empieza sin aviso.
  await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await page.getByRole('button', { name: /^\S+ 15 de / }).click();
  await editor.getByRole('combobox', { name: 'Avisar' }).scrollIntoViewIfNeeded();
  const via = editor.getByRole('group', { name: 'Por dónde' });
  for (const name of ['Dispositivo', 'Correo'])
    await expect(via.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'editor');
  const created = page.waitForResponse(
    r => r.url().endsWith('/api/reminders') && r.request().method() === 'POST'
  );
  await editor.getByRole('button', { name: 'Guardar' }).click();
  expect((await (await created).json()).reminder).toMatchObject({
    sendPush: true,
    sendEmail: true,
  });

  // Apagarlos aquí quita el aparato de la cuenta.
  await page.goto('/phone');
  await settings.getByRole('switch', { name: /^Avisos en este teléfono/ }).click();
  await expect(settings.getByText('Ahora solo te llega el correo')).toBeVisible();
  await expect(settings.getByRole('heading', { name: 'Dónde suena' })).toHaveCount(0);
});

test('un aviso se enseña con sus botones y al tocarlo abre el recordatorio', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  const { id, read } = await remind(request, user, 'Regar las plantas', 5);
  await phoneWithPush(context);
  await enter(page, user);
  await turnOn(page);

  const tag = `recordatorio-${id}`;
  await deliver(context, page, {
    title: 'Regar las plantas',
    body: 'Ahora',
    tag,
    url: `/reminder/${id}`,
    token: 'x'.repeat(43),
    reminderId: id,
  });
  await expect
    .poll(() => shown(page))
    .toEqual([{ title: 'Regar las plantas', body: 'Ahora', tag, actions: ['Hecho', 'En 1 hora'] }]);

  // La llave real solo sale en el envío: con una inventada no cambia nada y el aviso lo dice.
  await press(context, tag, 'done');
  await expect
    .poll(async () => (await shown(page)).map(({ body, actions }) => [body, actions]))
    .toEqual([['Este aviso ya no sirve. Tócalo para abrir Olympus', []]]);
  expect((await read()).statusId).toBe(1);

  await press(context, tag);
  await expect(page).toHaveURL(new RegExp(`/reminder/${id}$`));
  await expect(page.getByRole('heading', { name: 'Regar las plantas' })).toBeVisible();
  await shot(page, 'recordatorio');
});

test('desde el recordatorio se pospone o se da por hecho', async ({ page, context, request }) => {
  const user = await createUser(request);
  const later = await remind(request, user, 'Sacar la ropa', 5);
  const done = await remind(request, user, 'Pagar el recibo', 6);
  await phoneWithPush(context);
  await enter(page, user);

  const before = (await later.read()).dateTime;
  await page.goto(`/reminder/${later.id}`);
  await page.getByRole('button', { name: 'En 1 hora' }).click();
  await expect(page).toHaveURL(/\/reminders$/);
  await expect(page.getByText('Sacar la ropa').first()).toBeVisible();
  await shot(page, 'lista-pospuesto');
  const snoozed = await later.read();
  expect(snoozed.dateTime).toBe(before);
  const wait = new Date(snoozed.snoozedUntil).getTime() - Date.now();
  expect(wait).toBeGreaterThan(55 * 60_000);
  expect(wait).toBeLessThan(61 * 60_000);

  await page.goto(`/reminder/${done.id}`);
  await page.getByRole('button', { name: 'Hecho', exact: true }).click();
  await expect(page).toHaveURL(/\/reminders$/);
  expect((await done.read()).statusId).toBe(2);
  await page.goto(`/reminder/${done.id}`);
  await expect(page.getByText('Ya está hecho.')).toBeVisible();
});
