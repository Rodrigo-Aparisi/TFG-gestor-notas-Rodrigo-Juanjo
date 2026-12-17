import { expect, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';
test('cambiar clave cierra localmente y presenta login sin otro logout', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Editar datos' }).click();
  await page.locator('form input[name="currentPassword"]:visible').fill(user.password);
  await page.locator('input[name="newPassword"]').fill('Nueva-e2e-2B');
  await page.locator('input[name="confirmNewPassword"]').fill('Nueva-e2e-2B');
  let logouts = 0;
  page.on('request', r => {
    if (new URL(r.url()).pathname === '/api/auth/logout') logouts++;
  });
  const saved = page.waitForResponse(
    r => r.url().endsWith('/api/account/update') && r.request().method() === 'PUT'
  );
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Contraseña actualizada. Inicia sesión de nuevo.')).toBeVisible();
  expect(logouts).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
  await loginUI(page, { ...user, password: 'Nueva-e2e-2B' });
});
