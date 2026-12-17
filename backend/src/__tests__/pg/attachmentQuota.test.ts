import { storageFixture, storageEnv } from '../helpers/storageFixture';
import { AttachmentRepository } from '../../attachments/repository';
let f: Awaited<ReturnType<typeof storageFixture>>;
beforeEach(async () => {
  f = await storageFixture();
});
afterEach(async () => {
  await f.close();
});
it('reserva diez MiB lógicos y veinte físicos', async () => {
  const a = await f.repo.reserve(f.ids.Owner, f.personalTarget);
  const r = (
    await f.db.pool.query('SELECT * FROM attachment_reservations WHERE attachment_id=$1', [a.id])
  ).rows[0];
  expect(r.logical_bytes).toBe('10485760');
  expect(r.physical_bytes).toBe('20971520');
  expect(a.state).toBe('reserved');
});
it('no hay dos decodificaciones reservadas por usuario', async () => {
  const r = await Promise.allSettled([
    f.repo.reserve(f.ids.Owner, f.personalTarget),
    f.repo.reserve(f.ids.Owner, f.personalTarget),
  ]);
  expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1);
});
it('dos conexiones no exceden la cuota de grupo', async () => {
  const scope = (
    await f.db.pool.query('SELECT scope_id FROM attachments WHERE id=$1', [f.groupPending.id])
  ).rows[0].scope_id;
  await f.db.pool.query(
    `INSERT INTO attachments(scope_id,bytes,state,created_at,updated_at) SELECT $1,quota-bytes-10485760,'quarantine',$2,$2 FROM attachment_scope_usage WHERE id=$1`,
    [scope, f.now()]
  );
  const target = { kind: 'group' as const, groupId: f.group };
  const r = await Promise.allSettled([
    f.repo.reserve(f.ids.Owner, target),
    f.repo.reserve(f.ids.Reader, target),
  ]);
  expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1);
});
it('cuota personal incluye perfil y papelera', async () => {
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=$2 WHERE id=$1', [
    f.note,
    f.now(),
  ]);
  await f.db.pool.query(
    `INSERT INTO attachments(scope_id,bytes,state,created_at,updated_at) VALUES($1,262144000,'quarantine',$2,$2)`,
    [f.personal, f.now()]
  );
  await expect(f.repo.reserve(f.ids.Owner, { kind: 'profile' })).rejects.toMatchObject({
    code: 'ATTACHMENT_QUOTA',
  });
  expect(
    (await f.db.pool.query('SELECT bytes FROM attachment_scope_usage WHERE id=$1', [f.personal]))
      .rows[0].bytes
  ).not.toBe('0');
});
it('presupuesto ausente no equivale a cero', async () => {
  const repo = new AttachmentRepository(f.db.pool, {}, f.now, async () => 999999999n);
  await expect(repo.reserve(f.ids.Owner, f.personalTarget)).rejects.toMatchObject({
    code: 'ATTACHMENT_TEMPORARY',
  });
});
it('reserva global y margen libre se comprueban antes de aceptar', async () => {
  const repo = new AttachmentRepository(f.db.pool, storageEnv, f.now, async () => 1048576n);
  await expect(repo.reserve(f.ids.Owner, f.personalTarget)).rejects.toMatchObject({
    code: 'ATTACHMENT_QUOTA',
  });
  expect((await f.db.pool.query('SELECT count(*) n FROM attachment_reservations')).rows[0].n).toBe(
    '0'
  );
});
it('ajeno no reserva ni asocia', async () => {
  await expect(f.repo.reserve(f.ids.Stranger, f.personalTarget)).rejects.toMatchObject({
    code: 'ATTACHMENT_DENIED',
  });
  await expect(f.repo.add(f.ids.Stranger, f.personalTarget, f.pending.id)).rejects.toMatchObject({
    code: 'ATTACHMENT_DENIED',
  });
});
it('rechaza ámbito cruzado y pendiente de otro uploader', async () => {
  await expect(f.repo.add(f.ids.Owner, f.personalTarget, f.groupPending.id)).rejects.toMatchObject({
    code: 'ATTACHMENT_DENIED',
  });
  await f.db.pool.query('UPDATE attachments SET uploader_id=$1 WHERE id=$2', [
    f.ids.Reader,
    f.pending.id,
  ]);
  await expect(f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id)).rejects.toMatchObject({
    code: 'ATTACHMENT_DENIED',
  });
});
it('el límite de diez se comprueba bajo bloqueo de nota', async () => {
  for (let i = 1; i < 9; i++) {
    const a = await f.object(f.personal, 'pending');
    await f.repo.add(f.ids.Owner, f.personalTarget, a.id);
  }
  const ids = await Promise.all([f.object(f.personal, 'pending'), f.object(f.personal, 'pending')]);
  const r = await Promise.allSettled(ids.map(a => f.repo.add(f.ids.Owner, f.personalTarget, a.id)));
  expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1);
  expect(
    r.filter(x => x.status === 'rejected' && x.reason.code === 'ATTACHMENT_LIMIT')
  ).toHaveLength(1);
  expect(
    (await f.db.pool.query('SELECT count(*) n FROM note_attachments WHERE note_id=$1', [f.note]))
      .rows[0].n
  ).toBe('10');
});
it('al borrar la última referencia encola y no revive', async () => {
  await f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id);
  await f.repo.remove(f.ids.Owner, f.personalTarget, f.pending.id);
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [f.pending.id])).rows[0]
      .state
  ).toBe('deletion_pending');
  await expect(f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id)).rejects.toMatchObject({
    code: 'ATTACHMENT_EXPIRED',
  });
  expect((await f.db.pool.query('SELECT count(*) n FROM file_deletion_jobs')).rows[0].n).toBe('1');
});
it('conserva un objeto compartido por nota y perfil', async () => {
  await f.repo.remove(f.ids.Owner, f.personalTarget, f.noteImage.id);
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [f.noteImage.id])).rows[0]
      .state
  ).toBe('active');
  expect((await f.db.pool.query('SELECT count(*) n FROM file_deletion_jobs')).rows[0].n).toBe('0');
});
it('reemplazar perfil encola el anterior y expirar impide reclamar', async () => {
  await f.repo.remove(f.ids.Owner, f.personalTarget, f.noteImage.id);
  await f.repo.add(f.ids.Owner, { kind: 'profile' }, f.pending.id);
  expect(
    (
      await f.db.pool.query('SELECT attachment_id FROM profile_attachments WHERE user_id=$1', [
        f.ids.Owner,
      ])
    ).rows[0].attachment_id
  ).toBe(f.pending.id);
  const a = await f.object(f.personal, 'pending');
  f.advance(86400000);
  await expect(f.repo.add(f.ids.Owner, f.personalTarget, a.id)).rejects.toMatchObject({
    code: 'ATTACHMENT_EXPIRED',
  });
});
