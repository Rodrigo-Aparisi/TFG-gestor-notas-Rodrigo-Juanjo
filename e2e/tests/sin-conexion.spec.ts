import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APIRequestContext, BrowserContext, expect, Page, test } from '@playwright/test';
import {
  cardOf,
  closeNote,
  contentOf,
  editorOf,
  newNoteButton,
  openNote,
  titleOf,
} from '../helpers/notes';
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
  version: string;
}

type Headers = ReturnType<typeof auth>;

const create = async (request: APIRequestContext, headers: Headers, title: string, text: string) =>
  (await (await request.post('/api/notes', { headers, data: { title, content: text } })).json())
    .note as Note;

async function list(request: APIRequestContext, headers: Headers): Promise<Note[]> {
  const response = await request.get('/api/notes', { headers });
  expect(response.status()).toBe(200);
  const body = await response.json();
  return body.notes ?? body;
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `test-results/capturas-sin-conexion/${name}.png` });

/** Lo que la política de seguridad de la web no ha dejado hacer. */
function blockedBy(context: BrowserContext): string[] {
  const blocked: string[] = [];
  context.on('console', message => {
    if (message.text().includes('Content Security Policy')) blocked.push(message.text());
  });
  return blocked;
}

const copySwitch = (page: Page) => page.getByRole('switch', { name: /Guardar mis notas aquí/ });

/** Entra, guarda la copia y espera a que la app esté entera en el teléfono. */
async function keepHere(page: Page, user: TestUser) {
  await loginUI(page, user);
  await page.goto('/phone');
  await copySwitch(page).click();
  await expect(copySwitch(page)).toBeChecked();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.goto('/notes');
  await expect(newNoteButton(page)).toBeVisible();
}

/**
 * El navegador pide /sw.js por su cuenta y Playwright no puede cambiar la respuesta: lo cambia el
 * Caddy de las pruebas, que con esta cookie sirve el fichero de e2e/sw.
 */
const serveInstead = (context: BrowserContext, file: 'nueva' | 'retirada') =>
  context.addCookies([
    { name: 'e2e-sw', value: file, domain: 'localhost', path: '/', secure: true, httpOnly: true },
  ]);

const strip = (page: Page) => page.locator('.phone-strip');

