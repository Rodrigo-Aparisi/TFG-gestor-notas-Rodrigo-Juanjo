import request from 'supertest';
import { createAuthenticator, RP_ID } from '../helpers/authenticator';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';

const PASSWORD = 'Clave1234';
const H = { Origin: 'http://localhost:3000', 'X-Requested-With': 'XMLHttpRequest' };
const previousRp = process.env.PASSKEY_RP_ID;
let f: SharingFixture;

beforeAll(async () => {
  f = await openSharingFixture();
});
beforeEach(async () => {
  process.env.PASSKEY_RP_ID = RP_ID;
  await f.db.pool.query('TRUNCATE users,passkey_challenges CASCADE');
});
afterAll(async () => {
  if (previousRp === undefined) {
    delete process.env.PASSKEY_RP_ID;
  } else {
    process.env.PASSKEY_RP_ID = previousRp;
  }
  await f.close();
});

const post = (path: string, body: object = {}, headers: Record<string, string> = H) =>
  request(f.app)
    .post('/api' + path)
    .set(headers)
    .send(body);
async function account(name = 'ana') {
  const data = { username: name, email: `${name}@example.test`, password: PASSWORD };
  expect((await post('/auth/register', data)).status).toBe(201);
  const login = await post('/auth/login', { email: data.email, password: PASSWORD });
  expect(login.status).toBe(200);
  return { login, auth: { ...H, Authorization: 'Bearer ' + login.body.token } };
}
type Headers = Record<string, string>;
async function withPasskey(auth: Headers, name = 'Portátil') {
  const device = createAuthenticator();
  const options = await post('/account/passkeys/options', { password: PASSWORD }, auth);
  expect(options.status).toBe(200);
  const added = await post('/account/passkeys', { name, response: device.add(options.body) }, auth);
  expect(added.status).toBe(201);
  return { device, passkey: added.body };
}
const enter = async (device: ReturnType<typeof createAuthenticator>) =>
  post('/auth/passkey', device.enter((await post('/auth/passkey/options')).body));
/** Nombre y atributos de cada cookie, sin su valor ni sus fechas. */
const shape = (r: request.Response) =>
  ([] as string[])
    .concat(r.headers['set-cookie'] || [])
    .map(c => c.replace(/=[^;]*/, '').replace(/(Expires|Max-Age)=[^;]*/g, '$1'));
/** Lo público de un error: ni identificadores ni horas de la petición. */
const publicError = (r: request.Response) => ({
  status: r.status,
  code: r.body.error.code,
  message: r.body.error.message,
  cookies: shape(r),
});

it('entrar con passkey responde lo mismo que la contraseña: cuerpo, cookies y sesión', async () => {
  const { login, auth } = await account();
  const { device } = await withPasskey(auth);
  const entered = await enter(device);
  expect(entered.status).toBe(200);
  expect({ ...entered.body, token: '' }).toEqual({ ...login.body, token: '' });
  expect(shape(entered)).toHaveLength(2);
  expect(shape(entered)).toEqual(shape(login));
  const profile = await request(f.app)
    .get('/api/account/profile')
    .set('Authorization', 'Bearer ' + entered.body.token);
  expect(profile.status).toBe(200);
});

it('todos los fallos de entrada son el mismo, exista o no la passkey', async () => {
  const { auth } = await account();
  const { device } = await withPasskey(auth);
  const options = async () => (await post('/auth/passkey/options')).body;
  const stranger = createAuthenticator();
  const used = device.enter(await options());
  expect((await post('/auth/passkey', used)).status).toBe(200);
  const failures = [
    await post('/auth/passkey', used),
    await post('/auth/passkey', stranger.enter(await options(), { userHandle: 'AAAA' })),
    await post('/auth/passkey', device.enter(await options(), { origin: 'https://otra.test' })),
    await post('/auth/passkey', device.enter(await options(), { rpId: 'otra.test' })),
    await post('/auth/passkey', device.enter(await options(), { verified: false })),
  ].map(publicError);
  expect(failures[0]).toEqual({
    status: 401,
    code: 'INVALID_CREDENTIALS',
    message: 'No se ha podido entrar con la passkey',
    cookies: [],
  });
  for (const failure of failures) {
    expect(failure).toEqual(failures[0]);
  }
});

