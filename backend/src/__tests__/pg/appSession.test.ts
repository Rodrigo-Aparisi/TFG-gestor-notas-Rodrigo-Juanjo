import request from 'supertest';
import { appCode, TEST_KEY } from '../helpers/secondStep';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';

const WEB_ORIGIN = 'http://localhost:3000';
const APP_ORIGIN = 'capacitor://localhost';
const WEB = { Origin: WEB_ORIGIN, 'X-Requested-With': 'XMLHttpRequest' };
const APP = { Origin: APP_ORIGIN, 'X-Requested-With': 'XMLHttpRequest' };
const CREDENTIALS = { email: 'ana@example.test', password: 'Clave1234' };
const KEY = /^[A-Za-z0-9_-]{43}$/;
const previous = {
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  SECOND_STEP_KEY: process.env.SECOND_STEP_KEY,
  RATE_LIMIT_LOGIN_MAX: process.env.RATE_LIMIT_LOGIN_MAX,
};
let f: SharingFixture;
let now: Date;
const later = (ms: number) => {
  now = new Date(now.getTime() + ms);
};

beforeAll(async () => {
  process.env.ALLOWED_ORIGINS = `${WEB_ORIGIN},${APP_ORIGIN}`;
  process.env.SECOND_STEP_KEY = TEST_KEY;
  process.env.RATE_LIMIT_LOGIN_MAX = '10';
  f = await openSharingFixture();
  const { sessionClock } = await import('../../services/sessionCredentials');
  jest.spyOn(sessionClock, 'now').mockImplementation(() => now);
});
beforeEach(async () => {
  process.env.ALLOWED_ORIGINS = `${WEB_ORIGIN},${APP_ORIGIN}`;
  now = new Date();
  await f.db.pool.query('TRUNCATE users CASCADE');
  expect((await post('/auth/register', { username: 'ana', ...CREDENTIALS }, WEB)).status).toBe(201);
});
afterAll(async () => {
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
  await f.close();
});

const post = (path: string, body: object = {}, headers: Record<string, string> = APP) =>
  request(f.app)
    .post('/api' + path)
    .set(headers)
    .send(body);
const renew = (refresh: string) => post('/auth/app/refresh', { refresh });
const profile = (token: string) =>
  request(f.app)
    .get('/api/account/profile')
    .set('Authorization', 'Bearer ' + token);
const outcome = (r: request.Response) => [r.status, r.body.error?.code];
const cookie = (r: request.Response, name: string) =>
  ([] as string[])
    .concat(r.headers['set-cookie'] || [])
    .map(c => c.split(';')[0])
    .find(c => c.startsWith(name + '='))!;
async function enter() {
  const r = await post('/auth/app/login', CREDENTIALS);
  expect(r.status).toBe(200);
  return r.body as { token: string; refresh: string };
}
/** Enciende el segundo paso desde la web y devuelve sus códigos de rescate. */
async function protect() {
  const login = await post('/auth/login', CREDENTIALS, WEB);
  const auth = { ...WEB, Authorization: 'Bearer ' + login.body.token };
  const setup = await post('/account/second-step/start', { password: CREDENTIALS.password }, auth);
  const { secret, rescueCodes } = setup.body;
  const confirmed = await post(
    '/account/second-step/confirm',
    { code: appCode(secret, now), rescueCode: rescueCodes[0] },
    auth
  );
  expect(confirmed.status).toBe(204);
  return rescueCodes as string[];
}