test('sin red la app abre, guarda lo escrito aunque se cierre y al volver lo sube una sola vez', async ({
  page,
  context,
  request,
}) => {
  const blocked = blockedBy(context);
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const list1 = await create(request, headers, 'Compra', 'Pan\nLeche');
  await create(request, headers, 'Viaje', 'Billetes de tren');
  await keepHere(page, user);
  await expect(cardOf(page, list1.id)).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(cardOf(page, list1.id)).toBeVisible();
  await expect(strip(page)).toContainText('Sin conexión');

  await openNote(page, list1.id);
  await contentOf(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nHuevos');
  await expect(editorOf(page)).toContainText('Guardado en este dispositivo');
  await shot(page, '1-editor');
  await closeNote(page);
  await newNoteButton(page).click();
  await titleOf(page).fill('Idea en el metro');
  await contentOf(page).click();
  await page.keyboard.type('Escrita sin red');
  // Cerrar sin esperar al guardado automático: nada de lo escrito se pierde.
  await page.close({ runBeforeUnload: true });

  const again = await context.newPage();
  await again.goto('/notes');
  await expect(again.getByText('Idea en el metro')).toBeVisible();
  await expect(again.getByText('Escrita sin red')).toBeVisible();
  await expect(cardOf(again, list1.id)).toContainText('Huevos');
  await expect(again.getByText('Por subir', { exact: true })).toHaveCount(2);
  await shot(again, '2-notas');
  await strip(again).click();
  await expect(again.getByRole('dialog', { name: 'Por subir' })).toBeVisible();
  await shot(again, '3-cola');
  await again.keyboard.press('Escape');
  await again.goto('/reminders');
  await expect(again.getByText('Sin conexión').first()).toBeVisible();
  await shot(again, '4-recordatorios');
  await again.goto('/groups');
  await expect(again.getByText('Sin conexión').first()).toBeVisible();
  await shot(again, '5-compartido');
  await again.goto('/phone');
  await expect(copySwitch(again)).toBeChecked();
  await shot(again, '6-telefono');
  await again.goto('/notes');
  await expect(again.getByText('Por subir', { exact: true })).toHaveCount(2);

  await context.setOffline(false);
  await expect(again.getByText('Por subir', { exact: true })).toHaveCount(0, { timeout: 45_000 });
  await expect(strip(again)).toHaveCount(0);
  // La nota nueva sube en dos pasos (el alta y luego el texto): se espera a que llegue todo.
  await expect
    .poll(async () =>
      (await list(request, headers)).map(note => `${note.title}: ${note.content}`).sort()
    )
    .toEqual([
      'Compra: Pan\nLeche\nHuevos',
      'Idea en el metro: Escrita sin red',
      'Viaje: Billetes de tren',
    ]);
  const saved = await list(request, headers);
  expect(saved.find(note => note.id === list1.id)?.content).toBe('Pan\nLeche\nHuevos');
  expect(blocked).toEqual([]);
});

test('si la nota cambió también en el ordenador se ven las dos y no se pierde ninguna', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const note = await create(request, headers, 'Compra', 'Pan\nLeche');
  await keepHere(page, user);
  await context.setOffline(true);
  await openNote(page, note.id);
  await contentOf(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\nHuevos');
  await expect(editorOf(page)).toContainText('Guardado en este dispositivo');
  await closeNote(page);
  const edited = await request.put(`/api/notes/${note.id}`, {
    headers,
    data: { content: 'Pan\nLeche\nQueso', version: note.version },
  });
  expect(edited.status()).toBe(200);

  await context.setOffline(false);
  await expect(strip(page)).toContainText('Una nota cambió en dos sitios', { timeout: 45_000 });
  await shot(page, '7-aviso-dos-sitios');
  await strip(page).click();
  await expect(page.getByRole('button', { name: 'Guardar las dos' })).toBeVisible();
  await shot(page, '8-dos-sitios');
  await page.getByRole('button', { name: 'Guardar las dos' }).click();
  await expect
    .poll(async () => (await list(request, headers)).map(item => item.content).sort())
    .toEqual(['Pan\nLeche\nHuevos', 'Pan\nLeche\nQueso']);
});

test('la versión nueva espera a «Actualizar», y borrar la copia no deja nada en el teléfono', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await create(request, auth(await apiToken(request, user)), 'Compra', 'Pan');
  await keepHere(page, user);

  const current = await (await request.get('/sw.js')).text();
  const other = join(__dirname, '../sw/nueva.js');
  writeFileSync(other, `${current}\n// otra versión`);
  await serveInstead(context, 'nueva');
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update();
  });
  const update = page.getByRole('button', { name: 'Actualizar' });
  await expect(update).toBeVisible();
  await shot(page, '9-actualizar');
  const loaded = page.waitForEvent('load');
  await update.click();
  await loaded;
  await expect(newNoteButton(page)).toBeVisible();
  await expect(update).toHaveCount(0);

  await page.goto('/phone');
  await copySwitch(page).click();
  await page.getByRole('button', { name: 'Borrar la copia' }).click();
  await expect(copySwitch(page)).not.toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(async () => ({
        apps: (await navigator.serviceWorker.getRegistrations()).length,
        files: (await caches.keys()).length,
        copies: (await indexedDB.databases()).map(({ name }) => name),
      }))
    )
    .toEqual({ apps: 0, files: 0, copies: [] });
  rmSync(other);
});

test('al volver a una web anterior, la app guardada se retira y lo escrito sigue en el teléfono', async ({
  page,
  context,
  request,
}) => {
  await keepHere(page, await createUser(request));
  // e2e/sw/retirada.js es frontend/sw/retirada.js: lo copia scripts/e2e.sh.
  await serveInstead(context, 'retirada');
  // Hasta que se retira, el teléfono sigue abriendo la app que tiene guardada.
  await page.evaluate(() => {
    void navigator.serviceWorker.getRegistration().then(found => found?.update());
  });
  await expect(page.getByRole('heading', { name: 'Web anterior' })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => ({
        apps: (await navigator.serviceWorker.getRegistrations()).length,
        files: (await caches.keys()).length,
        copies: (await indexedDB.databases()).length,
      }))
    )
    .toEqual({ apps: 0, files: 0, copies: 1 });
});
