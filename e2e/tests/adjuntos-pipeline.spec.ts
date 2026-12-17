import { test, expect, Page } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI, apiToken, auth } from '../helpers/users';
import { png } from '../helpers/images';
async function openNote(page: Page, label: string) {
  const f = mediaFixture(label);
  await loginUI(page, f.owner);
  return { f, card: page.locator(`.note-card[data-note-id="${f.note}"]`) };
}
async function upload(page: Page, note: string) {
  const saved = page.waitForResponse(
    r => r.url().endsWith(`/notes/${note}/attachments`) && r.request().method() === 'POST'
  );
  await page.locator('#image-input-' + note).setInputFiles(png('azul'));
  const r = await saved;
  expect(r.status()).toBe(200);
  return (await r.json()).items.at(-1) as { id: string; url: string };
}
test('B12 personal añade y quita por id con denegación inmediata', async ({ page }) => {
  const { f, card } = await openNote(page, 'b12-note');
  const a = await upload(page, f.note);
  await expect(card.locator(`img[src="${a.url}"]`)).toBeVisible();
  const removed = page.waitForResponse(
    r => r.url().endsWith('/attachments/' + a.id) && r.request().method() === 'DELETE'
  );
  await card.getByTitle('Eliminar imagen').last().click();
  expect((await removed).status()).toBe(204);
  expect((await page.request.get(a.url)).status()).toBe(404);
  await page.reload();
  await expect(card.locator(`img[src="${a.url}"]`)).toHaveCount(0);
});
test('B12 grupo añade y quita desde su contexto', async ({ page }) => {
  const f = mediaFixture('b12-group');
  await loginUI(page, f.owner);
  await page.goto('/groups');
  await page.getByText('b12-group', { exact: true }).click();
  const card = page.locator(`[data-note-id="${f.groupNote}"]`).first();
  const saved = page.waitForResponse(
    r => r.url().endsWith(`/notes/${f.groupNote}/attachments`) && r.request().method() === 'POST'
  );
  await card.locator('input[type="file"]').setInputFiles(png('verde'));
  const a = (await (await saved).json()).items.at(-1);
  await expect(card.locator(`img[src="${a.url}"]`)).toBeVisible();
  await card.getByTitle('Eliminar imagen').last().click();
  await expect(card.locator(`img[src="${a.url}"]`)).toHaveCount(0);
  expect((await page.request.get(a.url)).status()).toBe(404);
});
test('B12 perfil reemplaza y permite quitar', async ({ page }) => {
  const f = mediaFixture('b12-profile');
  await loginUI(page, f.owner);
  await page.goto('/settings');
  const saved = page.waitForResponse(
    r => r.url().endsWith('/account/attachments') && r.request().method() === 'POST'
  );
  await page.locator('#profile-image-input').setInputFiles(png('rojo'));
  const a = (await (await saved).json()).items[0];
  await expect(page.locator('img.profile-image')).toHaveAttribute('src', a.url);
  expect((await page.request.get(f.profile)).status()).toBe(404);
  await page.getByRole('button', { name: 'Quitar imagen de perfil' }).click();
  await expect(page.locator('img.profile-image')).toHaveCount(0);
  expect((await page.request.get(a.url)).status()).toBe(404);
});
test('B12 formato inválido muestra categoría española', async ({ page }) => {
  const { f } = await openNote(page, 'b12-format');
  await page
    .locator('#image-input-' + f.note)
    .setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>') });
  await expect(page.getByText('Formato de imagen inválido', { exact: true })).toBeVisible();
  await page.route('**/api/notes/upload-image*', route =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'ATTACHMENT_TEMPORARY' }),
    })
  );
  await page.locator('#image-input-' + f.note).setInputFiles(png('rojo'));
  await expect(page.getByText('Fallo temporal. Inténtalo de nuevo', { exact: true })).toBeVisible();
});
test('B12 límite de entrada muestra categoría española', async ({ page }) => {
  const { f } = await openNote(page, 'b12-limit');
  await page.locator('#image-input-' + f.note).setInputFiles({
    name: 'synthetic.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(10485761),
  });
  await expect(
    page.getByText('Límite de imagen o adjuntos alcanzado', { exact: true })
  ).toBeVisible();
});
test('B12 sobrecuota permite leer editar texto y borrar', async ({ page }) => {
  const { f, card } = await openNote(page, 'b12-quota');
  await page.locator('#image-input-' + f.note).setInputFiles(png('rojo'));
  await expect(page.getByText('Cuota de almacenamiento agotada', { exact: true })).toBeVisible();
  await expect(card.locator('img').first()).toBeVisible();
  const token = await apiToken(page.request, f.owner);
  expect(
    (
      await page.request.put('/api/notes/' + f.note, {
        headers: auth(token),
        data: { content: 'Texto sobre cuota' },
      })
    ).status()
  ).toBe(200);
  await card.getByTitle('Eliminar imagen').click();
  await expect(card.locator('img.note-image')).toHaveCount(0);
});
test('B12 pendiente vencido se comunica sin repetir renovación', async ({ page }) => {
  const { f } = await openNote(page, 'b12-expired');
  let refreshes = 0;
  page.on('request', r => {
    if (r.url().endsWith('/auth/refresh')) refreshes++;
  });
  await page.route('**/api/notes/' + f.note + '/attachments', async route => {
    if (route.request().method() === 'POST')
      await route.continue({ postData: JSON.stringify({ attachmentId: f.expiredAttachment }) });
    else await route.continue();
  });
  await page.locator('#image-input-' + f.note).setInputFiles(png('verde'));
  await expect(
    page.getByText('La imagen pendiente ha caducado. Vuelve a subirla', { exact: true })
  ).toBeVisible();
  expect(refreshes).toBe(0);
});
