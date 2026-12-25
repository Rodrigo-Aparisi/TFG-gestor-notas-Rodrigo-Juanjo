import { APIRequestContext, expect, test } from '@playwright/test';
import { png } from '../helpers/images';
import { expectInsideOf, expectInsideScreen, lowContrastTexts, offStyle } from '../helpers/layout';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { zip } from '../helpers/zip';

const keepNote = (title: string, usec: number, more: object = {}) =>
  JSON.stringify({
    title,
    textContent: 'Llevar libro',
    createdTimestampUsec: usec,
    userEditedTimestampUsec: usec,
    isTrashed: false,
    isArchived: false,
    isPinned: false,
    ...more,
  });

const takeout = {
  name: 'takeout.zip',
  mimeType: 'application/zip',
  buffer: zip({
    'Takeout/Keep/Viaje.json': keepNote('Viaje a Roma', 1_600_000_000_000_000, {
      labels: [{ name: 'Viajes' }],
      attachments: [
        { filePath: 'mapa.png', mimetype: 'image/png' },
        { filePath: 'voz.3gp', mimetype: 'audio/3gpp' },
      ],
    }),
    'Takeout/Keep/mapa.png': png('azul').buffer,
    'Takeout/Keep/voz.3gp': 'audio',
    'Takeout/Keep/Compra.json': keepNote('Compra', 1_610_000_000_000_000, {
      isArchived: true,
      textContent: '<img src=x onerror="document.title=\'mal\'">',
    }),
    'Takeout/Keep/Vieja.json': keepNote('Vieja', 1_500_000_000_000_000, { isTrashed: true }),
  }),
};

type Note = { id: string; title: string; content: string; version: number };
async function notesOf(request: APIRequestContext, headers: Record<string, string>) {
  const { notes } = await (await request.get('/api/notes', { headers })).json();
  return (notes as Note[]).sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`traer las notas de Google Keep en ${name}`, async ({ page, request }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    await loginUI(page, user);
    await page.goto('/settings');
    const section = page.locator('#cuenta-importar');
    await section.getByRole('button', { name: 'Traer notas de otra aplicación' }).click();
    await expect(section.getByRole('button', { name: 'Elegir archivo' })).toBeVisible();

    // Primero se ve qué entra y qué no, sin guardar nada
    const file = section.locator('input[type="file"]');
    await file.setInputFiles(takeout);
    await expect(section.getByRole('status')).toHaveText(
      'Google Keep: 2 notas, 1 imagen y 1 etiqueta.'
    );
    await expect(section.getByText('voz.3gp, de «Viaje a Roma»')).toBeVisible();
    await expect(section.getByText('Vieja: estaba en la papelera')).toBeVisible();
    expect(await notesOf(request, headers)).toEqual([]);
    await section.screenshot({ path: `test-results/importar-resumen-${name}.png` });
    await expectInsideOf(page, '#cuenta-importar button', '#cuenta-importar');
    expect(await lowContrastTexts(page, '#cuenta-importar')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);

    await section.getByRole('button', { name: 'Traer 2 notas' }).click();
    await expect(section.getByText('Listo: 2 notas y 1 imagen.')).toBeVisible();
    const [shopping, trip] = await notesOf(request, headers);
    expect(trip).toMatchObject({
      title: 'Viaje a Roma',
      content: 'Llevar libro\n\nEtiquetas: Viajes',
    });
    expect(shopping.title).toBe('Compra');

    // Repetir el mismo archivo no duplica nada
    await section.getByRole('button', { name: 'Traer otro archivo' }).click();
    await file.setInputFiles(takeout);
    await section.getByRole('button', { name: 'Traer 2 notas' }).click();
    await expect(section.getByText('No hay notas nuevas')).toBeVisible();
    expect(await notesOf(request, headers)).toHaveLength(2);
    await section.screenshot({ path: `test-results/importar-hecho-${name}.png` });

    // En su carpeta, con la imagen; el HTML de una nota se lee, no se ejecuta
    await section.getByRole('link', { name: 'Ver las notas' }).click();
    await expect(page).toHaveURL(/\/notes\?group=\d+$/);
    await expect(page.locator('.note-card')).toHaveCount(2);
    await expect(page.locator('.note-card').filter({ hasText: 'onerror' })).toBeVisible();
    await expect(page.locator('.note-card img').first()).toBeVisible();
    await expect(page).not.toHaveTitle('mal');
    await expectInsideScreen(page, '.note-card');

    // Deshacer se lleva la que sigue igual y deja la que se ha cambiado
    const edited = await request.put(`/api/notes/${trip.id}`, {
      headers,
      data: { content: 'Llevar dos libros', version: trip.version },
    });
    expect(edited.status()).toBe(200);
    await page.goto('/settings');
    await section.getByRole('button', { name: 'Traer notas de otra aplicación' }).click();
    await section.getByRole('button', { name: 'Deshacer' }).click();
    await page
      .getByRole('dialog', { name: 'Deshacer la importación' })
      .getByRole('button', { name: 'Mover a la papelera' })
      .click();
    await expect(section.getByText('1 nota está en la papelera. 1 nota se queda')).toBeVisible();
    expect((await notesOf(request, headers)).map(({ title }) => title)).toEqual(['Viaje a Roma']);
  });
}
