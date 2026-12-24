import { APIRequestContext, BrowserContext, expect, Page, test, Worker } from '@playwright/test';
import { expectInsideScreen, offStyle } from '../helpers/layout';
import { contentOf, editorOf, newNoteButton, titleOf } from '../helpers/notes';
import { navLink } from '../helpers/navigation';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';

test.use({
  // El Chromium ligero de Playwright no tiene avisos, y ninguno registra un service worker con un
  // certificado propio sin esa opción.
  channel: 'chromium',
  launchOptions: { args: ['--ignore-certificate-errors'] },
});

const SIZES = [
  { name: 'movil', viewport: { width: 390, height: 844 }, phone: true },
  { name: 'ordenador', viewport: { width: 1280, height: 860 }, phone: false },
];

/** El día de Madrid, como lo cuenta la app. */
const dayOf = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(date);
const TODAY = dayOf(new Date());
const YESTERDAY = dayOf(new Date(Date.parse(`${TODAY}T12:00:00Z`) - 86_400_000));

const MEETING = {
  name: 'Reunión',
  title: 'Reunión con {{?Con quién}}',
  content: '{{fecha}}\n\n## Temas\n- \n\n## Decisiones\n- \n\n## Pendiente\n- [ ] ',
  folderId: null,
  reminder: { days: 1, time: '09:00' },
  repeat: null,
};
const SHOPPING = {
  name: 'Compra semanal',
  title: 'Compra del {{fecha}}',
  content: '- [ ] Leche\n- [ ] Pan\n- [ ] Fruta',
  folderId: null,
  reminder: null,
  repeat: { every: 'weekly', day: 5, time: '18:00' },
};

