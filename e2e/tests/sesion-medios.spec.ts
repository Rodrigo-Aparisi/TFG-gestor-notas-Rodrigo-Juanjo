import { expect, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { png } from '../helpers/images';
test('logout remoto cancela imágenes e impresión y el cambio de cuenta no las recupera', async ({
  page,
  context,
  request,
}) => {
  const owner = await createUser(request);
  const next = await createUser(request);
  const token = await apiToken(request, owner);
  const created = await request.post('/api/notes', {
    headers: auth(token),
    data: { title: 'Privada B7', content: '<script>parent.__b7Ran=true</script>' },
  });
  expect(created.status()).toBe(201);
  const note = (await created.json()).note;
  await loginUI(page, owner);
  const uploaded = page.waitForResponse(response =>
    response.url().endsWith('/api/notes/upload-image')
  );
  const saved = page.waitForResponse(
    response =>
      response.url().endsWith(`/api/notes/${note.id}`) && response.request().method() === 'PUT'
  );
  await page.locator(`#image-input-${note.id}`).setInputFiles(png('rojo'));
  expect((await uploaded).ok()).toBe(true);
  expect((await saved).ok()).toBe(true);
  await expect(page.locator(`.note-card[data-note-id="${note.id}"] img.note-image`)).toHaveClass(
    /loaded/
  );
  let releaseImages!: () => void;
  const images = new Promise<void>(resolve => {
    releaseImages = resolve;
  });
  let releaseLogout!: () => void;
  const logout = new Promise<void>(resolve => {
    releaseLogout = resolve;
  });
  let pendingImages = 0;
  await context.route(/\/(?:uploads\/)?note-images\//, async route => {
    pendingImages += 1;
    await images;
    await route.abort().catch(() => undefined);
  });
  await context.route('**/api/auth/logout', async route => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await logout;
    await route.abort().catch(() => undefined);
  });
  const other = await context.newPage();
  try {
    await other.goto('/notes');
    const card = other.locator(`.note-card[data-note-id="${note.id}"]`);
    await expect(card).toBeVisible();
    await expect.poll(() => pendingImages).toBeGreaterThan(0);
    await card.locator('.focus-indicator').click();
    await expect(card).toHaveClass(/focused/);
    const exportButton = card.getByTitle('Exportar', { exact: true });
    // Enter activa el clic sin abrir antes por hover ni armar el cierre al salir.
    await other.mouse.move(0, 0);
    await expect(exportButton).toHaveAttribute('aria-expanded', 'false');
    await exportButton.focus();
    await exportButton.press('Enter');
    await expect(exportButton).toHaveAttribute('aria-expanded', 'true');
    const pdf = other.getByRole('menuitem', { name: 'PDF', exact: true });
    await expect(pdf).toBeVisible();
    await pdf.focus();
    await pdf.press('Enter');
    const frame = other.locator('#pdf-print-frame');
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('sandbox', 'allow-same-origin allow-modals');
    const isolation = await other.evaluate(() => {
      const host = window as Window & { __b7Ran?: boolean; __b7Image?: HTMLImageElement };
      host.__b7Ran = false;
      const frame = document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!;
      const doc = frame.contentDocument!;
      host.__b7Image = doc.querySelector('img')!;
      const safe =
        doc.querySelectorAll('script').length === 0 && doc.body.textContent!.includes('<script>');
      const script = doc.createElement('script');
      script.textContent = 'parent.__b7Ran=true';
      doc.body.appendChild(script);
      return {
        safe,
        csp: doc
          .querySelector('meta[http-equiv="Content-Security-Policy"]')
          ?.getAttribute('content'),
      };
    });
    expect(isolation.safe).toBe(true);
    expect(isolation.csp).toContain("script-src 'none'");
    expect(await other.evaluate(() => (window as Window & { __b7Ran?: boolean }).__b7Ran)).toBe(
      false
    );
    const sent = page.waitForRequest(req => req.url().endsWith('/api/auth/logout'));
    await page.getByRole('button', { name: 'Menú de usuario' }).click();
    await page.getByRole('menuitem', { name: 'Cerrar Sesión' }).click();
    expect((await sent).headers()['x-requested-with']).toBe('XMLHttpRequest');
    await expect(other).toHaveURL(/\/login$/, { timeout: 2000 });
    await expect(frame).toHaveCount(0);
    await expect(other.locator('img.note-image')).toHaveCount(0);
    expect(
      await other.evaluate(() =>
        (window as Window & { __b7Image?: HTMLImageElement }).__b7Image?.getAttribute('src')
      )
    ).toBeNull();
    await expect(page).toHaveURL(/\/login$/, { timeout: 4500 });
    releaseLogout();
    releaseImages();
    await context.unrouteAll({ behavior: 'wait' });
    await loginUI(page, next);
    await other.reload();
    await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
    for (const tab of [page, other]) {
      await expect(tab.locator(`.note-card[data-note-id="${note.id}"]`)).toHaveCount(0);
      await expect(tab.locator('#pdf-print-frame')).toHaveCount(0);
    }
  } finally {
    releaseImages();
    releaseLogout();
  }
});
