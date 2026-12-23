import { APIRequestContext, Page, expect, request as apiRequest, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';

// La búsqueda de Mailpit puede incluir fragmentos del correo de clave. No se guardan artefactos.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
const MAILPIT_API = process.env.MAILPIT_API || 'http://127.0.0.1:18026/api/v1';
const madridDate = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(date);
const madridTime = (date: Date) =>
  new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);

async function mailCount(api: APIRequestContext, email: string): Promise<number> {
  const response = await api.get('search', {
    params: { query: `to:"${email}"`, limit: 1 },
  });
  expect(response.status()).toBe(200);
  // Solo el recuento llega a las aserciones; nunca el cuerpo, el enlace ni el token.
  const count = (await response.json()).messages_count;
  expect(typeof count).toBe('number');
  return count;
}

async function staysAt(api: APIRequestContext, email: string, expected: number, duration: number) {
  const until = Date.now() + duration;
  let count = expected;
  await expect
    .poll(
      async () => {
        count = await mailCount(api, email);
        // Acabar de inmediato si cambia: un duplicado no puede quedar oculto entre sondeos.
        return count !== expected || Date.now() > until;
      },
      { timeout: duration + 15_000, intervals: [1000] }
    )
    .toBe(true);
  expect(count).toBe(expected);
}

async function deliveredOnce(api: APIRequestContext, email: string, timeout: number) {
  await expect.poll(() => mailCount(api, email), { timeout, intervals: [1000] }).toBe(1);
  // El proceso de correo consulta cada 60 s: la observación dura más de un ciclo completo.
  await staysAt(api, email, 1, 65_000);
}

async function requestReset(page: Page, email: string) {
  await page.goto('/forgot-password');
  await page.getByPlaceholder('Ingresa tu correo electrónico').fill(email);
  const requested = page.waitForResponse(
    r => r.url().endsWith('/api/password/request-reset') && r.request().method() === 'POST'
  );
  const started = Date.now();
  await page.getByRole('button', { name: 'Enviar enlace de recuperación' }).click();
  expect((await requested).status()).toBe(200);
  await expect(page.locator('.alert-success')).toContainText(
    'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña'
  );
  return started;
}

async function chaos(api: APIRequestContext, probability: number) {
  // Contrato de Mailpit v1.35.1: PUT /api/v1/chaos; lo omitido vuelve a probabilidad cero.
  const response = await api.put('chaos', {
    data: { Sender: { ErrorCode: 451, Probability: probability } },
    timeout: 5000,
  });
  expect(response.status()).toBe(200);
  const current = await api.get('chaos');
  expect(current.status()).toBe(200);
  const config = await current.json();
  expect(config.Sender.Probability).toBe(probability);
  expect(config.Recipient.Probability).toBe(0);
  expect(config.Authentication.Probability).toBe(0);
}

test('un recordatorio a 45 minutos llega por correo una sola vez', async ({ page, request }) => {
  test.setTimeout(180_000);
  const user = await createUser(request);
  const api = await apiRequest.newContext({ baseURL: `${MAILPIT_API}/`, timeout: 5000 });
  try {
    await loginUI(page, user);
    await page.goto('/reminders');
    // Fecha y hora del mismo instante futuro: también funciona al cruzar medianoche en Madrid.
    // A minutos de cinco en cinco, como los ofrece el editor.
    const when = new Date(Math.ceil((Date.now() + 40 * 60_000) / 300_000) * 300_000);
    const day = madridDate(when);
    const time = madridTime(when);
    await page.getByRole('button', { name: 'Más opciones' }).click();
    const editor = page.getByRole('dialog', { name: 'Nuevo recordatorio' });
    await editor
      .getByRole('textbox', { name: 'Título del recordatorio' })
      .fill('Aviso de fiabilidad');
    await editor.getByRole('textbox', { name: 'Detalles' }).fill('Entrega única');
    if (day !== madridDate(new Date()))
      await editor.getByRole('button', { name: 'Mañana', exact: true }).click();
    await editor.getByRole('checkbox', { name: 'Todo el día' }).uncheck();
    const [hour, minute] = time.split(':');
    await editor.getByRole('combobox', { name: 'Hora' }).selectOption(hour);
    await editor.getByRole('combobox', { name: 'Minutos' }).selectOption(minute);
    await editor.getByRole('combobox', { name: 'Correo' }).selectOption('60');
    const created = page.waitForResponse(
      r => r.url().endsWith('/api/reminders') && r.request().method() === 'POST'
    );
    await editor.getByRole('button', { name: 'Guardar' }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const stored = new Date((await response.json()).reminder.dateTime);
    expect(madridDate(stored)).toBe(day);
    expect(madridTime(stored)).toBe(time);
    await deliveredOnce(api, user.email, 90_000);
  } finally {
    await api.dispose();
  }
});

test('una solicitud de restablecimiento llega una sola vez', async ({ page, request }) => {
  test.setTimeout(120_000);
  const user = await createUser(request);
  const api = await apiRequest.newContext({ baseURL: `${MAILPIT_API}/`, timeout: 5000 });
  try {
    await requestReset(page, user.email);
    await deliveredOnce(api, user.email, 30_000);
  } finally {
    await api.dispose();
  }
});

test('el restablecimiento pendiente se entrega tras recuperarse SMTP', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const user = await createUser(request);
  const api = await apiRequest.newContext({ baseURL: `${MAILPIT_API}/`, timeout: 5000 });
  try {
    let requestedAt = 0;
    try {
      await chaos(api, 100);
      requestedAt = await requestReset(page, user.email);
      // Observar el buzón vacío mientras SMTP rechaza el envío inmediato.
      // Recuperar antes del primer reintento evita provocar el siguiente retraso de cinco minutos.
      await staysAt(api, user.email, 0, 5000);
    } finally {
      // La configuración e2e usa un solo worker. Restaurar siempre antes de cualquier otro spec.
      await chaos(api, 0);
    }
    await expect
      .poll(() => mailCount(api, user.email), { timeout: 150_000, intervals: [1000] })
      .toBe(1);
    // Una entrega inmediata tras desactivar Chaos no probaría el reintento de la cola.
    expect(Date.now() - requestedAt).toBeGreaterThanOrEqual(60_000);
    await staysAt(api, user.email, 1, 65_000);
  } finally {
    await api.dispose();
  }
});