async function account(request: APIRequestContext) {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const send = async (method: 'post' | 'put', url: string, data: object) => {
    const response = await request[method](url, { data, headers });
    expect(response.ok(), `${url}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  return {
    user,
    note: (data: object) => send('post', '/api/notes', data),
    remind: (data: object) => send('post', '/api/reminders', data),
    template: async (data: object) => {
      const id = crypto.randomUUID();
      await send('put', `/api/templates/${id}`, data);
      return id;
    },
    read: async (url: string) => (await request.get(url, { headers })).json(),
  };
}

for (const { name: size, viewport, phone } of SIZES)
  test.describe(size, () => {
    test.use({ viewport, isMobile: phone, hasTouch: phone });

    /** La captura, y que nada se salga de la pantalla ni use letras u oros de fuera. */
    async function shot(page: Page, name: string, selector: string) {
      await expect(page.locator(selector).first()).toBeVisible();
      // Las hojas entran con una animación.
      await page.waitForTimeout(350);
      await page.screenshot({ path: `test-results/capturas-plantillas/${size}-${name}.png` });
      await expectInsideScreen(page, selector);
      expect(await offStyle(page)).toEqual([]);
    }

    test('la nota de hoy trae lo de ayer, se escribe y se queda en Diario', async ({
      page,
      request,
    }) => {
      const mine = await account(request);
      await mine.note({
        title: YESTERDAY,
        content: '## Hoy\n- [x] Pagar la luz\n- [ ] Llamar al taller\n- [ ] Pedir cita\n',
        diaryDay: YESTERDAY,
      });
      await mine.note({ title: 'Ideas para el regalo', content: 'Un libro' });
      await mine.remind({ title: 'Recoger el paquete', dateTime: `${TODAY}T22:59:00.000Z` });
      await loginUI(page, mine.user);

      if (phone) await page.goto('/day');
      else await navLink(page, 'Hoy').click();
      await expect(page.getByRole('list', { name: 'Recordatorios de hoy' })).toContainText(
        'Recoger el paquete'
      );
      await expect(page.getByText('Se crea cuando escribas')).toBeVisible();
      await shot(page, 'hoy', '.day-page');

      await page.getByRole('button', { name: /^Quedaron 2 cosas de ayer/ }).click();
      await expect(contentOf(page)).toContainText('Llamar al taller');
      const jot = page.getByRole('textbox', { name: 'Apuntar algo' });
      await jot.fill('Ha llamado Marta');
      await jot.press('Enter');
      await expect(contentOf(page)).toContainText('Ha llamado Marta');
      await shot(page, 'hoy-escrito', '.day-page');

      const saved = async () =>
        (await mine.read('/api/notes')).notes?.find(
          (note: { diary_day: string | null }) => note.diary_day === TODAY
        )?.content;
      await expect.poll(saved).toContain('Ha llamado Marta');
      expect(await saved()).toContain('- [ ] Pedir cita');

      await page.getByRole('button', { name: 'Más opciones', exact: true }).click();
      await shot(page, 'hoy-menu', '.floating-menu');
      await page.keyboard.press('Escape');
      await page.getByRole('heading', { level: 1 }).getByRole('button').click();
      await shot(page, 'calendario', '[role="dialog"], dialog');
      await page.keyboard.press('Escape');

      // En Todas no estorba, y al buscarla aparece.
      await page.goto('/notes');
      await expect(page.locator('.note-card')).toHaveCount(1);
      await page.getByRole('textbox', { name: 'Buscar en notas' }).fill('Marta');
      await expect(page.getByText('En el diario')).toBeVisible();
      await shot(page, 'buscar', '.note-card');
    });

    test('las plantillas se añaden, se cambian y se usan', async ({ page, request }) => {
      const mine = await account(request);
      await mine.template(SHOPPING);
      const meeting = await mine.template(MEETING);
      await loginUI(page, mine.user);

      await page.goto('/templates');
      await expect(page.getByRole('button', { name: /^Empezar una nota con/ })).toHaveCount(2);
      await shot(page, 'lista', '.phone-page');
      await page.getByRole('button', { name: 'Añadir Viaje' }).click();
      await expect(page.getByRole('button', { name: 'Empezar una nota con Viaje' })).toBeVisible();

      await page.goto(`/templates/${meeting}`);
      await expect(page.getByRole('heading', { name: 'Plantilla Reunión' })).toBeVisible();
      await shot(page, 'editor', '.template-page');

      const sheet = page.getByRole('dialog');
      await page.getByRole('button', { name: /^Recordatorio de la nota/ }).click();
      await shot(page, 'hoja-recordatorio', 'dialog, [role="dialog"]');
      await sheet.getByRole('spinbutton', { name: 'Días después' }).fill('3');
      await sheet.getByRole('button', { name: 'Poner', exact: true }).click();
      await expect(sheet).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Recordatorio de la nota/ })).toContainText(
        'A los 3 días'
      );

      await page.getByRole('button', { name: /^Empezarla cada cierto tiempo/ }).click();
      await shot(page, 'hoja-repetir', 'dialog, [role="dialog"]');
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);

      await contentOfTemplate(page).click();
      await page.keyboard.press('Control+End');
      await page.keyboard.type('Avisar a ');
      await page.getByRole('button', { name: 'Pregunta', exact: true }).click();
      await sheet.getByRole('textbox', { name: 'Pregunta' }).fill('A quién aviso');
      await shot(page, 'hoja-pregunta', 'dialog, [role="dialog"]');
      await sheet.getByRole('button', { name: 'Poner la pregunta' }).click();
      const stored = async () =>
        (await mine.read('/api/templates')).templates.find(
          ({ id }: { id: string }) => id === meeting
        ).content;
      await expect.poll(stored).toContain('Avisar a {{?A quién aviso}}');

      await page.goto('/templates');
      await page.getByRole('button', { name: 'Empezar una nota con Reunión' }).click();
      await sheet.getByRole('textbox', { name: 'Con quién' }).fill('Marta');
      await sheet.getByRole('textbox', { name: 'A quién aviso' }).fill('Luis');
      await shot(page, 'preguntas', 'dialog, [role="dialog"]');
      await sheet.getByRole('button', { name: 'Empezar', exact: true }).click();
      await expect(titleOf(page)).toContainText('Reunión con Marta');
      await expect(contentOf(page)).toContainText('Avisar a Luis');
      await shot(page, 'nota-empezada', '.note-editor');
      const born = async () =>
        (await mine.read('/api/reminders/pending')).reminders.map(
          ({ title }: { title: string }) => title
        );
      await expect.poll(born).toEqual(['Reunión con Marta']);
    });

    test('una nota nueva ofrece las plantillas, y el botón las da al mantenerlo pulsado', async ({
      page,
      request,
    }) => {
      const mine = await account(request);
      await mine.template(SHOPPING);
      await mine.template(MEETING);
      await loginUI(page, mine.user);

      await newNoteButton(page).click();
      const strip = page.getByRole('group', { name: 'Empezar con una plantilla' });
      await expect(strip.getByRole('button')).toHaveCount(2);
      await shot(page, 'nota-nueva', '.note-editor');
      await strip.getByRole('button', { name: 'Compra semanal' }).click();
      await expect(contentOf(page)).toContainText('Leche');
      await expect(strip).toHaveCount(0);

      await editorOf(page).getByRole('button', { name: 'Más acciones', exact: true }).click();
      await page.getByRole('menuitem', { name: /^Guardar como plantilla/ }).click();
      await shot(page, 'guardar-como', 'dialog, [role="dialog"]');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Guardar como plantilla' })).toHaveCount(0);
      await page.goto('/notes');

      await newNoteButton(page).click({ delay: 700 });
      const sheet = page.getByRole('dialog', { name: 'Empezar con' });
      await expect(sheet.getByRole('button', { name: /^Hoy/ })).toBeVisible();
      await shot(page, 'mantener', 'dialog, [role="dialog"]');
      await expect(editorOf(page)).toHaveCount(0);
      await sheet.getByRole('button', { name: /^Hoy/ }).click();
      await expect(page).toHaveURL(/\/day$/);
    });
  });

const contentOfTemplate = (page: Page) => page.locator('.template-page [data-note-content]');

test.describe('el aviso', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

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

  /** Tocar el aviso: el navegador de pruebas no tiene bandeja donde hacerlo. */
  async function press(context: BrowserContext, tag: string) {
    const worker: Worker = context.serviceWorkers()[0];
    await worker.evaluate(async wanted => {
      const scope = self as unknown as {
        registration: ServiceWorkerRegistration;
        NotificationEvent: new (type: string, init: object) => Event;
        WindowClient: { prototype: { focus(): Promise<unknown> } };
      };
      const [notification] = await scope.registration.getNotifications({ tag: wanted });
      const event = new scope.NotificationEvent('notificationclick', { notification, action: '' });
      // Fuera de un toque de verdad, `focus` y `waitUntil` lanzan.
      scope.WindowClient.prototype.focus = async function () {
        return this;
      };
      const work: Promise<unknown>[] = [];
      Object.defineProperty(event, 'waitUntil', {
        value: (promise: Promise<unknown>) => work.push(promise),
      });
      self.dispatchEvent(event);
      await Promise.allSettled(work);
    }, tag);
  }

  test('abre la nota ya empezada, y sin tocarlo no se crea nada', async ({
    page,
    context,
    request,
  }) => {
    const mine = await account(request);
    const id = await mine.template(SHOPPING);
    await context.grantPermissions(['notifications']);
    // El service worker solo se pone en marcha con la app instalada.
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = query =>
        query.includes('display-mode: standalone') ? real('all') : real(query);
    });
    await loginUI(page, mine.user);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await expect(newNoteButton(page)).toBeVisible();

    const tag = `plantilla-${id}`;
    await deliver(context, page, {
      kind: 'template',
      tag,
      title: SHOPPING.name,
      body: 'Tócalo y se abre ya empezada.',
      url: `/notes?template=${id}`,
    });
    const shown = () =>
      page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title }) => title)
      );
    await expect.poll(shown).toEqual([SHOPPING.name]);
    expect((await mine.read('/api/notes')).notes).toEqual([]);

    await press(context, tag);
    await expect(titleOf(page)).toContainText('Compra del');
    await expect(contentOf(page)).toContainText('Leche');
    await page.screenshot({ path: 'test-results/capturas-plantillas/movil-desde-el-aviso.png' });
    const notes = async () =>
      (await mine.read('/api/notes')).notes.map(({ content }: { content: string }) => content);
    await expect.poll(notes).toEqual([SHOPPING.content]);
    await editorOf(page).getByRole('button', { name: 'Cerrar nota', exact: true }).click();
    await expect(page.locator('.note-card')).toHaveCount(1);
  });
});