it('sin la cabecera o desde otro origen no se entra ni se pide un reto', async () => {
  const other = { ...H, Origin: 'https://otra.test' };
  for (const path of ['/auth/passkey', '/auth/passkey/options']) {
    expect((await post(path, {}, { Origin: H.Origin })).status).toBe(403);
    expect((await post(path, {}, other)).status).toBe(403);
  }
  const held = await f.db.pool.query('SELECT 1 FROM passkey_challenges');
  expect(held.rowCount).toBe(0);
});

it('la cuenta lista, cambia de nombre y quita sus passkeys', async () => {
  const { auth } = await account();
  const other = await account('bea');
  const { device, passkey } = await withPasskey(auth);
  const list = () => request(f.app).get('/api/account/passkeys').set(auth);
  const one = `/api/account/passkeys/${passkey.id}`;
  const rename = (headers: Headers, body: object) =>
    request(f.app).patch(one).set(headers).send(body);

  const listed = await list();
  expect(listed.headers['cache-control']).toBe('private, no-store');
  expect(listed.body).toEqual({ passkeys: [passkey] });
  expect(Object.keys(passkey).sort()).toEqual(['createdAt', 'id', 'lastUsedAt', 'name']);

  expect((await rename(auth, { name: ' ' })).status).toBe(400);
  expect((await rename(auth, { name: 'a'.repeat(61) })).status).toBe(400);
  expect((await rename(other.auth, { name: 'Ajena' })).status).toBe(404);
  expect((await rename(auth, { name: ' Móvil ' })).body.name).toBe('Móvil');

  const remove = (headers: Headers, password: string) =>
    post(`/account/passkeys/${passkey.id}/remove`, { password }, headers);
  const wrong = await remove(auth, 'Otra1234');
  expect([wrong.status, wrong.body.error.code]).toEqual([403, 'REAUTH_FAILED']);
  expect((await remove(other.auth, PASSWORD)).status).toBe(404);
  expect((await remove(auth, PASSWORD)).status).toBe(204);
  expect((await list()).body).toEqual({ passkeys: [] });
  expect((await enter(device)).status).toBe(401);
});

it('añadir pide la contraseña y rechaza un cuerpo mal formado', async () => {
  const { auth } = await account();
  const options = (body: object) => post('/account/passkeys/options', body, auth);
  expect((await options({})).status).toBe(400);
  expect((await options({ password: 'Otra1234' })).body.error.code).toBe('REAUTH_FAILED');
  const good = createAuthenticator().add((await options({ password: PASSWORD })).body);
  for (const body of [
    { name: 'Sin respuesta' },
    { name: 'Rara', response: { ...good, id: 'no es base64url' } },
    { name: 'Larga', response: { ...good, id: 'a'.repeat(5000) } },
    { name: '', response: good },
  ]) {
    expect((await post('/account/passkeys', body, auth)).status).toBe(400);
  }
  expect((await post('/auth/passkey', { id: 'x' })).status).toBe(400);
  expect((await post('/account/passkeys', { name: 'x', response: good }, H)).status).toBe(401);
});

it('sin PASSKEY_RP_ID las rutas no existen; con él, la web lo sabe con una petición vacía', async () => {
  const { auth } = await account();
  const known = () => request(f.app).get('/api/auth/passkey');
  expect((await known()).status).toBe(204);
  process.env.PASSKEY_RP_ID = '';
  const missing = await request(f.app).get('/api/auth/no-existe');
  expect(missing.status).toBe(404);
  const off = await known();
  expect([off.status, off.body.error?.code]).toEqual([404, missing.body.error?.code]);
  expect((await post('/auth/passkey')).status).toBe(404);
  expect((await post('/auth/passkey/options')).status).toBe(404);
  expect((await request(f.app).get('/api/account/passkeys').set(auth)).status).toBe(404);
  expect((await post('/account/passkeys', {}, auth)).status).toBe(404);
  expect((await post('/account/passkeys/options', {}, auth)).status).toBe(404);
});
