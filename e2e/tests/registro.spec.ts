import { expect, test } from '@playwright/test';
import { apiToken, newUserData } from '../helpers/users';

test('de "Comenzar ahora" a las notas, con la cuenta recién creada', async ({ page, request }) => {
  const user = newUserData();
  await page.goto('/');
  await page.getByRole('button', { name: 'Comenzar a usar la aplicación' }).click();
  const form = page.locator('.form-box.register');
  await form.locator('input[name="username"]').fill(user.username);
  await form.locator('input[name="email"]').fill(user.email);
  await form.locator('input[name="password"]').fill(user.password);
  const registered = page.waitForResponse(r => r.url().endsWith('/api/auth/register'));
  await form.getByRole('button', { name: 'Registrarse' }).click();
  expect((await registered).status()).toBe(201);
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole('heading', { name: 'Todas las notas' })).toBeVisible();
  expect(await apiToken(request, user)).toBeTruthy();
});
