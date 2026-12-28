import request from 'supertest';
import { mediaFixture, MediaFixture, syntheticPng } from '../helpers/mediaFixture';

const APP_ORIGIN = 'capacitor://localhost';
const previous = process.env.ALLOWED_ORIGINS;
let f: MediaFixture;

beforeEach(async () => {
  process.env.ALLOWED_ORIGINS = 'http://localhost:3000,' + APP_ORIGIN;
  f = await mediaFixture();
  await f.db.pool.query('UPDATE auth_sessions SET app=true');
});
afterEach(async () => {
  await f.close();
  if (previous === undefined) {
    delete process.env.ALLOWED_ORIGINS;
  } else {
    process.env.ALLOWED_ORIGINS = previous;
  }
});
const get = (url: string, who = 'Owner', origin = APP_ORIGIN) =>
  request(f.app).get(url).set({ Origin: origin, Authorization: f.headers[who].Authorization });
const code = (r: request.Response) => [r.status, r.body.error?.code];

it.each(['note', 'group', 'profile', 'pending'] as const)(
  'la app lee %s con su token y puede leer la respuesta',
  async kind => {
    const r = await get(f.urls[kind]);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(syntheticPng);
    expect(r.headers).toMatchObject({
      'access-control-allow-origin': APP_ORIGIN,
      'cache-control': 'private, no-store',
    });
  }
);

it('el token no abre más imágenes que la cookie', async () => {
  expect((await get(f.urls.note, 'Reader')).status).toBe(200);
  expect((await get(f.urls.note, 'Stranger')).status).toBe(404);
  expect((await get(f.urls.note, 'Revoked')).status).toBe(404);
});

it('la comprobación de sesión acepta el token de la app', async () => {
  expect((await get('/api/media/session')).status).toBe(204);
});

it('exportar no lo acepta, se escriba como se escriba la ruta', async () => {
  for (const url of ['/api/media/export', '/api/media/EXPORT/', '/api/media/export/summary']) {
    expect(code(await get(url))).toEqual([401, 'MEDIA_RENEW']);
  }
});

it('desde otro origen, o sin él, el token no cuenta', async () => {
  expect(code(await get(f.urls.note, 'Owner', 'http://localhost:3000'))).toEqual([
    401,
    'MEDIA_RENEW',
  ]);
  const bare = await request(f.app)
    .get(f.urls.note)
    .set('Authorization', f.headers.Owner.Authorization);
  expect(code(bare)).toEqual([401, 'MEDIA_RENEW']);
});

it('una sesión de la web no lee imágenes con su token', async () => {
  await f.db.pool.query('UPDATE auth_sessions SET app=false');
  expect(code(await get(f.urls.note))).toEqual([401, 'MEDIA_CLOSED']);
});

it('distingue el token caducado de la sesión cerrada', async () => {
  const bad = await request(f.app)
    .get(f.urls.note)
    .set({ Origin: APP_ORIGIN, Authorization: 'Bearer nada' });
  expect(code(bad)).toEqual([401, 'MEDIA_RENEW']);
  await f.db.pool.query('UPDATE auth_sessions SET revoked_at=$1', [f.now()]);
  expect(code(await get(f.urls.note))).toEqual([401, 'MEDIA_CLOSED']);
});
