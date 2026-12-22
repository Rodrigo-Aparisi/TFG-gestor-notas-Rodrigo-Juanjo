import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

async function createNotes(request: APIRequestContext, user: TestUser, count: number) {
  const headers = auth(await apiToken(request, user));
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) {
    const response = await request.post('/api/notes', {
      data: { title: `Nota ${i}`, content: 'Texto de la nota\n'.repeat(8) },
      headers,
    });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).note.id);
  }
  return ids;
}

const card = (page: Page, id: string) => page.locator(`.note-card[data-note-id="${id}"]`);
const scrollTop = (page: Page) => page.evaluate(() => document.body.scrollTop);

/** Posición en pantalla de cada tarjeta, por id. */
const places = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('.note-card[data-note-id]')].map(el => {
        const { left, top } = el.getBoundingClientRect();
        return [el.dataset.noteId!, [Math.round(left), Math.round(top)]];
      })
    )
  );

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`cerrar una nota ampliada deja la página donde estaba (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    // Con siete, la más antigua es la última de la columna más larga: sin su hueco, la página encoge
    const [oldest, ...rest] = await createNotes(request, user, 7);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(7);
    await page.evaluate(() => (document.body.scrollTop = document.body.scrollHeight));
    const before = { scroll: await scrollTop(page), places: await places(page) };
    expect(before.scroll).toBeGreaterThan(100);

    await card(page, oldest).locator('.focus-indicator').click();
    await expect(card(page, oldest)).toHaveClass(/focused/);
    const behind = await places(page);
    for (const id of rest) expect(behind[id]).toEqual(before.places[id]);

    await page.keyboard.press('Escape');
    await expect(card(page, oldest)).not.toHaveClass(/focus/);
    expect(await scrollTop(page)).toBe(before.scroll);
    expect(await places(page)).toEqual(before.places);
  });
}

test('ampliar una nota de un grupo no mueve las demás', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const created = await request.post('/api/user-groups', { data: { name: 'Grupo' }, headers });
  expect(created.status()).toBe(201);
  const group = (await created.json()).group.id as string;
  for (let i = 1; i <= 5; i++) {
    const response = await request.post(`/api/user-groups/${group}/notes`, {
      data: { title: `Nota ${i}`, content: 'Texto de la nota' },
      headers,
    });
    expect(response.status()).toBe(201);
  }
  await page.setViewportSize(DESKTOP);
  await loginUI(page, user);
  await page.goto(`/groups?group=${group}`);
  await expect(page.locator('.note-card')).toHaveCount(5);
  const before = await places(page);
  const first = page.locator('.note-card').first();
  const id = (await first.getAttribute('data-note-id'))!;

  await first.locator('.focus-indicator').click();
  await expect(first).toHaveClass(/focused/);
  expect({ ...(await places(page)), [id]: before[id] }).toEqual(before);

  await page.keyboard.press('Escape');
  await expect(first).not.toHaveClass(/focused/);
  expect(await places(page)).toEqual(before);
});

test('ampliar una nota no mueve las demás cuando el navegador muestra su barra', async ({
  playwright,
  baseURL,
  request,
}) => {
  const user = await createUser(request);
  const [oldest, ...rest] = await createNotes(request, user, 7);
  // Playwright esconde las barras de desplazamiento; en un escritorio normal ocupan sitio
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors: true, viewport: DESKTOP });
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(7);
    expect(await page.evaluate(() => innerWidth - document.body.clientWidth)).toBeGreaterThan(0);
    const before = await places(page);
    await card(page, oldest).locator('.focus-indicator').click();
    await expect(card(page, oldest)).toHaveClass(/focused/);
    const behind = await places(page);
    for (const id of rest) expect(behind[id][0]).toBe(before[id][0]);
  } finally {
    await browser.close();
  }
});

/** Alturas por las que pasa una tarjeta, fotograma a fotograma, mientras se hace algo. */
async function path(page: Page, id: string, action: () => Promise<void>) {
  await page.evaluate(noteId => {
    const tops: number[] = [];
    Object.assign(window, { tops });
    const sample = () => {
      const el = document.querySelector(`.note-card[data-note-id="${noteId}"]`);
      const top = el && Math.round(el.getBoundingClientRect().top + document.body.scrollTop);
      if (top !== null && tops[tops.length - 1] !== top) tops.push(top);
      requestAnimationFrame(sample);
    };
    sample();
  }, id);
  await action();
  await expect(page.locator('.note-card').first()).toHaveAttribute('data-note-id', id);
  await page.waitForTimeout(500);
  return page.evaluate(() => (window as unknown as { tops: number[] }).tops);
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`la nota editada va al primer sitio (movimiento: ${reducedMotion})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const [oldest] = await createNotes(request, user, 7);
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize(DESKTOP);
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(7);
    const text = card(page, oldest).getByRole('textbox', { name: 'Contenido de la nota' });
    await text.fill('Texto cambiado');
    const tops = await path(page, oldest, () => text.blur());
    if (reducedMotion === 'reduce') expect(tops).toHaveLength(2);
    else expect(tops.length).toBeGreaterThan(5);
    expect(tops[tops.length - 1]).toBe(Math.min(...tops));
  });
}

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`marcar una nota no mueve nada y la barra queda a mano (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const [oldest] = await createNotes(request, user, 7);
    const group = { name: 'Casa', color: '#4caf50', noteIds: [] };
    const headers = auth(await apiToken(request, user));
    expect((await request.post('/api/groups', { data: group, headers })).ok()).toBe(true);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(7);
    await page.evaluate(() => (document.body.scrollTop = document.body.scrollHeight));
    const before = { scroll: await scrollTop(page), places: await places(page) };

    const mark = card(page, oldest).getByTitle(/marcar/i);
    await mark.click();
    const bar = page.locator('.bulk-actions-menu');
    await expect(bar).toContainText('1 nota seleccionada');
    expect(await places(page)).toEqual(before.places);
    await expect(bar).toBeInViewport({ ratio: 1 });

    // Tampoco tapa la última nota
    const [note, top] = [await card(page, oldest).boundingBox(), (await bar.boundingBox())!.y];
    expect(note!.y + note!.height).toBeLessThanOrEqual(top);

    // Y todo lo que ofrece cabe en la pantalla
    for (const button of await bar.getByRole('button').all())
      await expect(button).toBeInViewport({ ratio: 1 });
    await bar.getByRole('button', { name: 'Añadir a grupo' }).click();
    await expect(page.getByRole('menuitem', { name: 'Casa' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');

    await mark.click();
    await expect(bar).toHaveCount(0);
    expect(await scrollTop(page)).toBe(before.scroll);
    expect(await places(page)).toEqual(before.places);
  });
}

test('las notas aparecen ya en su sitio al cargar la página', async ({ page, request }) => {
  const user = await createUser(request);
  await createNotes(request, user, 7);
  await page.setViewportSize(DESKTOP);
  await loginUI(page, user);
  await page.addInitScript(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const sample = () => {
      const cards = [...document.querySelectorAll('.note-card')].map(el => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return [left, top, width, height].map(Math.round).join();
      });
      if (cards.length) seen.add(cards.join(' '));
      requestAnimationFrame(sample);
    };
    sample();
  });
  await page.reload();
  await expect(page.locator('.note-card')).toHaveCount(7);
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
  expect(seen).toHaveLength(1);
});

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`compartir abre una ventana y la página no se mueve (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const [oldest] = await createNotes(request, user, 7);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(7);
    await page.evaluate(() => (document.body.scrollTop = document.body.scrollHeight));
    const before = { scroll: await scrollTop(page), places: await places(page) };

    const share = card(page, oldest).getByTitle('Compartir nota');
    await share.click();
    await expect(page.getByLabel('Nombre de usuario')).toBeVisible();
    expect(await places(page)).toEqual(before.places);
    const dialog = page.getByRole('dialog', { name: 'Compartir nota' });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByLabel('Nombre de usuario')).toBeFocused();

    // Lo escrito no se pierde con una pulsación
    await dialog.getByLabel('Nombre de usuario').fill('alguien');
    await page.keyboard.press('Escape');
    const question = page.getByRole('dialog', { name: 'Cerrar sin compartir' });
    await question.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog.getByLabel('Nombre de usuario')).toHaveValue('alguien');
    await dialog.getByLabel('Nombre de usuario').fill('');

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(share).toBeFocused();
    expect(await scrollTop(page)).toBe(before.scroll);
    expect(await places(page)).toEqual(before.places);
  });

  test(`el recordatorio nuevo se abre en una ventana y la página no se mueve (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await page.goto('/reminders');
    await expect(page.getByText('No hay recordatorios para mostrar')).toBeVisible();
    const calendar = page.locator('.calendar-container > :last-child');
    const before = await calendar.boundingBox();

    const open = page.getByRole('button', { name: 'Nuevo recordatorio' });
    await open.click();
    await expect(page.getByPlaceholder('Título del recordatorio')).toBeFocused();
    expect(await calendar.boundingBox()).toEqual(before);
    const dialog = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    // El botón de crear se alcanza aunque la pantalla sea baja
    await dialog.getByRole('button', { name: 'Crear Recordatorio' }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole('button', { name: 'Crear Recordatorio' })).toBeInViewport();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(await calendar.boundingBox()).toEqual(before);
  });
}

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`abrir la caja de crear no mueve las notas (${name})`, async ({ page, request }) => {
    const user = await createUser(request);
    await createNotes(request, user, 4);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(4);
    const before = await places(page);
    await page.getByLabel('Título de la nueva nota').click();
    const content = page.getByLabel('Contenido de la nueva nota');
    await content.fill('Una línea\n'.repeat(12));
    expect(await places(page)).toEqual(before);
    // La caja queda por encima de lo que tapa: sus botones reciben el clic
    await page.getByRole('button', { name: 'Crear Nota' }).click();
    await expect(page.getByText('Escribe un título para crear la nota')).toBeVisible();
    expect(await places(page)).toEqual(before);
  });
}

test('abrir la caja de crear de un grupo no mueve las notas', async ({ page, request }) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const created = await request.post('/api/user-groups', { data: { name: 'Grupo' }, headers });
  const group = (await created.json()).group.id as string;
  await request.post(`/api/user-groups/${group}/notes`, {
    data: { title: 'Nota', content: 'Texto de la nota' },
    headers,
  });
  await loginUI(page, user);
  await page.goto('/groups');
  await page.getByText('Grupo', { exact: true }).first().click();
  await expect(page.locator('.note-card')).toHaveCount(1);
  const top = () => page.locator('.note-card').evaluate(el => el.getBoundingClientRect().top);
  const before = await top();
  await page.getByLabel('Título de la nueva nota').click();
  await page.getByLabel('Contenido de la nueva nota').fill('Texto');
  expect(await top()).toBe(before);
  await page.getByLabel('Título de la nueva nota').fill('Otra');
  await page.getByRole('button', { name: 'Crear Nota' }).click();
  await expect(page.locator('.note-card')).toHaveCount(2);
});

test('la caja de crear vacía se cierra al pulsar fuera y deja usar el orden', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await createNotes(request, user, 2);
  await page.setViewportSize(MOBILE);
  await loginUI(page, user);
  const title = page.getByLabel('Título de la nueva nota');
  const content = page.getByLabel('Contenido de la nueva nota');
  await title.click();
  await expect(content).toBeVisible();
  await page.locator('.active-group-header').click();
  await expect(content).toBeHidden();
  await page.locator('.sort-dropdown .action-menu-button').first().click();
  await expect(page.locator('.action-menu-popup[aria-label="Ordenar notas"]')).toBeVisible();
  await page.keyboard.press('Escape');
  // Con algo escrito no se cierra sola
  await title.fill('A medias');
  await page.locator('.active-group-header').click();
  await expect(content).toBeVisible();
});

test('en una pantalla baja la caja de crear cabe con sus botones', async ({ page, request }) => {
  const user = await createUser(request);
  await page.setViewportSize({ width: 844, height: 390 });
  await loginUI(page, user);
  await page.getByLabel('Título de la nueva nota').click();
  await page.getByLabel('Contenido de la nueva nota').fill('Una línea\n'.repeat(12));
  const create = page.getByRole('button', { name: 'Crear Nota' });
  await create.scrollIntoViewIfNeeded();
  await expect(create).toBeInViewport({ ratio: 1 });
  const box = (await page.locator('.create-note').boundingBox())!;
  const button = (await create.boundingBox())!;
  expect(button.y + button.height - box.y).toBeLessThanOrEqual(390);
});

/** Retiene las respuestas de `api` hasta llamar a lo que devuelve. */
async function hold(page: Page, api: RegExp) {
  let release = () => {};
  const waiting = new Promise<void>(resolve => (release = resolve));
  await page.route(api, async route => {
    await waiting;
    await route.continue();
  });
  return release;
}

const boxes = (page: Page, selectors: string[]) =>
  Promise.all(selectors.map(selector => page.locator(selector).boundingBox()));

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`al terminar de cargar las notas nada cambia de sitio (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    await createNotes(request, user, 3);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    await expect(page.locator('.note-card')).toHaveCount(3);

    const release = await hold(page, /\/api\/(notes|groups)/);
    await page.reload();
    const gaps = page.locator('.note-card-skeleton');
    await expect(gaps.first()).toBeVisible();
    const fixed = ['.tabs', '.active-group-header', '.create-note', '.note-sort-container'];
    const before = await boxes(page, fixed);
    const gap = (await gaps.first().boundingBox())!;

    release();
    await expect(page.locator('.note-card')).toHaveCount(3);
    await expect(page.getByRole('status', { name: 'Carga de grupos personales' })).toHaveCount(0);
    expect(await boxes(page, fixed)).toEqual(before);
    // El hueco gris estaba donde ahora hay una nota, con su mismo ancho
    const first = (await page.locator('.note-card').first().boundingBox())!;
    expect([gap.x, gap.y, gap.width]).toEqual([first.x, first.y, first.width]);
  });

  for (const groups of [0, 2])
    test(`al terminar de cargar ${groups} grupos nada cambia de sitio (${name})`, async ({
      page,
      request,
    }) => {
      const user = await createUser(request);
      const headers = auth(await apiToken(request, user));
      for (let i = 1; i <= groups; i++) {
        const created = await request.post('/api/user-groups', {
          data: { name: `Equipo ${i}` },
          headers,
        });
        expect(created.status()).toBe(201);
      }
      await page.setViewportSize(viewport);
      await loginUI(page, user);

      const release = await hold(page, /\/api\/user-groups/);
      await page.goto('/groups');
      const fixed = ['.create-group-btn', '.no-group-selected'];
      await expect(page.getByRole('status', { name: 'Carga de grupos' })).toHaveCount(1);
      const before = await boxes(page, fixed);

      release();
      await expect(page.getByRole('status', { name: 'Carga de grupos' })).toHaveCount(0);
      await expect(
        groups ? page.getByText('Equipo 2') : page.getByText('No hay grupos para mostrar')
      ).toBeVisible();
      expect(await boxes(page, fixed)).toEqual(before);
    });

  test(`al terminar de cargar los recordatorios el mes no cambia de sitio (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    await page.setViewportSize(viewport);
    await loginUI(page, user);

    const release = await hold(page, /\/api\/reminders/);
    await page.goto('/reminders');
    await expect(page.getByRole('status', { name: 'Carga de recordatorios' })).toBeVisible();
    const fixed = ['.reminders-status', '.mini-calendar-container'];
    const before = await boxes(page, fixed);
    // Un calendario vacío no debe pasar por la respuesta mientras todavía carga
    await expect(page.getByText(/(No hay|Sin) recordatorios/)).toHaveCount(0);

    release();
    await expect(page.getByText('No hay recordatorios para mostrar')).toBeVisible();
    expect(await boxes(page, fixed)).toEqual(before);
  });
}

test('al abrir un grupo, sus notas llegan sin mover la caja de crear', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const created = await request.post('/api/user-groups', { data: { name: 'Equipo' }, headers });
  expect(created.status()).toBe(201);
  await page.setViewportSize(MOBILE);
  await loginUI(page, user);
  await page.goto('/groups');

  const release = await hold(page, /\/api\/user-groups\/[^/]+\/notes/);
  await page.getByRole('button', { name: 'Equipo', exact: true }).click();
  await expect(page.locator('.note-card-skeleton').first()).toBeVisible();
  const before = await boxes(page, ['.group-header', '.create-note']);
  release();
  await expect(page.locator('.note-card-skeleton')).toHaveCount(0);
  expect(await boxes(page, ['.group-header', '.create-note'])).toEqual(before);
});

for (const [name, viewport] of [
  ['escritorio', { width: 1280, height: 800 }],
  ['escritorio ancho', { width: 1600, height: 900 }],
  ['móvil', MOBILE],
] as const) {
  test(`una semana con recordatorios no empuja el mes al cargar (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const headers = auth(await apiToken(request, user));
    const tonight = new Date();
    tonight.setHours(23, 59, 59, 0);
    // Más de dos: es el día más alto que se pinta, con su "+1 más"
    for (const title of ['Dentista', 'Compra', 'Gimnasio']) {
      const created = await request.post('/api/reminders', {
        data: { title, dateTime: tonight.toISOString() },
        headers,
      });
      expect(created.status()).toBe(201);
    }
    await page.setViewportSize(viewport);
    await loginUI(page, user);

    const release = await hold(page, /\/api\/reminders/);
    await page.goto('/reminders');
    await expect(page.getByRole('status', { name: 'Carga de recordatorios' })).toBeVisible();
    const month = page.locator('.mini-calendar-container');
    // En el móvil no se sabe cuánto ocupará la semana: el mes espera a tener su sitio
    if (name === 'móvil') await expect(month).toBeHidden();
    else await expect(month).toBeVisible();
    const before = await boxes(page, ['.mini-calendar-container']);

    release();
    await expect(page.getByText('+1 más')).toBeVisible();
    await expect(month).toBeVisible();
    if (name !== 'móvil') {
      expect(await boxes(page, ['.mini-calendar-container'])).toEqual(before);
    }
  });
}

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`el aviso de guardado no tapa los botones ni mueve la tarjeta (${name})`, async ({
    page,
    request,
  }) => {
    const user = await createUser(request);
    const [id] = await createNotes(request, user, 1);
    await page.setViewportSize(viewport);
    await loginUI(page, user);
    const note = card(page, id);
    const height = async () => (await note.boundingBox())!.height;
    await expect(note).toBeVisible();
    const before = await height();

    await note.getByRole('textbox', { name: 'Título de la nota' }).fill('Título nuevo');
    await page.getByRole('heading', { level: 1 }).first().click();
    const notice = note.getByText('Guardado', { exact: true });
    await expect(notice).toBeVisible();
    const said = (await notice.boundingBox())!;
    for (const button of await note.getByRole('button').all()) {
      const box = await button.boundingBox();
      if (!box) continue;
      const apart =
        box.x + box.width <= said.x ||
        said.x + said.width <= box.x ||
        box.y + box.height <= said.y ||
        said.y + said.height <= box.y;
      expect(apart, await button.innerText()).toBe(true);
    }
    expect(await height()).toBe(before);

    await expect(notice).toHaveCount(0, { timeout: 4000 });
    expect(await height()).toBe(before);
  });
}

