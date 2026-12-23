import { APIRequestContext, expect, Page, test } from '@playwright/test';
import {
  expectInsideOf,
  expectInsideScreen,
  expectNoOverlap,
  expectTextInsideOf,
  looks,
  lowContrastTexts,
  offStyle,
  WIDTHS,
} from '../helpers/layout';
import { setup } from '../helpers/invitations';
import { cardMenu, contentOf, editorOf, openNote, titleOf } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';
import { navLink, weekButton } from '../helpers/navigation';

// Una dirección pegada en el título: no tiene espacios por donde partirse
const LONG = 'https://ejemplo.es/una-direccion-larga-que-no-cabe-en-una-sola-linea';

test('una cabecera principal por página y controles de al menos 24 px, principales de 44 en móvil', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/', '/login', '/forgot-password', '/reset-password']) {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveCount(1);
  }
  const user = await createUser(request);
  await createNotes(request, user, [LONG]);
  await loginUI(page, user);
  for (const route of ['/notes', '/groups', '/reminders', '/settings', '/trash']) {
    await page.goto(route);
    await expect(page.locator('h1')).toHaveCount(1);
    const tooSmall = await page.locator('button').evaluateAll(buttons =>
      buttons.flatMap(button => {
        const box = button.getBoundingClientRect();
        if (!box.width || !box.height || getComputedStyle(button).visibility === 'hidden')
          return [];
        const main = button.matches(
          '.btn-primary, .btn-danger, .action-menu-button, .note-open, .week-nav-button, .close-button, .icon-button, .tab'
        );
        const minimum = main ? 44 : 24;
        return box.width < minimum - 0.5 || box.height < minimum - 0.5
          ? [
              `${button.getAttribute('aria-label') || button.textContent}: ${box.width} x ${box.height}, mínimo ${minimum}`,
            ]
          : [];
      })
    );
    expect(tooSmall, route).toEqual([]);
    expect(await offStyle(page), route).toEqual([]);
    expect(await lowContrastTexts(page, 'main'), route).toEqual([]);
  }
});

test('el título completo de la nota abierta cabe en móvil y el foco es visible', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  // Lo más largo que admite un título
  const longest = LONG.repeat(3).slice(0, 200);
  const [id] = await createNotes(request, user, [longest]);
  await page.setViewportSize({ width: 360, height: 800 });
  await loginUI(page, user);
  await openNote(page, id);
  const title = titleOf(page);
  await expect(title).toHaveValue(longest);
  await settled(page);
  const clipped = await title.evaluate(element => ({
    horizontal: element.scrollWidth - element.clientWidth,
    vertical: element.scrollHeight - element.clientHeight,
  }));
  expect(clipped.horizontal).toBeLessThanOrEqual(1);
  expect(clipped.vertical).toBeLessThanOrEqual(1);
  await title.focus();
  // El texto de la nota marca el foco con el cursor; los botones, con el borde.
  await page.keyboard.press('Tab');
  await expect(contentOf(page)).toBeFocused();
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!);
    return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor };
  });
  expect(outline).toEqual({ width: '2px', style: 'solid', color: 'rgb(255, 198, 0)' });
  await expectInsideScreen(page, '.note-editor, .note-editor button, .note-editor textarea');
});

async function createNotes(request: APIRequestContext, user: TestUser, titles: string[]) {
  const headers = auth(await apiToken(request, user));
  const ids: string[] = [];
  for (const title of titles) {
    const response = await request.post('/api/notes', {
      data: { title, content: 'Texto de la nota' },
      headers,
    });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).note.id);
  }
  return ids;
}

// Las tarjetas abiertas cambian de sitio con una transición: se mide y se fotografía al acabar
async function settled(page: Page) {
  await page.evaluate(async () => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.allSettled(
      document
        .getAnimations()
        .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map(animation => animation.finished)
    );
  });
}

