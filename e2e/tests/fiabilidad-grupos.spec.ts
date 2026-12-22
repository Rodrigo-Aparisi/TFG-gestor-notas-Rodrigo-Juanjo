import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { openGroupMenu } from '../helpers/groups';

async function groupWithMember(request: APIRequestContext) {
  const owner = await createUser(request);
  const member = await createUser(request);
  const ownerHeaders = auth(await apiToken(request, owner));
  const memberHeaders = auth(await apiToken(request, member));
  const created = await request.post('/api/user-groups', {
    headers: ownerHeaders,
    data: { name: 'Grupo de fiabilidad' },
  });
  expect(created.status()).toBe(201);
  const group = (await created.json()).group.id as string;
  const invited = await request.post(`/api/user-groups/${group}/members`, {
    headers: ownerHeaders,
    data: { recipientUserId: member.id },
  });
  expect(invited.status()).toBe(201);
  const invitation = (await invited.json()).invitation.id;
  const accepted = await request.post(`/api/user-groups/invitations/${invitation}/accept`, {
    headers: memberHeaders,
    data: {},
  });
  expect(accepted.status()).toBe(200);
  return { owner, member, ownerHeaders, memberHeaders, group };
}
async function openGroup(page: Page, group: string) {
  const loaded = page.waitForResponse(
    r => r.url().endsWith(`/api/user-groups/${group}/notes`) && r.request().method() === 'GET'
  );
  await page.goto(`/groups?group=${group}`);
  expect((await loaded).status()).toBe(200);
  await expect(page.locator('.group-header h1')).toHaveText('Grupo de fiabilidad');
}

test('la propietaria cede y sale con su contraseña', async ({ page, request }) => {
  const f = await groupWithMember(request);
  await loginUI(page, f.owner);
  await openGroup(page, f.group);
  await openGroupMenu(page, 'Salir del grupo');
  const dialog = page.getByRole('dialog', { name: 'Transferir propiedad' });
  await expect(dialog.getByRole('button', { name: 'Ceder y salir' })).toBeDisabled();
  await dialog.getByLabel('Nuevo propietario').selectOption(f.member.id);
  await dialog.getByLabel('Contraseña actual').fill(f.owner.password);
  const left = page.waitForResponse(
    r => r.url().endsWith(`/api/user-groups/${f.group}/leave`) && r.request().method() === 'POST'
  );
  await dialog.getByRole('button', { name: 'Ceder y salir' }).click();
  expect((await left).status()).toBe(200);
  await expect(page.getByText('Selecciona un grupo o crea uno nuevo')).toBeVisible();
  await expect(page.locator('.group-item').filter({ hasText: 'Grupo de fiabilidad' })).toHaveCount(
    0
  );
  const current = await request.get(`/api/user-groups/${f.group}`, { headers: f.memberHeaders });
  expect(current.status()).toBe(200);
  const group = (await current.json()).group;
  expect(group.owner_id).toBe(f.member.id);
  expect(group.members.some((m: { user_id: string }) => m.user_id === f.owner.id)).toBe(false);
  expect(group.members.find((m: { user_id: string }) => m.user_id === f.member.id).role).toBe(
    'owner'
  );
  expect(
    (await request.get(`/api/user-groups/${f.group}/notes`, { headers: f.ownerHeaders })).status()
  ).toBe(403);
});

test('un miembro sale y deja de tener acceso', async ({ page, request }) => {
  const f = await groupWithMember(request);
  await loginUI(page, f.member);
  await openGroup(page, f.group);
  const left = page.waitForResponse(
    r => r.url().endsWith(`/api/user-groups/${f.group}/leave`) && r.request().method() === 'POST'
  );
  await openGroupMenu(page, 'Salir del grupo');
  await page
    .getByRole('dialog', { name: 'Salir del grupo' })
    .getByRole('button', { name: 'Salir del grupo', exact: true })
    .click();
  expect((await left).status()).toBe(200);
  await expect(page.getByText('Selecciona un grupo o crea uno nuevo')).toBeVisible();
  await expect(page.locator('.group-item').filter({ hasText: 'Grupo de fiabilidad' })).toHaveCount(
    0
  );
  expect(
    (await request.get(`/api/user-groups/${f.group}/notes`, { headers: f.memberHeaders })).status()
  ).toBe(403);
});

test('una persona expulsada mientras mira el grupo recibe el aviso', async ({ page, request }) => {
  const f = await groupWithMember(request);
  const created = await request.post(`/api/user-groups/${f.group}/notes`, {
    headers: f.memberHeaders,
    data: { title: 'Nota del miembro', content: 'Texto inicial' },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).note.id as string;
  await loginUI(page, f.member);
  await openGroup(page, f.group);
  const card = page.locator(`.note-card[data-note-id="${id}"]`);
  await expect(
    card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
  ).toHaveValue('Texto inicial');
  const removed = await request.delete(`/api/user-groups/${f.group}/members/${f.member.id}`, {
    headers: f.ownerHeaders,
  });
  expect(removed.status()).toBe(200);
  await card
    .getByRole('textbox', { name: 'Contenido de la nota', exact: true })
    .fill('Texto tras perder acceso');
  const rejected = page.waitForResponse(
    r =>
      r.url().endsWith(`/api/user-groups/${f.group}/notes/${id}`) && r.request().method() === 'PUT'
  );
  await card.getByRole('textbox', { name: 'Contenido de la nota', exact: true }).blur();
  expect((await rejected).status()).toBe(403);
  await expect(page.getByText('Ya no formas parte de este grupo', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(page.getByText('Selecciona un grupo o crea uno nuevo')).toBeVisible();
});

test('la nota ajena es de solo lectura y permite exportar sin eliminar', async ({
  page,
  request,
}) => {
  const f = await groupWithMember(request);
  const created = await request.post(`/api/user-groups/${f.group}/notes`, {
    headers: f.ownerHeaders,
    data: { title: 'Nota de la propietaria', content: 'Contenido ajeno' },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).note.id as string;
  await loginUI(page, f.member);
  await openGroup(page, f.group);
  const card = page.locator(`.note-card[data-note-id="${id}"]`);
  await expect(
    card.getByRole('textbox', { name: 'Título de la nota', exact: true })
  ).toHaveAttribute('readonly', '');
  await expect(
    card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
  ).toHaveAttribute('readonly', '');
  await expect(
    card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
  ).toHaveValue('Contenido ajeno');
  await expect(card.getByRole('button', { name: 'Eliminar', exact: true })).toHaveCount(0);
  await expect(card.getByTitle('Fijar nota')).toHaveCount(0);
  await card.getByTitle('Exportar nota', { exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'TXT', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.txt$/);
});
