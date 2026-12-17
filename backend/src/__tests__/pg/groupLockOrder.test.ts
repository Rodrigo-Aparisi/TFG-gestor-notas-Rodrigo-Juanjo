import { storageFixture } from '../helpers/storageFixture';
import { Target } from '../../attachments/repository';
let f: Awaited<ReturnType<typeof storageFixture>>;
beforeEach(async () => {
  f = await storageFixture();
});
afterEach(async () => {
  await f.close();
});
async function waitBlocked(pid: number) {
  const end = Date.now() + 2500;
  while (Date.now() < end) {
    const r = await f.db.pool.query(
      `SELECT 1 FROM pg_stat_activity
      WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))`,
      [pid]
    );
    if (r.rowCount) {
      return;
    }
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  throw new Error('bloqueo_no_observado');
}
it.each(['personal', 'profile', 'group'] as const)(
  '%s espera usuario sin ocupar presupuesto',
  async kind => {
    const c = await f.db.pool.connect();
    let pending: Promise<unknown> | undefined;
    try {
      await c.query('BEGIN');
      const pid = (await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [f.ids.Owner]);
      const target: Target =
        kind === 'group'
          ? f.groupTarget
          : kind === 'personal'
            ? f.personalTarget
            : { kind: 'profile' };
      pending = f.repo.reserve(f.ids.Owner, target);
      // Manejar el rechazo inmediatamente; no dejar promesas rechazadas sin consumidor.
      const settled = pending.then(
        () => null,
        e => e
      );
      await waitBlocked(pid);
      await c.query('SELECT singleton FROM attachment_budget WHERE singleton FOR UPDATE NOWAIT');
      await c.query('COMMIT');
      expect(await settled).toBeNull();
    } finally {
      await c.query('ROLLBACK');
      c.release();
      if (pending) {
        await pending.catch(() => {});
      }
    }
  }
);
it('grupo espera su fila sin ocupar presupuesto', async () => {
  const c = await f.db.pool.connect();
  let pending: Promise<unknown> | undefined;
  try {
    await c.query('BEGIN');
    const pid = (await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
    await c.query('SELECT id FROM user_groups WHERE id=$1 FOR UPDATE', [f.group]);
    pending = f.repo.reserve(f.ids.Reader, f.groupTarget);
    const settled = pending.then(
      () => null,
      e => e
    );
    await waitBlocked(pid);
    await c.query('SELECT singleton FROM attachment_budget WHERE singleton FOR UPDATE NOWAIT');
    await c.query('COMMIT');
    // Reader es miembro, pero no autor ni gestor de esta nota.
    expect(await settled).toMatchObject({ code: 'ATTACHMENT_DENIED' });
  } finally {
    await c.query('ROLLBACK');
    c.release();
    if (pending) {
      await pending.catch(() => {});
    }
  }
});
