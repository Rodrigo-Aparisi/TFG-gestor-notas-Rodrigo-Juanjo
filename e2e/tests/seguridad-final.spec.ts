import { test, expect } from '@playwright/test';
import { setup } from '../helpers/invitations';
import { loginUI, XRW } from '../helpers/users';
test('B15 CSP real carga fuentes e iconos locales y bloquea script inline y eval', async ({
  page,
  request,
}) => {
  const external: string[] = [];
  page.on('request', r => {
    if (new URL(r.url()).origin !== new URL(test.info().project.use.baseURL as string).origin)
      external.push(r.resourceType());
  });
  let localFonts = 0;
  page.on('response', r => {
    if (/\.woff2?(?:\?|$)/.test(r.url()) && r.status() === 200) localFonts++;
  });
  const r = await page.goto('/login');
  expect(r!.headers()['content-security-policy']).toContain("script-src 'self'");
  await page.evaluate(() => document.fonts.ready);
  expect(localFonts).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.fonts.check('400 16px Poppins'))).toBe(true);
  expect(await page.locator('script:not([src])').count()).toBe(0);
  const executed = await page.evaluate(() => {
    const w = window as Window & { b15Executed?: boolean };
    const s = document.createElement('script');
    s.textContent = 'window.b15Executed=true';
    document.head.appendChild(s);
    return new Promise<{ inline: boolean; evaluated: boolean }>(resolve =>
      setTimeout(() => {
        let evaluated = false;
        try {
          evaluated = Boolean(window.eval('true'));
        } catch {}
        resolve({ inline: !!w.b15Executed, evaluated });
      }, 0)
    );
  });
  expect(executed).toEqual({ inline: false, evaluated: false });
  await page.goto('/');
  expect(await page.locator('i.fas svg').count()).toBeGreaterThan(0);
  for (const name of ['poppins', 'react-icons', 'font-awesome'])
    expect((await request.get('/licenses/' + name + '.txt')).status()).toBe(200);
  expect(external).toEqual([]);
});
test('B15 muestra 429 real y Caddy descarta forwarded falsificado sin limitar salud', async ({
  page,
  request,
}) => {
  const f = await setup(request);
  await loginUI(page, f.owner);
  await page.goto('/groups?group=' + f.group);
  await page.getByRole('button', { name: 'Invitar miembro', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invitar miembro' }),
    input = dialog.getByLabel('Nombre de usuario');
  for (let i = 0; i < 5; i++) {
    const done = page.waitForResponse(r => r.url().includes('/search-users?'));
    await input.fill('NoExiste' + i);
    const r = await done;
    expect(r.status()).toBe(i === 4 ? 429 : 200);
    if (i === 4) expect(r.headers()['retry-after']).toBeTruthy();
  }
  await expect(dialog.getByText('Demasiadas solicitudes. Inténtalo más tarde.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Enviar invitación' })).toBeDisabled();
  for (let i = 0; i < 3; i++) {
    const r = await request.post('/api/contact', {
      headers: { ...XRW, 'X-Forwarded-For': '198.51.100.' + i, Forwarded: 'for=203.0.113.' + i },
      data: {},
    });
    expect(r.status()).toBe(i === 2 ? 429 : 400);
    if (i === 2) expect(r.headers()['retry-after']).toBeTruthy();
  }
  expect((await request.get('/api/health')).status()).toBe(200);
});
test('B15 selección por teclado, edición y cambio de grupo descartan búsquedas tardías', async ({
  page,
  request,
}) => {
  const f = await setup(request);
  await loginUI(page, f.owner);
  await page.goto('/groups?group=' + f.group);
  await page.getByRole('button', { name: 'Invitar miembro', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invitar miembro' }),
    input = dialog.getByLabel('Nombre de usuario');
  await input.fill(f.recipient.username);
  const select = dialog.getByRole('button', { name: 'Seleccionar ' + f.recipient.username });
  await select.focus();
  await select.press('Enter');
  await expect(dialog.getByRole('status')).toHaveText('Destinatario: ' + f.recipient.username);
  const edited = page.waitForResponse(r => r.url().includes('/search-users?'));
  await input.fill('NoExisteB15');
  await expect(dialog.getByRole('button', { name: 'Enviar invitación' })).toBeDisabled();
  expect((await edited).status()).toBe(200);
  let arrived!: () => void, release!: () => void;
  const reached = new Promise<void>(r => {
      arrived = r;
    }),
    held = new Promise<void>(r => {
      release = r;
    });
  await page.route('**/search-users?*', async route => {
    arrived();
    await held;
    await route
      .fulfill({
        status: 200,
        json: { users: [{ id: f.recipient.id, username: f.recipient.username }] },
      })
      .catch(() => {});
  });
  const otherGroup = await request.post('/api/user-groups', {
    headers: f.headers,
    data: { name: 'Otro grupo sintético' },
  });
  expect(otherGroup.status()).toBe(201);
  const otherId = (await otherGroup.json()).group.id;
  const cancelled = page.waitForEvent('requestfailed', {
    predicate: r => r.url().includes('/search-users?'),
  });
  await input.fill('DemoradaB15');
  await reached;
  await page.goto('/groups?group=' + otherId);
  release();
  await page.unrouteAll({ behavior: 'wait' });
  expect((await cancelled).failure()?.errorText).toMatch(/ABORTED|CANCELLED/i);
  await expect(page.locator('.group-header h1')).toHaveText('Otro grupo sintético');
  await expect(page.getByRole('dialog', { name: 'Invitar miembro' })).toHaveCount(0);
  await expect(page.getByText('Destinatario: ' + f.recipient.username)).toHaveCount(0);
});
