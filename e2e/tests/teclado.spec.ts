import { expect, Locator, Page, test } from '@playwright/test';
import {
  cardOf,
  contentOf,
  expectContent,
  editorOf,
  newNoteButton,
  titleOf,
} from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { navLink } from '../helpers/navigation';

// Los recorridos parten del foco real. No se usa focus(), click() ni fill() para llegar a un control.
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let step = 0; step < 160; step++) {
    if (await target.evaluate(element => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'El control debe ser alcanzable con Tab').toBeFocused();
}

async function activate(page: Page, target: Locator) {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

test('crear, compartir y borrar una nota solo con teclado; Escape cierra una capa', async ({
  page,
  request,
}) => {
  const owner = await createUser(request);
  const recipient = await createUser(request);
  await loginUI(page, owner);
  const created = page.waitForResponse(
    response => response.url().endsWith('/api/notes') && response.request().method() === 'POST'
  );
  await activate(page, newNoteButton(page));
  await expect(contentOf(page)).toBeFocused();
  await page.keyboard.type('Texto que se conserva al salir con Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(titleOf(page)).toBeFocused();
  await page.keyboard.type('Nota de teclado');
  const response = await created;
  expect(response.status()).toBe(201);
  const { note } = await response.json();
  const card = cardOf(page, note.id);
  const editor = editorOf(page);
  await page.keyboard.press('Control+Enter');
  await expect(editor).toHaveCount(0);
  const open = card.locator('.note-open');
  await expect(open).toBeFocused();
  await expect(open).toHaveText('Nota de teclado');
  await page.keyboard.press('Enter');
  await expectContent(page, 'Texto que se conserva al salir con Tab');

  const share = editor.getByRole('button', { name: 'Compartir nota' });
  await activate(page, share);
  const panel = page.getByRole('dialog', { name: 'Compartir nota' });
  await expect(panel.getByLabel('Nombre de usuario')).toBeFocused();
  await page.keyboard.type(recipient.username);
  await activate(page, panel.getByRole('button', { name: `Seleccionar ${recipient.username}` }));
  const shared = page.waitForResponse(
    response =>
      response.url().endsWith('/api/notes/share') && response.request().method() === 'POST'
  );
  await activate(page, panel.getByRole('button', { name: 'Compartir', exact: true }));
  expect((await shared).ok()).toBe(true);
  await expect(panel.getByRole('region', { name: 'Permisos de la nota' })).toContainText(
    recipient.username
  );
  // Escape cierra solo la ventana: la nota sigue abierta y el foco vuelve a su botón
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expect(share).toBeFocused();

  const more = editor.getByRole('button', { name: 'Más acciones' });
  await activate(page, more);
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expect(more).toBeFocused();

  await activate(page, editor.getByRole('button', { name: 'Lista con puntos' }));
  await expect(contentOf(page)).toBeFocused();
  await expectContent(page, '• Texto que se conserva al salir con Tab');
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(open).toBeFocused();

  // La nota está compartida: borrarla avisa, y Escape la deja como estaba
  const question = page.getByRole('dialog', { name: 'Mover a la papelera' });
  const choose = async () => {
    await activate(page, card.getByRole('button', { name: 'Más acciones' }));
    // El menú se recorre con las flechas; la papelera es lo último
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: 'Mover a la papelera' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(question.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  };
  await choose();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(card).toHaveCount(1);
  await choose();
  const deleted = page.waitForResponse(
    response => response.url().endsWith('/api/notes/trash') && response.status() === 200
  );
  await activate(page, question.getByRole('button', { name: 'Mover a la papelera' }));
  await deleted;
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
});

test('recordatorios con teclado: completar, abrir, conservar lo escrito y elegir otro día', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  for (const title of ['Alfa', 'Zeta']) {
    const response = await request.post('/api/reminders', {
      headers,
      data: { title, dateTime: new Date().toISOString(), hasTime: false, sendEmail: false },
    });
    expect(response.status()).toBe(201);
  }
  await loginUI(page, user);
  await activate(page, navLink(page, 'Recordatorios'));

  // Al completar uno, el foco pasa al siguiente y no se pierde
  await tabTo(page, page.getByRole('checkbox', { name: 'Completar: Alfa' }));
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox', { name: 'Completar: Alfa' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Completar: Zeta' })).toBeFocused();

  const row = page.getByRole('button', { name: /^Zeta/ });
  await activate(page, row);
  const editor = page.getByRole('dialog', { name: 'Recordatorio: Zeta' });
  const details = editor.getByRole('textbox', { name: 'Detalles' });
  const question = page.getByRole('dialog', { name: 'Descartar cambios' });
  await tabTo(page, details);
  await page.keyboard.type('Sin guardar');
  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(details).toHaveValue('Sin guardar');
  await expect(details).toBeFocused();
  await page.keyboard.press('Escape');
  await activate(page, question.getByRole('button', { name: 'Descartar', exact: true }));
  await expect(editor).toHaveCount(0);
  await expect(row).toBeFocused();

  // El día se cambia con las flechas; Escape cierra solo el mes
  await activate(page, page.getByRole('button', { name: 'Más opciones' }));
  const fresh = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  await expect(fresh.getByRole('textbox', { name: 'Título del recordatorio' })).toBeFocused();
  await page.keyboard.type('Con el teclado');
  await page.setViewportSize({ width: 900, height: 800 });
  const pill = fresh.getByRole('button', { name: /^Fecha: / });
  await activate(page, pill);
  const month = page.getByRole('dialog', { name: 'Elegir fecha' });
  await expect(month).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(month).toHaveCount(0);
  await expect(pill).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(month).toHaveCount(0);
  await activate(page, fresh.getByRole('button', { name: 'Guardar' }));
  await expect(
    page.getByRole('region', { name: 'Mañana' }).getByText('Con el teclado')
  ).toBeVisible();
});
