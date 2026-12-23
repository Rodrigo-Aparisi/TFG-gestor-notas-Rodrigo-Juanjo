import { test, expect, Page } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI, apiToken, auth } from '../helpers/users';
import { openGroupMenu } from '../helpers/groups';
async function open(page: Page, key: string, reader = false) {
  const f = mediaFixture(key);
  await loginUI(page, reader ? f.reader : f.owner);
  await page.goto('/groups?group=' + f.group);
  await expect(page.locator('.group-tabs')).toBeVisible();
  return f;
}
async function transferUI(page: Page, password: string) {
  await openGroupMenu(page, 'Transferir propiedad');
  await page.getByLabel('Contraseña actual').fill(password);
  const response = page.waitForResponse(r => r.url().endsWith('/transfer-ownership'));
  await page.getByRole('button', { name: 'Confirmar transferencia' }).click();
  expect((await response).status()).toBe(200);
  // El menú ya abierto también pierde la opción cuando se recarga el grupo.
  await openGroupMenu(page);
  await expect(
    page.getByRole('menuitem', { name: 'Transferir propiedad', exact: true })
  ).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Salir del grupo', exact: true })).toBeVisible();
}
async function reviewUI(page: Page, password: string) {
  await page.goto('/settings');
  await page.getByLabel('Contraseña actual para la baja').fill(password);
  await page.getByRole('button', { name: 'Revisar baja de cuenta' }).click();
}
test('B13 transfiere desde miembros y convierte al propietario anterior en admin', async ({
  page,
  request,
}) => {
  const f = await open(page, 'b13-transfer');
  await page.locator('.group-tabs .tab').filter({ hasText: 'Miembros' }).click();
  await page.getByRole('button', { name: 'Transferir a ' + f.reader.username }).click();
  await page.getByLabel('Contraseña actual').fill(f.owner.password);
  const done = page.waitForResponse(r => r.url().endsWith('/transfer-ownership'));
  await page.getByRole('button', { name: 'Confirmar transferencia' }).click();
  expect((await done).status()).toBe(200);
  await openGroupMenu(page);
  await expect(page.getByRole('menuitem', { name: 'Eliminar grupo', exact: true })).toHaveCount(0);
  const token = await apiToken(request, f.reader);
  const r = await request.get('/api/user-groups/' + f.group, { headers: auth(token) });
  expect(r.status()).toBe(200);
  const group = (await r.json()).group;
  expect(group.owner_id).toBe(f.reader.id);
  expect(group.members.find((m: { user_id: string }) => m.user_id === f.owner.id).role).toBe(
    'admin'
  );
});
test('B13 borrar grupo exige confirmar todo el contenido y retira imágenes', async ({
  page,
  request,
}) => {
  const f = await open(page, 'b13-delete');
  await openGroupMenu(page, 'Eliminar grupo');
  await page.getByLabel('Contraseña actual').fill(f.owner.password);
  const confirm = page.getByRole('button', { name: 'Confirmar eliminación del grupo' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Confirmo que se elimina el contenido de todos los miembros').check();
  const done = page.waitForResponse(
    r => r.url().endsWith('/api/user-groups/' + f.group) && r.request().method() === 'DELETE'
  );
  await confirm.click();
  expect((await done).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Grupos', exact: true })).toBeVisible();
  await apiToken(request, f.reader);
  expect((await request.get(f.groupUrl)).status()).toBe(404);
});
test('B13 abandonar desde miembros retira lectura e imágenes', async ({ page, context }) => {
  const f = await open(page, 'b13-leave', true);
  expect((await context.request.get(f.groupUrl)).status()).toBe(200);
  await page.locator('.group-tabs .tab').filter({ hasText: 'Miembros' }).click();
  const left = page.waitForResponse(r => r.url().endsWith(`/api/user-groups/${f.group}/leave`));
  await openGroupMenu(page, 'Salir del grupo');
  await page
    .getByRole('dialog', { name: 'Salir del grupo' })
    .getByRole('button', { name: 'Salir del grupo', exact: true })
    .click();
  expect((await left).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Grupos', exact: true })).toBeVisible();
  expect((await context.request.get(f.groupUrl)).status()).toBe(404);
});
test('B13 cuenta lista acciones, transfiere, se elimina y conserva contribuciones', async ({
  page,
  browser,
}) => {
  const f = await open(page, 'b13-account');
  await reviewUI(page, f.owner.password);
  const action = page.getByRole('link', { name: 'Transferir o eliminar Medios sintéticos' });
  await expect(action).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar baja de cuenta' })).toHaveCount(0);
  await action.click();
  await transferUI(page, f.owner.password);
  await reviewUI(page, f.owner.password);
  await expect(page.getByText(/Tus contribuciones e imágenes/)).toBeVisible();
  await page.getByLabel('Escribe ELIMINAR').fill('ELIMINAR');
  await page.getByRole('button', { name: 'Confirmar baja de cuenta' }).click();
  await expect(page).toHaveURL(/\/login$/);
  const other = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: test.info().project.use.baseURL,
  });
  try {
    const reader = await other.newPage();
    await loginUI(reader, f.reader);
    await reader.goto('/groups?group=' + f.group);
    await expect(reader.locator('.note-card .shared-by')).toHaveText(
      'Creado por: Cuenta eliminada'
    );
    await expect(reader.locator('.notes-grid')).not.toContainText(f.owner.username);
    expect((await other.request.get(f.groupUrl)).status()).toBe(200);
    expect((await page.context().request.get(f.groupUrl)).status()).toBe(401);
  } finally {
    await other.close();
  }
});
test('B13 contraseña incorrecta se explica sin una renovación adicional', async ({ page }) => {
  await open(page, 'b13-password');
  let renewals = 0;
  page.on('request', r => {
    if (new URL(r.url()).pathname === '/api/auth/refresh') renewals++;
  });
  await openGroupMenu(page, 'Transferir propiedad');
  await page.getByLabel('Contraseña actual').fill('incorrecta');
  await page.getByRole('button', { name: 'Confirmar transferencia' }).click();
  await expect(page.getByRole('alert')).toHaveText('Contraseña incorrecta');
  expect(renewals).toBe(0);
  await openGroupMenu(page);
  await expect(page.getByRole('menuitem', { name: 'Eliminar grupo', exact: true })).toBeVisible();
});
test('B13 propietario no abandona sin sucesor por UI ni por ninguno de los dos alias HTTP', async ({
  page,
  request,
}) => {
  const f = await open(page, 'b13-owner-exit');
  await page.locator('.group-tabs .tab').filter({ hasText: 'Miembros' }).click();
  await openGroupMenu(page, 'Salir del grupo');
  const dialog = page.getByRole('dialog', { name: 'Transferir propiedad' });
  await expect(dialog.getByLabel('Nuevo propietario')).toHaveValue(f.reader.id);
  await expect(dialog.getByRole('button', { name: 'Ceder y salir' })).toBeDisabled();
  const headers = auth(await apiToken(request, f.owner)),
    base = '/api/user-groups/' + f.group;
  const left = await request.post(base + '/leave', { headers, data: {} });
  expect(left.status()).toBe(409);
  expect((await left.json()).error.code).toBe('GROUP_SUCCESSOR_REQUIRED');
  expect(
    (await request.delete(base + '/members/' + f.owner.id, { headers, data: {} })).status()
  ).toBe(403);
  const current = await request.get(base, { headers });
  expect(current.status()).toBe(200);
  expect((await current.json()).group.owner_id).toBe(f.owner.id);
});
