import { expect, Locator, Page, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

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
  await tabTo(page, page.getByRole('textbox', { name: 'Título de la nueva nota' }));
  await page.keyboard.type('Nota de teclado');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Contenido de la nueva nota' })).toBeFocused();
  await page.keyboard.type('Texto que se conserva al salir con Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Contenido de la nueva nota' })).not.toBeFocused();
  const created = page.waitForResponse(
    response => response.url().endsWith('/api/notes') && response.request().method() === 'POST'
  );
  await activate(page, page.getByRole('button', { name: 'Crear Nota', exact: true }));
  const response = await created;
  expect(response.status()).toBe(201);
  const { note } = await response.json();
  const card = page.locator(`.note-card[data-note-id="${note.id}"]`);
  const expand = card.getByRole('button', { name: 'Abrir en grande' });
  await activate(page, expand);
  await expect(card).toHaveAttribute('role', 'dialog');
  await activate(page, card.getByRole('button', { name: 'Compartir nota' }));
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
  // Escape cierra solo la ventana: la nota sigue en grande y el foco vuelve a su botón
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(card).toHaveClass(/focused/);
  await expect(card.getByRole('button', { name: 'Compartir nota' })).toBeFocused();

  await activate(page, card.getByRole('button', { name: 'Exportar' }));
  await expect(page.getByRole('menuitem', { name: 'Imprimir / PDF' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveClass(/focused/);

  await activate(page, card.getByRole('button', { name: 'Listas' }));
  await expect(page.getByRole('menuitem', { name: 'Lista con viñetas' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Lista numerada' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(card).toHaveClass(/focused/);
  await expect(card.getByRole('button', { name: 'Listas' })).toBeFocused();

  await activate(page, card.getByRole('button', { name: 'Eliminar', exact: true }));
  const question = page.getByRole('dialog', { name: 'Eliminar nota' });
  await expect(question.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(card).toHaveClass(/focused/);
  await page.keyboard.press('Escape');
  await expect(card).not.toHaveClass(/focused/);
  await expect(expand).toBeFocused();

  await activate(page, expand);
  await activate(page, card.getByRole('button', { name: 'Eliminar', exact: true }));
  const deleted = page.waitForResponse(
    response =>
      response.url().endsWith(`/api/notes/${note.id}`) && response.request().method() === 'DELETE'
  );
  await activate(page, question.getByRole('button', { name: 'Eliminar', exact: true }));
  expect((await deleted).ok()).toBe(true);
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
});

test('ordenar recordatorios, abrir la semana y conservar un formulario con teclado', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  for (const title of ['Zeta', 'Alfa']) {
    const response = await request.post('/api/reminders', {
      headers,
      data: {
        title,
        description: '',
        dateTime: new Date().toISOString(),
        statusId: 1,
        hasTime: false,
        sendEmail: false,
      },
    });
    expect(response.status()).toBe(201);
  }
  await loginUI(page, user);
  await activate(page, page.getByRole('button', { name: 'Ir a recordatorios' }));
  const table = page.locator('.dashboard-table');
  const title = table.getByRole('columnheader', { name: /Título/ });
  await activate(page, title.getByRole('button'));
  await expect(title).toHaveAttribute('aria-sort', 'ascending');
  await expect(table.locator('tbody tr').first()).toContainText('Alfa');
  await page.keyboard.press('Enter');
  await expect(title).toHaveAttribute('aria-sort', 'descending');
  await expect(table.locator('tbody tr').first()).toContainText('Zeta');
  await expect(page.getByRole('combobox', { name: 'Filtrar por estado' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Buscar recordatorios' })).toBeVisible();

  await activate(page, page.getByRole('button', { name: 'Nuevo recordatorio', exact: true }));
  const form = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  const draft = form.getByRole('textbox', { name: 'Título del recordatorio' });
  const question = page.getByRole('dialog', { name: 'Descartar recordatorio' });
  await page.keyboard.type('Borrador de la página');
  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(draft).toHaveValue('Borrador de la página');
  await page.keyboard.press('Escape');
  await activate(page, question.getByRole('button', { name: 'Descartar', exact: true }));
  await expect(form).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Nuevo recordatorio', exact: true })
  ).toBeFocused();

  await activate(page, page.getByRole('button', { name: 'Vista semanal', exact: true }));
  const week = page.getByRole('dialog', { name: 'Vista Semanal' });
  await expect(week.getByRole('button', { name: 'Semana anterior' })).toBeFocused();
  await activate(page, week.getByRole('button', { name: 'Semana siguiente' }));
  await activate(page, week.getByRole('button', { name: 'Nuevo recordatorio', exact: true }));
  await expect(draft).toBeFocused();
  await page.keyboard.type('Borrador de la ventana');
  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(draft).toHaveValue('Borrador de la ventana');
  await expect(draft).toBeFocused();
  await page.keyboard.press('Escape');
  await activate(page, question.getByRole('button', { name: 'Descartar', exact: true }));
  await expect(form).toHaveCount(0);
  await expect(week).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(week).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vista semanal', exact: true })).toBeFocused();
});