it('entra, renueva y sale con la llave en el cuerpo, sin cookies ni caché', async () => {
  const entered = await post('/auth/app/login', CREDENTIALS);
  expect(entered.status).toBe(200);
  expect(entered.body).toEqual({
    success: true,
    message: expect.any(String),
    token: expect.any(String),
    refresh: expect.stringMatching(KEY),
    user: expect.objectContaining({ email: CREDENTIALS.email }),
    settings: expect.any(Object),
  });
  const renewed = await renew(entered.body.refresh);
  expect(renewed.status).toBe(200);
  expect(renewed.body.refresh).toMatch(KEY);
  expect(renewed.body.refresh).not.toBe(entered.body.refresh);
  expect((await profile(renewed.body.token)).status).toBe(200);
  const left = await post('/auth/app/logout', { refresh: renewed.body.refresh });
  expect(left.status).toBe(200);
  expect((await profile(renewed.body.token)).status).toBe(401);
  expect(outcome(await renew(renewed.body.refresh))).toEqual([401, 'SESSION_REVOKED']);
  for (const r of [entered, renewed, left]) {
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(r.headers['cache-control']).toContain('no-store');
  }
});

it('ninguna respuesta de estas rutas lleva cabeceras CORS, tampoco el OPTIONS', async () => {
  const preflight = await request(f.app)
    .options('/api/auth/app/login')
    .set({ Origin: APP_ORIGIN, 'Access-Control-Request-Method': 'POST' });
  expect(preflight.status).toBe(404);
  const answers = [
    preflight,
    await post('/auth/app/login', CREDENTIALS),
    await post('/auth/app/login', { ...CREDENTIALS, password: 'Mala12345' }),
    await post('/auth/app/otra'),
    await post('/auth/app/login', CREDENTIALS, WEB),
  ];
  for (const r of answers) {
    expect(Object.keys(r.headers).filter(h => h.startsWith('access-control-'))).toEqual([]);
  }
  // El resto de la API sí se la deja leer a la app.
  const { token } = answers[1].body;
  expect((await profile(token).set('Origin', APP_ORIGIN)).headers).toMatchObject({
    'access-control-allow-origin': APP_ORIGIN,
  });
});

it.each(['login', 'second-step', 'refresh', 'logout'])(
  '%s solo atiende al origen de la app, y solo si está permitido',
  async route => {
    const path = '/auth/app/' + route;
    const denied = [403, 'CSRF_ORIGIN_DENIED'];
    expect(outcome(await post(path, CREDENTIALS, WEB))).toEqual(denied);
    expect(
      outcome(await post(path, CREDENTIALS, { 'X-Requested-With': 'XMLHttpRequest' }))
    ).toEqual(denied);
    expect(outcome(await post(path, CREDENTIALS, { Origin: APP_ORIGIN }))).toEqual([
      403,
      'CSRF_HEADER_MISSING',
    ]);
    process.env.ALLOWED_ORIGINS = WEB_ORIGIN;
    expect(outcome(await post(path, CREDENTIALS))).toEqual(denied);
  }
);

it('la llave de la web no vale en la app ni la de la app en la web, y ninguna se gasta', async () => {
  const web = await post('/auth/login', CREDENTIALS, WEB);
  const webCookie = cookie(web, 'refresh_token');
  const app = await enter();
  const crossed = await renew(webCookie.split('=')[1]);
  expect(outcome(crossed)).toEqual([401, 'SESSION_REVOKED']);
  const asWeb = await post('/auth/refresh', {}, { ...WEB, Cookie: 'refresh_token=' + app.refresh });
  expect(outcome(asWeb)).toEqual([401, 'SESSION_REVOKED']);
  expect((await post('/auth/app/logout', { refresh: webCookie.split('=')[1] })).status).toBe(200);
  // La cookie tampoco se lee en la ruta de la app.
  const byCookie = await post('/auth/app/refresh', {}, { ...APP, Cookie: webCookie });
  expect(outcome(byCookie)).toEqual([401, 'MISSING_REFRESH_TOKEN']);
  const own = await post('/auth/refresh', {}, { ...WEB, Cookie: webCookie });
  expect(own.status).toBe(200);
  expect((await renew(app.refresh)).status).toBe(200);
  for (const r of [web, own]) {
    expect(r.body).not.toHaveProperty('refresh');
  }
});

