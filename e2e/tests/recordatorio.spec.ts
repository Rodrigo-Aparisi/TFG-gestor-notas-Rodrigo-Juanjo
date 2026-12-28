import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import { navLink } from '../helpers/navigation';
import { editorMenu } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';

const DAY = 86_400_000;
const TZ = 'Europe/Madrid';
// Fecha (AAAA-MM-DD) y hora (HH:MM) de un instante en la hora de Madrid
const madridDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const madridTime = (d: Date) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
const inDays = (days: number) => new Date(Date.now() + days * DAY);

async function create(request: APIRequestContext, user: TestUser, data: object) {
  const response = await request.post('/api/reminders', {
    data: { hasTime: false, sendEmail: false, ...data },
    headers: auth(await apiToken(request, user)),
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).reminder;
}

const saved = (page: Page, method: string) =>
  page.waitForResponse(
    r => /\/api\/reminders(\/[^/]+)?$/.test(r.url()) && r.request().method() === method
  );
const section = (page: Page, name: string) => page.getByRole('region', { name });
const row = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(`^${title}`) });
const check = (page: Page | Locator, title: string) =>
  page.getByRole('checkbox', { name: `Completar: ${title}` });

test('recordatorio: crear deprisa, editar y volver a leer lo guardado', async ({
  page,
  request,
}) => {
  await loginUI(page, await createUser(request));
  await page.goto('/reminders');

  await page.getByRole('textbox', { name: 'Nuevo recordatorio' }).fill('Llamar al banco');
  const created = saved(page, 'POST');
  await page.keyboard.press('Enter');
  const first = (await (await created).json()).reminder;
  expect(madridDate(new Date(first.dateTime))).toBe(madridDate(new Date()));
  expect(first.hasTime).toBe(false);
  await expect(section(page, 'Hoy').getByText('Llamar al banco')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Nuevo recordatorio' })).toHaveValue('');

  // El editor: otro día, con hora, detalles y un paso
  await row(page, 'Llamar al banco').click();
  const editor = page.getByRole('dialog', { name: 'Recordatorio: Llamar al banco' });
  await editor.getByRole('button', { name: 'Mañana', exact: true }).click();
  await editor.getByRole('checkbox', { name: 'Todo el día' }).uncheck();
  await editor.getByRole('combobox', { name: 'Hora' }).selectOption('10');
  await editor.getByRole('combobox', { name: 'Minutos' }).selectOption('30');
  await editor.getByRole('textbox', { name: 'Detalles' }).fill('Preguntar por la tarjeta');
  await editor.getByRole('button', { name: 'Añadir un paso' }).click();
  await editor.getByRole('textbox', { name: 'Paso 1' }).fill('Buscar el contrato');
  const updated = saved(page, 'PUT');
  await editor.getByRole('button', { name: 'Guardar' }).click();
  const { reminder } = await (await updated).json();
  expect(madridDate(new Date(reminder.dateTime))).toBe(madridDate(inDays(1)));
  expect(madridTime(new Date(reminder.dateTime))).toBe('10:30');
  await expect(editor).toHaveCount(0);

  await page.reload();
  const tomorrow = section(page, 'Mañana');
  await expect(tomorrow.getByText('Llamar al banco')).toBeVisible();
  await expect(tomorrow.getByText('10:30')).toBeVisible();
  await expect(tomorrow.getByText('Preguntar por la tarjeta')).toBeVisible();
});

test('recordatorio que se repite: se crea, se completa, pasa al siguiente y se deshace', async ({
  page,
  request,
}) => {
  await loginUI(page, await createUser(request));
  await page.goto('/reminders');
  await page.getByRole('button', { name: 'Más opciones' }).click();
  const editor = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  await editor.getByRole('textbox', { name: 'Título del recordatorio' }).fill('Regar');
  await editor.getByRole('combobox', { name: 'Repetir' }).selectOption('daily');
  await editor.getByRole('button', { name: 'Más días' }).click();
  await expect(editor.getByText('2 días', { exact: true })).toBeVisible();
  const created = saved(page, 'POST');
  await editor.getByRole('button', { name: 'Guardar' }).click();
  expect((await created).status()).toBe(201);
  await expect(section(page, 'Hoy').getByText('Regar')).toBeVisible();

  const completed = page.waitForResponse(r => r.url().endsWith('/status'));
  await check(page, 'Regar').click();
  const { next } = await (await completed).json();
  expect(madridDate(new Date(next.dateTime))).toBe(madridDate(inDays(2)));
  await expect(check(section(page, 'Hoy'), 'Regar')).toHaveCount(0);
  await expect(check(page, 'Regar')).toHaveCount(1);

  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(section(page, 'Hoy').getByText('Regar')).toBeVisible();
  await expect(check(page, 'Regar')).toHaveCount(1);
  await page.reload();
  await expect(section(page, 'Hoy').getByText('Regar')).toBeVisible();
  await expect(check(page, 'Regar')).toHaveCount(1);

  // Saltar una vez deja la serie; borrar las que quedan la termina
  await row(page, 'Regar').click();
  const open = page.getByRole('dialog', { name: 'Recordatorio: Regar' });
  await open.getByRole('button', { name: 'Borrar', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Saltar solo esta vez' }).click();
  await expect(open).toHaveCount(0);
  await expect(check(section(page, 'Hoy'), 'Regar')).toHaveCount(0);
  await expect(check(page, 'Regar')).toHaveCount(1);
  await row(page, 'Regar').click();
  await open.getByRole('button', { name: 'Borrar', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Borrar todas las que quedan' }).click();
  await expect(check(page, 'Regar')).toHaveCount(0);
});

test('recordatorio atrasado: sale aparte, y al completarlo pasa a completados', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await create(request, user, { title: 'Devolver el libro', dateTime: inDays(1).toISOString() });
  await loginUI(page, user);
  // El servidor no deja crear en el pasado: el navegador vive tres días después
  await page.clock.setFixedTime(inDays(3));
  await page.goto('/reminders');
  const late = section(page, 'Atrasados');
  await expect(late.getByText('Devolver el libro')).toBeVisible();
  await check(page, 'Devolver el libro').click();
  await expect(late).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver completados' }).click();
  await expect(section(page, 'Completados').getByText('Devolver el libro')).toBeVisible();
});

test('recordatorio desde una nota: la enlaza y desde él se vuelve a ella', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const response = await request.post('/api/notes', {
    data: { title: 'Contrato del piso', content: 'IBAN del casero' },
    headers,
  });
  const { note } = await response.json();
  await loginUI(page, user);
  await page.goto(`/notes?note=${note.id}`);
  await editorMenu(page, 'Poner recordatorio');
  const editor = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  await expect(editor.getByRole('textbox', { name: 'Título del recordatorio' })).toHaveValue(
    'Contrato del piso'
  );

  // Escape cierra solo el recordatorio; la nota sigue abierta y con el foco dentro
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(page.locator('.note-editor')).toBeVisible();
  await expect(page.locator('.note-editor :focus')).toHaveCount(1);

  await editorMenu(page, 'Poner recordatorio');
  const created = saved(page, 'POST');
  await editor.getByRole('button', { name: 'Guardar' }).click();
  expect((await (await created).json()).reminder.noteId).toBe(note.id);
  await expect(editor).toHaveCount(0);
  await expect(page.locator('.note-editor')).toBeVisible();

  await page.goto('/reminders');
  await page.getByRole('link', { name: /Contrato del piso/ }).click();
  await expect(page.locator('.note-editor')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`note=${note.id}`));
});

test('semana: el menú la abre, se recuerda y enseña las próximas veces', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await create(request, user, {
    title: 'Pastilla',
    dateTime: inDays(1).toISOString(),
    repeat: { freq: 'daily', every: 1, days: null, until: null },
  });
  await loginUI(page, user);
  await navLink(page, 'Semana').click();
  await expect(page).toHaveURL(/\/reminders\?view=semana/);
  await expect(page.locator('.week-day')).toHaveCount(7);

  // Toda la semana siguiente tiene su vez, y ninguna se puede completar aún salvo la primera
  await page.getByRole('button', { name: 'Semana siguiente' }).click();
  await expect(row(page, 'Pastilla')).toHaveCount(7);
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  await page
    .getByRole('button', { name: /^Añadir el / })
    .first()
    .click();
  const editor = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  await editor.getByRole('textbox', { name: 'Título del recordatorio' }).fill('Para hoy');
  await editor.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('.week-day.today').getByText('Para hoy')).toBeVisible();

  // El menú es un atajo: solo el botón cambia la vista que recuerda este aparato
  await page.goto('/reminders');
  await expect(page.locator('.week-day')).toHaveCount(0);
  await page.getByRole('button', { name: 'Semana', exact: true }).click();
  await expect(page.locator('.week-day')).toHaveCount(7);
  await page.reload();
  await expect(page.locator('.week-day')).toHaveCount(7);
});

