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
const leave = (who: string, body: object = {}) =>
  request(f.app)
    .post(f.base + '/leave')
    .set(f.headers[who])
    .send(body);
async function snapshot() {
  return {
    group: (await f.db.pool.query('SELECT * FROM user_groups WHERE id=$1', [f.group])).rows,
    members: (
      await f.db.pool.query('SELECT * FROM group_members WHERE group_id=$1 ORDER BY user_id', [
        f.group,
      ])
    ).rows,
  };
}
it('miembro sale y propietario cede y sale en una sola transacción', async () => {
  expect((await leave('Reader')).status).toBe(200);
  expect((await leave('Owner', { successorId: f.ids.Editor, password })).status).toBe(200);
  const data = await snapshot();
  expect(data.group[0].owner_id).toBe(f.ids.Editor);
  expect(data.members.some(m => m.user_id === f.ids.Owner || m.user_id === f.ids.Reader)).toBe(
    false
  );
  expect(data.members.filter(m => m.role === 'owner').map(m => m.user_id)).toEqual([f.ids.Editor]);
});
it.each(['ausente', 'clave', 'inactivo', 'mismo'])(
  'rechaza %s y conserva todos los datos',
  async mode => {
    const before = await snapshot();
    const body =
      mode === 'ausente'
        ? {}
        : {
            successorId:
              mode === 'inactivo' ? f.ids.Stranger : mode === 'mismo' ? f.ids.Owner : f.ids.Reader,
            password: mode === 'clave' ? 'Mala' : password,
          };
    const result = await leave('Owner', body);
    expect(result.status).toBe(mode === 'ausente' ? 409 : mode === 'clave' ? 403 : 400);
    if (mode === 'ausente') {
      expect(result.body.error.code).toBe('GROUP_SUCCESSOR_REQUIRED');
    }
    expect(await snapshot()).toEqual(before);
  }
);
it('un fallo después de transferir revierte propietario y membresías', async () => {
  const before = await snapshot();
  await f.db.pool.query(
    "CREATE FUNCTION c_leave_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sintético'; END $$; CREATE TRIGGER c_leave_fail BEFORE DELETE ON group_members FOR EACH ROW EXECUTE FUNCTION c_leave_fail()"
  );
  try {
    expect((await leave('Owner', { successorId: f.ids.Reader, password })).status).toBe(500);
    expect(await snapshot()).toEqual(before);
  } finally {
    await f.db.pool.query(
      'DROP TRIGGER c_leave_fail ON group_members; DROP FUNCTION c_leave_fail()'
    );
  }
});
it('ceder y expulsar al sucesor a la vez siempre conserva un propietario', async () => {
  const results = await Promise.all([
    leave('Owner', { successorId: f.ids.Reader, password }),
    request(f.app)
      .delete(f.base + '/members/' + f.ids.Reader)
      .set(f.headers.Editor)
      .send({}),
  ]);
  expect(results.filter(r => r.status === 200)).toHaveLength(1);
  const data = await snapshot();
  expect(data.members.filter(m => m.role === 'owner').map(m => m.user_id)).toEqual([
    data.group[0].owner_id,
  ]);
});
it.each(['Owner', 'Editor', 'Reader', 'Stranger'])(
  'can_edit coincide con el permiso real de %s',
  async role => {
    await f.db.pool.query(
      "INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'member')",
      [f.group, f.ids.Stranger]
    );
    await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2', [
      f.ids.Reader,
      f.groupNote,
    ]);
    const list = await request(f.app)
      .get(f.base + '/notes')
      .set(f.headers[role]);
    const note = list.body.notes.find((n: { id: string }) => n.id === f.groupNote);
    const edited = await request(f.app)
      .put(f.base + '/notes/' + f.groupNote)
      .set(f.headers[role])
      .send({ title: 'Editada' });
    expect(note.can_edit).toBe(role !== 'Stranger');
    expect(edited.status).toBe(note.can_edit ? 200 : 404);
    if (note.can_edit) {
      expect(edited.body.note.can_edit).toBe(true);
    }
    const created = await request(f.app)
      .post(f.base + '/notes')
      .set(f.headers[role])
      .send({ title: 'Nueva', content: '' });
    expect(created.status).toBe(201);
    expect(created.body.note.can_edit).toBe(true);
  }
);
it('nombre y descripción cambian juntos o ninguno', async () => {
  const before = await snapshot();
  expect(
    (
      await request(f.app)
        .put(f.base)
        .set(f.headers.Owner)
        .send({ name: 'Nuevo', description: 'x'.repeat(501) })
    ).status
  ).toBe(400);
  expect(await snapshot()).toEqual(before);
  expect(
    (
      await request(f.app)
        .put(f.base)
        .set(f.headers.Owner)
        .send({ name: 'Nuevo', description: 'Descripción' })
    ).status
  ).toBe(200);
  expect((await snapshot()).group[0]).toMatchObject({ name: 'Nuevo', description: 'Descripción' });
});