it.each([6_000, 9 * 60_000])(
  'si se pierde la respuesta, a los %d ms da la misma llave',
  async ms => {
    const { refresh } = await enter();
    const lost = await renew(refresh);
    later(ms);
    const again = await renew(refresh);
    expect(again.status).toBe(200);
    expect(again.body.refresh).toBe(lost.body.refresh);
    expect((await renew(again.body.refresh)).status).toBe(200);
  }
);

it('a los 11 minutos la llave anterior ya cierra la sesión', async () => {
  const { refresh } = await enter();
  const next = (await renew(refresh)).body.refresh;
  later(11 * 60_000);
  expect(outcome(await renew(refresh))).toEqual([401, 'SESSION_REVOKED']);
  expect(outcome(await renew(next))).toEqual([401, 'SESSION_REVOKED']);
});

it('la llave anterior cierra la sesión si la nueva ya se usó para renovar', async () => {
  const { refresh } = await enter();
  const second = (await renew(refresh)).body.refresh;
  const third = (await renew(second)).body.refresh;
  expect(outcome(await renew(refresh))).toEqual([401, 'SESSION_REVOKED']);
  expect(outcome(await renew(third))).toEqual([401, 'SESSION_REVOKED']);
});

it('en la web el margen sigue siendo de 5 segundos', async () => {
  const web = await post('/auth/login', CREDENTIALS, WEB);
  const again = { ...WEB, Cookie: cookie(web, 'refresh_token') };
  expect((await post('/auth/refresh', {}, again)).status).toBe(200);
  later(6_000);
  expect(outcome(await post('/auth/refresh', {}, again))).toEqual([401, 'SESSION_REVOKED']);
});

it('cambiar la contraseña en la web cierra la app', async () => {
  const app = await enter();
  const web = await post('/auth/login', CREDENTIALS, WEB);
  const { revokeUserCredentials } = await import('../../services/sessions');
  const c = await f.db.pool.connect();
  try {
    const id = web.body.user.id;
    await c.query('UPDATE users SET auth_version=auth_version+1 WHERE id=$1', [id]);
    await revokeUserCredentials(c, id, now);
  } finally {
    c.release();
  }
  expect(outcome(await renew(app.refresh))).toEqual([401, 'SESSION_REVOKED']);
  expect((await profile(app.token)).status).toBe(401);
});

it('la app también pide el segundo paso, y su vale no sirve en la web ni al revés', async () => {
  const rescue = await protect();
  const asked = await post('/auth/app/login', CREDENTIALS);
  expect(asked.status).toBe(403);
  expect(asked.body).toEqual({
    success: false,
    error: { message: expect.any(String), code: 'SECOND_STEP_REQUIRED' },
    ticket: expect.stringMatching(KEY),
    expiresIn: 300,
  });
  const web = await post('/auth/login', CREDENTIALS, WEB);
  const code = rescue[1];
  const gone = [401, 'SECOND_STEP_EXPIRED'];
  expect(
    outcome(await post('/auth/second-step', { ticket: asked.body.ticket, code }, WEB))
  ).toEqual(gone);
  expect(outcome(await post('/auth/app/second-step', { ticket: web.body.ticket, code }))).toEqual(
    gone
  );
  // Ni el código ni los vales se han gastado al cruzarlos.
  const entered = await post('/auth/app/second-step', { ticket: asked.body.ticket, code });
  expect(entered.status).toBe(200);
  expect(entered.headers['set-cookie']).toBeUndefined();
  expect((await renew(entered.body.refresh)).status).toBe(200);
  const byWeb = await post('/auth/second-step', { ticket: web.body.ticket, code: rescue[2] }, WEB);
  expect(byWeb.status).toBe(200);
  expect(byWeb.body).not.toHaveProperty('refresh');
});

it('fallar en la app gasta los mismos intentos que en la web', async () => {
  const email = 'intentos@example.test';
  const bad = { email, password: 'Mala12345' };
  let tries = 0;
  while ((await post('/auth/app/login', bad)).status === 401 && tries < 50) {
    tries++;
  }
  expect(tries).toBe(10);
  expect((await post('/auth/login', bad, WEB)).status).toBe(429);
});
