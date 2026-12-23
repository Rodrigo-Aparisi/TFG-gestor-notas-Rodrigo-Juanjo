import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';
import {
  cardMenu,
  closeNote,
  contentOf,
  editorOf,
  imageInput,
  newNoteButton,
  openNote,
} from '../helpers/notes';
import { png } from '../helpers/images';
import { navBar, navLink } from '../helpers/navigation';

const TABLET = { width: 820, height: 1180 };

async function createNote(request: APIRequestContext, user: TestUser, title: string) {
  const response = await request.post('/api/notes', {
    data: { title, content: 'Texto de la nota' },
    headers: auth(await apiToken(request, user)),
  });
  expect(response.status()).toBe(201);
  return (await response.json()).note as { id: string };
}

const card = (page: Page, id: string) => page.locator(`.note-card[data-note-id="${id}"]`);

// El elemento recibe el clic en el centro y en los dos lados: nada lo tapa ni lo recorta
const reachable = (locator: Locator) =>
  locator.evaluate(el => {
    const box = el.getBoundingClientRect();
    return [box.left + 6, box.left + box.width / 2, box.right - 6].every(x => {
      const hit = document.elementFromPoint(x, box.top + box.height / 2);
      return !!hit && el.contains(hit);
    });
  });

const overflowX = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('cancelar el borrado de notas marcadas compartidas las deja marcadas', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const reader = await createUser(request);
  const notes = [await createNote(request, user, 'Una'), await createNote(request, user, 'Dos')];
  // Sin compartir se van a la papelera sin preguntar, con "Deshacer"
  const shared = await request.post('/api/notes/share', {
    data: { noteId: notes[0].id, recipientUserId: reader.id, canEdit: false, includeImages: false },
    headers: auth(await apiToken(request, user)),
  });
  expect(shared.ok(), await shared.text()).toBe(true);
  await loginUI(page, user);
  await cardMenu(card(page, notes[0].id), 'Seleccionar varias');
  await card(page, notes[1].id).locator('.note-check').click();
  const bulk = page.locator('.bulk-actions-menu');
  await expect(bulk).toContainText('2 notas seleccionadas');

  await bulk.getByRole('button', { name: /eliminar/i }).click();
  await page
    .getByRole('dialog', { name: 'Mover a la papelera' })
    .getByRole('button', { name: 'Cancelar' })
    .click();
  await expect(bulk).toContainText('2 notas seleccionadas');
  for (const { id } of notes) await expect(card(page, id)).toHaveClass(/marked/);
});

test('una nota recibida se abre en grande centrada', async ({ page, request }) => {
  const owner = await createUser(request);
  const editor = await createUser(request);
  const { id } = await createNote(request, owner, 'Para editar');
  const shared = await request.post('/api/notes/share', {
    data: { noteId: id, recipientUserId: editor.id, canEdit: true, includeImages: false },
    headers: auth(await apiToken(request, owner)),
  });
  expect(shared.ok(), await shared.text()).toBe(true);

  await loginUI(page, editor);
  await navLink(page, 'Compartido').click();
  await openNote(page, id);
  const { width, height } = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = (await editorOf(page).boundingBox())!;
      return Math.max(
        Math.abs(box.x + box.width / 2 - width / 2),
        Math.abs(box.y + box.height / 2 - height / 2)
      );
    })
    .toBeLessThan(20);
});

test('compartir se abre entero y a la vista', async ({ page, request }) => {
  const user = await createUser(request);
  const { id } = await createNote(request, user, 'Para compartir');
  await loginUI(page, user);
  await cardMenu(card(page, id), 'Compartir');
  const panel = page.getByRole('dialog', { name: 'Compartir nota' });
  await expect(panel).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => reachable(panel.getByLabel('Nombre de usuario'))).toBe(true);
  await expect.poll(() => reachable(panel.locator('.share-button'))).toBe(true);
});

test('nada tapa las opciones de ordenar', async ({ page, request }) => {
  const user = await createUser(request);
  await createNote(request, user, 'Una');
  await loginUI(page, user);
  await page.getByRole('button', { name: 'Ordenar notas' }).click();
  const options = page.getByRole('menu', { name: 'Ordenar notas' }).getByRole('menuitem');
  await expect(options).toHaveCount(3);
  for (const option of await options.all()) expect(await reachable(option)).toBe(true);
});

test('el color de la carpeta se ve al crearla', async ({ page, request }) => {
  const user = await createUser(request);
  const { id } = await createNote(request, user, 'Una');
  await loginUI(page, user);
  await cardMenu(card(page, id), 'Seleccionar varias');
  await page.locator('.bulk-actions-menu').getByRole('button', { name: 'Nueva carpeta' }).click();
  // La muestra de color es lo que queda dentro del borde y el relleno del campo
  const swatch = await page.locator('.modal-content input[type="color"]').evaluate(el => {
    const style = getComputedStyle(el);
    const px = (value: string) => parseFloat(value) || 0;
    return el.clientHeight - px(style.paddingTop) - px(style.paddingBottom);
  });
  expect(swatch).toBeGreaterThanOrEqual(24);
});

