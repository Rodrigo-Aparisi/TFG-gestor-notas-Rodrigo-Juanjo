import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createUser, loginUI, XRW } from '../helpers/users';
import { newNoteButton } from '../helpers/notes';
interface Seed {
  user: { id: string; username: string; email: string };
  refresh: string;
  token: string;
}
const seeds = (): { expired: Seed; replay: Seed } =>
  JSON.parse(fs.readFileSync(path.join(__dirname, '../.session-fixtures.json'), 'utf8'));
test('cookies host-only con atributos y rutas exactas tras Caddy HTTPS', async ({ context }) => {
  const user = await createUser(context.request),
    page = await context.newPage();
  const response = page.waitForResponse(
    r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST'
  );
  await loginUI(page, user);
  const headers = await (await response).allHeaders();
  expect(headers['set-cookie']).not.toMatch(/Domain=/i);
  const values = await context.cookies();
  for (const [name, route] of [
    ['refresh_token', '/api/auth'],
    ['media_token', '/api/media'],
  ]) {
    const cookie = values.find(c => c.name === name)!;
    expect(cookie).toMatchObject({
      domain: 'localhost',
      path: route,
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
    });
  }
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/refresh_token|media_token/);
});
test('dos páginas comparten cookie rotada sin ampliar el límite absoluto', async ({ context }) => {
  const user = await createUser(context.request),
    first = await context.newPage(),
    second = await context.newPage();
  await loginUI(first, user);
  await second.goto('/login');
  await expect(newNoteButton(second)).toBeVisible();
  const before = (await context.cookies()).find(c => c.name === 'refresh_token')!;
  const result = await second.evaluate(async () => {
    const r = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    return { status: r.status, body: await r.json() };
  });
  expect(result.status).toBe(200);
  expect(result.body.token).toBeTruthy();
  const after = (await context.cookies()).find(c => c.name === 'refresh_token')!;
  expect(after.value).not.toBe(before.value);
  // El navegador ajusta la caducidad según la cabecera Date del servidor.
  expect(Math.abs(after.expires - before.expires)).toBeLessThanOrEqual(2);
  const check = await first.evaluate(
    async token =>
      (await fetch('/api/account/profile', { headers: { Authorization: 'Bearer ' + token } }))
        .status,
    result.body.token
  );
  expect(check).toBe(200);
  for (const page of [first, second]) {
    const storage = await page.evaluate(() =>
      JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } })
    );
    expect(storage).not.toContain(after.value);
    expect(storage).not.toContain(result.body.token);
  }
});
test('reutilizar un refresh consumido revoca la familia en ambas páginas', async ({ context }) => {
  const seed = seeds().replay,
    first = await context.newPage(),
    second = await context.newPage();
  await first.goto('/login');
  await second.goto('/login');
  await context.addCookies([
    {
      name: 'refresh_token',
      value: seed.refresh,
      domain: 'localhost',
      path: '/api/auth',
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
      expires: Date.now() / 1000 + 60,
    },
  ]);
  const replay = await first.evaluate(async () => {
    const r = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    return { status: r.status, body: await r.json() };
  });
  expect(replay.status).toBe(401);
  expect(replay.body.token).toBeUndefined();
  for (const page of [first, second]) {
    const profile = await page.evaluate(async token => {
      const response = await fetch('/api/account/profile', {
        headers: { Authorization: 'Bearer ' + token },
      });
      return { status: response.status, body: await response.json() };
    }, seed.token);
    expect(profile.status).toBe(401);
    expect(profile.body.code).toBe('SESSION_REVOKED');
  }
});
test('el límite absoluto del servidor termina el arranque en dos páginas', async ({ context }) => {
  const seed = seeds().expired,
    first = await context.newPage(),
    second = await context.newPage();
  await first.goto('/login');
  await second.goto('/login');
  await first.evaluate(user => localStorage.setItem('user', JSON.stringify(user)), seed.user);
  // La cookie se mantiene en el navegador para demostrar el rechazo por la fecha SQL.
  await context.addCookies([
    {
      name: 'refresh_token',
      value: seed.refresh,
      domain: 'localhost',
      path: '/api/auth',
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
      expires: Date.now() / 1000 + 60,
    },
  ]);
  const rejected = first.waitForResponse(r => r.url().endsWith('/api/auth/refresh'));
  await first.goto('/notes');
  expect((await rejected).status()).toBe(401);
  await second.goto('/notes');
  await expect(first).toHaveURL(/\/login$/);
  await expect(second).toHaveURL(/\/login$/);
  expect((await context.request.post('/api/auth/refresh', { headers: XRW })).status()).toBe(401);
});
test('logout propaga cierre y la cookie desaparece en sus dos rutas', async ({ context }) => {
  const user = await createUser(context.request),
    first = await context.newPage(),
    second = await context.newPage();
  const login = first.waitForResponse(
    r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST'
  );
  await loginUI(first, user);
  const token = (await (await login).json()).token;
  await second.goto('/notes');
  await expect(newNoteButton(second)).toBeVisible();
  const logout = first.waitForResponse(r => r.url().endsWith('/api/auth/logout'));
  await first.getByRole('button', { name: 'Menú de usuario' }).click();
  await first.getByRole('menuitem', { name: 'Cerrar Sesión' }).click();
  expect((await logout).status()).toBe(200);
  await expect(first).toHaveURL(/\/login$/);
  await expect(second).toHaveURL(/\/login$/);
  expect(
    (await context.cookies()).filter(c => ['refresh_token', 'media_token'].includes(c.name))
  ).toEqual([]);
  expect(
    (
      await context.request.get('/api/account/profile', {
        headers: { Authorization: 'Bearer ' + token },
      })
    ).status()
  ).toBe(401);
});
