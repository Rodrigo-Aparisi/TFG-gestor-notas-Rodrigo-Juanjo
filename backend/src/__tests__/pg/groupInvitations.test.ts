import { ownershipFixture } from '../helpers/ownershipFixture';
let invitations: typeof import('../../services/groupInvitations');
let f: Awaited<ReturnType<typeof ownershipFixture>>;
beforeEach(async () => {
  f = await ownershipFixture();
  invitations = await import('../../services/groupInvitations');
});
afterEach(async () => {
  await f.close();
});
const invite = (who = 'Owner') => invitations.createInvitation(f.ids[who], f.group, f.ids.Stranger);
const members = async () =>
  (
    await f.db.pool.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [
      f.group,
      f.ids.Stranger,
    ])
  ).rows;
it.each(['Owner', 'Editor'])('%s invita sin conceder membresía', async who => {
  const i = await invite(who);
  expect(i.state).toBe('pendiente');
  expect(await members()).toEqual([]);
  expect(await invitations.listIncoming(f.ids.Stranger)).toHaveLength(1);
  expect(await invitations.listIncoming(f.ids.Reader)).toEqual([]);
  expect(await invitations.listManaged(f.ids[who], f.group)).toHaveLength(1);
});
it('miembro ordinario no invita ni lista gestión', async () => {
  await expect(invite('Reader')).rejects.toMatchObject({ statusCode: 403 });
  await expect(invitations.listManaged(f.ids.Reader, f.group)).rejects.toMatchObject({
    statusCode: 403,
  });
});
it('rechaza duplicada pendiente', async () => {
  await invite();
  await expect(invite()).rejects.toMatchObject({ code: 'INVITATION_PENDING' });
});
it('solo el destinatario contesta', async () => {
  const i = await invite();
  await expect(invitations.answerInvitation(f.ids.Reader, i.id, 'accept')).rejects.toMatchObject({
    statusCode: 404,
  });
  expect(await members()).toEqual([]);
});
it('acepta como member una sola vez', async () => {
  const i = await invite();
  await invitations.answerInvitation(f.ids.Stranger, i.id, 'accept');
  await expect(invitations.answerInvitation(f.ids.Stranger, i.id, 'accept')).rejects.toMatchObject({
    code: 'INVITATION_ANSWERED',
  });
  expect(await members()).toEqual([{ role: 'member' }]);
});
it('rechaza y permite otra invitación', async () => {
  const i = await invite();
  await invitations.answerInvitation(f.ids.Stranger, i.id, 'reject');
  expect(await members()).toEqual([]);
  expect((await invite()).id).not.toBe(i.id);
});
it('gestor revoca y destinatario recibe mensaje específico', async () => {
  const i = await invite();
  await invitations.answerInvitation(f.ids.Editor, i.id, 'revoke', f.group);
  await expect(invitations.answerInvitation(f.ids.Stranger, i.id, 'accept')).rejects.toMatchObject({
    code: 'INVITATION_REVOKED',
  });
  expect(await members()).toEqual([]);
});
it('no acepta si el invitador perdió autoridad', async () => {
  const i = await invite('Editor');
  await f.db.pool.query("UPDATE group_members SET role='member' WHERE group_id=$1 AND user_id=$2", [
    f.group,
    f.ids.Editor,
  ]);
  await expect(invitations.answerInvitation(f.ids.Stranger, i.id, 'accept')).rejects.toMatchObject({
    code: 'INVITATION_UNAUTHORIZED',
  });
  expect(await members()).toEqual([]);
  expect(
    (await f.db.pool.query('SELECT state FROM group_invitations WHERE id=$1', [i.id])).rows[0].state
  ).toBe('revocada');
});
it('lectura calcula vencimiento y transición lo confirma sin rollback', async () => {
  const i = await invite();
  f.advance(604800000);
  expect((await invitations.listIncoming(f.ids.Stranger))[0].state).toBe('vencida');
  expect(
    (await f.db.pool.query('SELECT state FROM group_invitations WHERE id=$1', [i.id])).rows[0].state
  ).toBe('pendiente');
  await expect(invitations.answerInvitation(f.ids.Stranger, i.id, 'accept')).rejects.toMatchObject({
    code: 'INVITATION_EXPIRED',
  });
  expect(
    (await f.db.pool.query('SELECT state FROM group_invitations WHERE id=$1', [i.id])).rows[0].state
  ).toBe('vencida');
});
it('crear sustituye la pendiente caducada bajo el mismo bloqueo', async () => {
  const i = await invite();
  f.advance(604800000);
  const next = await invite();
  expect(next.id).not.toBe(i.id);
  expect(
    (await f.db.pool.query("SELECT count(*)::int n FROM group_invitations WHERE state='pendiente'"))
      .rows[0].n
  ).toBe(1);
});
it('no invita a quien ya pertenece ni a una cuenta ausente', async () => {
  await expect(
    invitations.createInvitation(f.ids.Owner, f.group, f.ids.Reader)
  ).rejects.toMatchObject({ statusCode: 400 });
  await expect(
    invitations.createInvitation(f.ids.Owner, f.group, '00000000-0000-4000-8000-000000000001')
  ).rejects.toMatchObject({ statusCode: 404 });
});
it('revocación exige grupo coincidente y autoridad', async () => {
  const i = await invite();
  await expect(
    invitations.answerInvitation(f.ids.Reader, i.id, 'revoke', f.group)
  ).rejects.toMatchObject({ statusCode: 403 });
  await expect(
    invitations.answerInvitation(
      f.ids.Owner,
      i.id,
      'revoke',
      '00000000-0000-4000-8000-000000000001'
    )
  ).rejects.toMatchObject({ statusCode: 404 });
});

it('la bandeja prioriza pendientes y acota el historial reciente a cien entradas', async () => {
  const pending = await invite();
  await f.db.pool.query(
    `INSERT INTO group_invitations(group_id,inviter_id,recipient_id,state,created_at,expires_at,answered_at)
 SELECT $1,$2,$3,'rechazada',$4::timestamptz-interval '1 day',$4::timestamptz+interval '6 days',$4
 FROM generate_series(1,150)`,
    [f.group, f.ids.Owner, f.ids.Stranger, f.now()]
  );
  await f.db.pool.query(
    `INSERT INTO group_invitations(group_id,inviter_id,recipient_id,state,created_at,expires_at,answered_at)
 VALUES($1,$2,$3,'revocada',$4::timestamptz-interval '40 days',$4::timestamptz-interval '33 days',$4::timestamptz-interval '39 days')`,
    [f.group, f.ids.Owner, f.ids.Stranger, f.now()]
  );
  const items = await invitations.listIncoming(f.ids.Stranger);
  expect(items).toHaveLength(100);
  expect(items[0].id).toBe(pending.id);
  expect(items.some(i => i.state === 'revocada')).toBe(false);
  expect(await invitations.listIncoming(f.ids.Reader)).toEqual([]);
});
