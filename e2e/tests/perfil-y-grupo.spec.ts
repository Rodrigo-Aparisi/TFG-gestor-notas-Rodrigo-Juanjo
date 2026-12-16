import { expect, test } from '@playwright/test';
import { png } from '../helpers/images';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

// Origen de API_URL en .env.ci (https://localhost:18443/api): las imágenes cuelgan de él
const apiOrigin = () => new URL(test.info().project.use.baseURL!).origin;

test('imagen de perfil desde Ajustes con URL bajo API_URL', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await page.goto('/settings');
  const uploaded = page.waitForResponse(r => r.url().endsWith('/api/account/upload-profile-image'));
  await page.locator('#profile-image-input').setInputFiles(png('rojo'));
  expect((await uploaded).ok()).toBe(true);

  const image = page.locator('img.profile-image');
  await expect(image).toHaveAttribute('src', /\/uploads\/profile-images\//);
  const src = (await image.getAttribute('src'))!;
  expect(src.startsWith(`${apiOrigin()}/uploads/`)).toBe(true);
  expect((await request.get(src)).status()).toBe(200);
});

test('imagen de nota de grupo con URL bajo API_URL', async ({ request }) => {
  const user = await createUser(request);
  const token = await apiToken(request, user);
  const group = await request.post('/api/user-groups', {
    data: { name: `Grupo e2e ${Date.now() % 100000}` },
    headers: auth(token),
  });
  expect(group.status()).toBe(201);
  const { id } = (await group.json()).group;

  const uploaded = await request.post(`/api/user-groups/${id}/notes/upload-image`, {
    multipart: { image: png('azul') },
    headers: auth(token),
  });
  expect(uploaded.ok(), await uploaded.text()).toBe(true);
  const url = (await uploaded.json()).data.imageUrl as string;
  expect(url.startsWith(`${apiOrigin()}/uploads/group-note-images/`)).toBe(true);
  const served = await request.get(url);
  expect(served.status()).toBe(200);
  expect((await served.body()).length).toBe(png('azul').buffer.length);
});
