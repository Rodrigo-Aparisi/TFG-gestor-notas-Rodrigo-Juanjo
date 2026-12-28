import { expect, Page, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { contentOf, editorOf, expectContent, openNote } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

const smallButtons = (page: Page, container: string) =>
  page
    .locator(`${container} button:visible`)
    .evaluateAll(all =>
      all.filter(b => b.getBoundingClientRect().height < 43.5).map(b => b.textContent)
    );

test('proponer un cambio en una nota de solo lectura y verlo aceptado', async ({
  page,
  browser,
  request,
}) => {
  const owner = await createUser(request);
  const reader = await createUser(request);
  const ownerHeaders = auth(await apiToken(request, owner));
  const created = await request.post('/api/notes', {
    data: { title: 'Cena del viernes', content: 'Tortilla\nEnsalada' },
    headers: ownerHeaders,
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).note.id as string;
  const shared = await request.post('/api/notes/share', {
    data: { noteId: id, recipientUserId: reader.id, canEdit: false, includeImages: false },
    headers: ownerHeaders,
  });
  expect(shared.ok()).toBe(true);
  const stored = async () => {
    const { notes } = await (await request.get('/api/notes', { headers: ownerHeaders })).json();
    return notes.find((note: { id: string }) => note.id === id).content as string;
  };

  // Quien la lee, en el móvil: propone, y la nota no cambia
  const { baseURL, ignoreHTTPSErrors, locale, timezoneId } = test.info().project.use;
  const phone = await browser.newContext({
    baseURL,
    ignoreHTTPSErrors,
    locale,
    timezoneId,
    viewport: { width: 360, height: 740 },
  });
  try {
    const theirs = await phone.newPage();
    await loginUI(theirs, reader);
    await theirs.goto('/groups');
    await openNote(theirs, id);
    await expect(contentOf(theirs)).toHaveAttribute('aria-readonly', 'true');
    await theirs.getByRole('button', { name: 'Proponer un cambio' }).click();
    const form = theirs.locator('.propose');
    await expect(form.getByRole('heading', { name: 'Proponer un cambio' })).toBeFocused();
    await form.getByRole('textbox', { name: 'Texto' }).fill('Tortilla\nEnsalada\nHelado');
    await form.getByLabel('Por qué (opcional)').fill('Falta el postre');
    await theirs.screenshot({ path: 'test-results/personas-proponer-movil.png' });
    await expectInsideOf(theirs, '.propose button', '.propose');
    expect(await smallButtons(theirs, '.propose')).toEqual([]);
    expect(await lowContrastTexts(theirs, '.propose')).toEqual([]);
    expect(await offStyle(theirs)).toEqual([]);

    // Salir con algo escrito pregunta antes
    await form.getByRole('button', { name: 'Cancelar' }).click();
    const sure = theirs.getByRole('dialog', { name: 'Descartar la propuesta' });
    await sure.getByRole('button', { name: 'Cancelar' }).click();
    await expect(form.getByRole('textbox', { name: 'Texto' })).toHaveValue(
      'Tortilla\nEnsalada\nHelado'
    );

    await form.getByRole('button', { name: `Enviar a ${owner.username}` }).click();
    const bar = theirs.locator('.propose-bar');
    await expect(bar).toContainText(`Tu propuesta espera a ${owner.username}`);
    await theirs.screenshot({ path: 'test-results/personas-espera-movil.png' });
    expect(await smallButtons(theirs, '.propose-bar')).toEqual([]);
    expect(await stored()).toBe('Tortilla\nEnsalada');

    // Quien la tiene: la ve firmada por la persona y la acepta
    await loginUI(page, owner);
    await page.goto('/proposals');
    const waiting = page.getByRole('list', { name: 'Esperan' });
    await expect(waiting).toContainText(`${reader.username} propone:`);
    await waiting.getByRole('link', { name: /Cena del viernes/ }).click();
    await expect(page.locator('.proposals-page')).toContainText('Falta el postre');
    await expect(page.locator('.proposals-page')).toContainText(reader.username);
    await page.screenshot({ path: 'test-results/personas-mirar-ancho.png' });
    await page.getByRole('button', { name: 'Aceptar', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Hecho hace poco' })).toContainText(
      `De ${reader.username}, lo aceptaste tú`
    );
    expect(await stored()).toBe('Tortilla\nEnsalada\nHelado');

    // El historial dice de quién era
    await page.goto(`/notes?note=${id}`);
    await editorOf(page).getByRole('button', { name: 'Historial', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Historial de la nota' })).toContainText(
      `Propuesta de ${reader.username}, la aceptaste tú`
    );

    // Y quien la propuso ve cómo quedó y lee el texto nuevo
    await theirs.goto('/proposals');
    const mine = theirs.getByRole('list', { name: 'Las tuyas' });
    await expect(mine).toContainText(`Aceptada por ${owner.username}`);
    await theirs.screenshot({ path: 'test-results/personas-tuyas-movil.png' });
    await expectInsideOf(theirs, '.proposal-card > *', '.proposals-page');
    await mine.getByRole('link', { name: 'Abrir la nota Cena del viernes' }).click();
    await expectContent(theirs, 'Tortilla\nEnsalada\nHelado');
    await expect(theirs.getByRole('button', { name: 'Proponer un cambio' })).toBeVisible();
  } finally {
    await phone.close();
  }
});
