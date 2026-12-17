import { randomUUID } from 'crypto';
import { AttachmentRepository, lockStorage, enqueueUnreferenced, references } from './repository';
import { storage, StorageError } from './storage';
import { trackRuns, ScheduledTask } from '../utils/shutdown';
class ReferencedObject extends Error {}
export type DeleteCheckpoint = (
  stage: 'claimed' | 'before_unlink' | 'after_unlink' | 'confirmed'
) => Promise<void>;
const removeObject = async (root: string, key: string) =>
  storage(root, key, async s => {
    await s.remove('input');
    await s.remove('output');
    await s.remove('final');
  });
export async function runDeletionBatch(
  repo: AttachmentRepository,
  root: string,
  checkpoint: DeleteCheckpoint = async () => {},
  remove = removeObject
): Promise<number> {
  const c = await repo.db.connect(),
    held: string[] = [];
  let completed = 0;
  const transact = async <T>(fn: () => Promise<T>): Promise<T> => {
    await c.query('BEGIN');
    try {
      await lockStorage(c);
      const out = await fn();
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    }
  };
  try {
    const jobs = await transact(async () => {
      const now = repo.now();
      const expired = (
        await c.query(
          `SELECT a.id FROM attachments a LEFT JOIN attachment_reservations r ON r.attachment_id=a.id
    WHERE (r.state='held' AND r.lease_until<=$1 AND a.inventory_id IS NULL) OR (a.state='pending' AND a.pending_expires_at<=$1)
    ORDER BY a.id LIMIT 32 FOR UPDATE OF a SKIP LOCKED`,
          [now]
        )
      ).rows;
      for (const a of expired) {
        const locked = (
          await c.query('SELECT pg_try_advisory_lock(hashtextextended($1,12)) ok', [a.id])
        ).rows[0].ok;
        if (!locked) {
          continue;
        }
        try {
          await c.query(
            "UPDATE attachment_reservations SET state='reclaiming',updated_at=$2 WHERE attachment_id=$1 AND state='held'",
            [a.id, now]
          );
          await enqueueUnreferenced(c, [a.id], now);
        } finally {
          await c.query('SELECT pg_advisory_unlock(hashtextextended($1,12))', [a.id]);
        }
      }
      const rows = (
        await c.query(
          `SELECT j.*,a.object_key FROM file_deletion_jobs j JOIN attachments a ON a.id=j.attachment_id
    WHERE (j.state IN ('pending','retry') AND j.next_run<=$1) OR (j.state='leased' AND j.lease_until<=$1)
    ORDER BY j.next_run,j.attachment_id LIMIT 8 FOR UPDATE OF j SKIP LOCKED`,
          [now]
        )
      ).rows;
      const claimed = [];
      for (const row of rows) {
        if (
          !(
            await c.query('SELECT pg_try_advisory_lock(hashtextextended($1,12)) ok', [
              row.attachment_id,
            ])
          ).rows[0].ok
        ) {
          continue;
        }
        held.push(row.attachment_id);
        const token = randomUUID();
        await c.query(
          `UPDATE file_deletion_jobs SET state='leased',lease_token=$2,lease_until=$3,attempts=attempts+1,updated_at=$4 WHERE attachment_id=$1`,
          [row.attachment_id, token, new Date(+now + 30000), now]
        );
        claimed.push({ ...row, token, attempts: row.attempts + 1 });
      }
      return claimed;
    });
    for (const job of jobs) {
      try {
        await checkpoint('claimed');
        const allowed = await transact(async () => {
          const a = (
            await c.query('SELECT state FROM attachments WHERE id=$1 FOR UPDATE', [
              job.attachment_id,
            ])
          ).rows[0];
          const refs = await c.query(
            `SELECT 1 FROM (${references}) r WHERE attachment_id=$1 LIMIT 1`,
            [job.attachment_id]
          );
          return a?.state === 'deletion_pending' && !refs.rowCount;
        });
        if (!allowed) {
          throw new ReferencedObject();
        }
        await checkpoint('before_unlink');
        await remove(root, job.object_key);
        await checkpoint('after_unlink');
        await transact(async () => {
          const own = await c.query(
            "SELECT 1 FROM file_deletion_jobs WHERE attachment_id=$1 AND state='leased' AND lease_token=$2 FOR UPDATE",
            [job.attachment_id, job.token]
          );
          if (!own.rowCount) {
            throw new Error('temporal');
          }
          await c.query(
            "UPDATE attachments SET state='deleted',updated_at=$2 WHERE id=$1 AND state='deletion_pending'",
            [job.attachment_id, repo.now()]
          );
          await c.query(
            "UPDATE attachment_reservations SET state='cleaned',logical_bytes=0,physical_bytes=0,updated_at=$2 WHERE attachment_id=$1",
            [job.attachment_id, repo.now()]
          );
          await c.query(
            "UPDATE file_deletion_jobs SET state='done',lease_token=NULL,lease_until=NULL,last_error=NULL,updated_at=$2 WHERE attachment_id=$1",
            [job.attachment_id, repo.now()]
          );
        });
        completed++;
        await checkpoint('confirmed');
      } catch (e) {
        const category =
          e instanceof StorageError
            ? e.category
            : e instanceof ReferencedObject
              ? 'referencia'
              : 'temporal';
        const delay = Math.min(3600000, 1000 * 2 ** Math.min(job.attempts, 12));
        await transact(async () => {
          await c.query(
            `UPDATE file_deletion_jobs SET state='retry',lease_token=NULL,lease_until=NULL,last_error=$3,next_run=$4,updated_at=$5
     WHERE attachment_id=$1 AND lease_token=$2`,
            [job.attachment_id, job.token, category, new Date(+repo.now() + delay), repo.now()]
          );
        });
      } finally {
        await c.query('SELECT pg_advisory_unlock(hashtextextended($1,12))', [job.attachment_id]);
        held.splice(held.indexOf(job.attachment_id), 1);
      }
    }
    return completed;
  } finally {
    for (const id of held) {
      await c.query('SELECT pg_advisory_unlock(hashtextextended($1,12))', [id]);
    }
    c.release();
  }
}
export function startAttachmentWorker(repo: AttachmentRepository, root: string): ScheduledTask {
  const runs = trackRuns();
  let busy = false;
  const tick = async () => {
    if (busy || process.env.ATTACHMENTS_WORKER_PAUSED === 'true') {
      return;
    }
    busy = true;
    try {
      await runDeletionBatch(repo, root);
    } catch {
      console.error('Fallo temporal del worker de adjuntos');
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void runs.run(tick), 1000);
  return { name: 'borrado de adjuntos', stop: () => clearInterval(timer), inFlight: runs.inFlight };
}
