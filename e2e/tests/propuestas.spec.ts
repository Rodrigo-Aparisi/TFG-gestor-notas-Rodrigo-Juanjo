import { APIRequestContext, expect, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

/** Lo que hace un asistente: llamar a una herramienta con su llave, sin sesión ni cookies. */
async function call(request: APIRequestContext, token: string, name: string, args: object) {
  const response = await request.post('/api/mcp', {
    headers: { ...auth(token), Accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
  expect(response.status()).toBe(200);
  const body = await response.text();
  const { result } = JSON.parse(body.slice(body.indexOf('{')));
  expect(result.isError, body).toBeFalsy();
  return JSON.parse(result.content[0].text);
}

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`aceptar, deshacer y rechazar lo que propone un asistente en ${name}`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    const created = await request.post('/api/notes', {
      headers,
      data: { title: 'Viaje a Roma', content: 'Vuelo a las 9\nHotel sin reservar' },
    });
    const id = (await created.json()).note.id as string;
    const list = async () =>
      (await (await request.get('/api/notes', { headers })).json()).notes as {
        id: string;
        content: string;
      }[];
    const content = async () => (await list()).find(note => note.id === id)?.content;
    const key = await request.post('/api/account/read-keys', {
      headers,
      data: {
        name: 'Claude',
        purpose: 'asistente',
        days: 30,
        allNotes: true,
        folderIds: [],
        reminders: true,
        autonomy: 'propone',
        password: user.password,
      },
    });
    expect(key.status(), await key.text()).toBe(201);
    const { token } = await key.json();
    const { version } = await call(request, token, 'leer_nota', { id });
    await call(request, token, 'proponer_cambio', {
      id,
      version,
      texto: 'Vuelo a las 9\nHotel reservado',
      motivo: 'Lo confirmaste ayer.',
    });
    await call(request, token, 'proponer_nota', { titulo: 'Maleta', texto: 'Adaptador' });
    expect(await content()).toBe('Vuelo a las 9\nHotel sin reservar');

    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await page.goto('/proposals');
    const waiting = page.getByRole('list', { name: 'Esperan' });
    await expect(waiting.getByRole('listitem')).toHaveCount(2);
    await page.screenshot({ path: `test-results/propuestas-lista-${name}.png` });
    await expectInsideOf(page, '.proposal-card > *', '.proposals-page');
    expect(await lowContrastTexts(page, '.proposals-page')).toEqual([]);
    await page.mouse.move(0, 0);
    await expect.poll(() => offStyle(page)).toEqual([]);

    await waiting
      .getByRole('listitem')
      .filter({ hasText: 'Viaje a Roma' })
      .getByRole('link')
      .click();
    await expect(page.getByText('Lo confirmaste ayer.')).toBeVisible();
    await page.screenshot({ path: `test-results/propuestas-cambio-${name}.png` });
    expect(await lowContrastTexts(page, '.proposals-page')).toEqual([]);
    await page.getByRole('button', { name: 'Aceptar', exact: true }).click();
    await expect(waiting.getByRole('listitem')).toHaveCount(1);
    expect(await content()).toBe('Vuelo a las 9\nHotel reservado');

    await page.getByRole('button', { name: 'Deshacer Viaje a Roma' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Deshecho' })).toHaveCount(1);
    expect(await content()).toBe('Vuelo a las 9\nHotel sin reservar');

    await waiting.getByRole('link').click();
    await page.getByRole('button', { name: 'Rechazar' }).click();
    await expect(page.getByRole('heading', { name: 'Propuestas', exact: true })).toBeVisible();
    await expect(waiting).toHaveCount(0);
    await page.screenshot({ path: `test-results/propuestas-hechas-${name}.png` });
    expect(await list()).toHaveLength(1);
  });
}
