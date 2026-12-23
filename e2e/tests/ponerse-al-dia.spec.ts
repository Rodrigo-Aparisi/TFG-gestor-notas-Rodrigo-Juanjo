import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { editorOf } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI, TestUser } from '../helpers/users';

const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);
const madridDate = (d: Date | string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(d));

async function api(
  request: APIRequestContext,
  user: TestUser,
  method: 'post' | 'put' | 'get',
  url: string,
  data?: object
) {
  const response = await request[method](url, {
    data,
    headers: auth(await apiToken(request, user)),
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
const create = async (request: APIRequestContext, user: TestUser, data: object) =>
  (
    await api(request, user, 'post', '/api/reminders', {
      hasTime: false,
      sendEmail: false,
      ...data,
    })
  ).reminder;

const section = (page: Page, name: string) => page.getByRole('region', { name });
const row = (page: Page, title: string) =>
  page.getByRole('button', { name: new RegExp(`^${title}`) });
const batch = (page: Page) =>
  page.waitForResponse(r => r.url().endsWith('/api/reminders/batch') && r.status() === 200);

for (const [device, viewport] of [
  ['escritorio', { width: 1280, height: 800 }],
  ['móvil', { width: 390, height: 844 }],
] as const) {
  test.describe(device, () => {
    test.use({ viewport });

    test('ponerse al día: dejar solo la última de una serie, deshacerlo y pasar los sueltos a hoy', async ({
      page,
      request,
    }) => {
      const user = await createUser(request);
      for (const title of ['Libro', 'Paquete'])
        await create(request, user, { title, dateTime: inDays(1).toISOString() });
      // Mover una vez crea la siguiente: así hay tres sin hacer de la misma serie
      let live = await create(request, user, {
        title: 'Pastilla',
        dateTime: inDays(1).toISOString(),
        repeat: { freq: 'daily', every: 1 },
      });
      for (let n = 0; n < 2; n++) {
        const { next } = await api(request, user, 'put', `/api/reminders/${live.id}`, {
          title: 'Pastilla sin falta',
          scope: 'one',
        });
        live = next;
      }

      await loginUI(page, user);
      await page.clock.setFixedTime(inDays(6));
      await page.goto('/reminders');
      await section(page, 'Atrasados').getByRole('button', { name: 'Ponerse al día' }).click();
      const dialog = page.getByRole('dialog', { name: 'Ponerse al día' });
      await expect(dialog.getByRole('button', { name: 'Hechas las 3' })).toBeVisible();
      await page.screenshot({ path: `test-results/al-dia-${device}.png` });

      let saved = batch(page);
      await dialog.getByRole('button', { name: 'Dejar solo la última' }).click();
      await saved;
      const pills = dialog.getByRole('group', { name: 'Pastilla' });
      await expect(pills.getByRole('button', { name: 'Hecho' })).toBeVisible();
      await page.getByRole('button', { name: 'Deshacer' }).click();
      await expect(pills.getByRole('button', { name: 'Hechas las 3' })).toBeVisible();

      saved = batch(page);
      await dialog.getByRole('button', { name: 'Pasar los dos a hoy' }).click();
      await saved;
      await expect(dialog.getByRole('group')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      const today = section(page, 'Hoy');
      await expect(today.getByText('Libro')).toBeVisible();
      await expect(today.getByText('Paquete')).toBeVisible();

      // Lo guardado es lo mismo que se ve
      await page.reload();
      await expect(today.getByText('Libro')).toBeVisible();
      await expect(section(page, 'Atrasados').getByText(/3 (veces )?sin hacer/)).toBeVisible();
    });

    test('una que se repite: mover solo esta vez deja las siguientes en su día', async ({
      page,
      request,
    }) => {
      const user = await createUser(request);
      await create(request, user, {
        title: 'Regar',
        dateTime: inDays(1).toISOString(),
        repeat: { freq: 'daily', every: 3 },
      });
      await loginUI(page, user);
      await page.goto('/reminders');
      await row(page, 'Regar').click();
      const editor = page.getByRole('dialog', { name: 'Recordatorio: Regar' });
      if (viewport.width < 600) {
        // En el móvil el mes está plegado y no tiene los atajos de día
        await editor.getByRole('button', { name: /^Fecha:/ }).click();
        const day = String(Number(madridDate(inDays(0)).slice(8)));
        await page
          .getByRole('dialog', { name: 'Elegir fecha' })
          .getByText(day, { exact: true })
          .click();
      } else await editor.getByRole('button', { name: 'Hoy', exact: true }).click();
      await editor.getByRole('button', { name: 'Guardar' }).click();
      const one = page.getByRole('button', { name: /^Solo esta vez/ });
      await expect(one).toBeInViewport();
      await expect(page.getByRole('button', { name: /^Esta y las siguientes/ })).toBeInViewport();
      await page.screenshot({ path: `test-results/alcance-${device}.png` });
      const saved = page.waitForResponse(r => r.request().method() === 'PUT');
      await one.click();
      const { reminder, next } = await (await saved).json();
      expect(madridDate(reminder.dateTime)).toBe(madridDate(inDays(0)));
      expect(madridDate(next.dateTime)).toBe(madridDate(inDays(4)));
      await expect(editor).toHaveCount(0);
      await expect(page.getByRole('checkbox', { name: 'Completar: Regar' })).toHaveCount(2);
    });

    test('desde la nota: añadir un recordatorio, verlo al volver y completarlo', async ({
      page,
      request,
    }) => {
      const user = await createUser(request);
      const { note } = await api(request, user, 'post', '/api/notes', {
        title: 'Contrato',
        content: Array.from({ length: 40 }, (_, n) => `Línea ${n + 1}`).join('\n'),
      });
      await loginUI(page, user);
      await page.goto(`/notes?note=${note.id}`);
      const inNote = editorOf(page).getByRole('region', { name: 'Recordatorios de la nota' });
      await inNote.getByRole('textbox', { name: 'Nuevo recordatorio' }).fill('Firmarlo');
      const created = page.waitForResponse(
        r => r.url().endsWith('/api/reminders') && r.request().method() === 'POST'
      );
      await page.keyboard.press('Enter');
      expect((await (await created).json()).reminder.noteId).toBe(note.id);
      await expect(inNote.getByRole('checkbox', { name: 'Completar: Firmarlo' })).toBeVisible();

      await page.reload();
      const check = inNote.getByRole('checkbox', { name: 'Completar: Firmarlo' });
      await expect(check).toBeInViewport();
      // La sección no se come el texto de la nota
      const text = await editorOf(page).locator('.cm-editor').boundingBox();
      await page.screenshot({ path: `test-results/en-nota-${device}.png` });
      expect(text!.height).toBeGreaterThan(200);
      await check.click();
      await expect(check).toHaveCount(0);
      await expect(editorOf(page)).toBeVisible();
    });
  });
}
