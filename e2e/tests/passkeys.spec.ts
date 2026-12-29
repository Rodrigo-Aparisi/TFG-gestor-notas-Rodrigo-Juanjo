import { expect, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { latestMailTo } from '../helpers/mailpit';
import { logoutUI } from '../helpers/navigation';
import { createUser, loginUI } from '../helpers/users';

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`añadir una passkey, entrar con ella y quitarla en ${name}`, async ({ page, request }) => {
    await page.setViewportSize(viewport);
    // El dispositivo de la persona, que siempre reconoce su huella
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    const user = await createUser(request);
    await loginUI(page, user);
    await page.goto('/settings');
    const section = page.locator('#cuenta-acceso');
    await section.getByRole('button', { name: 'Añadir una passkey' }).click();
    const dialog = page.getByRole('dialog', { name: 'Añadir una passkey' });
    await expect(dialog.getByLabel('Nombre')).toBeFocused();
    await dialog.getByLabel('Nombre').fill('Mi portátil');
    await dialog.getByLabel('Tu contraseña de Olympus').fill(user.password);
    await page.screenshot({ path: `test-results/passkeys-formulario-${name}.png` });
    await expectInsideOf(page, '.read-key-form button', '[role="dialog"]');
    expect(await lowContrastTexts(page, '.read-key-form')).toEqual([]);
    // En el móvil el botón cae bajo el ratón, y su color cambia poco a poco
    await page.mouse.move(0, 0);
    await expect.poll(() => offStyle(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Añadir passkey' }).click();

    await expect(section.getByRole('status')).toHaveText('Passkey «Mi portátil» añadida.');
    const passkey = section.getByRole('listitem');
    await expect(passkey).toContainText('Sin usar.');
    await passkey.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/passkeys-lista-${name}.png` });
    await expectInsideOf(page, 'button', '#cuenta-acceso');
    expect(await lowContrastTexts(page, '#cuenta-acceso')).toEqual([]);
    expect((await latestMailTo(user.email)).Text).toContain('passkey');

    await logoutUI(page);
    const enter = page.getByRole('button', { name: 'Entrar con passkey' });
    await expect(enter).toBeVisible();
    await page.screenshot({ path: `test-results/passkeys-entrada-${name}.png` });
    // «Cerrar sesión» deja el ratón encima de «Iniciar sesión», que así tiene el color de estar señalado
    await page.mouse.move(0, 0);
    await expect.poll(() => offStyle(page)).toEqual([]);
    await enter.click();
    await expect(page).toHaveURL(/\/notes$/);

    await page.goto('/settings');
    await expect(passkey).toContainText('Último uso:');
    await passkey.getByRole('button', { name: 'Quitar la passkey Mi portátil' }).click();
    const removal = page.getByRole('dialog', { name: '¿Quitar la passkey «Mi portátil»?' });
    await removal.getByLabel('Tu contraseña de Olympus').fill(user.password);
    await removal.getByRole('button', { name: 'Quitar passkey' }).click();
    await expect(passkey).toHaveCount(0);

    // El dispositivo la sigue ofreciendo, pero el servidor ya no la acepta
    await logoutUI(page);
    await enter.click();
    await expect(page.getByRole('alert')).toHaveText('No se ha podido entrar con la passkey');
    await expect(page).toHaveURL(/\/login$/);
  });
}
