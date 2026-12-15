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
  if (appPool) {
    await appPool.end();
  }
  if (previousDb === undefined) {
    delete process.env.DB_NAME;
  } else {
    process.env.DB_NAME = previousDb;
  }
  if (db) {
    await db.drop();
  }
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

it('ambas búsquedas deniegan al anónimo', async () => {
  expect((await request(app).get('/api/notes/users?query=ana')).status).toBe(401);
  expect(
    (
      await request(app).get(
        '/api/user-groups/550e8400-e29b-41d4-a716-446655440001/search-users?q=ana'
      )
    ).status
  ).toBe(401);
});
it('igualdad normalizada exacta, guion bajo literal y respuesta mínima', async () => {
  const a = await actor('Actor', 'actor@example.test');
  const target = await actor('A_B', 'ab@example.test');
  await signup('AxB', 'axb@example.test');
  const exact = await request(app).get('/api/notes/users').set(a.auth).query({ query: ' a_b ' });
  expect(exact.body).toEqual({ users: [{ id: target.id, username: 'A_B' }] });
  expect((await request(app).get('/api/notes/users?query=Act').set(a.auth)).body).toEqual({
    users: [],
  });
  for (const query of ['query=%25', 'query=a_b&query=AxB']) {
    expect(
      (
        await request(app)
          .get('/api/notes/users?' + query)
          .set(a.auth)
      ).status
    ).toBe(400);
  }
});
it('búsqueda de grupo requiere pertenencia y excluye miembros', async () => {
  const a = await actor('Actor', 'actor@example.test'),
    b = await actor('Bea', 'b@example.test');
  const group = (
    await db.pool.query(
      "INSERT INTO user_groups(name,owner_id) VALUES('Sintético',$1) RETURNING id",
      [a.id]
    )
  ).rows[0].id;
  await db.pool.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'owner')", [
    group,
    a.id,
  ]);
  const url = '/api/user-groups/' + group + '/search-users';
  expect((await request(app).get(url).set(b.auth).query({ q: 'Actor' })).status).toBe(403);
  expect((await request(app).get(url).set(a.auth).query({ q: 'Actor' })).body).toEqual({
    users: [],
  });
  expect((await request(app).get(url).set(a.auth).query({ q: ' bEA ' })).body).toEqual({
    users: [{ id: b.id, username: 'Bea' }],
  });
});

it('compartir y cambiar permisos conservan destino tras renombrar', async () => {
  const a = await actor('Actor', 'actor@example.test'),
    b = await actor('Bea', 'b@example.test');
  const note = (
    await db.pool.query("INSERT INTO notes(title,user_id) VALUES('Sintética',$1) RETURNING id", [
      a.id,
    ])
  ).rows[0].id;
  expect(
    (
      await request(app)
        .post('/api/notes/share')
        .set(H)
        .set(a.auth)
        .send({ noteId: note, recipientUserId: b.id, canEdit: false, includeImages: false })
    ).status
  ).toBe(200);
  await db.pool.query("UPDATE users SET username='Renombrada' WHERE id=$1", [b.id]);
  await signup('Bea', 'nueva@example.test');
  expect(
    (
      await request(app)
        .put('/api/notes/' + note + '/share-permissions')
        .set(H)
        .set(a.auth)
        .send({ recipientUserId: b.id, canEdit: true })
    ).status
  ).toBe(200);
  expect(
    (
      await db.pool.query(
        'SELECT shared_with_id,can_edit,include_images FROM shared_notes WHERE note_id=$1',
        [note]
      )
    ).rows
  ).toEqual([{ shared_with_id: b.id, can_edit: true, include_images: false }]);
});
it('members e invite escriben ids con las mismas autorizaciones', async () => {
  const a = await actor('Actor', 'actor@example.test'),
    b = await actor('Bea', 'b@example.test'),
    c = await actor('Celia', 'c@example.test');
  const group = (
    await db.pool.query(
      "INSERT INTO user_groups(name,owner_id) VALUES('Sintético',$1) RETURNING id",
      [a.id]
    )
  ).rows[0].id;
  await db.pool.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'owner')", [
    group,
    a.id,
  ]);
  const root = '/api/user-groups/' + group;
  expect(
    (
      await request(app)
        .post(root + '/invite')
        .set(H)
        .set(b.auth)
        .send({ recipientUserId: c.id })
    ).status
  ).toBe(403);
  expect(
    (
      await request(app)
        .post(root + '/members')
        .set(H)
        .set(a.auth)
        .send({ recipientUserId: b.id })
    ).status
  ).toBe(201);
  expect(
    (
      await request(app)
        .post(root + '/invite')
        .set(H)
        .set(a.auth)
        .send({ recipientUserId: c.id })
    ).status
  ).toBe(201);
  expect(
    (
      await db.pool.query(
        'SELECT user_id,role FROM group_members WHERE group_id=$1 AND user_id<>$2 ORDER BY user_id',
        [group, a.id]
      )
    ).rows
  ).toEqual([b.id, c.id].sort().map(user_id => ({ user_id, role: 'member' })));
});
