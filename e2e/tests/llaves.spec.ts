import { APIRequestContext, expect, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

/** Lo que hace un asistente: preguntar con la llave, sin sesión ni cookies. */
const search = (request: APIRequestContext, token: string) =>
  request.post('/api/mcp', {
    headers: { ...auth(token), Accept: 'application/json, text/event-stream' },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'buscar_notas', arguments: {} },
    },
  });

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`crear, usar y quitar una llave en ${name}`, async ({ page, request }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    const ids: string[] = [];
    for (const title of ['Viaje a Roma', 'Diario']) {
      const created = await request.post('/api/notes', { headers, data: { title, content: 'x' } });
      ids.push((await created.json()).note.id);
    }
    const folder = await request.post('/api/groups', {
      headers,
      data: { name: 'Viajes', noteIds: [ids[0]] },
    });
    expect(folder.ok()).toBe(true);

    await loginUI(page, user);
    await page.goto('/settings');
    const section = page.locator('#cuenta-asistente');
    await section.getByRole('button', { name: 'Crear una llave' }).click();
    const dialog = page.getByRole('dialog', { name: 'Crear una llave' });
    await expect(dialog.getByLabel('Nombre')).toBeFocused();
    await dialog.getByLabel('Nombre').fill('Claude en el portátil');
    await dialog.getByLabel('Solo algunas carpetas').check();
    await dialog.getByLabel('Viajes').check();
    await dialog.getByLabel('Tu contraseña de Olympus').fill(user.password);
    await page.screenshot({ path: `test-results/llaves-formulario-${name}.png` });
    // El formulario se desplaza: el botón queda al final
    await dialog.getByRole('button', { name: 'Crear llave' }).scrollIntoViewIfNeeded();
    await expectInsideOf(page, '.read-key-form button', '[role="dialog"]');
    expect(await lowContrastTexts(page, '.read-key-form')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Crear llave' }).click();

    await expect(
      section.getByRole('heading', { name: 'Llave «Claude en el portátil» creada' })
    ).toBeFocused();
    const token = await section.getByLabel(/la llave sola/).inputValue();
    await section.getByLabel(/Para Claude Code/).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/llaves-creada-${name}.png` });
    await expectInsideOf(page, '#cuenta-asistente button', '#cuenta-asistente');
    await expectInsideOf(page, '#cuenta-asistente textarea', '#cuenta-asistente');
    expect(await lowContrastTexts(page, '#cuenta-asistente')).toEqual([]);
    // En el móvil el ratón queda sobre el botón de la barra, y su color cambia poco a poco
    await page.mouse.move(0, 0);
    await expect.poll(() => offStyle(page)).toEqual([]);

    const answer = await search(request, token);
    expect(answer.status()).toBe(200);
    const text = await answer.text();
    expect(text).toContain('Viaje a Roma');
    expect(text).not.toContain('Diario');

    await page.reload();
    const key = section.getByRole('listitem');
    await expect(key).toContainText('Carpeta: Viajes.');
    await expect(key).toContainText('Último uso:');
    await expect(section.getByLabel(/la llave sola/)).toHaveCount(0);

    const quit = key.getByRole('button', { name: 'Quitar la llave Claude en el portátil' });
    // El texto cabe en su botón: la caja puede estar en su sitio y el texto salirse.
    expect(await quit.evaluate(b => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
    await quit.click();
    await page.getByRole('button', { name: 'Quitar llave' }).click();
    await expect(key).toHaveCount(0);
    expect((await search(request, token)).status()).toBe(401);
  });
}
