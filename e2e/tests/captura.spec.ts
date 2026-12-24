import { APIRequestContext, BrowserContext, expect, Page, test } from '@playwright/test';
import { newNoteButton } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';

// Chrome no registra un service worker servido con un certificado propio sin esta opción.
test.use({
  launchOptions: { args: ['--ignore-certificate-errors'] },
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

interface Note {
  id: string;
  title: string;
  content: string;
  inbox: boolean;
  images: string[];
}
type Headers = ReturnType<typeof auth>;

async function list(request: APIRequestContext, headers: Headers): Promise<Note[]> {
  const response = await request.get('/api/notes', { headers });
  expect(response.status()).toBe(200);
  const body = await response.json();
  return body.notes ?? body;
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/capturas-captura/${name}.png` });

function blockedBy(context: BrowserContext): string[] {
  const blocked: string[] = [];
  context.on('console', message => {
    if (message.text().includes('Content Security Policy')) blocked.push(message.text());
  });
  return blocked;
}

/** Playwright no instala apps: la página cree que se ha abierto desde su icono. */
const asInstalled = (context: BrowserContext) =>
  context.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = query =>
      query.includes('display-mode: standalone') ? real('all') : real(query);
  });

async function enter(page: Page, user: TestUser) {
  await loginUI(page, user);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(newNoteButton(page)).toBeVisible();
}

/**
 * Lo mismo que manda Android al elegir Olympus en Compartir: un POST multipart a /capture que
 * navega. Las fotos se dan por su lado en píxeles y se pintan aquí.
 */
async function shareTo(
  page: Page,
  fields: { title?: string; text?: string; url?: string },
  sides: number[] = []
) {
  await page.evaluate(
    async ([values, photos]) => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = '/capture';
      form.enctype = 'multipart/form-data';
      for (const [name, value] of Object.entries(values)) {
        const field = document.createElement('input');
        field.name = name;
        field.value = value;
        form.append(field);
      }
      const files = new DataTransfer();
      for (const side of photos) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = side;
        const paint = canvas.getContext('2d')!;
        paint.fillStyle = '#c8553d';
        paint.fillRect(0, 0, side, side);
        const blob = await new Promise<Blob>(done => canvas.toBlob(made => done(made!)));
        files.items.add(new File([blob], `${side}.png`, { type: 'image/png' }));
      }
      const input = document.createElement('input');
      input.type = 'file';
      input.name = 'photos';
      input.multiple = true;
      input.files = files.files;
      form.append(input);
      document.body.append(form);
      form.submit();
    },
    [fields, sides] as const
  );
  await page.waitForURL(/\/capture\?/);
}

test('instalada, lo compartido entra en la bandeja y se ordena sin salir de ahí', async ({
  page,
  context,
  request,
}) => {
  const blocked = blockedBy(context);
  await asInstalled(context);
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  await enter(page, user);

  await shareTo(page, {
    title: 'Pan de masa madre',
    text: 'Receta para el sábado',
    url: 'https://example.test/pan',
  });
  await expect(page.getByText('Guardado en la bandeja')).toBeVisible();
  await shot(page, '1-compartido');
  await expect.poll(async () => (await list(request, headers)).length).toBe(1);
  expect((await list(request, headers))[0]).toMatchObject({
    title: 'Pan de masa madre',
    content: 'Receta para el sábado\nhttps://example.test/pan',
    inbox: true,
  });

  // Recargar la pantalla no lo guarda otra vez.
  await page.reload();
  await expect(page.getByText('Pan de masa madre').first()).toBeVisible();

  // Una de las fotos pasa del tope del servidor: se reduce en el teléfono.
  await shareTo(page, {}, [300, 5000]);
  await expect(page.getByText('Guardado en la bandeja')).toBeVisible({ timeout: 30_000 });
  await shot(page, '2-fotos');
  await expect
    .poll(async () => (await list(request, headers)).map(note => note.images.length).sort(), {
      timeout: 30_000,
    })
    .toEqual([0, 2]);

  await page.goto('/notes?group=inbox');
  await expect(page.getByText('Pan de masa madre')).toBeVisible();
  await shot(page, '3-bandeja');
  await page.getByRole('button', { name: 'Recordar: Pan de masa madre' }).click();
  await shot(page, '4-recordar');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Tirar: Pan de masa madre' }).click();
  await expect.poll(async () => (await list(request, headers)).length).toBe(1);
  expect(blocked).toEqual([]);
});

test('sin red, lo compartido y lo escrito esperan en el teléfono y suben una sola vez', async ({
  page,
  context,
  request,
}) => {
  await asInstalled(context);
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  await enter(page, user);

  await context.setOffline(true);
  await shareTo(page, { text: 'Leído en el metro' }, [300]);
  await expect(page.getByText('Guardado en este dispositivo').first()).toBeVisible();
  await shot(page, '5-sin-red');
  await page.goto('/quick?list=1');
  await page.getByRole('textbox', { name: 'Texto' }).fill('Pan\nLeche');
  await shot(page, '6-lista-rapida');
  await page.getByRole('button', { name: 'Volver' }).click();
  await expect(page.getByText('Lista rápida')).toBeVisible();
  await expect(page.getByText('Leído en el metro')).toBeVisible();
  await shot(page, '7-bandeja-sin-red');

  await context.setOffline(false);
  await expect
    .poll(
      async () =>
        (await list(request, headers))
          .map(note => [note.title || note.content, note.inbox, note.images.length])
          .sort(),
      { timeout: 45_000 }
    )
    .toEqual([
      ['Leído en el metro', true, 1],
      ['Lista rápida', true, 0],
    ]);
});

test('en el navegador se pregunta antes: otra web pudo mandarlo', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  await loginUI(page, user);
  await page.goto('/phone');
  await page.getByRole('switch', { name: /Guardar mis notas aquí/ }).click();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  await shareTo(page, { text: 'Compra esto ya' });
  await expect(page.getByText('¿Guardar esto en la bandeja?')).toBeVisible();
  await shot(page, '8-pregunta');
  await page.getByRole('button', { name: 'Tirar', exact: true }).click();
  await expect(page).toHaveURL(/group=inbox/);
  expect(await list(request, headers)).toEqual([]);

  await page.goto('/quick-capture');
  await expect(page.getByRole('button', { name: 'Instalar' })).toBeVisible();
  await shot(page, '9-captura-rapida');
  expect(context.pages()).toHaveLength(1);
});

test.describe('sin el service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('lo compartido no se guarda y se dice, pese lo que pese', async ({ page, request }) => {
    const user = await createUser(request);
    await loginUI(page, user);
    await shareTo(page, { text: 'Hola' });
    await expect(page).toHaveURL(/\/capture\?lost=1$/);
    await expect(page.getByText('No ha llegado')).toBeVisible();
    await shot(page, '10-no-ha-llegado');

    // Más de lo que nginx deja pasar.
    await page.goto('/notes');
    // Salir de una página que aún renueva la sesión la pierde: pasa igual al recargar dos veces
    // seguidas y no es cosa de compartir.
    await page.waitForLoadState('networkidle');
    await shareTo(page, { text: 'a'.repeat(3 * 1024 * 1024) });
    await expect(page.getByText('No ha llegado')).toBeVisible();
  });
});
