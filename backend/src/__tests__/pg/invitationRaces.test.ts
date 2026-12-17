import { ownershipFixture, ownershipPassword } from '../helpers/ownershipFixture';
import { storageEnv } from '../helpers/storageFixture';
let f: Awaited<ReturnType<typeof ownershipFixture>>;
let invitations: typeof import('../../services/groupInvitations');
let accounts: typeof import('../../services/accountDeletion');
let groups: typeof import('../../services/groupDeletion');
let operations: typeof import('../../services/groupOperations');
let previous: NodeJS.ProcessEnv;
beforeEach(async () => {
  previous = { ...process.env };
  Object.assign(process.env, storageEnv);
  f = await ownershipFixture();
  invitations = await import('../../services/groupInvitations');
  accounts = await import('../../services/accountDeletion');
  groups = await import('../../services/groupDeletion');
  operations = await import('../../services/groupOperations');
});
afterEach(async () => {
  await f.close();
  process.env = previous;
});
const invite = (who = 'Owner') => invitations.createInvitation(f.ids[who], f.group, f.ids.Stranger);
const accept = (id: string) => invitations.answerInvitation(f.ids.Stranger, id, 'accept');
const count = async () =>
  (
    await f.db.pool.query(
      'SELECT count(*)::int n FROM group_members WHERE group_id=$1 AND user_id=$2',
      [f.group, f.ids.Stranger]
    )
  ).rows[0].n;
async function race(a: () => Promise<unknown>, b: () => Promise<unknown>) {
  const c = await f.db.pool.connect();
  const pending: Promise<number>[] = [];
  const run = (fn: () => Promise<unknown>) =>
    fn().then(
      () => 200,
      e => Number(e.statusCode ?? 500)
    );
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users ORDER BY id FOR UPDATE');
    const pid = (await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
    pending.push(run(a), run(b));
    const deadline = Date.now() + 2500;
    let waiting = false;
    while (Date.now() < deadline) {
      const r = await f.db.pool.query(
        "SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND pid<>$1",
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
    const statuses = await Promise.all(pending);
    expect(statuses).not.toContain(500);
    return statuses;
  } finally {
    await c.query('ROLLBACK');
    c.release();
    await Promise.allSettled(pending);
  }
}
it('dos aceptaciones concurrentes crean exactamente una membresía', async () => {
  const i = await invite();
  expect(
    (
      await race(
        () => accept(i.id),
        () => accept(i.id)
      )
    ).sort()
  ).toEqual([200, 409]);
  expect(await count()).toBe(1);
});
it('aceptar y revocar tienen un único ganador', async () => {
  const i = await invite();
  const [a, r] = await race(
    () => accept(i.id),
    () => invitations.answerInvitation(f.ids.Owner, i.id, 'revoke', f.group)
  );
  expect([a, r].sort()).toEqual([200, 409]);
  expect(await count()).toBe(a === 200 ? 1 : 0);
});
it('aceptar contra baja del destinatario no deja membresía ni invitación', async () => {
  const i = await invite();
  const [a, d] = await race(
    () => accept(i.id),
    () => accounts.deleteAccountSafely(f.ids.Stranger, ownershipPassword)
  );
  expect([200, 404]).toContain(a);
  expect(d).toBe(200);
  expect(await count()).toBe(0);
  expect((await f.db.pool.query('SELECT * FROM group_invitations')).rows).toEqual([]);
});
it('aceptar contra baja del invitador no revive su cuenta', async () => {
  const i = await invite('Editor');
  const [a, d] = await race(
    () => accept(i.id),
    () => accounts.deleteAccountSafely(f.ids.Editor, ownershipPassword)
  );
  expect([200, 404]).toContain(a);
  expect(d).toBe(200);
  expect(await count()).toBe(a === 200 ? 1 : 0);
  expect((await f.db.pool.query('SELECT * FROM group_invitations')).rows).toEqual([]);
  expect((await f.db.pool.query('SELECT id FROM users WHERE id=$1', [f.ids.Editor])).rows).toEqual(
    []
  );
});
it('aceptar contra borrado de grupo no deja referencias', async () => {
  const i = await invite();
  const [a, d] = await race(
    () => accept(i.id),
    () => groups.deleteGroupSafely(f.ids.Owner, f.group, ownershipPassword, true)
  );
  expect([200, 404]).toContain(a);
  expect(d).toBe(200);
  expect(await count()).toBe(0);
  expect((await f.db.pool.query('SELECT * FROM group_invitations')).rows).toEqual([]);
});
it('la baja bloqueada del propietario conserva sus invitaciones', async () => {
  const i = await invite();
  await expect(accounts.deleteAccountSafely(f.ids.Owner, ownershipPassword)).rejects.toMatchObject({
    code: 'OWNED_GROUPS_PENDING',
  });
  expect(
    (await f.db.pool.query('SELECT state FROM group_invitations WHERE id=$1', [i.id])).rows[0].state
  ).toBe('pendiente');
});
it('baja retira también historial terminal sin nombres ni ids recuperables', async () => {
  const i = await invite('Editor');
  await invitations.answerInvitation(f.ids.Stranger, i.id, 'reject');
  await invite('Editor');
  await accounts.deleteAccountSafely(f.ids.Editor, ownershipPassword);
  expect((await f.db.pool.query('SELECT * FROM group_invitations')).rows).toEqual([]);
  expect(await invitations.listIncoming(f.ids.Stranger)).toEqual([]);
});
it('degradar al invitador y aceptar se serializan por grupo', async () => {
  const i = await invite('Editor');
  const [a, d] = await race(
    () => accept(i.id),
    () => operations.changeMember(f.ids.Owner, f.group, f.ids.Editor, 'role', 'member')
  );
  expect(d).toBe(200);
  expect([200, 409]).toContain(a);
  expect(await count()).toBe(a === 200 ? 1 : 0);
});
