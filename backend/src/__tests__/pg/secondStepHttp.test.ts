import request from 'supertest';
import { appCode, TEST_KEY, wrongCode } from '../helpers/secondStep';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';

const PASSWORD = 'Clave1234';
const H = { Origin: 'http://localhost:3000', 'X-Requested-With': 'XMLHttpRequest' };
const previousKey = process.env.SECOND_STEP_KEY;
let f: SharingFixture;

beforeAll(async () => {
  f = await openSharingFixture();
});
beforeEach(async () => {
  process.env.SECOND_STEP_KEY = TEST_KEY;
  await f.db.pool.query('TRUNCATE users CASCADE');
});
afterAll(async () => {
  if (previousKey === undefined) {
    delete process.env.SECOND_STEP_KEY;
  } else {
    process.env.SECOND_STEP_KEY = previousKey;
  }
  await f.close();
});

const post = (path: string, body: object = {}, headers: Record<string, string> = H) =>
  request(f.app)
    .post('/api' + path)
    .set(headers)
    .send(body);
const CREDENTIALS = { email: 'ana@example.test', password: PASSWORD };
async function account() {
  expect((await post('/auth/register', { username: 'ana', ...CREDENTIALS })).status).toBe(201);
  const login = await post('/auth/login', CREDENTIALS);
  expect(login.status).toBe(200);
  return { login, auth: { ...H, Authorization: 'Bearer ' + login.body.token } };
}
async function protectedAccount() {
  const a = await account();
  const setup = await post('/account/second-step/start', { password: PASSWORD }, a.auth);
  expect(setup.status).toBe(200);
  const { secret, rescueCodes } = setup.body;
  const confirmed = await post(
    '/account/second-step/confirm',
    { code: appCode(secret, new Date()), rescueCode: rescueCodes[0] },
    a.auth
  );
  expect(confirmed.status).toBe(204);
  return { ...a, setup, secret, rescueCodes: rescueCodes as string[] };
}
const cookies = (r: request.Response) =>
  ([] as string[])
    .concat(r.headers['set-cookie'] || [])
    .map(c => c.replace(/=[^;]*/, '').replace(/(Expires|Max-Age)=[^;]*/g, '$1'));

it('la contraseña da un vale sin sesión ni cookies, y el código responde lo mismo que un login', async () => {
  const { login, rescueCodes } = await protectedAccount();
  const asked = await post('/auth/login', CREDENTIALS);
  expect(asked.status).toBe(403);
  expect(asked.body).toEqual({
    success: false,
    error: { message: expect.any(String), code: 'SECOND_STEP_REQUIRED' },
    ticket: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    expiresIn: 300,
  });
  expect(cookies(asked)).toEqual([]);
  expect(asked.headers['cache-control']).toContain('no-store');
  const { ticket } = asked.body;
  const entered = await post('/auth/second-step', { ticket, code: rescueCodes[1] });
  expect(entered.status).toBe(200);
  expect({ ...entered.body, token: '' }).toEqual({ ...login.body, token: '' });
  expect(cookies(entered)).toEqual(cookies(login));
  const profile = await request(f.app)
    .get('/api/account/profile')
    .set('Authorization', 'Bearer ' + entered.body.token);
  expect(profile.status).toBe(200);
});

it('una contraseña mala responde igual con y sin segundo paso', async () => {
  await protectedAccount();
  const bad = await post('/auth/login', { ...CREDENTIALS, password: 'Mala12345' });
  const nobody = await post('/auth/login', { email: 'no@example.test', password: PASSWORD });
  expect(bad.status).toBe(401);
  expect(bad.body.error.code).toBe(nobody.body.error.code);
  expect(bad.body.error.message).toBe(nobody.body.error.message);
  expect(bad.body.ticket).toBeUndefined();
});

it('un código fallado o un vale inventado no dejan cookies', async () => {
  const { secret } = await protectedAccount();
  const { ticket } = (await post('/auth/login', CREDENTIALS)).body;
  const wrong = await post('/auth/second-step', { ticket, code: wrongCode(secret, new Date()) });
  expect([wrong.status, wrong.body.error.code]).toEqual([401, 'SECOND_STEP_WRONG']);
  const made = await post('/auth/second-step', { ticket: 'A'.repeat(43), code: '123456' });
  expect([made.status, made.body.error.code]).toEqual([401, 'SECOND_STEP_EXPIRED']);
  expect(cookies(wrong).concat(cookies(made))).toEqual([]);
  expect((await post('/auth/second-step', { ticket, code: '12' })).status).toBe(400);
});

it('los ajustes exigen sesión, no se guardan en caché y no enseñan el secreto después', async () => {
  const { auth, setup, secret, rescueCodes } = await protectedAccount();
  expect(setup.headers['cache-control']).toContain('no-store');
  const anonymous = await request(f.app).get('/api/account/second-step');
  expect(anonymous.status).toBe(401);
  const status = await request(f.app).get('/api/account/second-step').set(auth);
  expect(status.body).toEqual({
    available: true,
    enabled: true,
    since: expect.any(String),
    rescueLeft: 10,
  });
  expect(status.text).not.toContain(secret);
  const fresh = await post(
    '/account/second-step/rescue',
    { password: PASSWORD, code: rescueCodes[0] },
    auth
  );
  expect(fresh.body.rescueCodes).toHaveLength(10);
  const off = await post(
    '/account/second-step/disable',
    { password: PASSWORD, code: fresh.body.rescueCodes[0] },
    auth
  );
  expect(off.status).toBe(204);
  expect((await post('/auth/login', CREDENTIALS)).status).toBe(200);
});

it('sin clave en el servidor responde que no está disponible y no deja empezar', async () => {
  const { auth } = await account();
  delete process.env.SECOND_STEP_KEY;
  const status = await request(f.app).get('/api/account/second-step').set(auth);
  expect(status.body).toMatchObject({ available: false, enabled: false });
  const start = await post('/account/second-step/start', { password: PASSWORD }, auth);
  expect(start.status).toBe(404);
});
