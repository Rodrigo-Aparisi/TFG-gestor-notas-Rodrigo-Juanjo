import { Pool } from 'pg';
import { sessionClock } from './sessionCredentials';
async function cleanupBatch(db: Pool, clock: () => Date, limit: number): Promise<number> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const now = clock();
    const candidates = (
      await c.query<{ id: string; user_id: string }>(
        'SELECT id,user_id FROM auth_sessions WHERE expires_at<=$1 ORDER BY user_id,id LIMIT $2',
        [now, limit]
      )
    ).rows;
    for (const user of [...new Set(candidates.map(s => s.user_id))].sort()) {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    }
    let removed = 0;
    for (const s of candidates) {
      await c.query('SELECT id FROM auth_sessions WHERE id=$1 FOR UPDATE', [s.id]);
      const r = await c.query('DELETE FROM auth_sessions WHERE id=$1 AND expires_at<=$2', [
        s.id,
        now,
      ]);
      removed += r.rowCount ?? 0;
    }
    await c.query('COMMIT');
    return removed;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    c.release();
  }
}
async function runBatches(
  work: () => Promise<number>,
  limit: number,
  maxBatches: number
): Promise<number> {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(maxBatches) ||
    maxBatches < 1 ||
    maxBatches > 20
  ) {
    throw new Error('lote_invalido');
  }
  let total = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const removed = await work();
    total += removed;
    if (removed < limit) {
      break;
    }
  }
  return total;
}
export async function cleanupSessions(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  limit = 100,
  maxBatches = 20
): Promise<number> {
  return runBatches(() => cleanupBatch(db, clock, limit), limit, maxBatches);
}
async function cleanupResetBatch(db: Pool, clock: () => Date, limit: number): Promise<number> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const candidates = (
      await c.query<{ digest: string; user_id: string }>(
        'SELECT digest,user_id FROM auth_reset_digests WHERE expires_at<=$1 ORDER BY user_id,digest LIMIT $2',
        [clock(), limit]
      )
    ).rows;
    for (const user of [...new Set(candidates.map(r => r.user_id))].sort()) {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    }
    const now = clock();
    let removed = 0;
    for (const row of candidates) {
      await c.query('SELECT digest FROM auth_reset_digests WHERE digest=$1 FOR UPDATE', [
        row.digest,
      ]);
      const r = await c.query('DELETE FROM auth_reset_digests WHERE digest=$1 AND expires_at<=$2', [
        row.digest,
        now,
      ]);
      removed += r.rowCount ?? 0;
    }
    await c.query('COMMIT');
    return removed;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
export async function cleanupResets(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  limit = 100,
  maxBatches = 20
): Promise<number> {
  return runBatches(() => cleanupResetBatch(db, clock, limit), limit, maxBatches);
}
/** Sin bloquear cuentas ni esperar: el reto que otro está gastando o borrando se salta. */
export async function cleanupPasskeyChallenges(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  limit = 100,
  maxBatches = 20
): Promise<number> {
  const work = async () =>
    (
      await db.query(
        `DELETE FROM passkey_challenges WHERE digest IN (
           SELECT digest FROM passkey_challenges WHERE expires_at<=$1
            ORDER BY expires_at LIMIT $2 FOR UPDATE SKIP LOCKED
         ) AND expires_at<=$1`,
        [clock(), limit]
      )
    ).rowCount ?? 0;
  return runBatches(work, limit, maxBatches);
}

/** Entradas que se quedaron en el código, y encendidos del segundo paso que nadie confirmó. */
export async function cleanupSecondStepTickets(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  limit = 100,
  maxBatches = 20
): Promise<number> {
  const setups = async () =>
    (
      await db.query(
        `DELETE FROM second_steps WHERE user_id IN (
           SELECT user_id FROM second_steps WHERE enabled_at IS NULL AND setup_expires_at<=$1
            ORDER BY setup_expires_at LIMIT $2 FOR UPDATE SKIP LOCKED
         ) AND enabled_at IS NULL AND setup_expires_at<=$1`,
        [clock(), limit]
      )
    ).rowCount ?? 0;
  const tickets = async () =>
    (
      await db.query(
        `DELETE FROM second_step_tickets WHERE digest IN (
           SELECT digest FROM second_step_tickets WHERE expires_at<=$1
            ORDER BY expires_at LIMIT $2 FOR UPDATE SKIP LOCKED
         ) AND expires_at<=$1`,
        [clock(), limit]
      )
    ).rowCount ?? 0;
  return (
    (await runBatches(setups, limit, maxBatches)) + (await runBatches(tickets, limit, maxBatches))
  );
}
