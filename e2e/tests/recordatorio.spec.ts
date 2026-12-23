import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { weekButton } from '../helpers/navigation';

const TZ = 'Europe/Madrid';
// Fecha (AAAA-MM-DD) y hora (HH:MM) de un instante en la hora de Madrid
const madridDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const madridTime = (d: Date) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);

async function storedReminder(request: APIRequestContext, token: string, id: string) {
  const now = Date.now();
  const response = await request.get('/api/reminders', {
    params: {
      startDate: new Date(now - 7 * 86400000).toISOString(),
      endDate: new Date(now + 14 * 86400000).toISOString(),
    },
    headers: auth(token),
  });
  expect(response.status()).toBe(200);
  const { reminders } = await response.json();
  return reminders.find((r: { id: string }) => r.id === id);
}

test('recordatorio: crear, editar y completar; la hora mostrada es la guardada', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const token = await apiToken(request, user);
  await loginUI(page, user);
  await page.goto('/reminders');

  const title = `Recordatorio e2e ${Date.now() % 100000}`;
  const day = madridDate(new Date(Date.now() + 86400000)); // mañana
  await page.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  await page.getByLabel('Título del recordatorio', { exact: true }).fill(title);
  await page.getByLabel('Descripción', { exact: true }).fill('Creado por Playwright');
  await page.getByLabel('Fecha del recordatorio', { exact: true }).fill(day);
  await page.getByLabel('Incluir hora').check();
  await page.getByLabel('Hora del recordatorio', { exact: true }).fill('10:30');
  const created = page.waitForResponse(
    r => r.url().endsWith('/api/reminders') && r.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Crear Recordatorio' }).click();
  const createdResponse = await created;
  expect(createdResponse.status()).toBe(201);
  const { id } = (await createdResponse.json()).reminder;

  // Lo guardado es mañana a las 10:30 en Madrid y la semana lo muestra igual
  let stored = await storedReminder(request, token, id);
  expect(madridDate(new Date(stored.dateTime))).toBe(day);
  expect(madridTime(new Date(stored.dateTime))).toBe('10:30');
  const pill = page.locator(`.weekdays-header .reminder-pill[title="${title}"]`);
  await expect(pill.locator('.reminder-time')).toHaveText('10:30');

  // Editar: nueva hora y estado Completado
  await pill.click();
  await page.getByRole('button', { name: 'Editar recordatorio' }).click();
  const edit = page.locator('.reminder-edit-content');
  await edit.locator('input[type="time"]').fill('11:45');
  await edit.locator('select.status-selector').selectOption({ label: 'Completado' });
  const updated = page.waitForResponse(
    r => r.url().endsWith(`/api/reminders/${id}`) && r.request().method() === 'PUT'
  );
  await edit.getByRole('button', { name: 'Guardar' }).click();
  expect((await updated).status()).toBe(200);

  stored = await storedReminder(request, token, id);
  expect(madridTime(new Date(stored.dateTime))).toBe('11:45');
  expect(Number(stored.statusId)).toBe(2);

  await page.reload();
  await page.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  await page.getByLabel('Fecha del recordatorio', { exact: true }).fill(day);
  await expect(pill.locator('.reminder-time')).toHaveText('11:45');
  await expect(pill).toHaveClass(/status-2/);
});

// El año se teclea cifra a cifra. Es la última parte del campo en español y en inglés, y el
// Chromium de las pruebas pinta mes/día/año aunque el contexto esté en español
async function typeDate(page: Page, field: Locator, day: string) {
  const [y, m, d] = day.split('-');
  await field.fill(`${Number(y) + 1}-${m}-${d}`);
  const typeYear = async (year: string) => {
    await field.blur();
    await field.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(year, { delay: 60 });
  };
  // Con una cifra de más no se rompe la página: lo dice y deja corregirlo
  await typeYear(`${y}6`);
  await expect(page.getByText('Elige una fecha válida')).toBeVisible();
  await typeYear(y);
  await expect(field).toHaveValue(day);
  await expect(page.getByText('Elige una fecha válida')).toHaveCount(0);
}

test('recordatorio: la fecha se puede escribir con el teclado al crear y al editar', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const token = await apiToken(request, user);
  await loginUI(page, user);
  await page.goto('/reminders');

  const title = `Fecha a mano ${Date.now() % 100000}`;
  await page.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  await page.getByLabel('Título del recordatorio', { exact: true }).fill(title);

  // Un error anterior se va al escribir una fecha válida
  await page.getByLabel('Fecha del recordatorio', { exact: true }).fill('');
  await expect(page.getByText('Elige una fecha válida')).toBeVisible();
  const day = madridDate(new Date(Date.now() + 2 * 86400000));
  await typeDate(page, page.getByLabel('Fecha del recordatorio', { exact: true }), day);
  await expect(page.getByText('Elige una fecha válida')).toHaveCount(0);
  const created = page.waitForResponse(
    r => r.url().endsWith('/api/reminders') && r.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Crear Recordatorio' }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id } = (await response.json()).reminder;
  expect(madridDate(new Date((await storedReminder(request, token, id)).dateTime))).toBe(day);

  await page.locator(`.weekdays-header .reminder-pill[title="${title}"]`).click();
  await page.getByRole('button', { name: 'Editar recordatorio' }).click();
  const edit = page.locator('.reminder-edit-content');
  const nextDay = madridDate(new Date(Date.now() + 3 * 86400000));
  await typeDate(page, edit.locator('input[type="date"]'), nextDay);
  const updated = page.waitForResponse(
    r => r.url().endsWith(`/api/reminders/${id}`) && r.request().method() === 'PUT'
  );
  await edit.getByRole('button', { name: 'Guardar' }).click();
  expect((await updated).status()).toBe(200);
  expect(madridDate(new Date((await storedReminder(request, token, id)).dateTime))).toBe(nextDay);
});

test('recordatorio: en la ventana semanal la fecha también se escribe con el teclado', async ({
  page,
  request,
}) => {
  const user = await createUser(request);
  const token = await apiToken(request, user);
  await loginUI(page, user);
  await weekButton(page).click();
  const popup = page.locator('.week-view-popup');
  await popup.getByRole('button', { name: 'Nuevo recordatorio' }).click();
  const form = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
  await form.getByLabel('Título del recordatorio', { exact: true }).fill('Desde la ventana');

  // Al cambiar el día se carga su semana; el campo sigue ahí y no pierde el foco
  const field = form.getByLabel('Fecha del recordatorio', { exact: true });
  const day = madridDate(new Date(Date.now() + 9 * 86400000));
  await typeDate(page, field, day);
  await expect(field).toBeFocused();

  const created = page.waitForResponse(
    r => r.url().endsWith('/api/reminders') && r.request().method() === 'POST'
  );
  await form.getByRole('button', { name: 'Crear Recordatorio' }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { id } = (await response.json()).reminder;
  expect(madridDate(new Date((await storedReminder(request, token, id)).dateTime))).toBe(day);
  await expect(popup.locator('.reminder-pill[title="Desde la ventana"]')).toBeVisible();
});
