import { readBudget } from './budget';
import fs from 'fs/promises';
import { AttachmentRepository, lockStorage, references } from './repository';
import { readRegular } from './inventory';
import { storage } from './storage';
import { recodeImage } from './imageInspection';
export async function convertHistorical(
  repo: AttachmentRepository,
  root: string,
  checkpoint: (stage: string) => Promise<void> = async () => {},
  env: NodeJS.ProcessEnv = process.env
) {
  const b = readBudget(env),
    c = await repo.db.connect();
  let cursor = '00000000-0000-0000-0000-000000000000';
  try {
    for (;;) {
      const a = (
        await c.query(
          `SELECT a.*,i.paths,i.fingerprint FROM attachments a JOIN attachment_inventory i ON i.id=a.inventory_id
    WHERE a.id>$1 AND a.state='pending' AND NOT a.canonical_ready AND i.phase='associated' ORDER BY a.id LIMIT 1`,
          [cursor]
        )
      ).rows[0];
      if (!a) {
        break;
      }
      cursor = a.id;
      await c.query('SELECT pg_advisory_lock(hashtextextended($1,12))', [a.id]);
      try {
        const original = await readRegular(root, a.paths[0]);
        if (original.changed || original.fingerprint !== a.fingerprint) {
          throw new Error('historico_cambiado');
        }
        await c.query('BEGIN');
        try {
          await lockStorage(c, [a.scope_id]);
          const live = (
            await c.query('SELECT state,canonical_ready FROM attachments WHERE id=$1 FOR UPDATE', [
              a.id,
            ])
          ).rows[0];
          if (live.state !== 'pending' || live.canonical_ready) {
            await c.query('ROLLBACK');
            continue;
          }
          const use = (await c.query('SELECT * FROM attachment_storage_usage')).rows[0],
            stat = await fs.statfs(root, { bigint: true });
          const held = (
            await c.query(
              'SELECT physical_bytes,state FROM attachment_reservations WHERE attachment_id=$1',
              [a.id]
            )
          ).rows[0];
          const existing =
            held && ['held', 'reclaiming'].includes(held.state) ? BigInt(held.physical_bytes) : 0n;
          const bytes =
            BigInt(use.original_bytes) +
            BigInt(use.canonical_bytes) +
            BigInt(use.reserved_bytes) -
            existing +
            20971520n;
          const backup = b.backupSameDevice ? bytes + BigInt(b.backupDbBytes) : 0n;
          if (
            bytes + backup > BigInt(b.maxBytes) ||
            stat.bavail * stat.bsize < BigInt(b.reserveBytes) + 20971520n + backup
          ) {
            throw new Error('presupuesto_insuficiente');
          }
          await c.query(
            `INSERT INTO attachment_reservations(attachment_id,scope_id,logical_bytes,lease_until,updated_at)
      VALUES($1,$2,0,$3,$4) ON CONFLICT(attachment_id) DO UPDATE SET state='held',token=gen_random_uuid(),
      stage='reserved',logical_bytes=0,physical_bytes=20971520,lease_until=EXCLUDED.lease_until,updated_at=EXCLUDED.updated_at`,
            [a.id, a.scope_id, new Date(+repo.now() + 60000), repo.now()]
          );
          await c.query('COMMIT');
        } catch (e) {
          await c.query('ROLLBACK');
          throw e;
        }
        await checkpoint('reserved');
        await storage(root, a.object_key, async s => {
          await s.remove('input');
          await s.remove('output');
          await s.remove('final');
          await s.write('input', original.buffer);
          await checkpoint('input');
          const out = await recodeImage(original.buffer);
          await s.write('output', out.data);
          await checkpoint('output');
          await s.publish();
          await checkpoint('moved');
          await s.remove('input');
          await c.query('BEGIN');
          try {
            await lockStorage(c, [a.scope_id]);
            const refs = (
              await c.query(`SELECT 1 FROM (${references}) r WHERE attachment_id=$1 LIMIT 1`, [
                a.id,
              ])
            ).rowCount;
            if (!refs) {
              throw new Error('historico_sin_referencia');
            }
            const updated = await c.query(
              `UPDATE attachments SET state='active',canonical_ready=true,bytes=$2,format=$3,width=$4,height=$5,updated_at=$6
       WHERE id=$1 AND state='pending' AND NOT canonical_ready`,
              [
                a.id,
                out.data.length,
                out.inspection.outputFormat,
                out.inspection.width,
                out.inspection.height,
                repo.now(),
              ]
            );
            if (updated.rowCount !== 1) {
              throw new Error('historico_cambiado');
            }
            await c.query(
              "UPDATE attachment_reservations SET state='complete',stage='moved',logical_bytes=0,physical_bytes=0,updated_at=$2 WHERE attachment_id=$1",
              [a.id, repo.now()]
            );
            await c.query('COMMIT');
          } catch (e) {
            await c.query('ROLLBACK');
            throw e;
          }
        });
        await checkpoint('confirmed');
      } finally {
        await c.query('SELECT pg_advisory_unlock(hashtextextended($1,12))', [a.id]);
      }
    }
  } finally {
    c.release();
  }
}
