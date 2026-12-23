import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, Page } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI } from '../helpers/users';
import { png } from '../helpers/images';
import { cardOf, imageInput, openNote } from '../helpers/notes';
async function add(page: Page, note: string) {
  const saved = page.waitForResponse(
    r => r.url().endsWith(`/notes/${note}/attachments`) && r.request().method() === 'POST'
  );
  await imageInput(page).setInputFiles(png('azul'));
  const r = await saved;
  expect(r.status()).toBe(200);
  return (await r.json()).items.at(-1) as { id: string; url: string };
}
test('imagen de nota: subir, ver, sustituir y borrar', async ({ page, context, request }) => {
  const f = mediaFixture('legacy-note');
  await loginUI(page, f.owner);
  const editor = await openNote(page, f.note);
  for (let i = 0; i < 2; i++) {
    const a = await add(page, f.note);
    await expect(editor.locator(`img[src="${a.url}"]`)).toHaveClass(/loaded/);
    expect((await context.request.get(a.url)).status()).toBe(200);
    expect((await request.get(a.url)).status()).toBe(401);
    const removed = page.waitForResponse(
      r => r.url().endsWith('/attachments/' + a.id) && r.request().method() === 'DELETE'
    );
    await editor.getByTitle('Eliminar imagen').last().click();
    expect((await removed).status()).toBe(204);
    expect((await context.request.get(a.url)).status()).toBe(404);
  }
  await page.reload();
  await expect(cardOf(page, f.note).locator('img')).toHaveAttribute('src', f.url);
});
test('imagen de nota que sobrevive a recrear los contenedores', async ({ page, context }) => {
  const f = mediaFixture('persist');
  await loginUI(page, f.owner);
  await openNote(page, f.note);
  const a = await add(page, f.note);
  const served = await context.request.get(a.url);
  expect(served.status()).toBe(200);
  const size = (await served.body()).length;
  const dir = path.join(__dirname, '../estado');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'antes.json'),
    JSON.stringify({ fixture: 'persist', url: a.url, size })
  );
});
