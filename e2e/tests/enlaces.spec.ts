import { expect, test } from '@playwright/test';
import { expectInsideOf, expectNoOverlap, lowContrastTexts, offStyle } from '../helpers/layout';
import { cardOf, contentOf, editorOf, expectContent, openNote, titleOf } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`enlazar notas en ${name}: se elige, se abre, se vuelve y se ve quién la cita`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    const create = async (title: string, content: string) =>
      (await (await request.post('/api/notes', { headers, data: { title, content } })).json()).note
        .id as string;
    const trip = await create('Viaje a Roma', '');
    const list = await create('Maleta', 'Ropa y libro');
    const stored = async () => {
      const { notes } = await (await request.get('/api/notes', { headers })).json();
      return notes.find((note: { id: string }) => note.id === trip)?.content;
    };
    await loginUI(page, user);
    await openNote(page, trip);
    const editor = editorOf(page);
    await contentOf(page).click();

    // Dos corchetes abren el buscador, y al elegir se sigue escribiendo donde se estaba
    await page.keyboard.type('Llevar [[');
    const search = page.getByRole('dialog', { name: 'Enlazar nota' });
    await expect(search).toBeVisible();
    await expect(search.getByRole('button', { name: /Viaje a Roma/ })).toHaveCount(0);
    await expect(search.getByRole('button', { name: /Maleta/ })).toBeVisible();
    await page.screenshot({ path: `test-results/enlaces-buscador-${name}.png` });
    await page.keyboard.type('male');
    await page.keyboard.press('Enter');
    await expect(search).toHaveCount(0);
    await page.keyboard.type(' entera');
    await expectContent(page, 'Llevar Maleta entera');
    await expect.poll(stored).toBe(`Llevar [[${list}]] entera`);

    // Cerrar el buscador sin elegir no cambia el texto ni cierra la nota
    await editor.getByRole('button', { name: 'Enlazar nota' }).click();
    await expect(search).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await page.keyboard.type('.');
    await expectContent(page, 'Llevar Maleta entera.');

    // Se abre sin esperar a que se guarde, y la otra dice quién la cita
    await editor.getByRole('button', { name: 'Abrir nota: Maleta' }).click();
    await expect(titleOf(page)).toHaveValue('Maleta');
    const mentions = editor.getByRole('region', { name: 'Notas que la citan' });
    await expect(mentions).toContainText('Llevar Maleta entera.');
    await expectInsideOf(page, '.note-mentions button', '.note-editor');
    await expectNoOverlap(page, '.note-editor button');
    expect(await lowContrastTexts(page, '.note-editor')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);
    await page.screenshot({ path: `test-results/enlaces-citas-${name}.png` });
    await page.goBack();
    await expect(titleOf(page)).toHaveValue('Viaje a Roma');
    await expectContent(page, 'Llevar Maleta entera.');
    await expect.poll(stored).toBe(`Llevar [[${list}]] entera.`);

    // Con otro nombre sigue siendo la misma nota; y cerrar cierra todo lo abierto por enlaces
    await editor.getByRole('button', { name: 'Abrir nota: Maleta' }).click();
    await expect(titleOf(page)).toHaveValue('Maleta');
    await titleOf(page).fill('Equipaje');
    await mentions.getByRole('button', { name: /Viaje a Roma/ }).click();
    await expectContent(page, 'Llevar Equipaje entera.');
    await editor.getByRole('button', { name: 'Cerrar nota', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(page).toHaveURL(/\/notes$/);
    await expect(cardOf(page, trip)).toContainText('Llevar Equipaje entera.');

    // En la papelera ya no se abre, pero se sabe cuál era
    const { version } = (await (await request.get('/api/notes', { headers })).json()).notes.find(
      (note: { id: string }) => note.id === list
    );
    expect(version).toBeGreaterThan(1);
    expect((await request.delete(`/api/notes/${list}`, { headers })).ok()).toBe(true);
    await page.reload();
    await expect(cardOf(page, trip)).toContainText('Equipaje (en la papelera)');
    await openNote(page, trip);
    await expect(editor.getByRole('button', { name: /^Abrir nota/ })).toHaveCount(0);
    await page.screenshot({ path: `test-results/enlaces-papelera-${name}.png` });
  });
}

test('una nota sin título se enlaza por su texto, y cerrar no la deja detrás', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const create = async (content: string, title = '') =>
    (await (await request.post('/api/notes', { headers, data: { title, content } })).json()).note
      .id as string;
  const shopping = await create('Compra de hoy\npan y leche');
  const plan = await create(`Antes, [[${shopping}]]`, 'Plan');
  await loginUI(page, user);
  await expect(cardOf(page, plan)).toContainText('Antes, Compra de hoy');

  // Abierta por su dirección, no hay una página propia a la que volver: se queda en el tablero
  await page.goto(`/notes?note=${plan}`);
  await expectContent(page, 'Antes, Compra de hoy');
  await editorOf(page).getByRole('button', { name: 'Abrir nota: Compra de hoy' }).click();
  await expectContent(page, 'Compra de hoy\npan y leche');
  await editorOf(page).getByRole('button', { name: 'Cerrar nota', exact: true }).click();
  await expect(editorOf(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/notes$/);
  await page.goBack();
  await expect(cardOf(page, plan)).toBeVisible();
  await expect(editorOf(page)).toHaveCount(0);
});
