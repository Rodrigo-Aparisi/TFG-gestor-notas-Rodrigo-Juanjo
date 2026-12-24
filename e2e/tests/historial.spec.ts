import { expect, Page, test } from '@playwright/test';
import { expectInsideOf, expectNoOverlap, lowContrastTexts, offStyle } from '../helpers/layout';
import { contentOf, expectContent, editorOf, openNote } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

const history = (page: Page) => page.getByRole('group', { name: 'Historial de la nota' });
const versions = (page: Page) => history(page).locator('.history-version');
const openHistory = (page: Page) =>
  editorOf(page).getByRole('button', { name: 'Historial', exact: true }).click();

test('una nota de grupo: ver qué cambió, recuperar cómo estaba y deshacerlo', async ({
  page,
  request,
}) => {
  const owner = await createUser(request);
  const member = await createUser(request);
  const ownerHeaders = auth(await apiToken(request, owner));
  const memberHeaders = auth(await apiToken(request, member));
  const group = (
    await (
      await request.post('/api/user-groups', { headers: ownerHeaders, data: { name: 'Casa' } })
    ).json()
  ).group.id as string;
  const invitation = (
    await (
      await request.post(`/api/user-groups/${group}/members`, {
        headers: ownerHeaders,
        data: { recipientUserId: member.id },
      })
    ).json()
  ).invitation.id as string;
  const accepted = await request.post(`/api/user-groups/invitations/${invitation}/accept`, {
    headers: memberHeaders,
    data: {},
  });
  expect(accepted.status()).toBe(200);
  const notes = `/api/user-groups/${group}/notes`;
  const created = await request.post(notes, {
    headers: memberHeaders,
    data: { title: 'Compra', content: 'Pan y leche' },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).note.id as string;

  await loginUI(page, owner);
  await page.goto(`/groups?group=${group}`);
  await openNote(page, id);
  // Se abre con lo último a medio guardar: el historial ya lo tiene
  await contentOf(page).fill('Pan y huevos');
  await openHistory(page);
  await expect(versions(page)).toHaveCount(2);
  await expect(history(page)).toBeFocused();
  await expect(contentOf(page)).toBeHidden();
  const body = history(page).getByRole('region', { name: 'Texto de la versión' });
  await expect(body.locator('del')).toHaveText('leche');
  await expect(body.locator('ins')).toHaveText('huevos');
  await page.screenshot({ path: 'test-results/historial-ancho.png' });
  expect(await offStyle(page)).toEqual([]);
  expect(await lowContrastTexts(page, '.note-history')).toEqual([]);

  await versions(page).nth(1).click();
  await history(page).getByRole('button', { name: 'Recuperar esta versión' }).click();
  await expectContent(page, 'Pan y leche');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expectContent(page, 'Pan y huevos');

  // Otra persona guarda mientras la nota está abierta: no se pisa lo suyo
  const other = await request.put(`${notes}/${id}`, {
    headers: memberHeaders,
    data: { content: 'Pan y queso' },
  });
  expect(other.status()).toBe(200);
  await contentOf(page).fill('Pan y uvas');
  await expect(editorOf(page).getByText('La nota ha cambiado')).toBeVisible();
  await openHistory(page);
  await page.setViewportSize({ width: 360, height: 740 });
  // El detalle anterior sigue pintado hasta que llega el de esta versión
  const chosen = await versions(page).nth(1).getAttribute('data-version');
  const arrived = page.waitForResponse(response => response.url().endsWith(`/history/${chosen}`));
  await versions(page).nth(1).click();
  await arrived;
  await expect(
    history(page).getByRole('button', { name: 'Recuperar esta versión' })
  ).toBeDisabled();
  await expect(history(page).getByRole('button', { name: 'Cómo quedó' })).toBeVisible();
  await expectInsideOf(page, '.history-detail button', '.history-detail');
  await expectNoOverlap(page, '.history-detail button');
  await page.screenshot({ path: 'test-results/historial-estrecho.png' });
});

test('en el móvil se ve la lista o la versión, y Escape vuelve paso a paso', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const created = await request.post('/api/notes', {
    headers,
    data: { title: 'Viaje', content: 'Billetes\nHotel' },
  });
  expect(created.status()).toBe(201);
  const { id, version } = (await created.json()).note;
  const edited = await request.put(`/api/notes/${id}`, {
    headers,
    data: { content: 'Billetes\nHotel\nSeguro', version },
  });
  expect(edited.status()).toBe(200);
  await loginUI(page, user);
  await openNote(page, id);
  await openHistory(page);
  await expect(versions(page).first()).toBeVisible();
  const recover = history(page).getByRole('region', { name: 'Texto de la versión' });
  await expect(recover).toBeHidden();
  await page.screenshot({ path: 'test-results/historial-movil-lista.png' });

  await versions(page).first().click();
  await expect(recover).toContainText('Seguro');
  await expect(versions(page).first()).toBeHidden();
  const toList = history(page).getByRole('button', { name: 'Volver a la lista de versiones' });
  await expect(toList).toBeFocused();
  await page.screenshot({ path: 'test-results/historial-movil-version.png' });
  const small = await history(page)
    .locator('button:visible')
    .evaluateAll(all =>
      all.filter(b => b.getBoundingClientRect().height < 43.5).map(b => b.textContent)
    );
  expect(small).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(versions(page).first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(history(page)).toHaveCount(0);
  await expect(editorOf(page).getByRole('button', { name: 'Historial' })).toBeFocused();
  await expectContent(page, 'Billetes\nHotel\nSeguro');
});
