import request from 'supertest';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';
import { mediaFixture } from '../helpers/mediaFixture';
import { storageEnv } from '../helpers/storageFixture';
const H = { 'X-Requested-With': 'XMLHttpRequest', Origin: 'http://localhost:3000' };
const saved = { ...process.env };
let close: undefined | (() => Promise<void>);
afterEach(async () => {
  await close?.();
  close = undefined;
  jest.restoreAllMocks();
  for (const k of Object.keys(process.env)) {
    if (!(k in saved)) {
      delete process.env[k];
    }
  }
  Object.assign(process.env, saved);
});
async function plain(env: NodeJS.ProcessEnv = {}) {
  Object.assign(process.env, env);
  const f = await openSharingFixture();
  close = f.close;
  return f;
}
async function user(f: SharingFixture, n: string) {
  const bcrypt = await import('bcrypt');
  await f.db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)', [
    n,
    n + '@example.test',
    await bcrypt.hash('Clave123', 4),
  ]);
  return { email: n + '@example.test', password: 'Clave123' };
}
const login = (f: SharingFixture, data: object) =>
  request(f.app).post('/api/auth/login').set(H).send(data);
it('26 cuentas tras una IP hacen login y uso ordinario sin bloqueo colectivo', async () => {
  const f = await plain({
    RATE_LIMIT_LOGIN_MAX: '10',
    RATE_LIMIT_LOGIN_IP_MAX: '100',
    RATE_LIMIT_GENERAL_MAX: '300',
    RATE_LIMIT_IP_MAX: '6000',
  });
  for (let i = 0; i < 26; i++) {
    const credentials = await user(f, 'Nat' + i),
      r = await login(f, credentials);
    expect(r.status).toBe(200);
    expect(
      (
        await request(f.app)
          .get('/api/account/profile')
          .set('Authorization', 'Bearer ' + r.body.token)
      ).status
    ).toBe(200);
  }
});
it('desconocido y clave errónea ejecutan bcrypt y tienen respuesta idéntica', async () => {
  const f = await plain(),
    u = await user(f, 'Conocido');
  const bcrypt = jest.requireActual('bcrypt') as typeof import('bcrypt');
  const spy = jest.spyOn(bcrypt, 'compare');
  const unknown = await login(f, { email: 'ausente@example.test', password: 'Clave123' });
  const wrong = await login(f, { ...u, password: 'Erronea123' });
  expect(unknown.status).toBe(401);
  expect(wrong.status).toBe(401);
  expect(unknown.body).toEqual(wrong.body);
  expect(JSON.stringify(unknown.body)).toContain('INVALID_CREDENTIALS');
  expect(spy).toHaveBeenCalledTimes(2);
});
it('diez fallos por cuenta sin contar éxitos y techo IP independiente', async () => {
  const f = await plain({ RATE_LIMIT_LOGIN_MAX: '10', RATE_LIMIT_LOGIN_IP_MAX: '12' }),
    u = await user(f, 'Fallos');
  for (let i = 0; i < 12; i++) {
    expect((await login(f, u)).status).toBe(200);
  }
  for (let i = 0; i < 10; i++) {
    expect((await login(f, { ...u, password: 'Incorrecta123' })).status).toBe(401);
  }
  const blocked = await login(f, { ...u, email: u.email.toUpperCase() });
  expect(blocked.status).toBe(429);
  expect(blocked.headers['retry-after']).toBeTruthy();
  for (let i = 0; i < 2; i++) {
    expect(
      (await login(f, { email: 'otra' + i + '@example.test', password: 'Incorrecta123' })).status
    ).toBe(401);
  }
  expect(
    (await login(f, { email: 'tercera@example.test', password: 'Incorrecta123' })).status
  ).toBe(429);
});
it('registro, emisión, validación y confirmación usan cubos diferentes', async () => {
  const f = await plain({
    RATE_LIMIT_REGISTER_MAX: '2',
    RATE_LIMIT_PASSWORD_RESET_MAX: '2',
    RATE_LIMIT_RESET_IP_MAX: '3',
    RATE_LIMIT_PASSWORD_VALIDATE_MAX: '2',
    RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX: '2',
  });
  const post = (route: string, data: object) =>
    request(f.app)
      .post('/api/' + route)
      .set(H)
      .send(data);
  for (let i = 0; i < 2; i++) {
    expect((await post('auth/register', {})).status).toBe(400);
  }
  expect((await post('auth/register', {})).status).toBe(429);
  for (let i = 0; i < 2; i++) {
    expect((await post('password/request-reset', { email: 'ausente@example.test' })).status).toBe(
      200
    );
  }
  expect((await post('password/request-reset', { email: 'ausente@example.test' })).status).toBe(
    429
  );
  expect((await post('password/request-reset', { email: 'otra@example.test' })).status).toBe(429);
  for (const route of ['password/validate-token', 'password/reset']) {
    for (let i = 0; i < 2; i++) {
      expect((await post(route, {})).status).toBe(400);
    }
    const r = await post(route, {});
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeTruthy();
  }
});
it('búsqueda y medios respetan usuario y medios no gastan edición', async () => {
  Object.assign(process.env, {
    RATE_LIMIT_UPLOADS_MAX: '2',
    RATE_LIMIT_STRICT_MAX: '2',
    RATE_LIMIT_GENERAL_MAX: '7',
  });
  const f = await mediaFixture();
  close = f.close;
  for (let i = 0; i < 2; i++) {
    expect((await request(f.app).get(f.urls.note).set('Cookie', f.cookies.Owner)).status).toBe(200);
  }
  expect((await request(f.app).get(f.urls.note).set('Cookie', f.cookies.Owner)).status).toBe(429);
  for (let i = 0; i < 2; i++) {
    expect(
      (await request(f.app).get('/api/notes/users?query=Reader').set(f.headers.Owner)).status
    ).toBe(200);
  }
  expect(
    (await request(f.app).get('/api/notes/users?query=Reader').set(f.headers.Owner)).status
  ).toBe(429);
  expect(
    (await request(f.app).get('/api/notes/users/?query=Reader').set(f.headers.Owner)).status
  ).toBe(429);
  expect(
    (await request(f.app).get('/api/notes/USERS?query=Reader').set(f.headers.Owner)).status
  ).toBe(429);
  expect((await request(f.app).get('/api/account/profile').set(f.headers.Owner)).status).toBe(200);
  expect(
    (await request(f.app).get('/api/notes/users?query=Owner').set(f.headers.Reader)).status
  ).toBe(200);
});
it('subida aplica cupo antes del multipart y una sola pipeline por usuario', async () => {
  Object.assign(process.env, storageEnv, { RATE_LIMIT_ATTACHMENT_MAX: '2' });
  const f = await mediaFixture();
  close = f.close;
  const pipeline = await import('../../attachments/pipeline');
  let release!: () => void, entered!: () => void;
  const started = new Promise<void>(resolve => {
      entered = resolve;
    }),
    held = new Promise<void>(resolve => {
      release = resolve;
    });
  const original = pipeline.uploadPipeline;
  jest.spyOn(pipeline, 'uploadPipeline').mockImplementation(async (...args) => {
    entered();
    await held;
    return original(...args);
  });
  const send = () =>
    request(f.app)
      .post('/api/notes/upload-image')
      .set(H)
      .set(f.headers.Owner)
      .attach('image', Buffer.from('no-es-imagen'), 'x.png')
      .then(r => r);
  const first = send();
  await started;
  try {
    const r = await send();
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeTruthy();
  } finally {
    release();
    await first;
  }
  expect((await send()).status).toBe(429);
});
it('salud queda fuera y cabeceras reenviadas no eluden el techo directo no confiable', async () => {
  const f = await plain({ RATE_LIMIT_IP_MAX: '2' });
  for (let i = 0; i < 2; i++) {
    await request(f.app)
      .get('/api/no-existe')
      .set('X-Forwarded-For', '198.51.100.' + i);
  }
  const r = await request(f.app)
    .get('/api/no-existe')
    .set('Forwarded', 'for=203.0.113.8')
    .set('X-Forwarded-For', '203.0.113.8');
  expect(r.status).toBe(429);
  expect((await request(f.app).get('/api/health')).status).toBe(200);
});
