import { expect, Page, APIRequestContext } from '@playwright/test';
import { createUser, apiToken, auth, loginUI, TestUser } from './users';
export async function setup(request: APIRequestContext) {
  const owner = await createUser(request),
    recipient = await createUser(request);
  const headers = auth(await apiToken(request, owner));
  const r = await request.post('/api/user-groups', {
    headers,
    data: { name: 'Invitación sintética' },
  });
  expect(r.status()).toBe(201);
  return { owner, recipient, headers, group: (await r.json()).group.id as string };
}
export async function invite(page: Page, f: Awaited<ReturnType<typeof setup>>) {
  await loginUI(page, f.owner);
  await page.goto('/groups?group=' + f.group);
  await page.getByRole('button', { name: 'Invitar miembro', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invitar miembro' });
  await expect(dialog.locator('input[type=email]')).toHaveCount(0);
  await expect(dialog.getByText(/correo|email/i)).toHaveCount(0);
  const send = dialog.getByRole('button', { name: 'Enviar invitación' });
  await expect(send).toBeDisabled();
  await dialog.getByLabel('Nombre de usuario').fill(f.recipient.username.toUpperCase());
  await dialog.getByRole('button', { name: 'Seleccionar ' + f.recipient.username }).click();
  await expect(dialog.getByRole('status')).toHaveText('Destinatario: ' + f.recipient.username);
  const done = page.waitForResponse(
    r => r.url().endsWith('/members') && r.request().method() === 'POST'
  );
  await send.click();
  const r = await done;
  expect(r.status()).toBe(201);
  expect(r.request().postDataJSON()).toEqual({ recipientUserId: f.recipient.id });
  await expect(dialog).toHaveCount(0);
  return (await r.json()).invitation.id as string;
}
export async function inbox(page: Page, user: TestUser) {
  await loginUI(page, user);
  await page.goto('/groups');
  return page.getByRole('region', { name: 'Invitaciones recibidas' });
}
