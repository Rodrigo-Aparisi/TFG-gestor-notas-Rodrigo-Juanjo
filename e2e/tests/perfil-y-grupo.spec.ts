import { expect, test } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI, apiToken, auth } from '../helpers/users';
import { png } from '../helpers/images';
test('imagen de perfil desde Ajustes con URL bajo API_URL', async ({ page, context }) => {
  const f = mediaFixture('legacy-profile');
  await loginUI(page, f.owner);
  await page.goto('/settings');
  const response = page.waitForResponse(r => r.url().endsWith('/api/account/upload-profile-image'));
  await page.locator('#profile-image-input').setInputFiles(png('rojo'));
  expect((await response).status()).toBe(409);
  await expect(page.locator('img.profile-image')).toHaveAttribute('src', f.profile);
  expect((await context.request.get(f.profile)).status()).toBe(200);
});
test('imagen de nota de grupo con URL bajo API_URL', async ({ request }) => {
  const f = mediaFixture('legacy-group'),
    token = await apiToken(request, f.owner);
  const upload = await request.post(`/api/user-groups/${f.group}/notes/upload-image`, {
    multipart: { image: png('azul') },
    headers: auth(token),
  });
  expect(upload.status()).toBe(409);
  const notes = await request.get(`/api/user-groups/${f.group}/notes`, { headers: auth(token) });
  expect((await notes.json()).notes[0].attachments[0].url).toBe(f.groupUrl);
  const served = await request.get(f.groupUrl);
  expect(served.status()).toBe(200);
  expect((await served.body()).length).toBe(f.size);
});
