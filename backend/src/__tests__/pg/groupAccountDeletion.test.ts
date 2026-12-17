import request from 'supertest';
import { ownershipFixture, ownershipPassword as password } from '../helpers/ownershipFixture';
let f: Awaited<ReturnType<typeof ownershipFixture>>;
beforeEach(async () => {
  f = await ownershipFixture();
});
afterEach(async () => {
  await f.close();
});
const dropGroup = (who = 'Owner', body: object = { password, confirmAllContent: true }) =>
  request(f.app)
    .delete(f.base)
    .set(f.headers[who])
    .send(body)
    .then(r => r);
const dropAccount = (who = 'Reader') =>
  request(f.app)
    .delete('/api/account/delete')
    .set(f.headers[who])
    .send({ password })
    .then(r => r);
const transfer = (target = f.ids.Reader) =>
  request(f.app)
    .post(f.base + '/transfer-ownership')
    .set(f.headers.Owner)
    .send({ newOwnerId: target, password })
    .then(r => r);
async function jobs() {
  return (await f.db.pool.query('SELECT attachment_id FROM file_deletion_jobs')).rows.map(
    r => r.attachment_id
  );
}
async function simultaneous(
  a: () => Promise<{ status: number }>,
  b: () => Promise<{ status: number }>
) {
  // Tras COMMIT cualquiera puede adquirir primero; las aserciones aceptan ambos resultados válidos.
  // Los 2500 ms para observar la espera dejan 500 ms antes del lock_timeout de 3 s.
  const c = await f.db.pool.connect();
  const pending: Promise<{ status: number }>[] = [];
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users ORDER BY id FOR UPDATE');
    const pid = (await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
    pending.push(a(), b());
    const settled = Promise.all(pending);
    const end = Date.now() + 2500;
    let waiting = false;
    while (Date.now() < end) {
      const r = await f.db.pool.query(
        `SELECT count(*)::int n FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock' AND pid<>$1`,
        [pid]
      );
      if (r.rows[0].n >= 2) {
        waiting = true;
        break;
      }
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    expect(waiting).toBe(true);
    await c.query('COMMIT');
    return (await settled).map(r => r.status);
  } finally {
    await c.query('ROLLBACK');
    c.release();
    await Promise.allSettled(pending);
  }
}
it('B12-C1 borra grupo con adjuntos, encola y deniega inmediatamente sin 500', async () => {
  const image = (
    await f.db.pool.query('SELECT attachment_id FROM group_note_attachments WHERE note_id=$1', [
      f.groupNote,
    ])
  ).rows[0].attachment_id;
  expect((await dropGroup()).status).toBe(200);
  expect(await jobs()).toEqual(expect.arrayContaining([image, f.groupPending.id]));
  expect((await request(f.app).get(f.urls.group).set('Cookie', f.cookies.Reader)).status).toBe(404);
  expect(
    (await f.db.pool.query('SELECT id FROM user_groups WHERE id=$1', [f.group])).rowCount
  ).toBe(0);
  expect(
    (
      await f.db.pool.query(
        'SELECT s.group_id FROM file_deletion_jobs j JOIN attachment_scopes s ON s.id=j.scope_id WHERE j.attachment_id=$1',
        [image]
      )
    ).rows[0].group_id
  ).toBeNull();
});
it.each([
  ['password', 403],
  ['confirmation', 400],
  ['admin', 403],
] as const)('borrado rechaza %s sin efecto', async (kind, status) => {
  const body: Record<string, unknown> = { password, confirmAllContent: true };
  if (kind === 'password') {
    body.password = 'incorrecta';
  }
  if (kind === 'confirmation') {
    delete body.confirmAllContent;
  }
  expect((await dropGroup(kind === 'admin' ? 'Editor' : 'Owner', body)).status).toBe(status);
  expect(await jobs()).toEqual([]);
  expect(
    (await f.db.pool.query('SELECT id FROM group_notes WHERE id=$1', [f.groupNote])).rowCount
  ).toBe(1);
});
it('owner recibe acciones propias sin cambios parciales', async () => {
  const r = await dropAccount('Owner');
  expect(r.status).toBe(409);
  expect(r.body.code).toBe('OWNED_GROUPS_PENDING');
  expect(r.body.pendingGroups).toEqual([
    { id: f.group, name: 'Grupo sintético', actions: ['transferir', 'eliminar'] },
  ]);
  expect(await jobs()).toEqual([]);
  expect((await f.db.pool.query('SELECT id FROM notes WHERE id=$1', [f.note])).rowCount).toBe(1);
});
it('autor eliminado conserva nota e imagen sin nombre ni email anterior', async () => {
  await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2', [
    f.ids.Reader,
    f.groupNote,
  ]);
  await f.db.pool.query(
    'UPDATE attachments SET uploader_id=$1 WHERE scope_id=(SELECT id FROM attachment_scopes WHERE group_id=$2)',
    [f.ids.Reader, f.group]
  );
  expect((await dropAccount()).status).toBe(200);
  const r = await request(f.app)
    .get(f.base + '/notes/' + f.groupNote)
    .set(f.headers.Owner);
  expect(r.status).toBe(200);
  expect(r.body.note).toMatchObject({ user_id: null, created_by_username: 'Cuenta eliminada' });
  expect(JSON.stringify(r.body)).not.toMatch(/Reader|reader@example/);
  expect((await request(f.app).get(f.urls.group).set('Cookie', f.cookies.Owner)).status).toBe(200);
  expect((await request(f.app).get(f.urls.group).set('Cookie', f.cookies.Reader)).status).toBe(401);
});
it('baja personal retira enlaces, permisos y sesiones y conserva reserva y jobs técnicos', async () => {
  expect((await transfer()).status).toBe(200);
  const reserved = await f.repo.reserve(f.ids.Owner, { kind: 'personal' });
  expect((await dropAccount('Owner')).status).toBe(200);
  expect(await jobs()).toEqual(expect.arrayContaining([f.noteImage.id, f.pending.id, reserved.id]));
  for (const table of ['notes', 'auth_sessions', 'auth_reset_digests']) {
    expect(
      (
        await f.db.pool.query(`SELECT count(*)::int n FROM ${table} WHERE user_id=$1`, [
          f.ids.Owner,
        ])
      ).rows[0].n
    ).toBe(0);
  }
  expect(
    (
      await f.db.pool.query(
        'SELECT count(*)::int n FROM shared_notes WHERE owner_id=$1 OR shared_with_id=$1',
        [f.ids.Owner]
      )
    ).rows[0].n
  ).toBe(0);
  expect(
    (
      await f.db.pool.query(
        'SELECT count(*)::int n FROM attachment_reservations WHERE attachment_id=$1',
        [reserved.id]
      )
    ).rows[0].n
  ).toBe(1);
  expect(
    (await f.db.pool.query('SELECT user_id FROM attachment_scopes WHERE id=$1', [f.personal]))
      .rows[0].user_id
  ).toBeNull();
  expect((await request(f.app).get(f.urls.group).set('Cookie', f.cookies.Reader)).status).toBe(200);
});
it('fallo después de retirar enlaces revierte enlaces, estado y cola', async () => {
  await f.db.pool.query(`CREATE FUNCTION b13_fail() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$;
    CREATE TRIGGER b13_fail BEFORE DELETE ON user_groups FOR EACH ROW EXECUTE FUNCTION b13_fail()`);
  expect((await dropGroup()).status).toBe(500);
  expect(await jobs()).toEqual([]);
  expect((await request(f.app).get(f.urls.group).set('Cookie', f.cookies.Reader)).status).toBe(200);
});
it('preview reautentica y no permite pedir la lista de otra cuenta', async () => {
  const preview = (who: string, body: object) =>
    request(f.app).post('/api/account/deletion-preview').set(f.headers[who]).send(body);
  expect((await preview('Reader', { password })).body.pendingGroups).toEqual([]);
  expect((await preview('Reader', { password, userId: f.ids.Owner })).status).toBe(400);
  expect((await preview('Owner', { password: 'incorrecta' })).status).toBe(403);
  expect((await preview('Owner', { password })).body.pendingGroups).toHaveLength(1);
});
it('dos transferencias concurrentes tienen un éxito y un propietario coherente', async () => {
  expect(
    (
      await simultaneous(
        () => transfer(),
        () => transfer(f.ids.Editor)
      )
    ).sort()
  ).toEqual([200, 403]);
  expect(
    (
      await f.db.pool.query(
        `SELECT count(*)::int n FROM user_groups g JOIN group_members m
    ON m.group_id=g.id AND m.user_id=g.owner_id AND m.role='owner' WHERE g.id=$1`,
        [f.group]
      )
    ).rows[0].n
  ).toBe(1);
});
it('transferencia frente a baja del candidato nunca deja grupo sin propietario', async () => {
  const statuses = await simultaneous(
    () => transfer(),
    () => dropAccount()
  );
  expect([
    [200, 409],
    [400, 200],
  ]).toContainEqual(statuses);
  expect(
    (
      await f.db.pool.query(
        `SELECT count(*)::int n FROM user_groups g JOIN group_members m
    ON m.group_id=g.id AND m.user_id=g.owner_id AND m.role='owner' WHERE g.id=$1`,
        [f.group]
      )
    ).rows[0].n
  ).toBe(1);
});
it('baja del autor frente a borrado del grupo termina sin interbloqueo ni 500', async () => {
  await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2', [
    f.ids.Reader,
    f.groupNote,
  ]);
  expect(
    await simultaneous(
      () => dropGroup(),
      () => dropAccount()
    )
  ).toEqual([200, 200]);
  expect(
    (await f.db.pool.query('SELECT id FROM group_notes WHERE id=$1', [f.groupNote])).rowCount
  ).toBe(0);
  expect((await jobs()).length).toBeGreaterThan(0);
});
it.each(['post', 'delete'] as const)(
  'autor no propietario sale por %s y conserva atribución',
  async method => {
    await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2', [
      f.ids.Reader,
      f.groupNote,
    ]);
    const url = method === 'post' ? f.base + '/leave' : f.base + '/members/' + f.ids.Reader;
    expect((await request(f.app)[method](url).set(f.headers.Reader).send({})).status).toBe(200);
    expect(
      (await f.db.pool.query('SELECT user_id FROM group_notes WHERE id=$1', [f.groupNote])).rows[0]
        .user_id
    ).toBe(f.ids.Reader);
  }
);
