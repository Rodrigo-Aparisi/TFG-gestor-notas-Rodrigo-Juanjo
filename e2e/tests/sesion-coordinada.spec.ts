import { expect, Page, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';
import { newNoteButton } from '../helpers/notes';
// about:blank cierra ambos documentos antes de arrancarlos de nuevo; conserva las cookies
// y localStorage del contexto, pero no deja un tercer token vivo que evite el refresh.
function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => {
    release = resolve;
  });
  return { promise, release };
}
test('dos pestañas: bootstrap y varios 401 comparten una renovación por fase', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  const other = await context.newPage();
  await other.goto('/notes');
  await expect(newNoteButton(other)).toBeVisible();
  const cookie = (await context.cookies()).find(value => value.name === 'refresh_token')!;
  expect(cookie.secure && cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe('Strict');
  expect(cookie.path).toBe('/api/auth');
  expect(await page.evaluate(() => Boolean(navigator.locks && window.BroadcastChannel))).toBe(true);
  // Antes de contar: lo que aún pida la carga anterior no es de este arranque.
  await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
  const bootstrap = latch();
  const unauthorized = latch();
  const renewal = latch();
  let refreshes = 0;
  let bootstrapIssuedAt = 0;
  const denied = new Set<Page>();
  const retried = new Set<Page>();
  const folderRequests = new Map<Page, number>();
  await context.route('**/api/auth/refresh', async route => {
    const attempt = ++refreshes;
    await (attempt === 1 ? bootstrap.promise : renewal.promise);
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (attempt === 1) {
      const { token } = await response.json();
      bootstrapIssuedAt = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).iat;
    }
    await route.fulfill({ response });
  });
  await context.route('**/api/groups', async route => {
    const source = route.request().frame().page();
    folderRequests.set(source, (folderRequests.get(source) || 0) + 1);
    if (!denied.has(source)) {
      denied.add(source);
      await unauthorized.promise;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"error":"sesión"}',
      });
    } else {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.fulfill({ response });
      retried.add(source);
    }
  });
  try {
    await Promise.all([
      page.goto('/notes', { waitUntil: 'domcontentloaded' }),
      other.goto('/notes', { waitUntil: 'domcontentloaded' }),
    ]);
    // Las carpetas esperan al bootstrap antes de pedirse.
    await expect.poll(() => refreshes).toBe(1);
    expect(denied.size).toBe(0);
    bootstrap.release();
    await expect.poll(() => denied.size).toBe(2);
    expect(refreshes).toBe(1);
    // El servidor actual firma refresh sin jti: en el mismo segundo emitiría
    // el mismo JWT, que las dos pestañas excluirían tras sus 401.
    await expect.poll(() => Math.floor(Date.now() / 1000)).toBeGreaterThan(bootstrapIssuedAt);
    unauthorized.release();
    await expect.poll(() => refreshes).toBe(2);
    renewal.release();
    await expect.poll(() => retried.size).toBe(2);
    expect([...folderRequests.values()]).toEqual([2, 2]);
    for (const tab of [page, other]) {
      await expect(newNoteButton(tab)).toBeVisible();
      await expect(tab).toHaveURL(/\/notes$/);
      expect(
        await tab.evaluate(() => {
          const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
          return values.some(value => /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(value));
        })
      ).toBe(false);
    }
    expect(refreshes).toBe(2);
  } finally {
    bootstrap.release();
    unauthorized.release();
    renewal.release();
  }
});
for (const mode of ['red', 'respuesta perdida']) {
  test(`dos pestañas terminan tras ${mode}`, async ({ page, context, request }) => {
    const user = await createUser(request);
    await loginUI(page, user);
    const other = await context.newPage();
    await other.goto('/notes');
    await expect(newNoteButton(other)).toBeVisible();
    let refreshes = 0;
    await context.route('**/api/auth/refresh', async route => {
      const ordinal = ++refreshes;
      if (mode === 'respuesta perdida') {
        const response = await route.fetch();
        if (ordinal === 1) {
          expect(response.status()).toBe(200);
        } else {
          expect([200, 409, 401]).toContain(response.status());
        }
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
test('recargar antes de recibir la llave nueva no echa a nadie', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await expect(newNoteButton(page)).toBeVisible();
  const served = latch();
  const statuses: number[] = [];
  await context.route('**/api/auth/refresh', async route => {
    if (statuses.length > 0) {
      const response = await route.fetch();
      statuses.push(response.status());
      await route.fulfill({ response });
      return;
    }
    // El servidor gasta la llave, pero la página se va sin la respuesta: el navegador sigue con la
    // cookie vieja. `route.fetch` guarda las cookies que recibe, así que hay que reponerla.
    const before = await context.cookies();
    statuses.push((await route.fetch()).status());
    await context.addCookies(before);
    served.release();
  });
  await page.reload({ waitUntil: 'commit' });
  await served.promise;
  await page.reload();
  // La pantalla de notas se pinta antes de que acabe la renovación: primero su respuesta.
  await expect.poll(() => statuses).toEqual([200, 200]);
  await expect(newNoteButton(page)).toBeVisible();
  await expect(page).toHaveURL(/\/notes/);
});
test('un segundo 401 no vuelve a renovar ni a repetir cada original', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  const other = await context.newPage();
  await other.goto('/notes');
  // Con las notas ya cargadas: una petición de esta primera carga se contaría abajo
  await expect(other.getByText('Crea la primera con el botón Nueva nota.')).toBeVisible();
  const requests = new Map<Page, number>();
  let refreshes = 0;
  const both = latch();
  context.on('request', req => {
    if (new URL(req.url()).pathname === '/api/auth/refresh') refreshes += 1;
  });
  await context.route(
    url => url.pathname === '/api/notes',
    async route => {
      const source = route.request().frame().page();
      requests.set(source, (requests.get(source) || 0) + 1);
      if (requests.size === 2) both.release();
      await both.promise;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"error":"sesión"}',
      });
    }
  );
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
