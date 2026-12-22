import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

async function personalNote(request: APIRequestContext) {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const response = await request.post('/api/notes', {
    headers,
    data: { title: 'Nota de fiabilidad', content: 'Texto inicial' },
  });
  expect(response.status()).toBe(201);
  return { user, headers, note: (await response.json()).note as { id: string } };
}
const cardOf = (page: Page, id: string) => page.locator(`.note-card[data-note-id="${id}"]`);
const saving = (page: Page, path: string) =>
  page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'PUT');

for (const choice of ['Usar la mía', 'Quedarme con la otra']) {
  test(`conflicto compartido: ${choice}`, async ({ page, browser, request }) => {
    const { user, headers, note } = await personalNote(request);
    const reader = await createUser(request);
    const shared = await request.post('/api/notes/share', {
      headers,
      data: { noteId: note.id, recipientUserId: reader.id, canEdit: true },
    });
    expect(shared.status()).toBe(200);
    const { baseURL, ignoreHTTPSErrors, locale, timezoneId } = test.info().project.use;
    const other = await browser.newContext({ baseURL, ignoreHTTPSErrors, locale, timezoneId });
    try {
      await loginUI(page, user);
      const readerPage = await other.newPage();
      await loginUI(readerPage, reader);
      await readerPage.getByRole('tab', { name: 'Notas Compartidas' }).click();
      const ownerCard = cardOf(page, note.id);
      const readerCard = cardOf(readerPage, note.id);
      await expect(
        readerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      ).toHaveValue('Texto inicial');
      await ownerCard
        .getByRole('textbox', { name: 'Contenido de la nota', exact: true })
        .fill('Texto de la propietaria');
      const saved = saving(page, `/api/notes/${note.id}`);
      await ownerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true }).blur();
      expect((await saved).status()).toBe(200);

      await readerCard
        .getByRole('textbox', { name: 'Contenido de la nota', exact: true })
        .fill('Mi texto conservado');
      const conflict = saving(readerPage, `/api/notes/shared-notes/${note.id}`);
      await readerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true }).blur();
      expect((await conflict).status()).toBe(409);
      await expect(readerCard.getByRole('alert')).toHaveText(
        'La nota ha cambiado. Tu texto sigue aquí.'
      );
      await readerCard.getByRole('button', { name: 'Ver la otra' }).click();
      await expect(readerCard.locator('pre')).toHaveText('Texto de la propietaria');
      await expect(
        readerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      ).toHaveValue('Mi texto conservado');
      if (choice === 'Usar la mía') {
        const retried = saving(readerPage, `/api/notes/shared-notes/${note.id}`);
        await readerCard.getByRole('button', { name: choice }).click();
        expect((await retried).status()).toBe(200);
      } else {
        await readerCard.getByRole('button', { name: choice }).click();
      }
      const expected = choice === 'Usar la mía' ? 'Mi texto conservado' : 'Texto de la propietaria';
      await expect(
        readerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      ).toHaveValue(expected);
      await expect(readerCard.getByRole('alert')).toHaveCount(0);
      await page.reload();
      await expect(
        ownerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      ).toHaveValue(expected);
      await readerPage.reload();
      await readerPage.getByRole('tab', { name: 'Notas Compartidas' }).click();
      await expect(
        readerCard.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      ).toHaveValue(expected);
    } finally {
      await other.close();
    }
  });
}

for (const expired of [false, true]) {
  test(`guardado fallido conserva el texto y reintenta${expired ? ' tras caducar la sesión' : ''}`, async ({
    page,
    request,
  }) => {
    const { user, note } = await personalNote(request);
    await loginUI(page, user);
    const card = cardOf(page, note.id);
    const path = `/api/notes/${note.id}`;
    const route = `**${path}`;
    await page.route(route, r =>
      r.request().method() === 'PUT' ? r.abort('failed') : r.continue()
    );
    await card
      .getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      .fill('Texto que no se debe perder');
    const failed = page.waitForEvent(
      'requestfailed',
      r => new URL(r.url()).pathname === path && r.method() === 'PUT'
    );
    await card.getByRole('textbox', { name: 'Contenido de la nota', exact: true }).blur();
    await failed;
    await expect(card.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(
      card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
    ).toHaveValue('Texto que no se debe perder');
    await page.unroute(route);

    if (expired) {
      // Respuestas de una sesión caducada, sin alterar almacenamiento ni recargar el documento.
      const unauthorized = {
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'Sesión caducada' } }),
      };
      await page.route(route, r => r.fulfill(unauthorized));
      await page.route('**/api/auth/refresh', r => r.fulfill(unauthorized));
      const renewal = page.waitForResponse(r => r.url().endsWith('/api/auth/refresh'));
      await card.getByRole('button', { name: 'Reintentar' }).click();
      expect((await renewal).status()).toBe(401);
      await expect(page).toHaveURL(/\/login$/);
      await page.unroute(route);
      await page.unroute('**/api/auth/refresh');
      // loginUI navega y destruiría el borrador en memoria: usamos el formulario ya abierto.
      const form = page.locator('.form-box.login');
      await form.locator('input[name="email"]').fill(user.email);
      await form.locator('input[name="password"]').fill(user.password);
      const loggedIn = page.waitForResponse(r => r.url().endsWith('/api/auth/login'));
      await form.getByRole('button', { name: 'Iniciar Sesión' }).click();
      expect((await loggedIn).status()).toBe(200);
      await expect(page).toHaveURL(/\/notes$/);
      await expect(
        card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
      ).toHaveValue('Texto que no se debe perder');
    }
    const retried = saving(page, path);
    await card.getByRole('button', { name: 'Reintentar' }).click();
    expect((await retried).status()).toBe(200);
    await expect(card.getByText('Guardado', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await page.reload();
    await expect(
      card.getByRole('textbox', { name: 'Contenido de la nota', exact: true })
    ).toHaveValue('Texto que no se debe perder');
  });
}

test('una cuenta con 55 notas puede verlas todas', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const titles = Array.from({ length: 55 }, (_, i) => `Nota ${String(i + 1).padStart(2, '0')}`);
  for (const title of titles) {
    const created = await request.post('/api/notes', { headers, data: { title, content: title } });
    expect(created.status()).toBe(201);
  }
  const loaded = page.waitForResponse(
    r => new URL(r.url()).pathname === '/api/notes' && r.request().method() === 'GET'
  );
  await loginUI(page, user);
  expect((await loaded).status()).toBe(200);
  const cards = page.locator('.masonry-grid .note-card');
  await expect(cards).toHaveCount(55);
  const values = await cards
    .getByRole('textbox', { name: 'Título de la nota', exact: true })
    .evaluateAll(inputs => inputs.map(input => (input as HTMLInputElement).value).sort());
  expect(values).toEqual(titles);
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards.last()).toBeVisible();
});
