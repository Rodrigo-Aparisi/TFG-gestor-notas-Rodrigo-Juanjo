import { test, expect } from '@playwright/test';
import { apiToken, auth } from '../helpers/users';
import { setup, invite, inbox } from '../helpers/invitations';
test('B14 invita por nombre exacto sin email y acepta dentro de la aplicación', async ({
  page,
  browser,
  request,
}) => {
  const f = await setup(request),
    id = await invite(page, f);
  const other = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    const recipient = await other.newPage(),
      box = await inbox(recipient, f.recipient);
    const token = await apiToken(other.request, f.recipient);
    expect(
      (await other.request.get('/api/user-groups/' + f.group, { headers: auth(token) })).status()
    ).toBe(403);
    const done = recipient.waitForResponse(r => r.url().endsWith('/invitations/' + id + '/accept'));
    await box.getByRole('button', { name: 'Aceptar invitación a Invitación sintética' }).click();
    expect((await done).status()).toBe(200);
    await recipient.goto('/groups?group=' + f.group);
    await expect(recipient.locator('.group-header h1')).toHaveText('Invitación sintética');
    await expect(
      recipient.getByRole('button', { name: 'Invitar miembro', exact: true })
    ).toHaveCount(0);
  } finally {
    await other.close();
  }
});
test('B14 rechazar mantiene al destinatario fuera del grupo', async ({
  page,
  browser,
  request,
}) => {
  const f = await setup(request),
    id = await invite(page, f);
  const other = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    const recipient = await other.newPage(),
      box = await inbox(recipient, f.recipient);
    const done = recipient.waitForResponse(r => r.url().endsWith('/invitations/' + id + '/reject'));
    await box.getByRole('button', { name: 'Rechazar invitación a Invitación sintética' }).click();
    expect((await done).status()).toBe(200);
    await expect(box).toContainText('rechazada');
    const token = await apiToken(other.request, f.recipient);
    expect(
      (await other.request.get('/api/user-groups/' + f.group, { headers: auth(token) })).status()
    ).toBe(403);
  } finally {
    await other.close();
  }
});
test('B14 revoca desde miembros y explica el conflicto de una bandeja abierta', async ({
  page,
  browser,
  request,
}) => {
  const f = await setup(request),
    id = await invite(page, f);
  const other = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    const recipient = await other.newPage(),
      box = await inbox(recipient, f.recipient);
    await expect(
      box.getByRole('button', { name: 'Aceptar invitación a Invitación sintética' })
    ).toBeVisible();
    await page.locator('.group-tabs .tab').filter({ hasText: 'Miembros' }).click();
    const done = page.waitForResponse(r => r.url().endsWith('/invitations/' + id + '/revoke'));
    await page
      .getByRole('button', { name: 'Revocar invitación a ' + f.recipient.username })
      .click();
    expect((await done).status()).toBe(200);
    await expect(
      page.getByRole('button', { name: 'Revocar invitación a ' + f.recipient.username })
    ).toHaveCount(0);
    await box.getByRole('button', { name: 'Aceptar invitación a Invitación sintética' }).click();
    await expect(box.getByRole('alert')).toHaveText('La invitación fue revocada');
  } finally {
    await other.close();
  }
});
test('B14 no crea por email ni permite rol al aceptar y conserva una sola membresía', async ({
  page,
  request,
  browser,
}) => {
  const f = await setup(request),
    id = await invite(page, f);
  expect(
    (
      await request.post('/api/user-groups/' + f.group + '/invite', {
        headers: f.headers,
        data: { email: f.recipient.email },
      })
    ).status()
  ).toBe(404);
  const other = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    const recipient = await other.newPage();
    await inbox(recipient, f.recipient);
    const headers = auth(await apiToken(other.request, f.recipient));
    const url = '/api/user-groups/invitations/' + id + '/accept';
    expect((await other.request.post(url, { headers, data: { role: 'owner' } })).status()).toBe(
      400
    );
    await recipient
      .getByRole('button', { name: 'Aceptar invitación a Invitación sintética' })
      .click();
    await expect(recipient.getByRole('region', { name: 'Invitaciones recibidas' })).toContainText(
      'aceptada'
    );
    expect((await other.request.post(url, { headers, data: {} })).status()).toBe(409);
    const r = await request.get('/api/user-groups/' + f.group + '/members', { headers: f.headers });
    const members = (await r.json()).members.filter(
      (m: { user_id: string }) => m.user_id === f.recipient.id
    );
    expect(members).toHaveLength(1);
    expect(members[0].role).toBe('member');
  } finally {
    await other.close();
  }
});
