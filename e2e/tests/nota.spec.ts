import { expect, test } from '@playwright/test';
import {
  cardMenu,
  cardOf,
  closeNote,
  contentOf,
  expectContent,
  newNoteButton,
  openNote,
  titleOf,
} from '../helpers/notes';
import { createUser, loginUI } from '../helpers/users';

test('nota: crear, editar, borrar y deshacer', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);

  // Crear: se guarda sola, sin botón de crear
  const title = `Nota e2e ${Date.now()}`;
  const created = page.waitForResponse(
    r => r.url().endsWith('/api/notes') && r.request().method() === 'POST'
  );
  await newNoteButton(page).click();
  await expect(contentOf(page)).toBeFocused();
  await contentOf(page).fill('Contenido inicial');
  await titleOf(page).fill(title);
  const createdResponse = await created;
  expect(createdResponse.status()).toBe(201);
  const note = (await createdResponse.json()).note;
  await expect(page).toHaveURL(new RegExp(`note=${note.id}$`));
  await closeNote(page);
  const card = cardOf(page, note.id);
  await expect(card).toContainText(title);
  await expect(card).toContainText('Contenido inicial');

  // Editar: se guarda sin salir del campo
  await openNote(page, note.id);
  const updated = page.waitForResponse(
    r => r.url().endsWith(`/api/notes/${note.id}`) && r.request().method() === 'PUT'
  );
  await contentOf(page).fill('Contenido editado');
  expect((await updated).status()).toBe(200);
  await page.reload();
  await expectContent(page, 'Contenido editado');
  await closeNote(page);

  // Borrar no pregunta: va a la papelera y se puede deshacer
  const remove = async () => {
    const deleted = page.waitForResponse(r => r.url().endsWith('/api/notes/trash'));
    await cardMenu(card, 'Mover a la papelera');
    expect((await deleted).status()).toBe(200);
    await expect(card).toHaveCount(0);
  };
  await remove();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(card).toContainText('Contenido editado');
  await remove();
  await page.reload();
  await expect(newNoteButton(page)).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('una nota sin título enseña su primera línea', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await newNoteButton(page).click();
  await contentOf(page).fill('Comprar pan\nLeche');
  await closeNote(page);
  const card = page.locator('.note-card');
  await expect(card.locator('.note-open')).toHaveText('Comprar pan');
  await page.reload();
  await expect(card.locator('.note-open')).toHaveText('Comprar pan');
});

test('una nota nueva que se cierra vacía no se crea', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await newNoteButton(page).click();
  await expect(contentOf(page)).toBeFocused();
  await page.goBack();
  await expect(contentOf(page)).toHaveCount(0);
  await page.reload();
  await expect(newNoteButton(page)).toBeVisible();
  await expect(page.locator('.note-card')).toHaveCount(0);
});