test('en el móvil, "atrás" cierra el recordatorio y avisa si hay algo sin guardar', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  await create(request, user, { title: 'Dentista', dateTime: inDays(1).toISOString() });
  await page.setViewportSize({ width: 390, height: 844 });
  await loginUI(page, user);
  await page.goto('/reminders');
  const editor = page.getByRole('dialog', { name: 'Recordatorio: Dentista' });
  await row(page, 'Dentista').click();
  await expect(editor).toBeVisible();
  await page.goBack();
  await expect(editor).toHaveCount(0);
  await expect(page).toHaveURL(/\/reminders/);

  await row(page, 'Dentista').click();
  const details = editor.getByRole('textbox', { name: 'Detalles' });
  await details.fill('Llevar la tarjeta');
  await page.goBack();
  const question = page.getByRole('dialog', { name: 'Descartar cambios' });
  await question.getByRole('button', { name: 'Cancelar' }).click();
  await expect(details).toHaveValue('Llevar la tarjeta');
  await page.goBack();
  await question.getByRole('button', { name: 'Descartar' }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByText('Llevar la tarjeta')).toHaveCount(0);
});

test('en el móvil, la fecha escrita se entiende, se ve entera y se puede quitar', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await loginUI(page, await createUser(request));
  await page.goto('/reminders');
  const field = page.getByRole('textbox', { name: 'Nuevo recordatorio' });
  const more = page.getByRole('button', { name: 'Más opciones' });
  const asText = page.getByRole('button', { name: 'Dejar la fecha como texto' });

  const day = page.getByRole('button', { name: 'Día: Mañana, 09:00' });
  await field.fill('Llamar al taller mañana a las 9');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 640 });
    const [fieldBox, dayBox, moreBox, textBox] = await Promise.all(
      [field, day, more, asText].map(async one => (await one.boundingBox())!)
    );
    // La fecha y su x bajan a otra línea, y lo escrito conserva casi media pantalla
    expect(fieldBox.width).toBeGreaterThan(width * 0.45);
    expect(moreBox.y).toBeLessThan(dayBox.y);
    expect(dayBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
    expect(textBox.x).toBeGreaterThan(dayBox.x + dayBox.width);
    expect(Math.min(textBox.width, textBox.height)).toBeGreaterThanOrEqual(44);
    // El mes que se abre cabe en la pantalla
    await day.click();
    const month = (await page.getByRole('dialog', { name: 'Elegir día' }).boundingBox())!;
    expect(month.x).toBeGreaterThanOrEqual(0);
    expect(month.x + month.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
  }

  await asText.click();
  await expect(field).toBeFocused();
  await expect(page.getByRole('button', { name: 'Día: Hoy' })).toBeVisible();

  await field.fill('Llamar al taller mañana a las 10');
  const created = saved(page, 'POST');
  await page.keyboard.press('Enter');
  const reminder = (await (await created).json()).reminder;
  expect(reminder).toMatchObject({ title: 'Llamar al taller', hasTime: true });
  expect(madridDate(new Date(reminder.dateTime))).toBe(madridDate(inDays(1)));
  expect(madridTime(new Date(reminder.dateTime))).toBe('10:00');
  await expect(row(page, 'Llamar al taller')).toBeVisible();
});
