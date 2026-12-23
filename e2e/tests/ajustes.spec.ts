import { expect, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';

test('Ajustes no pide la configuración antigua ni repite peticiones en bucle', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);

  const counts = new Map<string, number>();
  page.on('request', r => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith('/api/')) counts.set(pathname, (counts.get(pathname) || 0) + 1);
  });
  await page.goto('/settings');
  await expect(page.locator('#profile-image-input')).toBeAttached();
  await page.waitForTimeout(3_000);
  // La renovación del arranque prueba que se están contando peticiones.
  expect(counts.get('/api/auth/refresh')).toBe(1);
  expect(counts.has('/api/account/settings')).toBe(false);
  expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
});
