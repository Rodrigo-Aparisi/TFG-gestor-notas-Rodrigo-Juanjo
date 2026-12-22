import { expect, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';

test('nota: crear, editar y borrar', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);

  const title = `Nota e2e ${Date.now()}`;
  const newTitle = page.getByPlaceholder('Añade una nota...');
  await newTitle.click();
  await newTitle.fill(title);
  await page.getByPlaceholder('Contenido de la nota...').fill('Contenido inicial');
  const created = page.waitForResponse(
    r => r.url().endsWith('/api/notes') && r.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Crear Nota' }).click();
  const createdResponse = await created;
  expect(createdResponse.status()).toBe(201);
  const note = (await createdResponse.json()).note;
  const card = page.locator(`.note-card[data-note-id="${note.id}"]`);
  await expect(card.getByRole('textbox', { name: 'Título de la nota', exact: true })).toHaveValue(
    title
  );

  // Editar: se guarda al salir del campo
  await card
    .getByRole('textbox', { name: 'Contenido de la nota', exact: true })
    .fill('Contenido editado');
  const updated = page.waitForResponse(
    r => r.url().endsWith(`/api/notes/${note.id}`) && r.request().method() === 'PUT'
  );
  await card.getByRole('textbox', { name: 'Contenido de la nota', exact: true }).blur();
  expect((await updated).status()).toBe(200);
  await page.reload();
  await expect(
    card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
  ).toHaveValue('Contenido editado');

  // Borrar (a la papelera), aceptando la confirmación
  const deleted = page.waitForResponse(
    r => r.url().endsWith(`/api/notes/${note.id}`) && r.request().method() === 'DELETE'
  );
  await card.locator('.delete-button').click();
  await page
    .getByRole('dialog', { name: 'Eliminar nota' })
    .getByRole('button', { name: 'Eliminar', exact: true })
    .click();
  expect((await deleted).status()).toBe(200);
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByPlaceholder('Añade una nota...')).toBeVisible();
  await expect(card).toHaveCount(0);
});
