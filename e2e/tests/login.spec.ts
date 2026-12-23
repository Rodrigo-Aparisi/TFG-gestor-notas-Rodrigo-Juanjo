import { expect, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';
import { newNoteButton } from '../helpers/notes';

test('login por el formulario; la sesión sigue tras recargar', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);

  // Detrás de Caddy (HTTPS) la cookie de refresco vuelve con Secure, HttpOnly y SameSite=Strict
  const refresh = (await context.cookies()).find(c => c.name === 'refresh_token');
  expect(refresh).toBeDefined();
  expect(refresh!.secure).toBe(true);
  expect(refresh!.httpOnly).toBe(true);
  expect(refresh!.sameSite).toBe('Strict');

  // El token de acceso vive en memoria: al recargar lo repone la cookie
  const refreshed = page.waitForResponse(r => r.url().endsWith('/api/auth/refresh'));
  await page.reload();
  expect((await refreshed).status()).toBe(200);
  await expect(page).toHaveURL(/\/notes$/);
  await expect(newNoteButton(page)).toBeVisible();
});
