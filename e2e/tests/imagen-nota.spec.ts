import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { Color, png } from '../helpers/images';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

async function noteWithUI(page: Page, request: APIRequestContext) {
  const user = await createUser(request);
  const token = await apiToken(request, user);
  const created = await request.post('/api/notes', {
    data: { title: 'Nota con imagen', content: 'Imagen e2e' },
    headers: auth(token),
  });
  expect(created.status()).toBe(201);
  const note = (await created.json()).note;
  await loginUI(page, user);
  return { note, card: page.locator(`.note-card[data-note-id="${note.id}"]`) };
}

// Sube una imagen por el input de la tarjeta y espera a que la nota la guarde
async function upload(page: Page, noteId: string, color: Color) {
  const uploaded = page.waitForResponse(r => r.url().endsWith('/api/notes/upload-image'));
  const saved = page.waitForResponse(
    r => r.url().endsWith(`/api/notes/${noteId}`) && r.request().method() === 'PUT'
  );
  await page.locator(`#image-input-${noteId}`).setInputFiles(png(color));
  const uploadResponse = await uploaded;
  expect(uploadResponse.ok()).toBe(true);
  expect((await saved).ok()).toBe(true);
  return (await uploadResponse.json()).data.imageUrl as string;
}

test('imagen de nota: subir, ver, sustituir y borrar', async ({ page, request }) => {
  const { note, card } = await noteWithUI(page, request);

  const red = await upload(page, note.id, 'rojo');
  const image = card.locator('img.note-image');
  await expect(image).toHaveClass(/loaded/);
  const served = await request.get(red);
  expect(served.status()).toBe(200);
  expect((await served.body()).length).toBe(png('rojo').buffer.length);

  // Sustituir: borrar la roja y subir la azul
  await card.getByTitle('Eliminar imagen').click();
  await expect(image).toHaveCount(0);
  const blue = await upload(page, note.id, 'azul');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', new RegExp(`${path.basename(blue)}$`));
  expect((await request.get(blue)).status()).toBe(200);

  // Borrar
  const saved = page.waitForResponse(
    r => r.url().endsWith(`/api/notes/${note.id}`) && r.request().method() === 'PUT'
  );
  await card.getByTitle('Eliminar imagen').click();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(card).toBeVisible();
  await expect(image).toHaveCount(0);
});

test('imagen de nota que sobrevive a recrear los contenedores', async ({ page, request }) => {
  const { note, card } = await noteWithUI(page, request);
  const green = await upload(page, note.id, 'verde');
  await expect(card.locator('img.note-image')).toHaveClass(/loaded/);
  const served = await request.get(green);
  expect(served.status()).toBe(200);
  const size = (await served.body()).length;
  expect(size).toBe(png('verde').buffer.length);

  // Lo lee tras-recrear.spec.ts; fuera de test-results/, que Playwright vacía en cada ejecución
  const dir = path.join(__dirname, '..', 'estado');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'antes.json'), JSON.stringify({ url: green, size }));
});
