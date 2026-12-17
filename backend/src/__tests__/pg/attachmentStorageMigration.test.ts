import { mediaFixture, MediaFixture } from '../helpers/mediaFixture';
let f: MediaFixture;
beforeEach(async () => {
  f = await mediaFixture();
});
afterEach(async () => {
  await f.close();
});
it('008 está en el ledger y mantiene las FKs restrictivas', async () => {
  const q = f.db.pool;
  expect(
    (await q.query("SELECT count(*) n FROM schema_migrations WHERE version='008'")).rows[0].n
  ).toBe('1');
  const rows = (
    await q.query(`SELECT confdeltype FROM pg_constraint WHERE contype='f'
    AND conrelid IN ('note_attachments'::regclass,'group_note_attachments'::regclass,
    'profile_attachments'::regclass)`)
  ).rows;
  expect(rows.every(r => r.confdeltype === 'r')).toBe(true);
});
it('materializa veinticuatro horas y no vence el histórico sin convertir', async () => {
  const q = f.db.pool;
  const p = (
    await q.query('SELECT pending_expires_at FROM attachments WHERE id=$1', [f.pending.id])
  ).rows[0];
  expect(+p.pending_expires_at).toBe(+f.now() + 86400000);
  const h = await f.object(f.personal, 'pending', false);
  expect(
    (await q.query('SELECT pending_expires_at FROM attachments WHERE id=$1', [h.id])).rows[0]
      .pending_expires_at
  ).toBeNull();
});
it('reserva y trabajo sobreviven al ámbito técnico sin dueño', async () => {
  const q = f.db.pool,
    a = await f.object(f.personal, 'reserved', false);
  await q.query(
    `INSERT INTO attachment_reservations(attachment_id,scope_id,lease_until)
    VALUES($1,$2,$3)`,
    [a.id, f.personal, f.now()]
  );
  await q.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [a.id]);
  await q.query(
    'INSERT INTO file_deletion_jobs(attachment_id,scope_id,next_run) VALUES($1,$2,$3)',
    [a.id, f.personal, f.now()]
  );
  await q.query('UPDATE attachment_scopes SET user_id=NULL WHERE id=$1', [f.personal]);
  expect((await q.query('SELECT count(*) n FROM attachment_reservations')).rows[0].n).toBe('1');
  expect((await q.query('SELECT count(*) n FROM file_deletion_jobs')).rows[0].n).toBe('1');
});
it('no se puede asociar mientras el objeto espera borrado', async () => {
  await f.db.pool.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [
    f.pending.id,
  ]);
  await expect(
    f.db.pool.query('INSERT INTO note_attachments VALUES($1,$2,1)', [f.note, f.pending.id])
  ).rejects.toMatchObject({ code: '23514' });
});
it('contabiliza reserva lógica y física sin duplicar el canónico', async () => {
  const q = f.db.pool,
    a = await f.object(f.personal, 'reserved', false);
  await q.query('UPDATE attachments SET bytes=0 WHERE id=$1', [a.id]);
  const before = BigInt(
    (await q.query('SELECT bytes FROM attachment_scope_usage WHERE id=$1', [f.personal])).rows[0]
      .bytes
  );
  await q.query(
    'INSERT INTO attachment_reservations(attachment_id,scope_id,lease_until) VALUES($1,$2,$3)',
    [a.id, f.personal, f.now()]
  );
  expect(
    BigInt(
      (await q.query('SELECT bytes FROM attachment_scope_usage WHERE id=$1', [f.personal])).rows[0]
        .bytes
    ) - before
  ).toBe(10485760n);
  expect(
    BigInt(
      (await q.query('SELECT reserved_bytes FROM attachment_storage_usage')).rows[0].reserved_bytes
    )
  ).toBe(20971520n);
});
it('rechaza categorías y tamaños de reserva fuera del contrato', async () => {
  await expect(
    f.db.pool.query(
      `INSERT INTO file_deletion_jobs(attachment_id,scope_id,next_run,last_error)
    VALUES($1,$2,$3,'ruta privada')`,
      [f.pending.id, f.personal, f.now()]
    )
  ).rejects.toMatchObject({ code: '23514' });
});
