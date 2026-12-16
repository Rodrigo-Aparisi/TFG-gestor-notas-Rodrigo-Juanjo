import { expect, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';

test('Ajustes hace como mucho 5 peticiones a /api/account/settings en 10 s', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);

  let count = 0;
  page.on('request', r => {
    if (new URL(r.url()).pathname === '/api/account/settings') count += 1;
  });
  await page.goto('/settings');
  await expect(page.locator('#profile-image-input')).toBeAttached();
  await page.waitForTimeout(10_000);
  expect(count).toBeGreaterThanOrEqual(1);
  expect(count).toBeLessThanOrEqual(5);
});
