import fs from 'fs/promises';
import { storageFixture } from '../helpers/storageFixture';
import { runDeletionBatch } from '../../attachments/worker';
import { StorageError } from '../../attachments/storage';
import { lockStorage, unlinkTargets } from '../../attachments/repository';
let f: Awaited<ReturnType<typeof storageFixture>>;
beforeEach(async () => {
  f = await storageFixture();
});
afterEach(async () => {
  await f.close();
});
async function queued() {
  await f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id);
  await f.repo.remove(f.ids.Owner, f.personalTarget, f.pending.id);
  return f.pending;
}
it('unlink y confirmación liberan bytes solo al final', async () => {
  const a = await queued();
  let seen = false;
  await runDeletionBatch(f.repo, f.root, async stage => {
    if (stage === 'claimed') {
      await expect(f.repo.add(f.ids.Owner, f.personalTarget, a.id)).rejects.toMatchObject({
        code: 'ATTACHMENT_EXPIRED',
      });
    }
    if (stage === 'after_unlink') {
      seen = true;
      expect(
        (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [a.id])).rows[0].state
      ).toBe('deletion_pending');
    }
  });
  expect(seen).toBe(true);
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [a.id])).rows[0].state
  ).toBe('deleted');
});
it('archivo ausente es éxito', async () => {
  const a = await queued();
  await fs.unlink(f.root + '/objects/' + a.key);
  await runDeletionBatch(f.repo, f.root);
  expect((await f.db.pool.query('SELECT state FROM file_deletion_jobs')).rows[0].state).toBe(
    'done'
  );
});
it('error de permisos conserva bytes y programa backoff', async () => {
  await queued();
  await runDeletionBatch(
    f.repo,
    f.root,
    async () => {},
    async () => {
      throw new StorageError('permisos');
    }
  );
  const r = (await f.db.pool.query('SELECT * FROM file_deletion_jobs')).rows[0];
  expect(r.state).toBe('retry');
  expect(r.last_error).toBe('permisos');
  expect(+r.next_run).toBe(+f.now() + 2000);
  f.advance(2000);
  await runDeletionBatch(
    f.repo,
    f.root,
    async () => {},
    async () => {
      throw new StorageError('permisos');
    }
  );
  const second = (await f.db.pool.query('SELECT * FROM file_deletion_jobs')).rows[0];
  expect(second.attempts).toBe(2);
  expect(+second.next_run).toBe(+f.now() + 4000);
  expect(
    (await f.db.pool.query('SELECT bytes FROM attachment_scope_usage WHERE id=$1', [f.personal]))
      .rows[0].bytes
  ).not.toBe('0');
});
it('dos workers no reclaman el mismo trabajo', async () => {
  await queued();
  const counts = await Promise.all([
    runDeletionBatch(f.repo, f.root),
    runDeletionBatch(f.repo, f.root),
  ]);
  expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
});
it('recupera lease vencido con reloj inyectado', async () => {
  const a = await queued();
  await f.db.pool.query(
    `UPDATE file_deletion_jobs SET state='leased',lease_token=gen_random_uuid(),lease_until=$2 WHERE attachment_id=$1`,
    [a.id, new Date(+f.now() - 1)]
  );
  expect(await runDeletionBatch(f.repo, f.root)).toBe(1);
});
it('no limpia una reserva cuyo proceso conserva la exclusión', async () => {
  const a = await f.repo.reserve(f.ids.Owner, f.personalTarget),
    c = await f.db.pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(hashtextextended($1,12))', [a.id]);
    f.advance(61000);
    await runDeletionBatch(f.repo, f.root);
    expect(
      (
        await f.db.pool.query('SELECT state FROM attachment_reservations WHERE attachment_id=$1', [
          a.id,
        ])
      ).rows[0].state
    ).toBe('held');
  } finally {
    await c.query('SELECT pg_advisory_unlock(hashtextextended($1,12))', [a.id]);
    c.release();
  }
  await runDeletionBatch(f.repo, f.root);
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [a.id])).rows[0].state
  ).toBe('deleted');
});
it('pendiente vence a las veinticuatro horas y no vence un asociado', async () => {
  await f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id);
  f.advance(86400000);
  await runDeletionBatch(f.repo, f.root);
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [f.pending.id])).rows[0]
      .state
  ).toBe('active');
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [f.groupPending.id]))
      .rows[0].state
  ).toBe('deleted');
});
it('retirar nota y perfil conserva trabajos al borrar la cuenta', async () => {
  await f.repo.tx(async c => {
    await lockStorage(
      c,
      (
        await c.query('SELECT id FROM attachment_scopes WHERE user_id=$1 OR group_id=$2', [
          f.ids.Owner,
          f.group,
        ])
      ).rows.map(s => s.id)
    );
    await unlinkTargets(c, 'personal', [f.note], f.now());
    await unlinkTargets(c, 'profile', [f.ids.Owner], f.now());
    await unlinkTargets(c, 'group', [f.groupNote], f.now());
    await c.query('DELETE FROM group_notes WHERE id=$1', [f.groupNote]);
    await c.query('DELETE FROM notes WHERE id=$1', [f.note]);
    await c.query("UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2", [
      f.group,
      f.ids.Owner,
    ]);
    await c.query("UPDATE group_members SET role='owner' WHERE group_id=$1 AND user_id=$2", [
      f.group,
      f.ids.Reader,
    ]);
    await c.query('UPDATE user_groups SET owner_id=$1 WHERE id=$2', [f.ids.Reader, f.group]);
    await c.query('DELETE FROM users WHERE id=$1', [f.ids.Owner]);
  });
  expect((await f.db.pool.query('SELECT count(*) n FROM file_deletion_jobs')).rows[0].n).toBe('2');
  expect(
    (await f.db.pool.query('SELECT user_id FROM attachment_scopes WHERE id=$1', [f.personal]))
      .rows[0].user_id
  ).toBeNull();
});
it('retirar grupo conserva trabajo y ámbito técnico', async () => {
  await f.repo.tx(async c => {
    await lockStorage(
      c,
      (await c.query('SELECT id FROM attachment_scopes WHERE group_id=$1', [f.group])).rows.map(
        s => s.id
      )
    );
    await unlinkTargets(c, 'group', [f.groupNote], f.now());
    await c.query('DELETE FROM user_groups WHERE id=$1', [f.group]);
  });
  expect((await f.db.pool.query('SELECT count(*) n FROM file_deletion_jobs')).rows[0].n).toBe('1');
  expect(
    (await f.db.pool.query("SELECT group_id FROM attachment_scopes WHERE kind='group'")).rows[0]
      .group_id
  ).toBeNull();
});
it('una referencia vigente impide unlink incluso ante trabajo inconsistente', async () => {
  await f.db.pool.query(
    'INSERT INTO file_deletion_jobs(attachment_id,scope_id,next_run) VALUES($1,$2,$3)',
    [f.noteImage.id, f.personal, f.now()]
  );
  await runDeletionBatch(f.repo, f.root);
  expect(
    (await f.db.pool.query('SELECT last_error FROM file_deletion_jobs')).rows[0].last_error
  ).toBe('referencia');
  expect((await fs.stat(f.root + '/objects/' + f.noteImage.key)).isFile()).toBe(true);
});
