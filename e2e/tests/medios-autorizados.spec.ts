import { expect, test } from '@playwright/test';
import { apiToken, auth, loginUI, XRW } from '../helpers/users';
import { mediaFixture, openPrint } from '../helpers/media';

test('medios: cookie HTTPS host-only y logout revoca la copia anterior', async ({
  page,
  context,
  request,
}) => {
  const f = mediaFixture('cookies');
  await loginUI(page, f.owner);
  const media = (await context.cookies()).find(c => c.name === 'media_token')!;
  expect(Boolean(media)).toBe(true);
  expect(media.httpOnly).toBe(true);
  expect(media.secure).toBe(true);
  expect(media.sameSite).toBe('Strict');
  expect(media.path).toBe('/api/media');
  expect(media.domain).toBe('localhost');
  expect(media.expires - Date.now() / 1000).toBeGreaterThan(270);
  expect(media.expires - Date.now() / 1000).toBeLessThanOrEqual(300);
  expect(await page.evaluate(() => document.cookie.includes('media_token'))).toBe(false);
  expect((await context.request.get(f.url)).status()).toBe(200);
  const renewed = await context.request.post('/api/auth/refresh', { headers: XRW, data: {} });
  expect(renewed.status()).toBe(200);
  expect((await context.request.get(f.url)).status()).toBe(200);
  expect(
    (await context.request.post('/api/auth/logout', { headers: XRW, data: {} })).status()
  ).toBe(200);
  expect(
    (await request.get(f.url, { headers: { Cookie: 'media_token=' + media.value } })).status()
  ).toBe(401);
  expect((await context.cookies()).some(c => c.name === 'media_token')).toBe(false);
});

