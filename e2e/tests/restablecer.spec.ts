import { expect, test } from '@playwright/test';
import { latestMailTo } from '../helpers/mailpit';
import { apiToken, createUser } from '../helpers/users';

test('restablecer la contraseña con el enlace del correo', async ({ page, request }) => {
  const user = await createUser(request);

  await page.goto('/forgot-password');
  await page.getByPlaceholder('Ingresa tu correo electrónico').fill(user.email);
  const requested = page.waitForResponse(r => r.url().endsWith('/api/password/request-reset'));
  await page.locator('.recovery-button').click();
  expect((await requested).ok()).toBe(true);

  const mail = await latestMailTo(user.email);
  const body = mail.Text || mail.HTML.replace(/&amp;/g, '&');
  const link = body.match(/https?:\/\/[^\s"'<>]*\/reset-password#token=[^\s"'<>]+/)?.[0];
  expect(link, 'enlace de restablecimiento en el correo').toBeTruthy();

  const newPassword = 'Nueva-clave-2B';
  await page.goto(link!);
  await page.getByPlaceholder('Ingresa tu nueva contraseña').fill(newPassword);
  await page.getByPlaceholder('Confirma tu nueva contraseña').fill(newPassword);
  await page.locator('.recovery-button').click();
  await expect(page).toHaveURL(/\/login$/);

  expect(await apiToken(request, { ...user, password: newPassword })).toBeTruthy();
});
