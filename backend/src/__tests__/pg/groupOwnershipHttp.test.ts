import request from 'supertest';
import { ownershipFixture, ownershipPassword as password } from '../helpers/ownershipFixture';
import { storageEnv } from '../helpers/storageFixture';
let f: Awaited<ReturnType<typeof ownershipFixture>>, previous: NodeJS.ProcessEnv;
beforeEach(async () => {
  previous = { ...process.env };
  Object.assign(process.env, storageEnv);
  f = await ownershipFixture();
});
afterEach(async () => {
  await f.close();
  process.env = previous;
});
const transfer = (who = 'Owner', body: object = { newOwnerId: f.ids.Reader, password }) =>
  request(f.app)
    .post(f.base + '/transfer-ownership')
    .set(f.headers[who])
    .send(body);
describe.each(['salida', 'expulsion'])('autor tras %s', mode => {
  beforeEach(async () => {
    await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2', [
      f.ids.Reader,
      f.groupNote,
    ]);
    await f.db.pool.query('UPDATE attachments SET uploader_id=$1 WHERE id=$2', [
      f.ids.Reader,
      f.groupPending.id,
    ]);
    const r =
      mode === 'salida'
        ? await request(f.app)
            .post(f.base + '/leave')
            .set(f.headers.Reader)
            .send({})
        : await request(f.app)
            .delete(f.base + '/members/' + f.ids.Reader)
            .set(f.headers.Owner)
            .send({});
    expect(r.status).toBe(200);
  });
  it.each(['lista', 'lectura', 'edicion', 'pin', 'borrado', 'subida', 'enlace', 'imagen'])(
    'deniega %s y sus alias',
    async op => {
      const note = f.base + '/notes/' + f.groupNote;
      const attempts: Record<string, () => PromiseLike<{ status: number }>> = {
        lista: () =>
          request(f.app)
            .get(f.base + '/notes')
            .set(f.headers.Reader),
        lectura: () => request(f.app).get(note).set(f.headers.Reader),
        edicion: () => request(f.app).put(note).set(f.headers.Reader).send({ title: 'No cambia' }),
        pin: () =>
          request(f.app)
            .patch(note + '/pin')
            .set(f.headers.Reader)
            .send({}),
        borrado: () => request(f.app).delete(note).set(f.headers.Reader).send({}),
        subida: () =>
          request(f.app)
            .post(f.base + '/notes/upload-image')
            .set(f.headers.Reader),
        enlace: () =>
          request(f.app)
            .post(note + '/attachments')
            .set(f.headers.Reader)
            .send({ attachmentId: f.groupPending.id }),
        imagen: () => request(f.app).get(f.urls.group).set('Cookie', f.cookies.Reader),
      };
      expect([403, 404]).toContain((await attempts[op]()).status);
      if (op === 'imagen') {
        expect(
          (await request(f.app).head(f.urls.group).set('Cookie', f.cookies.Reader)).status
        ).toBe(404);
        expect(
          (await request(f.app).get(f.urls.groupPending).set('Cookie', f.cookies.Reader)).status
        ).toBe(404);
      }
      if (op === 'borrado') {
        for (const alias of [
          '/api/groups/notes/' + f.groupNote + '/images/0',
          '/api/user-groups/notes/' + f.groupNote + '/images/0',
        ]) {
          expect([403, 404]).toContain(
            (await request(f.app).delete(alias).set(f.headers.Reader).send({})).status
          );
        }
      }
      if (op === 'subida') {
        expect(
          (await request(f.app).post('/api/uploads/group-note-image').set(f.headers.Reader)).status
        ).toBe(404);
      }
      expect(
        (await f.db.pool.query('SELECT title FROM group_notes WHERE id=$1', [f.groupNote])).rowCount
      ).toBe(1);
    }
  );
});
it.each([
  ['valida', 200],
  ['incorrecta', 403],
  ['ausente', 400],
  ['inactivo', 400],
  ['mismo', 400],
] as const)('transferencia %s', async (mode, status) => {
  const body: Record<string, unknown> = { newOwnerId: f.ids.Reader, password };
  if (mode === 'incorrecta') {
    body.password = 'incorrecta';
  }
  if (mode === 'ausente') {
    delete body.password;
  }
  if (mode === 'inactivo') {
    body.newOwnerId = f.ids.Stranger;
  }
  if (mode === 'mismo') {
    body.newOwnerId = f.ids.Owner;
  }
  const r = await transfer('Owner', body);
  expect(r.status).toBe(status);
  const owner = (await f.db.pool.query('SELECT owner_id FROM user_groups WHERE id=$1', [f.group]))
    .rows[0].owner_id;
  expect(owner).toBe(status === 200 ? f.ids.Reader : f.ids.Owner);
  if (status === 200) {
    expect(
      (
        await f.db.pool.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [
          f.group,
          f.ids.Owner,
        ])
      ).rows[0].role
    ).toBe('admin');
  }
});
it.each([
  ['Editor', 'role', 'Reader', 'admin', 403],
  ['Editor', 'role', 'Revoked', 'member', 403],
  ['Editor', 'remove', 'Revoked', 'member', 403],
  ['Editor', 'remove', 'Owner', 'member', 403],
  ['Reader', 'role', 'Editor', 'member', 403],
  ['Editor', 'add', 'Stranger', 'admin', 400],
  ['Owner', 'role', 'Reader', 'admin', 200],
] as const)('%s %s %s requiere autoridad', async (who, op, target, role, status) => {
  const url = f.base + '/members';
  const r =
    op === 'role'
      ? await request(f.app)
          .put(url + '/' + f.ids[target] + '/role')
          .set(f.headers[who])
          .send({ role })
      : op === 'remove'
        ? await request(f.app)
            .delete(url + '/' + f.ids[target])
            .set(f.headers[who])
            .send({})
        : await request(f.app)
            .post(url)
            .set(f.headers[who])
            .send({ recipientUserId: f.ids[target], role });
  expect(r.status).toBe(status);
});
it.each(['post', 'delete'] as const)('owner no sale por %s', async method => {
  const url = method === 'post' ? f.base + '/leave' : f.base + '/members/' + f.ids.Owner;
  expect((await request(f.app)[method](url).set(f.headers.Owner).send({})).status).toBe(
    method === 'post' ? 409 : 403
  );
  expect(
    (
      await f.db.pool.query(
        "SELECT count(*)::int n FROM group_members WHERE group_id=$1 AND role='owner'",
        [f.group]
      )
    ).rows[0].n
  ).toBe(1);
});