test('medios: anónimo, ajeno, concesión y revocación usan el registro', async ({
  page,
  context,
  request,
}) => {
  const f = mediaFixture('permissions');
  expect((await request.get(f.url)).status()).toBe(401);
  await loginUI(page, f.stranger);
  expect((await context.request.get(f.url)).status()).toBe(404);
  await page.getByRole('button', { name: 'Menú de usuario' }).click();
  await page.getByRole('menuitem', { name: 'Cerrar Sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await loginUI(page, f.reader);
  expect((await context.request.get(f.url)).status()).toBe(200);
  const token = await apiToken(request, f.owner);
  expect(
    (
      await request.patch(`/api/notes/${f.note}/permissions/${f.reader.id}`, {
        headers: auth(token),
        data: { includeImages: false },
      })
    ).status()
  ).toBe(200);
  expect((await context.request.get(f.url)).status()).toBe(404);
  expect((await context.request.get(f.url.replace(f.note, f.groupNote))).status()).toBe(404);
});

test('medios: HEAD, condicional y rango conservan autorización y cabeceras', async ({
  page,
  context,
  request,
}) => {
  const f = mediaFixture('headers');
  await loginUI(page, f.owner);
  for (const method of ['GET', 'HEAD']) {
    const r = await context.request.fetch(f.url, {
      method,
      headers: { 'If-None-Match': '*', 'If-Modified-Since': 'Fri, 01 Jan 2100 00:00:00 GMT' },
    });
    expect(r.status()).toBe(200);
    expect(r.headers()['cache-control']).toBe('private, no-store');
    expect(r.headers()['etag']).toBeUndefined();
    expect(r.headers()['x-content-type-options']).toBe('nosniff');
    expect(r.headers()['cross-origin-resource-policy']).toBe('same-origin');
  }
  expect((await context.request.get(f.url, { headers: { Range: 'bytes=0-1' } })).status()).toBe(
    416
  );
  expect((await request.get(f.url, { headers: { Range: 'bytes=0-1' } })).status()).toBe(401);
});

test('medios: todos los alias históricos devuelven 404 sin fallback SPA', async ({ request }) => {
  for (const prefix of [
    '/uploads/note-images',
    '/uploads/group-note-images',
    '/uploads/profile-images',
    '/uploads',
    '/note-images',
    '/profile-images',
    '/group-note-images',
    '/api/uploads',
    '/api/note-images',
    '/api/profile-images',
    '/api/group-note-images',
  ]) {
    for (const suffix of ['', '/denied.png', '/missing.png']) {
      const r = await request.get(prefix + suffix);
      expect(r.status()).toBe(404);
      expect((await r.text()).includes('<div id="root">')).toBe(false);
    }
  }
});

test('medios: imagen fallida comprueba sesión y renueva una sola vez', async ({
  page,
  context,
}) => {
  const f = mediaFixture('renew');
  let checks = 0,
    refreshes = 0,
    images = 0;
  page.on('request', r => {
    if (r.url().endsWith('/api/media/session')) checks++;
    if (r.url().endsWith('/api/auth/refresh')) refreshes++;
  });
  await context.route('**' + f.url, async route => {
    images++;
    // clearCookies debe preceder a route.continue: Playwright ignora la sobrescritura de la cabecera Cookie.
    if (images === 1) {
      await context.clearCookies({ name: 'media_token' });
      await route.continue({ headers: { ...route.request().headers(), cookie: '' } });
    } else await route.continue();
  });
  await loginUI(page, f.owner);
  await expect(page.locator(`.note-card[data-note-id="${f.note}"] img.note-image`)).toHaveClass(
    /loaded/
  );
  expect(checks).toBe(1);
  expect(refreshes).toBe(1);
  expect(images).toBe(2);
});

test('medios: permiso denegado con sesión válida no entra en bucle', async ({
  page,
  context,
  request,
}) => {
  const f = mediaFixture('denied');
  const token = await apiToken(request, f.owner);
  let releaseImage!: () => void;
  const sharedNotesRefreshed = new Promise<void>(resolve => {
    releaseImage = resolve;
  });
  let checks = 0,
    refreshes = 0,
    images = 0;
  page.on('request', r => {
    if (r.url().endsWith('/api/media/session')) checks++;
    if (r.url().endsWith('/api/auth/refresh')) refreshes++;
  });
  await context.route('**' + f.url, async route => {
    images++;
    // La pestaña vuelve a pedir la lista; revocar antes haría que la nota saliera de ella.
    await sharedNotesRefreshed;
    expect(
      (
        await request.delete(`/api/notes/${f.note}/permissions/${f.reader.id}`, {
          headers: auth(token),
        })
      ).status()
    ).toBe(204);
    await route.continue();
  });
  const initialSharedNotes = page.waitForResponse(
    r => r.url().endsWith('/api/notes/shared-notes') && r.request().method() === 'GET'
  );
  await loginUI(page, f.reader);
  await initialSharedNotes;
  const refreshedSharedNotes = page.waitForResponse(
    r => r.url().endsWith('/api/notes/shared-notes') && r.request().method() === 'GET'
  );
  await page.getByRole('tab', { name: 'Notas Compartidas' }).click();
  await refreshedSharedNotes;
  releaseImage();
  await expect(page.getByText('Imagen no disponible').first()).toBeVisible();
  expect(checks).toBe(1);
  expect(refreshes).toBe(0);
  expect(images).toBe(1);
  // La denegación no inicia un segundo recorrido.
  const before = refreshes;
  await page.getByText('Imagen no disponible').first().click();
  expect(refreshes).toBe(before);
});

test('medios: impresión espera al canónico con CSP y sandbox sin ejecutar contenido', async ({
  page,
  context,
}) => {
  const f = mediaFixture('print');
  let external = 0;
  page.on('request', r => {
    if (
      /^https?:/.test(r.url()) &&
      new URL(r.url()).origin !== new URL(test.info().project.use.baseURL as string).origin
    )
      external++;
  });
  await loginUI(page, f.owner);
  const document = await context.request.get('/notes');
  expect(document.headers()['content-security-policy']).toContain("script-src 'self'");
  await expect(page.locator(`.note-card[data-note-id="${f.note}"] img`)).toHaveClass(/loaded/);
  let release!: () => void;
  const hold = new Promise<void>(resolve => {
    release = resolve;
  });
  await context.route('**' + f.url, async route => {
    await hold;
    await route.continue();
  });
  try {
    await openPrint(page, f.note);
    const frame = page.locator('#pdf-print-frame');
    await expect(frame).toHaveCount(1);
    expect(await frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
    const state = await page.evaluate(() => {
      const host = window as Window & { __printed?: boolean; __ran?: boolean };
      host.__printed = false;
      const f = document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!,
        d = f.contentDocument!;
      f.contentWindow!.print = () => {
        host.__printed = true;
      };
      return {
        scripts: d.querySelectorAll('script').length,
        text: d.body.textContent,
        csp: d.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'),
      };
    });
    expect(state.scripts).toBe(0);
    expect(state.text).toContain('<script>');
    expect(external).toBe(0);
    expect(state.csp).toContain("script-src 'none'");
    expect(state.csp).toContain("img-src 'self'");
    expect(await page.evaluate(() => (window as Window & { __printed?: boolean }).__printed)).toBe(
      false
    );
    release();
    await expect
      .poll(() => page.evaluate(() => (window as Window & { __printed?: boolean }).__printed))
      .toBe(true);
    expect(
      await page.evaluate(() => (window as Window & { __ran?: boolean }).__ran)
    ).toBeUndefined();
  } finally {
    release();
    await context.unrouteAll({ behavior: 'wait' });
  }
});

test('medios: dos pestañas recuperan impresión por la renovación de B7', async ({
  page,
  context,
}) => {
  const f = mediaFixture('tabs');
  await loginUI(page, f.owner);
  const other = await context.newPage();
  await other.goto('/notes');
  for (const tab of [page, other])
    await expect(tab.locator(`.note-card[data-note-id="${f.note}"] img`)).toHaveClass(/loaded/);
  let refreshes = 0;
  context.on('request', r => {
    if (r.url().endsWith('/api/auth/refresh')) refreshes++;
  });
  await context.clearCookies({ name: 'media_token' });
  let release!: () => void;
  const hold = new Promise<void>(resolve => {
    release = resolve;
  });
  await context.route('**' + f.url, async route => {
    await hold;
    await route.continue();
  });
  try {
    await Promise.all([openPrint(page, f.note), openPrint(other, f.note)]);
    for (const tab of [page, other]) {
      await expect(tab.locator('#pdf-print-frame')).toHaveCount(1);
      await tab.evaluate(() => {
        const w = window as Window & { __printed?: boolean };
        w.__printed = false;
        document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!.contentWindow!.print =
          () => {
            w.__printed = true;
          };
      });
    }
    release();
    for (const tab of [page, other])
      await expect
        .poll(() => tab.evaluate(() => (window as Window & { __printed?: boolean }).__printed))
        .toBe(true);
    expect(refreshes).toBe(1);
  } finally {
    release();
    await context.unrouteAll({ behavior: 'wait' });
  }
});

for (const kind of ['compartida', 'grupo'] as const)
  test(
    'B15 imprime ' + kind + ' desde su menú con CSP y payload literal',
    async ({ page, context, request }) => {
      const f = mediaFixture('print'),
        ownerHeaders = auth(await apiToken(request, f.owner));
      const payload =
        '<script>parent.__ran=true</script><img src="https://blocked.invalid/a" onerror="parent.__ran=true">';
      if (kind === 'compartida')
        expect(
          (
            await request.patch('/api/notes/' + f.note + '/permissions/' + f.reader.id, {
              headers: ownerHeaders,
              data: { canEdit: true, includeImages: true },
            })
          ).status()
        ).toBe(200);
      else
        expect(
          (
            await request.put('/api/user-groups/' + f.group + '/notes/' + f.groupNote, {
              headers: ownerHeaders,
              data: { title: payload, content: payload },
            })
          ).status()
        ).toBe(200);
      let external = 0;
      page.on('request', r => {
        if (new URL(r.url()).origin !== new URL(test.info().project.use.baseURL as string).origin)
          external++;
      });
      await loginUI(page, kind === 'compartida' ? f.reader : f.owner);
      if (kind === 'compartida') await page.getByRole('tab', { name: 'Notas Compartidas' }).click();
      else await page.goto('/groups?group=' + f.group);
      const id = kind === 'compartida' ? f.note : f.groupNote,
        url = kind === 'compartida' ? f.url : f.groupUrl;
      const card = page.locator('.note-card[data-note-id="' + id + '"]');
      await expect(card.locator('img')).toHaveClass(/loaded/);
      let release!: () => void;
      const held = new Promise<void>(r => {
        release = r;
      });
      await context.route('**' + url, async route => {
        await held;
        await route.continue();
      });
      try {
        if (kind === 'compartida') await openPrint(page, id);
        else {
          await card.locator('.focus-indicator').click();
          await card.getByTitle('Exportar nota', { exact: true }).click();
          await page.getByRole('menuitem', { name: 'Imprimir / PDF', exact: true }).click();
        }
        await expect(page.locator('#pdf-print-frame')).toHaveAttribute(
          'sandbox',
          'allow-same-origin allow-modals'
        );
        const state = await page.evaluate(() => {
          const w = window as Window & { b15Printed?: boolean };
          w.b15Printed = false;
          const f = document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!,
            d = f.contentDocument!;
          f.contentWindow!.print = () => {
            w.b15Printed = true;
          };
          return {
            text: d.body.textContent,
            scripts: d.querySelectorAll('script').length,
            csp: d
              .querySelector('meta[http-equiv="Content-Security-Policy"]')
              ?.getAttribute('content'),
          };
        });
        expect(state.text).toContain('<script>');
        expect(state.scripts).toBe(0);
        expect(state.csp).toContain("script-src 'none'");
        release();
        await expect
          .poll(() => page.evaluate(() => (window as Window & { b15Printed?: boolean }).b15Printed))
          .toBe(true);
        expect(
          await page.evaluate(() => (window as Window & { __ran?: boolean }).__ran)
        ).toBeUndefined();
        expect(external).toBe(0);
      } finally {
        release();
        await context.unrouteAll({ behavior: 'wait' });
      }
    }
  );
