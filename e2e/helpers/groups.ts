import { APIRequestContext, Page, expect } from '@playwright/test';
import { apiToken, auth, createUser } from './users';

/** Abre el menú de acciones del grupo; con "action", además elige esa opción. */
export async function openGroupMenu(page: Page, action?: string) {
  await page.getByRole('button', { name: 'Más acciones del grupo', exact: true }).click();
  if (action) await page.getByRole('menuitem', { name: action, exact: true }).click();
}

/** Un grupo con su propietaria y otra persona ya dentro. */
export async function groupWithMember(request: APIRequestContext, name = 'Grupo de fiabilidad') {
  const owner = await createUser(request);
  const member = await createUser(request);
  const ownerHeaders = auth(await apiToken(request, owner));
  const memberHeaders = auth(await apiToken(request, member));
  const created = await request.post('/api/user-groups', {
    headers: ownerHeaders,
    data: { name },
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
