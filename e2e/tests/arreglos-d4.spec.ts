import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';
import { cardMenu, editorOf } from '../helpers/notes';
import { navLink } from '../helpers/navigation';

async function createNote(request: APIRequestContext, user: TestUser, title: string) {
  const response = await request.post('/api/notes', {
    data: { title, content: 'Texto de la nota\n'.repeat(8) },
    headers: auth(await apiToken(request, user)),
  });
  expect(response.status()).toBe(201);
  return (await response.json()).note as { id: string };
}

async function createReminder(request: APIRequestContext, user: TestUser, title: string) {
  const response = await request.post('/api/reminders', {
    data: { title, dateTime: new Date(Date.now() + 864e5).toISOString() },
    headers: auth(await apiToken(request, user)),
  });
  expect(response.status()).toBe(201);
}

const card = (page: Page, id: string) => page.locator(`.note-card[data-note-id="${id}"]`);

const scrolled = (page: Page) =>
  page.evaluate(() => Math.max(document.body.scrollTop, document.documentElement.scrollTop));

test('la ventana de compartir se usa sin abrir la nota en grande', async ({ page, request }) => {
  const user = await createUser(request);
  const { id } = await createNote(request, user, 'Para compartir');
  await loginUI(page, user);
  await cardMenu(card(page, id), 'Compartir');
  const panel = page.getByRole('dialog', { name: 'Compartir nota' });
  await panel.locator('input').first().click();
  await expect(panel).toBeVisible();
  await expect(editorOf(page)).toHaveCount(0);
});

for (const [link, heading] of [
  ['Compartido', 'Compartido'],
  ['Recordatorios', 'Recordatorios'],
]) {
  test(`${link} abre la página desde arriba`, async ({ page, request }) => {
    const user = await createUser(request);
    for (let i = 0; i < 12; i++) await createNote(request, user, `Nota ${i}`);
    for (let i = 0; i < 6; i++) await createReminder(request, user, `Recordatorio ${i}`);
    // Ventana baja: la página de destino también tiene desplazamiento
    await page.setViewportSize({ width: 1280, height: 400 });
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(12);
    await page.mouse.move(640, 300);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(50);

    await navLink(page, link).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => Math.max(document.body.scrollHeight, document.body.clientHeight))
      )
      .toBeGreaterThan(450);
    expect(await scrolled(page)).toBe(0);
  });
}

test('Compartido vacío cabe en la pantalla y deja crear el primero', async ({ page, request }) => {
  await loginUI(page, await createUser(request));
  await page.goto('/groups');
  await expect(page.getByText(/^No hay grupos para mostrar/)).toBeVisible();
  await expect(page.getByText('No tienes notas compartidas')).toBeVisible();
  const extra = await page.evaluate(() =>
    Math.max(
      ...[document.body, document.documentElement].map(el => el.scrollHeight - el.clientHeight)
    )
  );
  expect(extra).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'Crear grupo' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Editar datos no intenta guardar', async ({ page, request }) => {
  await loginUI(page, await createUser(request));
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Editar datos' }).click();
  const username = page.getByLabel('Nombre de usuario');
  await username.press('End');
  await username.pressSequentially('nuevo', { delay: 60 });
  // Sin esperas: el aviso se va solo a los pocos segundos y la prueba no lo vería
  expect(await page.getByText(/Debes introducir tu contraseña actual/).count()).toBe(0);
  await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeVisible();
});

test('una nota marcada vuelve de la papelera sin marcar', async ({ page, request }) => {
  const user = await createUser(request);
  const { id } = await createNote(request, user, 'Marcada');
  await loginUI(page, user);
  await cardMenu(card(page, id), 'Seleccionar varias');
  await expect(card(page, id)).toHaveClass(/marked/);
  const headers = auth(await apiToken(request, user));
  // Espera a que el servidor tenga la marca antes de borrar
  await expect
    .poll(async () => {
      const { notes } = await (await request.get('/api/notes', { headers })).json();
      return notes.find((n: { id: string }) => n.id === id).is_marked;
    })
    .toBe(true);
  expect((await request.delete(`/api/notes/${id}`, { headers })).ok()).toBe(true);
  await page.goto('/trash');
  await page
    .locator('.trash-note-card')
    .getByRole('button', { name: /restaurar/i })
    .click();
  await expect(page.locator('.trash-note-card')).toHaveCount(0);
  await page.goto('/notes');
  await expect(card(page, id)).toBeVisible();
  await expect(card(page, id)).not.toHaveClass(/marked/);
  await expect(page.locator('.bulk-actions-menu')).toHaveCount(0);
});

test('una carpeta vacía dice que no tiene notas', async ({ page, request }) => {
  const user = await createUser(request);
  const { id } = await createNote(request, user, 'La del grupo');
  const headers = auth(await apiToken(request, user));
  const group = { name: 'Casa', color: '#4caf50', noteIds: [id] };
  expect((await request.post('/api/groups', { data: group, headers })).ok()).toBe(true);
  expect((await request.delete(`/api/notes/${id}`, { headers })).ok()).toBe(true);
  await loginUI(page, user);
  await expect(page.getByText('Crea la primera con el botón Nueva nota.')).toBeVisible();
  await navLink(page, 'Casa').click();
  await expect(page.getByText('Esta carpeta no tiene notas')).toBeVisible();
  await expect(page.getByText('Crea la primera con el botón Nueva nota.')).toHaveCount(0);
});
