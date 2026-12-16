import { expect, test } from '@playwright/test';
import { apiToken, newUserData } from '../helpers/users';

test('registro por el formulario y login con la cuenta nueva', async ({ page, request }) => {
  const user = newUserData();
  await page.goto('/login');
  await page.locator('.form-box.login').getByRole('button', { name: 'Regístrate' }).click();
  const form = page.locator('.form-box.register');
  await form.locator('input[name="username"]').fill(user.username);
  await form.locator('input[name="email"]').fill(user.email);
  await form.locator('input[name="password"]').fill(user.password);
  const registered = page.waitForResponse(r => r.url().endsWith('/api/auth/register'));
  await form.getByRole('button', { name: 'Registrarse' }).click();
  expect((await registered).status()).toBe(201);
  await expect(page.locator('.success-message')).toHaveText('Registro exitoso');
  expect(await apiToken(request, user)).toBeTruthy();
});
