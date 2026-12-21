import { expect, test, type APIRequestContext } from '@playwright/test';

// Cabeceras del frontend a través del Caddy de prueba (plan A5, Task 10.3): seguridad en todo,
// caché larga solo para lo que lleva hash (/assets/), index.html sin caché, gzip y 404 real en
// /assets/. No mira la cabecera Server, que Caddy puede cambiar, ni falla si hay más cabeceras
// (B añade la CSP en security-headers.conf).

async function cabeceras(
  request: APIRequestContext,
  ruta: string,
  extra: Record<string, string> = {}
) {
  const res = await request.get(ruta, { headers: extra, maxRedirects: 0 });
  return { status: res.status(), h: res.headers() };
}

function seguridad(h: Record<string, string>, ruta: string) {
  expect(h['content-security-policy']).toContain("default-src 'none'");
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['content-security-policy']).toContain("script-src-attr 'none'");
  expect(h['content-security-policy']).not.toContain('unsafe-eval');
  expect(h['x-frame-options']).toBe('DENY');

  expect(h['x-content-type-options'], `nosniff en ${ruta}`).toBe('nosniff');
  expect(h['referrer-policy'], `Referrer-Policy en ${ruta}`).toBeTruthy();
}

test('cabeceras de seguridad y caché del frontend', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const asset = html.match(/\/assets\/[^"]*\.js/)?.[0];
  expect(asset, 'un /assets/*.js en index.html').toBeTruthy();

  for (const ruta of ['/', '/notes', asset!, '/robots.txt']) {
    const { status, h } = await cabeceras(request, ruta);
    expect(status, ruta).toBe(200);
    seguridad(h, ruta);
    const inmutable = /immutable/i.test(h['cache-control'] ?? '');
    expect(inmutable, `immutable en ${ruta}`).toBe(ruta === asset);
  }

  const raiz = await cabeceras(request, '/');
  expect(raiz.h['cache-control'] ?? '', 'no-cache en /').toMatch(/no-cache/);

  const js = await cabeceras(request, asset!, { 'Accept-Encoding': 'gzip' });
  expect(js.h['content-encoding'], 'gzip en el js').toBe('gzip');
});

test('una ruta de /assets/ que no existe da 404 sin caché', async ({ request }) => {
  const ruta = '/assets/no-existe-a5.js';
  const { status, h } = await cabeceras(request, ruta);
  expect(status).toBe(404);
  seguridad(h, ruta);
  expect(h['cache-control'] ?? '').not.toMatch(/immutable/i);
  expect(h['expires']).toBeUndefined();
});
