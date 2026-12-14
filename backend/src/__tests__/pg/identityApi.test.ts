import request from 'supertest';
import { Express } from 'express';
import { Pool } from 'pg';
import { TestDb, createTestDb } from '../helpers/testDb';
let db: TestDb, app: Express, appPool: Pool;
const previousDb = process.env.DB_NAME;
const H = { 'X-Requested-With': 'XMLHttpRequest' };
beforeAll(async () => {
  db = await createTestDb();
  process.env.DB_NAME = db.name;
  jest.resetModules();
  ({ pool: appPool } = await import('../../database'));
  app = (await import('../../app')).createApp();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
});
afterAll(async () => {
  if (appPool) await appPool.end();
  if (previousDb === undefined) delete process.env.DB_NAME;
  else process.env.DB_NAME = previousDb;
  if (db) await db.drop();
});
const signup = (username: string, email: string) =>
  request(app).post('/api/auth/register').set(H).send({ username, email, password: 'Clave123' });
async function actor(username: string, email: string) {
  const created = await signup(username, email);
  expect(created.status).toBe(201);
  const login = await request(app)
    .post('/api/auth/login')
    .set(H)
    .send({ email, password: 'Clave123' });
  expect(login.status).toBe(200);
  return {
    id: created.body.user.id as string,
    auth: { Authorization: 'Bearer ' + login.body.token },
  };
}
it.each(['username', 'email'])('altas HTTP concurrentes: un 201 y un 409 por %s', async field => {
  const results = await Promise.all(
    field === 'username'
      ? [signup('Ana', 'a@example.test'), signup(' ANA ', 'b@example.test')]
      : [signup('Ana', 'a@example.test'), signup('Bea', ' A@example.test ')]
  );
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  const conflict = results.find(r => r.status === 409)!;
  expect(JSON.stringify(conflict.body)).not.toContain('example.test');
  expect((await db.pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(1);
});
it('login y edición usan claves y conservan la identidad devuelta', async () => {
  const a = await actor('Ana', 'ANA@example.test');
  const login = await request(app)
    .post('/api/auth/login')
    .set(H)
    .send({ email: ' ana@EXAMPLE.test ', password: 'Clave123' });
  expect(login.status).toBe(200);
  expect(login.body.user.id).toBe(a.id);
  const saved = await request(app)
    .put('/api/account/update')
    .set(H)
    .set(a.auth)
    .send({ username: 'Nueva', email: ' NUEVA@example.test ', currentPassword: 'Clave123' });
  expect(saved.status).toBe(200);
  expect(saved.body.user).toMatchObject({
    id: a.id,
    username: 'Nueva',
    email: 'NUEVA@example.test',
  });
  expect(
    (await db.pool.query('SELECT username_key,email_key FROM users WHERE id=$1', [a.id])).rows[0]
  ).toEqual({ username_key: 'nueva', email_key: 'nueva@example.test' });
});
it('ediciones HTTP concurrentes reciben un conflicto seguro', async () => {
  const a = await actor('Ana', 'a@example.test'),
    b = await actor('Bea', 'b@example.test');
  const results = await Promise.all(
    [a, b].map((u, i) =>
      request(app)
        .put('/api/account/update')
        .set(H)
        .set(u.auth)
        .send({ username: i ? ' NUEVA ' : 'Nueva', currentPassword: 'Clave123' })
    )
  );
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect(JSON.stringify(results.find(r => r.status === 409)!.body)).not.toContain('example.test');
});
