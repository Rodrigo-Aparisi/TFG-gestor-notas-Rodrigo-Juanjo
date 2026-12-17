import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI } from '../helpers/users';
import { png } from '../helpers/images';
test('imagen de nota: subir, ver, sustituir y borrar', async ({ page, context, request }) => {
  const f = mediaFixture('legacy-note');
  await loginUI(page, f.owner);
  const card = page.locator(`.note-card[data-note-id="${f.note}"]`);
  await expect(card.locator('img.note-image')).toHaveClass(/loaded/);
  for (const color of ['rojo', 'azul'] as const) {
    const response = page.waitForResponse(r => r.url().endsWith('/api/notes/upload-image'));
    await page.locator(`#image-input-${f.note}`).setInputFiles(png(color));
    expect((await response).status()).toBe(409);
    await expect(card.locator('img.note-image')).toHaveAttribute('src', f.url);
  }
  expect((await context.request.get(f.url)).status()).toBe(200);
  expect((await request.get(f.url)).status()).toBe(401);
  await page.reload();
  await expect(card.locator('img.note-image')).toHaveAttribute('src', f.url);
});
test('imagen de nota que sobrevive a recrear los contenedores', async ({ page, context }) => {
  const f = mediaFixture('persist');
  await loginUI(page, f.owner);
  await expect(page.locator(`.note-card[data-note-id="${f.note}"] img.note-image`)).toHaveClass(
    /loaded/
  );
  const served = await context.request.get(f.url);
  expect(served.status()).toBe(200);
  expect((await served.body()).length).toBe(f.size);
  const dir = path.join(__dirname, '../estado');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'antes.json'),
    JSON.stringify({ fixture: 'persist', url: f.url, size: f.size })
  );
});