async function atEveryWidth(page: Page, check: (width: number) => Promise<void>) {
  for (const width of WIDTHS)
    await test.step(`${width} px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await page.mouse.move(0, 0);
      await settled(page);
      await check(width);
      await page.screenshot({ path: test.info().outputPath(`${width}.png`) });
    });
}

test('notas: buscador, filtros y botones caben y no se pisan', async ({ page, request }) => {
  const user = await createUser(request);
  await createNotes(request, user, [LONG, 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis']);
  await loginUI(page, user);
  await expect(page.locator('.note-card')).toHaveCount(6);
  await page.getByRole('button', { name: 'Buscar en notas' }).click();
  await expect(page.locator('.search-input')).toBeVisible();

  const bars = '.sidebar-new, .bottom-new';
  const tools =
    '.search-input, .sort-dropdown .action-menu-button, .date-filter-button, .search-button';
  await atEveryWidth(page, async width => {
    await expect(async () => {
      await expectInsideScreen(page, `${bars}, ${tools}, .note-card, .note-card button`);
      // Las barras están fijas: las notas pasan por debajo al desplazarse
      await expectNoOverlap(page, `${tools}, .note-card`);
      await expectNoOverlap(page, '.note-card button');
      await expectInsideOf(page, 'button', '.note-card');
      const narrowest = await page
        .locator('.note-card')
        .evaluateAll(cards => Math.min(...cards.map(card => card.getBoundingClientRect().width)));
      expect(narrowest).toBeGreaterThanOrEqual(width <= 560 ? width * 0.4 : 239);
    }).toPass({ timeout: 2000 });
    await page.locator('.date-filter-button').click();
    await expect(page.locator('.mini-calendar-dropdown')).toBeVisible();
    await expectInsideScreen(page, '.mini-calendar-dropdown');
    await page.locator('.sort-dropdown .action-menu-button').first().click();
    await expect(page.locator('.action-menu-popup[aria-label="Ordenar notas"]')).toBeVisible();
    await expectInsideScreen(page, '.action-menu-popup[aria-label="Ordenar notas"]');
    await page.keyboard.press('Escape');
    await page.locator('.active-group-header').click();
  });
});

test('nota abierta: todo cabe, nada se pisa y los botones van en una fila', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const [id] = await createNotes(request, user, [LONG]);
  await loginUI(page, user);
  await openNote(page, id);
  await contentOf(page).fill('pan, leche, fruta y verdura para la semana.\n'.repeat(60));
  await atEveryWidth(page, async () => {
    await expectInsideScreen(page, '.note-editor, .note-editor button');
    await expectNoOverlap(page, '.note-editor button');
    await expectInsideOf(page, 'button', '.note-editor');
    for (const row of ['.note-editor-header', '.note-editor-tools']) {
      const tops = await editorOf(page)
        .locator(`${row} button:visible`)
        .evaluateAll(buttons => buttons.map(b => Math.round(b.getBoundingClientRect().top)));
      expect(tops.length).toBeGreaterThan(2);
      expect(Math.max(...tops) - Math.min(...tops), `${row}: ${tops}`).toBeLessThan(8);
    }
  });
});

test('compartir: la ventana cabe en la pantalla y sus textos se leen', async ({
  page,
  request,
}) => {
  const owner = await createUser(request);
  const friend = await createUser(request);
  const [id] = await createNotes(request, owner, ['Para compartir']);
  const shared = await request.post('/api/notes/share', {
    data: { noteId: id, recipientUserId: friend.id, canEdit: true, includeImages: false },
    headers: auth(await apiToken(request, owner)),
  });
  expect(shared.ok(), await shared.text()).toBe(true);
  await loginUI(page, owner);
  await cardMenu(page.locator('.note-card'), 'Compartir');
  const panel = page.locator('.share-note-container');
  await expect(panel.getByRole('button', { name: /revocar/i })).toBeVisible();
  await panel.getByLabel('Nombre de usuario').fill(friend.username);
  await expect(panel.getByRole('button', { name: /seleccionar/i })).toBeVisible();

  expect(await lowContrastTexts(page, '.share-note-container')).toEqual([]);
  await panel.getByRole('button', { name: /seleccionar/i }).click();
  await expect(panel.getByText('Destinatario:')).toBeVisible();
  expect(await lowContrastTexts(page, '.share-note-container')).toEqual([]);

  await atEveryWidth(page, async () => {
    await expect(async () => {
      await expectInsideOf(page, 'button, input, label, span, h3', '.share-note-container');
      await expectInsideScreen(page, '.dialog, .dialog-close');
      const spare = await page
        .locator('.dialog-body')
        .evaluate(body => body.scrollWidth - body.clientWidth);
      expect(spare, 'la ventana no se desplaza hacia los lados').toBeLessThanOrEqual(0);
      await expectNoOverlap(page, '.share-note-container :is(button, label, span, h3)');
    }).toPass({ timeout: 2000 });
    const revoke = panel.getByRole('button', { name: /revocar/i });
    await revoke.scrollIntoViewIfNeeded();
    await expect(revoke).toBeInViewport({ ratio: 0.95 });
  });
});

test('navegación: la barra cabe entera y sus partes no se pisan', async ({ page, request }) => {
  await loginUI(page, await createUser(request));
  await page.goto('/notes');
  const parts =
    '.sidebar-logo, .sidebar-new, .sidebar .nav-item, .sidebar-add, .bottom-item, .bottom-new, .bottom-more';
  const check = async () => {
    await expectInsideScreen(page, parts);
    await expectNoOverlap(page, parts);
  };
  await atEveryWidth(page, check);
  // Entre móvil y tableta, la barra de abajo
  await page.setViewportSize({ width: 601, height: 900 });
  await settled(page);
  await check();

  await page.getByRole('button', { name: 'Más', exact: true }).click();
  await expect(page.getByRole('menuitem')).not.toHaveCount(0);
  await expectInsideScreen(page, '[role=menu], [role=menuitem]');
});

test('grupo: sus notas y sus botones caben', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const created = await request.post('/api/user-groups', { data: { name: 'Olimpo' }, headers });
  expect(created.status(), await created.text()).toBe(201);
  const { group } = await created.json();
  for (const title of [LONG, 'Dos', 'Tres'])
    expect(
      (
        await request.post(`/api/user-groups/${group.id}/notes`, {
          data: { title, content: 'Texto de la nota' },
          headers,
        })
      ).status()
    ).toBe(201);
  await loginUI(page, user);
  await page.goto('/groups');
  await page.getByText('Olimpo').first().click();
  await expect(page.locator('.note-card')).toHaveCount(3);
  await atEveryWidth(page, async width => {
    // Con sitio de sobra el contenido va al lado de la lista, no debajo de ella
    if (width > 768)
      expect((await page.locator('.groups-main').boundingBox())!.x).toBeGreaterThan(200);
    await expectInsideScreen(page, '.note-card, .note-card button');
    await expectNoOverlap(page, '.note-card');
    await expectNoOverlap(page, '.note-card button');
    await expectInsideOf(page, 'button', '.note-card');
    await expectTextInsideOf(page, '.note-card');
    // El nombre, "Invitar miembro" y el menú del grupo comparten cabecera sin tocarse
    const header = '.group-header h1, .group-header button';
    await expectInsideScreen(page, header);
    await expectNoOverlap(page, header);
    const [invite, more] = await page
      .locator('.group-header button')
      .evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().toJSON()));
    expect(Math.abs(invite.y + invite.height / 2 - more.y - more.height / 2)).toBeLessThan(2);
    expect(more.x - invite.right).toBeGreaterThanOrEqual(8);
    await page.getByRole('button', { name: 'Más acciones del grupo' }).click();
    await expectInsideScreen(page, '[role=menu], [role=menuitem]');
    await page.keyboard.press('Escape');
  });
});

test('grupo: los botones de cada miembro caben en su fila', async ({ page, request }) => {
  const { owner, recipient, headers, group } = await setup(request);
  const invited = await request.post(`/api/user-groups/${group}/members`, {
    data: { recipientUserId: recipient.id },
    headers,
  });
  expect(invited.status()).toBe(201);
  const { invitation } = await invited.json();
  const accepted = await request.post(`/api/user-groups/invitations/${invitation.id}/accept`, {
    headers: auth(await apiToken(request, recipient)),
  });
  expect(accepted.ok()).toBe(true);
  await loginUI(page, owner);
  await page.goto('/groups?group=' + group);
  await page.locator('.group-tabs .tab').filter({ hasText: 'Miembros' }).click();
  await page.getByRole('button', { name: 'Editar Permisos' }).click();
  await atEveryWidth(page, async () => {
    const controls = '.member-item :is(button, select)';
    await expectInsideScreen(page, controls);
    await expectNoOverlap(page, controls);
    await expectInsideOf(page, 'button, select, .member-name', '.member-item');
  });
});

test('carpetas: la lista cabe y el menú de cada una sale entero', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const names = ['Trabajo', 'Casa', 'Recetas de la familia y otras cosas de comer', 'Viajes', LONG];
  for (const name of names) {
    const created = await request.post('/api/groups', {
      data: { name, color: '#8fd6a4' },
      headers,
    });
    expect(created.status(), await created.text()).toBe(201);
  }
  await loginUI(page, user);
  const rows = page.locator('.sidebar-folders li');
  const strip = page.locator('.folder-strip a');
  await expect(rows).toHaveCount(names.length);
  const menuFits = async (name: string) => {
    await page.getByRole('button', { name: `Acciones de ${name}`, exact: true }).click();
    await expect(page.getByRole('menuitem')).not.toHaveCount(0);
    await expectInsideScreen(page, '[role=menu], [role=menuitem]');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  };
  await atEveryWidth(page, async width => {
    // En el móvil, una sola fila que se desliza; con más sitio, una carpeta debajo de otra
    const shown = width <= 768 ? strip : rows;
    const tops = await shown.evaluateAll(items => items.map(i => i.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(width <= 768 ? 1 : names.length);
    if (width > 768) {
      await expectNoOverlap(page, '.sidebar-folders li');
      await expectInsideOf(page, 'button, .nav-name', '.sidebar-folders li');
      for (const name of [names[0], LONG]) await menuFits(name);
    } else {
      await expectNoOverlap(page, '.folder-strip a');
      await expectInsideOf(page, '.nav-name', '.folder-strip a');
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
  });
  // En el móvil, el menú va junto al nombre de la carpeta abierta
  await page.setViewportSize({ width: 390, height: 844 });
  await strip.filter({ hasText: LONG }).click();
  await atEveryWidth(page, async width => {
    if (width > 768) return;
    await expectInsideScreen(page, '.folder-header .action-menu-button');
    await expectInsideOf(page, '.active-group-header, button', '.folder-header');
    await menuFits(LONG);
  });
});

test('papelera: cada nota contiene sus botones y la cabecera cabe', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  for (const id of await createNotes(request, user, [LONG, 'Dos', 'Tres', 'Cuatro', 'Cinco']))
    expect((await request.delete(`/api/notes/${id}`, { headers })).ok()).toBe(true);
  await loginUI(page, user);
  await page.goto('/trash');
  await expect(page.locator('.trash-note-card')).toHaveCount(5);
  await atEveryWidth(page, async () => {
    await expectInsideScreen(page, '.trash-note-card, .notes-main button, .notes-main p');
    await expectInsideOf(page, 'button', '.trash-note-card');
    await expectTextInsideOf(page, '.trash-note-card');
    await expectTextInsideOf(page, '.trash-note-card button');
    await expectNoOverlap(page, '.trash-note-card, .trash-notice button');
    await expectNoOverlap(page, '.trash-note-card button, .trash-note-card span');
    await expectNoOverlap(page, '.trash-notice p, .trash-notice button');
  });
});

test('papelera: sus textos se leen', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const [id] = await createNotes(request, user, ['Una']);
  expect((await request.delete(`/api/notes/${id}`, { headers })).ok()).toBe(true);
  await loginUI(page, user);
  await page.goto('/trash');
  await expect(page.locator('.trash-note-card')).toHaveCount(1);
  await settled(page);
  expect(await lowContrastTexts(page, '.notes-main')).toEqual([]);
});

async function createReminders(request: APIRequestContext, user: TestUser, titles: string[]) {
  const headers = auth(await apiToken(request, user));
  for (const [index, title] of titles.entries()) {
    const response = await request.post('/api/reminders', {
      data: { title, dateTime: new Date(Date.now() + (index + 1) * 60000).toISOString() },
      headers,
    });
    expect(response.status()).toBe(201);
  }
}

// De lunes a domingo, enteros; en el móvil, cada día debajo del anterior
async function expectWholeWeek(page: Page, container: string, width: number) {
  const days = page.locator(`${container} .weekday-header-item`);
  await expect(days).toHaveCount(7);
  await expect(days.last()).toContainText('DOM');
  await expectInsideScreen(page, `${container} .weekday-header-item`);
  await expectInsideOf(page, '.weekday-header-item', container);
  await expectNoOverlap(page, `${container} .weekday-header-item`);
  await expectTextInsideOf(page, `${container} .weekday-header-item`);
  const lefts = await days.evaluateAll(all => all.map(day => day.getBoundingClientRect().left));
  expect(new Set(lefts.map(Math.round)).size).toBe(width <= 768 ? 1 : 7);
}

test('semana: se ven los siete días en la página de recordatorios', async ({ page, request }) => {
  const user = await createUser(request);
  await createReminders(request, user, ['Comprar entradas', LONG, 'Tercero']);
  await loginUI(page, user);
  await page.goto('/reminders');
  await expect(page.locator('.week-view-container .reminder-pill').first()).toBeVisible();

  await atEveryWidth(page, async width => {
    await expectWholeWeek(page, '.week-view-container', width);
    await expectTextInsideOf(page, '.nav-button');
  });
});

test('semana: la ventana enseña los siete días y todos sus botones', async ({ page, request }) => {
  const user = await createUser(request);
  await createReminders(request, user, ['Comprar entradas', LONG, 'Tercero']);
  await loginUI(page, user);
  await weekButton(page).click();
  await expect(page.locator('.week-view-popup .reminder-pill').first()).toBeVisible();

  await atEveryWidth(page, async width => {
    await expectWholeWeek(page, '.week-view-popup-content .week-view-container', width);
    await expectNoOverlap(page, '.week-view-popup-header :is(button, h2)');
    await expectTextInsideOf(page, '.week-view-popup-footer button');
    await expect(page.locator('.week-view-popup .reminder-title').first()).toHaveCSS(
      'text-align',
      'left'
    );
    // Los botones de arriba y de abajo están siempre en pantalla, sin mover la página
    for (const name of ['Cerrar', 'Semana siguiente', 'Ver recordatorios', 'Nuevo recordatorio'])
      await expect(page.locator('.week-view-popup').getByRole('button', { name })).toBeInViewport({
        ratio: 1,
      });
  });
});

test('semana: elegir un día de otra semana no mueve el formulario', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await weekButton(page).click();
  const popup = page.locator('.week-view-popup');
  await popup.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  const field = page.getByLabel('Fecha del recordatorio', { exact: true });
  await expect(field).toBeVisible();
  await settled(page);
  const top = () => field.evaluate(el => el.getBoundingClientRect().top);
  const before = await top();

  // La semana siguiente se queda cargando hasta que se mide
  let answer = () => {};
  const waiting = new Promise<void>(resolve => (answer = resolve));
  await page.route('**/api/reminders*', async route => {
    await waiting;
    await route.continue();
  });
  await field.fill('2027-03-01');
  await expect(popup.getByText('Cargando calendario...')).toBeVisible();
  expect(await top()).toBe(before);
  answer();
  await expect(popup.getByText('Cargando calendario...')).toBeHidden();
  expect(await top()).toBe(before);
});

test('recordatorios: la semana arriba y debajo el mes y la lista enteros', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await createReminders(request, user, ['Comprar entradas', LONG, 'Tercero']);
  await loginUI(page, user);
  await page.goto('/reminders');
  await expect(page.locator('.dashboard-row')).toHaveCount(3);
  const box = (selector: string) =>
    page.locator(selector).evaluate(el => el.getBoundingClientRect().toJSON() as DOMRect);

  await atEveryWidth(page, async width => {
    const week = await box('.week-view-container');
    const month = await box('.mini-calendar-container');
    const list = await box('.reminder-dashboard');
    expect(week.bottom).toBeLessThanOrEqual(month.top);
    if (width > 1200) {
      expect(Math.abs(list.top - month.top)).toBeLessThanOrEqual(1);
      expect(list.left).toBeGreaterThanOrEqual(month.right);
      expect(list.width).toBeGreaterThan(month.width);
    } else expect(list.top).toBeGreaterThanOrEqual(month.bottom);

    const parts = '.reminders-header, .mini-calendar-container, .reminder-dashboard';
    await expectInsideScreen(page, parts);
    // Título, estado y fecha de cada fila, sin tener que mover la tabla de lado
    await expectInsideOf(page, '.dashboard-table :is(th, td)', '.dashboard-table-container');
    await expectInsideOf(page, '.dashboard-header :is(input, select, button)', '.dashboard-header');
    await expectTextInsideOf(page, '.dashboard-table :is(th, td)');
    await expectTextInsideOf(page, '.mini-calendar-container');
  });
  await expect(page.locator('.mini-calendar-header')).toHaveText(/^\W*[a-z]+ de \d{4}\W*$/);
  await expect(page.locator('.weekday-header-top').first()).toHaveCSS('text-transform', 'none');
});

test('recordatorios: el formulario cabe y sus campos se leen enteros', async ({
  page,
  request,
}) => {
  await loginUI(page, await createUser(request));
  await page.goto('/reminders');
  await page.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  await page.getByLabel('Incluir hora').check();
  await atEveryWidth(page, async () => {
    const fields = '.reminder-form :is(input, textarea, select, button)';
    await expectInsideOf(page, fields, '.reminder-form');
    await expectInsideScreen(page, '.dialog, .dialog-close');
    await expectNoOverlap(page, fields);
  });
  expect((await page.locator('.dialog').boundingBox())!.width).toBeLessThanOrEqual(700);
});

test('registro: con todos los errores a la vista no se corta nada', async ({ page, request }) => {
  const taken = await createUser(request);
  await page.goto('/login?mode=register');
  const form = page.locator('.form-box.register');
  await form.locator('input[name="username"]').fill(taken.username);
  await form.locator('input[name="email"]').fill(taken.email);
  await form.locator('input[name="password"]').fill(taken.password);
  await form.getByRole('button', { name: 'Registrarse' }).click();
  await expect(form.locator('.error-message')).toBeVisible();
  await form.locator('input[name="password"]').fill('a');
  await atEveryWidth(page, async () => {
    await expectInsideOf(page, '.form-box.register *', '.wrapper');
    await expectInsideScreen(page, '.wrapper');
    await expectNoOverlap(
      page,
      '.form-box.register :is(h1, input, .error-message, .btn, .linkTxt)'
    );
    for (const part of [form.getByRole('heading'), form.locator('.login-link')]) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 0.95 });
    }
  });
  await form.locator('.login-link').click();
  await page.setViewportSize({ width: 360, height: 900 });
  await settled(page);
  await expect(form).toBeHidden();
  await expectInsideOf(page, '.form-box.login *', '.wrapper');
});

test('portada: "Saber más" deja a la vista el título y la última sección aparece', async ({
  page,
}) => {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Más información sobre la aplicación' }).click();
    const title = page.getByRole('heading', { name: 'Características principales' });
    await expect(title).toBeInViewport({ ratio: 1 });
    await settled(page);
    const header = (await page.locator('header').first().boundingBox())!;
    await expect
      .poll(async () => (await title.boundingBox())!.y, { message: `título a ${width}` })
      .toBeGreaterThanOrEqual(header.y + header.height);
    const last = page.locator('.get-started-section');
    await last.scrollIntoViewIfNeeded();
    await expect(last).toHaveCSS('opacity', '1');
  }
});

// Los estilos de la portada se quedan cargados: solo se ve el fallo si no se recarga la página
test('portada: después de pasar por ella, permisos y propiedad se ven', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await createNotes(request, user, ['Para compartir']);
  const created = await request.post('/api/user-groups', {
    data: { name: 'Olimpo' },
    headers: auth(await apiToken(request, user)),
  });
  expect(created.status(), await created.text()).toBe(201);

  await page.goto('/');
  await page.locator('.get-started-section .primary-button').click();
  const form = page.locator('.form-box.login');
  await form.locator('input[name="email"]').fill(user.email);
  await form.locator('input[name="password"]').fill(user.password);
  await form.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await expect(page).toHaveURL(/\/notes$/);

  await cardMenu(page.locator('.note-card'), 'Compartir');
  await expect(page.getByRole('region', { name: 'Permisos de la nota' })).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');

  await navLink(page, 'Compartido').click();
  await page.getByText('Olimpo').first().click();
  await expect(page.getByRole('region', { name: 'Propiedad del grupo' })).toHaveCSS('opacity', '1');
});

async function ready(page: Page) {
  await expect(page.locator('.main-content > *').first()).toBeVisible();
  await expect(page.locator('.page-loader')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await settled(page);
}

// Sin recargar: los estilos de las páginas visitadas se quedan cargados
async function goInside(page: Page, path: string) {
  await page.evaluate(to => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await ready(page);
}

async function sameLooks(page: Page, paths: string[]) {
  const direct: Record<string, string[]> = {};
  for (const path of paths) {
    await page.goto(path);
    await ready(page);
    direct[path] = await looks(page);
    expect.soft(await offStyle(page), `letra y oro en ${path}`).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`${path.slice(1) || 'portada'}.png`),
      fullPage: true,
    });
  }
  // Primera vuelta, para cargar todas las hojas; en la segunda se compara
  for (const path of paths) await goInside(page, path);
  for (const path of paths) {
    await goInside(page, path);
    const after = await looks(page);
    const changed = after.filter((look, i) => look !== direct[path][i]);
    expect.soft(after.length, `elementos en ${path}`).toBe(direct[path].length);
    expect.soft(changed.slice(0, 8), `${path}: ${changed.length} cambian`).toEqual([]);
  }
}

test('estilo: cada página pública se ve igual vengas de donde vengas', async ({ page }) => {
  await sameLooks(page, ['/', '/login', '/forgot-password']);
});

test('filtro de fecha: el calendario y su explicación se ven enteros', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await createNotes(request, user, ['Primera']);
  await createReminders(request, user, ['Comprar entradas']);
  await loginUI(page, user);
  for (const [path, calendar] of [
    ['/notes', '.mini-calendar-dropdown'],
    ['/reminders', '.rd-mini-calendar-dropdown'],
  ]) {
    await page.goto(path);
    await page.getByTitle('Filtrar por fecha').click();
    await expect(page.locator(calendar)).toBeVisible();
    await atEveryWidth(page, async () => {
      await expectInsideScreen(page, calendar);
      await expectTextInsideOf(page, calendar);
    });
  }
});

test('estilo: cada página de la cuenta se ve igual vengas de donde vengas', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const [, deleted] = await createNotes(request, user, ['Primera', 'Borrada']);
  expect((await request.delete(`/api/notes/${deleted}`, { headers })).ok()).toBe(true);
  const group = await request.post('/api/user-groups', { data: { name: 'Olimpo' }, headers });
  expect(group.status(), await group.text()).toBe(201);
  await loginUI(page, user);
  await sameLooks(page, ['/', '/notes', '/trash', '/groups', '/reminders', '/settings']);
});
