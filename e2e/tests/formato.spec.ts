import { expect, test } from '@playwright/test';
import { expectInsideOf, expectNoOverlap, lowContrastTexts, offStyle } from '../helpers/layout';
import { cardOf, closeNote, contentOf, editorOf, expectContent, openNote } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`escribir con formato en ${name}: se ve, se guarda en Markdown y se lee en la tarjeta`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    const created = await request.post('/api/notes', {
      headers,
      data: { title: 'Viaje a Roma', content: '' },
    });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()).note;
    const stored = async () => {
      const { notes } = await (await request.get('/api/notes', { headers })).json();
      return notes.find((note: { id: string }) => note.id === id)?.content;
    };
    await loginUI(page, user);
    await openNote(page, id);
    const editor = editorOf(page);
    const text = contentOf(page);
    await text.click();

    // Las teclas hacen la lista, y dos Enter seguidos la terminan
    await page.keyboard.type('## Maleta\n- [ ] Ropa\nLibro\n\n');
    await editor.getByRole('button', { name: 'Negrita' }).click();
    await page.keyboard.type('Ojo');
    await editor.getByRole('button', { name: 'Negrita' }).click();
    await page.keyboard.type(' con el peso');
    const written = '## Maleta\n- [ ] Ropa\n- [ ] Libro\n**Ojo** con el peso';
    await expect.poll(stored).toBe(written);

    // La casilla se toca sin que el cursor se vaya de donde estaba
    await editor.getByRole('checkbox', { name: 'Libro' }).click();
    await expect(editor.getByRole('checkbox', { name: 'Libro' })).toBeChecked();
    await page.keyboard.type('!');
    const final = '## Maleta\n- [ ] Ropa\n- [x] Libro\n**Ojo** con el peso!';
    await expect.poll(stored).toBe(final);

    await editor.getByRole('textbox', { name: 'Título de la nota' }).focus();
    await expectContent(page, 'Maleta\n Ropa\n Libro\nOjo con el peso!');
    await expect(text.locator('.note-heading-2')).toHaveText('Maleta');
    await expect(text.locator('strong')).toHaveText('Ojo');
    await expectInsideOf(page, '.cm-line', '.note-editor');
    await expectNoOverlap(page, '.note-editor button');
    expect(await lowContrastTexts(page, '.note-editor')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);
    await page.screenshot({ path: `test-results/formato-${name}.png` });

    await closeNote(page);
    const card = cardOf(page, id);
    await expect(card).toContainText('Ojo con el peso!');
    await expect(card).not.toContainText('**');
    await expect(card).not.toContainText('[x]');
    await page.screenshot({ path: `test-results/formato-tarjeta-${name}.png` });
    await page.reload();
    await openNote(page, id);
    await expect(editor.getByRole('checkbox', { name: 'Libro' })).toBeChecked();
    expect(await stored()).toBe(final);
  });
}
