import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { latestMailTo } from '../helpers/mailpit';
import { logoutUI } from '../helpers/navigation';
import { createUser, loginUI } from '../helpers/users';

/** Lo que haría la aplicación de códigos con la clave (RFC 6238). `ahead`: el código siguiente. */
function appCode(secret: string, ahead = 0): string {
  const bits = [...secret]
    .map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map(byte => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const mac = createHmac('sha1', key).update(counter).digest();
  const number = mac.readUInt32BE(mac[19] & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`encender el segundo paso, entrar con él y apagarlo en ${name}`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    await loginUI(page, user);
    await page.goto('/settings');
    const section = page.locator('#cuenta-segundo-paso');
    await section.getByRole('button', { name: 'Encender el segundo paso' }).click();
    const dialog = page.getByRole('dialog', { name: 'Encender el segundo paso' });
    await dialog.getByLabel('Tu contraseña de Olympus').fill(user.password);
    await dialog.getByRole('button', { name: 'Seguir' }).click();

    await expect(dialog.getByRole('img', { name: /Código QR/ })).toBeVisible();
    const secret = await dialog.getByLabel('O escribe esta clave a mano').inputValue();
    const rescue = (await dialog.getByLabel(/Tus diez códigos/).inputValue()).split('\n');
    expect(rescue).toHaveLength(10);
    await page.screenshot({ path: `test-results/segundo-paso-pasos-${name}.png` });
    await expectInsideOf(page, '.btn, svg, textarea, input', '.read-key-form');
    expect(await lowContrastTexts(page, '.read-key-form')).toEqual([]);
    await page.mouse.move(0, 0);
    await expect.poll(() => offStyle(page)).toEqual([]);
    await dialog.getByLabel('El código que ves ahora en la aplicación').fill(appCode(secret));
    await dialog.getByLabel('Uno de los códigos de rescate que has guardado').fill(rescue[0]);
    await page.screenshot({ path: `test-results/segundo-paso-confirmar-${name}.png` });
    await dialog.getByRole('button', { name: 'Encender' }).click();

    await expect(section.getByRole('status')).toHaveText('Segundo paso encendido.');
    await expect(section).toContainText('Te quedan 10 códigos de rescate.');
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/segundo-paso-encendido-${name}.png` });
    await expectInsideOf(page, 'button', '#cuenta-segundo-paso');
    expect(await lowContrastTexts(page, '#cuenta-segundo-paso')).toEqual([]);
    expect((await latestMailTo(user.email)).Text).toContain('Segundo paso encendido');

    // La contraseña sola ya no abre la cuenta
    const password = async () => {
      const form = page.locator('.form-box.login form');
      await form.locator('[name=email]').fill(user.email);
      await form.locator('[name=password]').fill(user.password);
      await form.locator('button[type=submit]').click();
      await expect(page.getByRole('heading', { name: 'Segundo paso' })).toBeVisible();
    };
    await logoutUI(page);
    await password();
    const code = page.getByLabel('Código de tu aplicación');
    await expect(code).toBeFocused();
    await code.fill('000000');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.screenshot({ path: `test-results/segundo-paso-entrada-${name}.png` });
    await expectInsideOf(page, 'button, input', '.auth-panel');
    expect(await lowContrastTexts(page, '.auth-panel')).toEqual([]);
    await page.mouse.move(0, 0);
    await expect.poll(() => offStyle(page)).toEqual([]);
    await page.goto('/notes');
    await expect(page).toHaveURL(/\/login/);

    // El de antes ya está gastado: vale el siguiente
    await password();
    await code.fill(appCode(secret, 1));
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/notes$/);

    await logoutUI(page);
    await password();
    await page.getByRole('button', { name: 'Usar un código de rescate' }).click();
    await page.getByLabel('Código de rescate').fill(rescue[1]);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/notes$/);

    await page.goto('/settings');
    await expect(section).toContainText('Te quedan 9 códigos de rescate.');
    await section.getByRole('button', { name: 'Apagar' }).click();
    const off = page.getByRole('dialog', { name: '¿Apagar el segundo paso?' });
    await off.getByLabel('Tu contraseña de Olympus').fill(user.password);
    await off.getByRole('button', { name: 'Usar un código de rescate' }).click();
    await off.getByLabel('Código de rescate').fill(rescue[2]);
    await off.getByRole('button', { name: 'Apagar el segundo paso' }).click();
    await expect(section.getByRole('button', { name: 'Encender el segundo paso' })).toBeVisible();
    // `loginUI` cambia de página: si la salida no ha llegado al servidor, la sesión sigue abierta
    const out = page.waitForResponse(r => r.url().endsWith('/api/auth/logout'));
    await logoutUI(page);
    expect((await out).status()).toBe(200);
    await loginUI(page, user);
    await expect(page).toHaveURL(/\/notes$/);
  });
}