test('en el móvil, una carpeta creada desde la nota la lleva dentro', async ({ page, request }) => {
  const user = await createUser(request);
  const { id } = await createNote(request, user, 'Una');
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUI(page, user);
  await openNote(page, id);
  await editorOf(page).getByRole('button', { name: 'Carpetas', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nueva carpeta' }).click();
  const create = page.getByRole('button', { name: 'Crear carpeta', exact: true });
  expect(await reachable(create)).toBe(true);
  await page.getByLabel('Nombre de la carpeta').fill('Viajes');
  await create.click();
  await expect(create).toHaveCount(0);
  await editorOf(page).getByRole('button', { name: 'Carpetas', exact: true }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Viajes' })).toBeChecked();
});

for (const view of ['tablero', 'lista']) {
  test(`la imagen de una nota abierta desde ${view} se ve y se puede quitar`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const { id } = await createNote(request, user, 'Una');
    await loginUI(page, user);
    if (view === 'lista') await page.getByRole('button', { name: /Ver como lista/ }).click();
    const editor = await openNote(page, id);
    await imageInput(page).setInputFiles(png('azul'));
    const image = editor.locator('.note-editor-images img');
    await expect(image).toHaveClass(/loaded/);
    const box = (await image.boundingBox())!;
    expect(box.width).toBeGreaterThan(20);
    expect(await reachable(image.locator('..'))).toBe(true);
    const remove = editor.getByTitle('Eliminar imagen');
    expect(await reachable(remove)).toBe(true);
    await remove.click();
    await expect(image).toHaveCount(0);
  });
}

test('en el móvil, "Texto sin guardar" no tapa la barra de abajo', async ({ page, request }) => {
  const user = await createUser(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUI(page, user);
  await page.route('**/api/notes', route =>
    route.request().method() === 'POST' ? route.abort() : route.fallback()
  );
  await newNoteButton(page).click();
  await contentOf(page).fill('Algo que no se guarda');
  await closeNote(page);
  await expect(page.getByText('Texto sin guardar')).toBeVisible();
  const items = await navBar(page).locator('a, button').all();
  expect(items.length).toBe(5);
  for (const item of items) expect(await reachable(item)).toBe(true);
});

test('en tableta, Grupos enseña el contenido sin una pantalla vacía antes', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await page.setViewportSize(TABLET);
  await loginUI(page, user);
  await page.goto('/groups');
  const main = page.locator('.groups-main');
  await expect(main).toBeVisible();
  expect((await main.boundingBox())!.y).toBeLessThan(TABLET.height / 2);
});

test('la fecha y la hora de un recordatorio se leen enteras', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await page.goto('/reminders');
  await page.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  await page.getByLabel('Fecha del recordatorio', { exact: true }).fill('2030-12-22');
  await page.getByLabel('Incluir hora').check();
  for (const id of ['Fecha del recordatorio', 'Hora del recordatorio']) {
    // Lo que falta para el ancho que pide el propio campo con su letra y su relleno
    const missing = await page.getByLabel(id, { exact: true }).evaluate((el: HTMLInputElement) => {
      const copy = el.cloneNode(true) as HTMLInputElement;
      copy.removeAttribute('id');
      copy.style.cssText =
        'position:absolute;width:max-content;min-width:0;max-width:none;flex:none';
      el.parentElement!.append(copy);
      const wanted = copy.offsetWidth;
      copy.remove();
      return wanted - el.offsetWidth;
    });
    expect(missing, id).toBeLessThanOrEqual(0);
  }
});

test('de tableta a escritorio nada se sale por la derecha y el nombre no se corta a medias', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await createNote(request, user, 'Una');
  await loginUI(page, user);
  for (const [path, width] of [
    ['/notes', TABLET.width],
    ['/reminders', TABLET.width],
    ['/notes', 1201],
  ] as const) {
    await page.setViewportSize({ ...TABLET, width });
    await page.goto(path);
    const menu = page.locator('.sidebar-account');
    await expect(menu).toBeVisible();
    expect(await overflowX(page), path).toBeLessThanOrEqual(0);
    const box = (await menu.boundingBox())!;
    expect(box.x + box.width, path).toBeLessThanOrEqual(width);
    // Si el nombre no cabe, acaba en puntos suspensivos
    const cut = await page.locator('.user-name').evaluate(el => {
      const style = getComputedStyle(el);
      return el.scrollWidth > el.clientWidth && style.textOverflow !== 'ellipsis';
    });
    expect(cut, path).toBe(false);
  }
});

test('al borrar la cuenta se dice que se ha borrado', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await page.goto('/settings');
  await page.getByLabel('Contraseña actual para la baja').fill(user.password);
  await page.getByRole('button', { name: 'Revisar baja de cuenta' }).click();
  await page.getByLabel('Escribe ELIMINAR').fill('ELIMINAR');
  await page.getByRole('button', { name: 'Confirmar baja de cuenta' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('status')).toContainText('Tu cuenta se ha eliminado.');
});
