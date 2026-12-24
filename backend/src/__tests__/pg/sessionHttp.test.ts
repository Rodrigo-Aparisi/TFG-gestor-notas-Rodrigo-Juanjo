import request from 'supertest';
import jwt from 'jsonwebtoken';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, now: Date, clock: { now(): Date };
const H = { Origin: 'http://localhost:3000', 'X-Requested-With': 'XMLHttpRequest' };
const cookies = (r: request.Response): string[] =>
  ([] as string[]).concat(r.headers['set-cookie'] || []);
const refreshCookie = (r: request.Response): string =>
  cookies(r)
    .find(v => v.startsWith('refresh_token='))!
    .split(';')[0];
const refresh = (cookie: string) =>
  request(f.app).post('/api/auth/refresh').set(H).set('Cookie', cookie);
const profile = (token: string) =>
  request(f.app)
    .get('/api/account/profile')
    .set('Authorization', 'Bearer ' + token);
beforeAll(async () => {
  f = await openSharingFixture();
  clock = (await import('../../services/sessionCredentials')).sessionClock;
});
beforeEach(async () => {
  await f.db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  jest.spyOn(clock, 'now').mockImplementation(() => now);
});
afterEach(() => {
  jest.restoreAllMocks();
});
afterAll(async () => {
  await f.close();
});
async function actor(name = 'Usuario') {
  const data = {
    username: name,
    email: name.toLowerCase() + '@example.test',
    password: 'Clave123',
  };
  expect((await request(f.app).post('/api/auth/register').set(H).send(data)).status).toBe(201);
  const r = await request(f.app)
    .post('/api/auth/login')
    .set(H)
    .send({ email: data.email, password: data.password });
  expect(r.status).toBe(200);
  return r;
}
it('login entrega acceso y ambas cookies, nunca refresh en el body', async () => {
  const a = await actor();
  expect(a.body.refresh).toBeUndefined();
  expect(a.body.refreshToken).toBeUndefined();
  expect(cookies(a)).toHaveLength(2);
  for (const c of cookies(a)) {
    expect(c).toMatch(/Secure/);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/SameSite=Strict/);
    expect(c).not.toMatch(/Domain=/i);
  }
  expect(cookies(a).join('\n')).toMatch(/Path=\/api\/media/);
  expect((await profile(a.body.token)).status).toBe(200);
});
it('si la respuesta se pierde, repetir la cookie vieja entrega la misma llave nueva', async () => {
  const a = await actor(),
    lost = await refresh(refreshCookie(a)),
    again = await refresh(refreshCookie(a));
  expect(again.status).toBe(200);
  expect(refreshCookie(lost)).not.toBe(refreshCookie(a));
  expect(refreshCookie(again)).toBe(refreshCookie(lost));
  expect(cookies(again)).toHaveLength(2);
  expect((await profile(again.body.token)).status).toBe(200);
  expect((await refresh(refreshCookie(again))).status).toBe(200);
});
it('replay fuera de ventana revoca también el acceso ya emitido', async () => {
  const a = await actor(),
    b = await refresh(refreshCookie(a));
  now = new Date(now.getTime() + 5001);
  expect((await refresh(refreshCookie(a))).status).toBe(401);
  expect((await profile(b.body.token)).status).toBe(401);
});
it('refresh simultáneo HTTP: las dos pestañas acaban con la misma cookie', async () => {
  const a = await actor();
  const [first, second] = await Promise.all([refresh(refreshCookie(a)), refresh(refreshCookie(a))]);
  expect([first.status, second.status]).toEqual([200, 200]);
  expect(refreshCookie(first)).toBe(refreshCookie(second));
});
it('rollback de rotación HTTP conserva cookie anterior y no entrega ninguna nueva', async () => {
  const a = await actor();
  await f.db.pool.query(
    "CREATE FUNCTION fail_http() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sintetico'; END $$; CREATE TRIGGER fail_http BEFORE INSERT ON auth_refresh_digests FOR EACH ROW EXECUTE FUNCTION fail_http()"
  );
  try {
    const r = await refresh(refreshCookie(a));
    expect(r.status).toBe(503);
    expect(cookies(r)).toEqual([]);
  } finally {
    await f.db.pool.query(
      'DROP TRIGGER fail_http ON auth_refresh_digests; DROP FUNCTION fail_http()'
    );
  }
  expect((await refresh(refreshCookie(a))).status).toBe(200);
});
it('logout por cookie consumida funciona sin Bearer y borra ambas rutas', async () => {
  const a = await actor(),
    b = await refresh(refreshCookie(a));
  const r = await request(f.app).post('/api/auth/logout').set(H).set('Cookie', refreshCookie(a));
  expect(r.status).toBe(200);
  expect((await profile(b.body.token)).status).toBe(401);
  expect(
    cookies(r).some(c => c.startsWith('refresh_token=;') && c.includes('Path=/api/auth'))
  ).toBe(true);
  expect(cookies(r).some(c => c.startsWith('media_token=;') && c.includes('Path=/api/media'))).toBe(
    true
  );
});
it('el Bearer opcional revoca además la sesión de otra cuenta', async () => {
  const a = await actor('Primera'),
    b = await actor('Segunda');
  expect(
    (
      await request(f.app)
        .post('/api/auth/logout')
        .set(H)
        .set('Cookie', refreshCookie(a))
        .set('Authorization', 'Bearer ' + b.body.token)
    ).status
  ).toBe(200);
  expect((await profile(a.body.token)).status).toBe(401);
  expect((await profile(b.body.token)).status).toBe(401);
});
it.each(['missing', 'null', 'https://ajeno.example.test'])(
  'logout rechaza CSRF/origen %s',
  async origin => {
    const a = await actor();
    let r = request(f.app).post('/api/auth/logout').set(H).set('Cookie', refreshCookie(a));
    if (origin === 'missing') {
      r = r.unset('Origin');
    } else {
      r = r.set('Origin', origin);
    }
    expect((await r).status).toBe(403);
    expect((await profile(a.body.token)).status).toBe(200);
  }
);
it('rechaza JWT antiguo, cookie media como refresh y refresh en body', async () => {
  const a = await actor();
  const old = jwt.sign({ id: a.body.user.id, email: a.body.user.email }, process.env.JWT_SECRET!, {
    expiresIn: '1h',
  });
  expect([401, 403]).toContain((await profile(old)).status);
  const media = cookies(a)
    .find(c => c.startsWith('media_token='))!
    .split(';')[0]
    .slice('media_token='.length);
  expect((await refresh('refresh_token=' + media)).status).toBe(401);
  expect(
    (
      await request(f.app)
        .post('/api/auth/refresh')
        .set(H)
        .send({ refreshToken: refreshCookie(a).split('=')[1] })
    ).status
  ).toBe(401);
});
it('el cambio de contraseña termina las dos sesiones y no emite sustitutas', async () => {
  const a = await actor();
  const b = await request(f.app)
    .post('/api/auth/login')
    .set(H)
    .send({ email: 'usuario@example.test', password: 'Clave123' });
  const r = await request(f.app)
    .put('/api/account/update')
    .set(H)
    .set('Authorization', 'Bearer ' + a.body.token)
    .send({ currentPassword: 'Clave123', newPassword: 'Nueva123' });
  expect(r.status).toBe(200);
  expect(r.body.reloginRequired).toBe(true);
  expect(r.body.token).toBeUndefined();
  expect((await profile(b.body.token)).status).toBe(401);
  expect(cookies(r)).toHaveLength(2);
});
it('la caída SQL deniega con 503, sin detalles ni cookies nuevas', async () => {
  const a = await actor();
  await f.db.pool.query('ALTER TABLE auth_sessions RENAME TO auth_sessions_unavailable');
  try {
    const r = await profile(a.body.token);
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('AUTH_UNAVAILABLE');
    const renewed = await refresh(refreshCookie(a));
    expect(renewed.status).toBe(503);
    expect(cookies(renewed)).toEqual([]);
    expect(JSON.stringify(r.body)).not.toContain('relation');
  } finally {
    await f.db.pool.query('ALTER TABLE auth_sessions_unavailable RENAME TO auth_sessions');
  }
});