for (const [name, viewport] of [
  ['escritorio', DESKTOP],
  ['móvil', MOBILE],
] as const) {
  test(`en Ajustes, editar y equivocarse no mueve nada (${name})`, async ({ page, request }) => {
    const user = await createUser(request);
    await loginUI(page, user);
    await page.setViewportSize(viewport);
    await page.goto('/settings');
    const edit = page.getByRole('button', { name: 'Editar datos' });
    await expect(edit).toBeInViewport();
    // Posición dentro de la sección: enfocar un campo sí puede desplazar la página
    const place = () =>
      page.evaluate(() => {
        const top = document.querySelector('#cuenta-section')!.getBoundingClientRect().top;
        return ['.profile-image-container', '#account-username', '#account-currentPassword'].map(
          selector =>
            Math.round(document.querySelector(selector)!.getBoundingClientRect().top - top)
        );
      });
    const before = await place();
    await edit.click();
    await expect(page.getByLabel('Nombre de usuario')).toBeFocused();
    expect(await place()).toEqual(before);

    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    const message = 'Debes introducir tu contraseña actual para realizar cambios';
    await expect(page.locator('#account-currentPassword')).toBeFocused();
    await expect(page.getByText(message)).toHaveCount(1);
    // El campo señalado se ve entero, con su etiqueta, sin quedar bajo la cabecera
    const seen = await page.evaluate(() => {
      const box = document.querySelector('label[for="account-currentPassword"]')!;
      const { left, top } = box.getBoundingClientRect();
      return document.elementFromPoint(left + 2, top + 1) === box;
    });
    expect(seen).toBe(true);

    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(edit).toBeFocused();
    expect(await place()).toEqual(before);
  });
}

test('Escape cierra la búsqueda y vuelven todas las notas', async ({ page, request }) => {
  const user = await createUser(request);
  await createNotes(request, user, 3);
  await loginUI(page, user);
  const notes = page.locator('.note-card');
  await expect(notes).toHaveCount(3);
  const button = page.getByRole('button', { name: 'Buscar en notas' });
  await button.click();
  await page.keyboard.type('nada de esto');
  await expect(notes).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(notes).toHaveCount(3);
  await expect(page.getByRole('textbox', { name: 'Buscar en notas' })).toHaveCount(0);
  await expect(button).toBeFocused();
});
