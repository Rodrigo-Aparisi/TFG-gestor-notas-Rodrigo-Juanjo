import { PoolClient } from 'pg';
import {
  AttachmentRepository,
  enqueueUnreferenced,
  lockStorage,
  AttachmentError,
} from './repository';
import { recodeImage } from './imageInspection';
import { storage } from './storage';
export type Checkpoint = (
  stage: 'reserved' | 'input' | 'output' | 'moved' | 'confirmed'
) => Promise<void>;
export const advisory = 'SELECT pg_advisory_lock(hashtextextended($1,12))';
export async function uploadPipeline(
  repo: AttachmentRepository,
  root: string,
  a: { id: string; object_key: string },
  receive: () => Promise<Buffer>,
  checkpoint: Checkpoint = async () => {}
) {
  const c = await repo.db.connect();
  let locked = false,
    confirmed = false;
  const transaction = async (work: (c: PoolClient) => Promise<void>) => {
    await c.query('BEGIN');
    try {
      const scopes = (
        await c.query('SELECT scope_id FROM attachments WHERE id=$1', [a.id])
      ).rows.map(r => r.scope_id);
      await lockStorage(c, scopes);
      await work(c);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    }
  };
  try {
    await c.query(advisory, [a.id]);
    locked = true;
    const reservation = (
      await c.query('SELECT * FROM attachment_reservations WHERE attachment_id=$1', [a.id])
    ).rows[0];
    if (!reservation || reservation.state !== 'held' || +reservation.lease_until <= +repo.now()) {
      throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
    }
    await checkpoint('reserved');
    const input = await receive();
    return await storage(root, a.object_key, async s => {
      await s.write('input', input);
      await c.query(
        "UPDATE attachment_reservations SET stage='input',updated_at=$2 WHERE attachment_id=$1",
        [a.id, repo.now()]
      );
      await checkpoint('input');
      const { data, inspection } = await recodeImage(input);
      await s.write('output', data);
      await c.query(
        "UPDATE attachment_reservations SET stage='output',updated_at=$2 WHERE attachment_id=$1",
        [a.id, repo.now()]
      );
      await checkpoint('output');
      await s.publish();
      await c.query(
        "UPDATE attachment_reservations SET stage='moved',updated_at=$2 WHERE attachment_id=$1",
        [a.id, repo.now()]
      );
      await checkpoint('moved');
      await s.remove('input');
      await transaction(async db => {
        const r = (
          await db.query(
            'SELECT * FROM attachment_reservations WHERE attachment_id=$1 FOR UPDATE',
            [a.id]
          )
        ).rows[0];
        if (r.state !== 'held' || r.token !== reservation.token) {
          throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
        }
        await db.query(
          `UPDATE attachments SET state='pending',canonical_ready=true,bytes=$2,format=$3,width=$4,height=$5,
      pending_expires_at=$6::timestamptz+interval '24 hours',updated_at=$6 WHERE id=$1 AND state='reserved'`,
          [
            a.id,
            data.length,
            inspection.outputFormat,
            inspection.width,
            inspection.height,
            repo.now(),
          ]
        );
        await db.query(
          "UPDATE attachment_reservations SET state='complete',logical_bytes=0,physical_bytes=0,updated_at=$2 WHERE attachment_id=$1",
          [a.id, repo.now()]
        );
      });
      confirmed = true;
      await checkpoint('confirmed');
      return (await c.query('SELECT *,0 AS position FROM attachments WHERE id=$1', [a.id])).rows[0];
    });
  } catch (e) {
    if (confirmed) {
      throw e;
    }
    await transaction(async db => {
      await db.query(
        "UPDATE attachment_reservations SET state='reclaiming',updated_at=$2 WHERE attachment_id=$1 AND state='held'",
        [a.id, repo.now()]
      );
      await enqueueUnreferenced(db, [a.id], repo.now());
    });
    throw e;
  } finally {
    if (locked) {
      await c.query('SELECT pg_advisory_unlock(hashtextextended($1,12))', [a.id]);
    }
    c.release();
  }
}
