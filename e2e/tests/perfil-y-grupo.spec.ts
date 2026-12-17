import { test, expect } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI, apiToken, auth } from '../helpers/users';
import { png } from '../helpers/images';
test('imagen de perfil desde Ajustes con URL bajo API_URL', async ({ page, context }) => {
  const f = mediaFixture('legacy-profile');
  await loginUI(page, f.owner);
  await page.goto('/settings');
  const saved = page.waitForResponse(
    r => r.url().endsWith('/account/attachments') && r.request().method() === 'POST'
  );
  await page.locator('#profile-image-input').setInputFiles(png('rojo'));
  const r = await saved;
  expect(r.status()).toBe(200);
  const a = (await r.json()).items[0];
  await expect(page.locator('img.profile-image')).toHaveAttribute('src', a.url);
  expect((await context.request.get(a.url)).status()).toBe(200);
  expect((await context.request.get(f.profile)).status()).toBe(404);
});
test('imagen de nota de grupo con URL bajo API_URL', async ({ request }) => {
  const f = mediaFixture('legacy-group'),
    token = await apiToken(request, f.owner);
  const upload = await request.post(`/api/user-groups/${f.group}/notes/upload-image`, {
    multipart: { image: png('azul') },
    headers: auth(token),
  });
  expect(upload.status()).toBe(201);
  const id = (await upload.json()).attachment.id;
  const added = await request.post(`/api/user-groups/${f.group}/notes/${f.groupNote}/attachments`, {
    headers: auth(token),
    data: { attachmentId: id },
  });
  expect(added.status()).toBe(200);
  const a = (await added.json()).items.find((x: { id: string }) => x.id === id);
  expect(a.url).toMatch(/^\/api\/media\/group-notes\//);
  expect((await request.get(a.url)).status()).toBe(200);
});
