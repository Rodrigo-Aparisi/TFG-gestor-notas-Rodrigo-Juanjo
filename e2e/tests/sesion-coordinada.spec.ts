import { expect, Page, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';
// about:blank cierra ambos documentos antes de arrancarlos de nuevo; conserva las cookies
// y localStorage del contexto, pero no deja un tercer token vivo que evite el refresh.
function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => {
    release = resolve;
  });
  return { promise, release };
}
test('dos pestañas: bootstrap y varios 401 comparten una renovación', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  const other = await context.newPage();
  await other.goto('/notes');
  await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
  const cookie = (await context.cookies()).find(value => value.name === 'refresh_token')!;
  expect(cookie.secure && cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe('Strict');
  expect(cookie.path).toBe('/api/auth');
  expect(await page.evaluate(() => Boolean(navigator.locks && window.BroadcastChannel))).toBe(true);
  const gate = latch();
  let refreshes = 0;
  const denied = new Set<Page>();
  await context.route('**/api/auth/refresh', async route => {
    refreshes += 1;
    await gate.promise;
    await route.continue();
  });
  await context.route('**/api/account/settings', async route => {
    const source = route.request().frame().page();
    if (!denied.has(source)) {
      denied.add(source);
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"error":"sesión"}',
      });
    } else await route.continue();
  });
  try {
    await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
    await Promise.all([
      page.goto('/notes', { waitUntil: 'domcontentloaded' }),
      other.goto('/notes', { waitUntil: 'domcontentloaded' }),
    ]);
    await expect.poll(() => denied.size).toBe(2);
    await expect.poll(() => refreshes).toBe(1);
    gate.release();
    for (const tab of [page, other]) {
      await expect(tab.getByPlaceholder('Añade una nota...')).toBeVisible();
      await expect(tab).toHaveURL(/\/notes$/);
      expect(
        await tab.evaluate(() => {
          const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
          return values.some(value => /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(value));
        })
      ).toBe(false);
    }
    expect(refreshes).toBe(1);
  } finally {
    gate.release();
  }
});
for (const mode of ['red', 'respuesta perdida']) {
  test(`dos pestañas terminan tras ${mode}`, async ({ page, context, request }) => {
    const user = await createUser(request);
    await loginUI(page, user);
    const other = await context.newPage();
    await other.goto('/notes');
    await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
    let refreshes = 0;
    await context.route('**/api/auth/refresh', async route => {
      refreshes += 1;
      if (mode === 'respuesta perdida') {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
      }
      await route.abort('failed');
    });
    await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
    await Promise.all([page.goto('/notes'), other.goto('/notes')]);
    for (const tab of [page, other]) {
      await expect(tab).toHaveURL(/\/login$/, { timeout: 8000 });
      await expect(tab.locator('.page-loader')).toHaveCount(0);
      await expect(tab.locator('img.note-image, #pdf-print-frame')).toHaveCount(0);
      expect(await tab.evaluate(() => localStorage.getItem('user'))).toBeNull();
    }
    expect(refreshes).toBeGreaterThanOrEqual(1);
    expect(refreshes).toBeLessThanOrEqual(2);
  });
}
test('un segundo 401 no vuelve a renovar ni a repetir cada original', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  const other = await context.newPage();
  await other.goto('/notes');
  await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
  const requests = new Map<Page, number>();
  let refreshes = 0;
  const both = latch();
  context.on('request', req => {
    if (new URL(req.url()).pathname === '/api/auth/refresh') refreshes += 1;
  });
  await context.route('**/api/notes', async route => {
    const source = route.request().frame().page();
    requests.set(source, (requests.get(source) || 0) + 1);
    if (requests.size === 2) both.release();
    await both.promise;
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"error":"sesión"}',
    });
  });
  await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
  await Promise.all([page.goto('/notes'), other.goto('/notes')]);
  await expect(page).toHaveURL(/\/login$/);
  await expect(other).toHaveURL(/\/login$/);
  expect(requests.size).toBe(2);
  expect([...requests.values()].every(count => count >= 1 && count <= 2)).toBe(true);
  // Un arranque común y como máximo una renovación por pestaña: el JWT antiguo puede
  // resultar idéntico si el servidor actual lo emite en el mismo segundo.
  expect(refreshes).toBeLessThanOrEqual(3);
});
