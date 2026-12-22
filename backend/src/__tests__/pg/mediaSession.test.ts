import request from 'supertest';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
let now: Date, cookie: string;
let credentials: typeof import('../../services/sessionCredentials');
beforeAll(async () => {
  f = await openSharingFixture();
  credentials = await import('../../services/sessionCredentials');
});
beforeEach(async () => {
  s = await seedSharing(f);
  now = new Date('2030-01-01T00:00:00Z');
  jest.spyOn(credentials.sessionClock, 'now').mockImplementation(() => now);
  await f.db.pool.query('UPDATE auth_sessions SET created_at=$1,expires_at=$2', [
    new Date(now.getTime() - 3600000),
    new Date(now.getTime() + 518400000),
  ]);
  const row = (await f.db.pool.query('SELECT * FROM auth_sessions WHERE user_id=$1', [s.ids.Owner]))
    .rows[0];
  cookie = 'media_token=' + credentials.mint(row, now, 'media');
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => f.close());
it.each(['get', 'head'] as const)('sesión válida por %s no renueva ni cachea', async method => {
  const r = await request(f.app)[method]('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(204);
  expect(r.headers['set-cookie']).toBeUndefined();
  expect(r.headers.etag).toBeUndefined();
  expect(r.headers['cache-control']).toBe('private, no-store');
});
it('cookie ausente pide renovación común', async () => {
  const r = await request(f.app).get('/api/media/session');
  expect(r.status).toBe(401);
  expect(r.body.code).toBe('MEDIA_RENEW');
});
it.each(['access', 'opaque', 'altered'] as const)('rechaza credencial %s', async kind => {
  const value =
    kind === 'access'
      ? s.headers.Owner.Authorization.slice(7)
      : kind === 'opaque'
        ? credentials.opaque()
        : cookie.slice(12) + 'x';
  const r = await request(f.app)
    .get('/api/media/session')
    .set('Cookie', 'media_token=' + value);
  expect(r.status).toBe(401);
  expect(r.body.code).toBe('MEDIA_CLOSED');
});
it('vence exactamente a los cinco minutos', async () => {
  now = new Date(now.getTime() + 300000);
  const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(401);
  expect(r.body.code).toBe('MEDIA_RENEW');
});
it('revocación confirmada prevalece incluso sobre cookie vencida', async () => {
  await f.db.pool.query('UPDATE auth_sessions SET revoked_at=$1', [now]);
  now = new Date(now.getTime() + 300000);
  const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(401);
  expect(r.body.code).toBe('MEDIA_CLOSED');
});
it('sesión vencida y cambio de auth_version cierran medios', async () => {
  await f.db.pool.query('UPDATE users SET auth_version=auth_version+1 WHERE id=$1', [s.ids.Owner]);
  expect((await request(f.app).get('/api/media/session').set('Cookie', cookie)).status).toBe(401);
  await f.db.pool.query('UPDATE users SET auth_version=auth_version-1 WHERE id=$1', [s.ids.Owner]);
  const row = (
    await f.db.pool.query('SELECT expires_at FROM auth_sessions WHERE user_id=$1', [s.ids.Owner])
  ).rows[0];
  now = new Date(row.expires_at.getTime() + 1);
  const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(401);
  expect(r.body.code).toBe('MEDIA_CLOSED');
});
it('la caída SQL cierra con categoría y sin cookies', async () => {
  await f.db.pool.query('ALTER TABLE auth_sessions RENAME TO media_sessions_offline');
  try {
    const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
    expect(r.status).toBe(503);
    expect(r.body).toEqual({
      code: 'MEDIA_UNAVAILABLE',
      error: { code: 'MEDIA_UNAVAILABLE', message: expect.any(String) },
    });
    expect(r.headers['set-cookie']).toBeUndefined();
  } finally {
    await f.db.pool.query('ALTER TABLE media_sessions_offline RENAME TO auth_sessions');
  }
});
