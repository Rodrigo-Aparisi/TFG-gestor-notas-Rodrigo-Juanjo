import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { expect, test, Page } from '@playwright/test';
import { latestMailTo } from '../helpers/mailpit';
import { apiToken, createUser, loginUI, XRW } from '../helpers/users';
import { newNoteButton } from '../helpers/notes';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
const registry = path.join(__dirname, '../.reset-digests');
async function mailToken(email: string): Promise<string> {
  const mail = await latestMailTo(email);
  const body = mail.Text || mail.HTML.replace(/&amp;/g, '&');
  const found = body.match(
    /https?:\/\/[^\s"'<>]*\/reset-password#token=([A-Za-z0-9_-]{43})(?=[\s"'<>]|$)/
  );
  expect(Boolean(found), 'correo con contrato de fragmento').toBe(true);
  const token = found![1];
  fs.appendFileSync(registry, createHash('sha256').update(token).digest('hex') + '\n', {
    mode: 0o600,
  });
  return token;
}
function watch(page: Page) {
  const records: string[] = [],
    consoleText: string[] = [];
  page.on('request', req => {
    // El fragmento puede figurar en la observación de Playwright, pero no viaja por HTTP.
    records.push(req.url().split('#', 1)[0], req.headers().referer || '');
    // Capturar la URL y los headers iniciales no depende de allHeaders ni del cierre de página.
    // Añadir los headers completos cuando estén disponibles, incluso entre comprobaciones.
    void req.allHeaders().then(
      headers => records.push(headers.referer || ''),
      () => undefined
    );
  });
  page.on('console', message => consoleText.push(message.text()));
  return async (token: string) => {
    await page.evaluate(async () => {
      await fetch('/api/health');
    });
    const values = [...records, ...consoleText];
    expect(
      values.some(v => v.includes(token)),
      'sin token en URL, Referer o consola'
    ).toBe(false);
    expect(await page.evaluate(() => location.hash === '' && location.search === '')).toBe(true);
    expect(
      await page.evaluate(
        secret =>
          JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(
            secret
          ),
        token
      ),
      'sin token persistido'
    ).toBe(false);
  };
}
async function open(page: Page, token: string) {
  // El paso de Playwright no contiene una URL con el secreto.
  await page.evaluate(secret => {
    location.assign('/reset-password#token=' + secret);
  }, token);
  await page.waitForURL(/\/reset-password$/);
}
async function fill(page: Page) {
  await page.getByPlaceholder('Ingresa tu nueva contraseña').fill('Nueva-clave-2B');
  await page.getByPlaceholder('Confirma tu nueva contraseña').fill('Nueva-clave-2B');
}
test('restablecer la contraseña con el enlace del correo', async ({
  page,
  context,
  browser,
  request,
}) => {
  const user = await createUser(request),
    check = watch(page);
  const login = page.waitForResponse(
    r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST'
  );
  await loginUI(page, user);
  const oldAccess = (await (await login).json()).token as string;
  const peer = await context.newPage();
  await peer.goto('/notes');
  await expect(newNoteButton(peer)).toBeVisible();
  const other = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL || 'https://localhost:18443',
    ignoreHTTPSErrors: true,
  });
  try {
    const otherAccess = await apiToken(other.request, user);
    await page.goto('/forgot-password');
    await page.getByPlaceholder('Ingresa tu correo electrónico').fill(user.email);
    const requested = page.waitForResponse(r => r.url().endsWith('/api/password/request-reset'));
    await page.locator('.recovery-button').click();
    expect((await requested).status()).toBe(200);
    const token = await mailToken(user.email);
    await open(page, token);
    await fill(page);
    await check(token);
    const reset = page.waitForResponse(r => r.url().endsWith('/api/password/reset'));
    await page.locator('.recovery-button').click();
    expect((await reset).status()).toBe(200);
    await expect(page).toHaveURL(/\/login$/);
    await expect(peer).toHaveURL(/\/login$/);
    expect(
      (await context.cookies()).some(c => ['refresh_token', 'media_token'].includes(c.name))
    ).toBe(false);
    for (const [client, access] of [
      [context.request, oldAccess],
      [other.request, otherAccess],
    ] as const) {
      expect(
        (
          await client.get('/api/account/profile', {
            headers: { Authorization: 'Bearer ' + access },
          })
        ).status()
      ).toBe(401);
      expect((await client.post('/api/auth/refresh', { headers: XRW })).status()).toBe(401);
    }
    expect(Boolean(await apiToken(request, { ...user, password: 'Nueva-clave-2B' }))).toBe(true);
    await check(token);
    await open(page, token);
    await expect(page.getByText('Enlace inválido', { exact: true })).toBeVisible();
    await check(token);
  } finally {
    await other.close();
  }
});
test('el enlace vencido de Mailpit muestra inválido y no un fallo temporal', async ({ page }) => {
  const seed = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../.session-fixtures.json'), 'utf8')
  ) as { expiredReset?: { email: string } };
  expect(Boolean(seed.expiredReset), 'fixture vencido disponible').toBe(true);
  const token = await mailToken(seed.expiredReset!.email),
    check = watch(page);
  await page.goto('/login');
  await open(page, token);
  await expect(page.getByText('Enlace inválido', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Solicitar nuevo enlace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  await check(token);
});
for (const status of [429, 503]) {
  test(`el navegador distingue ${status} al validar y confirmar y permite reintentar`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request),
      check = watch(page);
    expect(
      (
        await request.post('/api/password/request-reset', {
          data: { email: user.email },
          headers: XRW,
        })
      ).status()
    ).toBe(200);
    const token = await mailToken(user.email);
    const validation = '**/api/password/validate-token',
      confirmation = '**/api/password/reset';
    await page.route(validation, route =>
      route.fulfill({
        status,
        headers: status === 429 ? { 'Retry-After': '1' } : {},
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Respuesta sintética temporal' }),
      })
    );
    await page.goto('/login');
    await open(page, token);
    await expect(page.getByRole('alert')).toHaveText(
      status === 429
        ? 'Demasiados intentos. Espera antes de reintentar.'
        : 'No se pudo comprobar el enlace. Inténtalo de nuevo.'
    );
    await expect(page.getByText('Enlace inválido', { exact: true })).toHaveCount(0);
    await page.unroute(validation);
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await fill(page);
    await page.route(confirmation, route =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Respuesta sintética temporal' } }),
      })
    );
    await page.locator('.recovery-button').click();
    await expect(page.locator('.alert.alert-error')).toContainText(
      status === 429
        ? 'Demasiados intentos. Espera antes de reintentar.'
        : 'No se pudo restablecer la contraseña. Inténtalo de nuevo.'
    );
    await check(token);
    await page.unroute(confirmation);
    await page.locator('.recovery-button').click();
    await expect(page).toHaveURL(/\/login$/);
    await check(token);
  });
}
