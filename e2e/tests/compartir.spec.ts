import { expect, test } from '@playwright/test';
import { cardMenu, cardOf, contentOf, openNote, titleOf } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { navLink } from '../helpers/navigation';

test('compartir una nota con otro usuario en solo lectura', async ({ page, browser, request }) => {
  const owner = await createUser(request);
  const reader = await createUser(request);
  const ownerToken = await apiToken(request, owner);
  const created = await request.post('/api/notes', {
    data: { title: 'Nota compartida', content: 'Solo lectura' },
    headers: auth(ownerToken),
  });
  expect(created.status()).toBe(201);
  const note = (await created.json()).note;

  // El dueño la comparte desde la tarjeta, sin "Permitir edición"
  await loginUI(page, owner);
  const card = cardOf(page, note.id);
  await cardMenu(card, 'Compartir');
  const panel = page.getByRole('dialog', { name: 'Compartir nota' });
  await panel.getByLabel('Nombre de usuario').fill(reader.username);
  await panel.getByRole('button', { name: `Seleccionar ${reader.username}` }).click();
  await expect(panel.getByLabel('Permitir edición')).not.toBeChecked();
  const shared = page.waitForResponse(r => r.url().endsWith('/api/notes/share'));
  await panel.locator('.share-button').click();
  expect((await shared).ok()).toBe(true);

  // El destinatario la ve en "Compartido" sin poder editarla
  const { baseURL, ignoreHTTPSErrors, locale, timezoneId } = test.info().project.use;
  const readerContext = await browser.newContext({
    baseURL,
    ignoreHTTPSErrors,
    locale,
    timezoneId,
  });
  try {
    const readerPage = await readerContext.newPage();
    await loginUI(readerPage, reader);
    await navLink(readerPage, 'Compartido').click();
    const sharedCard = cardOf(readerPage, note.id);
    await expect(sharedCard).toContainText(`Compartida por: ${owner.username}`);
    await openNote(readerPage, note.id);
    await expect(titleOf(readerPage)).toHaveAttribute('readonly', '');
    await expect(contentOf(readerPage)).toHaveAttribute('aria-readonly', 'true');
  } finally {
    await readerContext.close();
  }

  // Y la API no le deja cambiarla
  const readerToken = await apiToken(request, reader);
  const edit = await request.put(`/api/notes/shared-notes/${note.id}`, {
    data: { content: 'Intento de edición' },
    headers: auth(readerToken),
  });
  expect(edit.ok()).toBe(false);
  const notes = await request.get('/api/notes', { headers: auth(ownerToken) });
  const stored = (await notes.json()).notes.find((n: { id: string }) => n.id === note.id);
  expect(stored.content).toBe('Solo lectura');
});
