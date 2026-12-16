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
// Tamaño y número de lotes se pueden reducir en pruebas; producción conserva 100 y 20.
export async function cleanupSessions(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  limit = 100,
  maxBatches = 20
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
    const removed = await cleanupBatch(db, clock, limit);
    total += removed;
    if (removed < limit) {
      break;
    }
  }
  return total;
}
