import { Pool, PoolClient } from 'pg';
import {
  readLegacyRefs,
  scanInventory,
  readRegular,
  DiskObject,
  Source,
  managedStoragePaths,
} from './inventory';
import { Budget, capacity } from './budget';
import {
  Decision,
  decisionKey,
  objectDecisionId,
  persistedDecisions,
  mergeDecisions,
  selectDecisions,
} from './decisions';
export type Phase = 'discovered' | 'inspected' | 'registered' | 'associated' | 'quarantined';
type Clock = () => Date;
async function tx<T>(c: PoolClient, work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await c.query('BEGIN');
    try {
      const result = await work();
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK');
      const code = (error as { code?: string }).code;
      if (attempt >= 2 || !['40001', '40P01'].includes(code || '')) {
        throw error;
      }
    }
  }
}
const links = {
  notas: ['note_attachments', 'note_id'],
  grupos: ['group_note_attachments', 'note_id'],
  perfiles: ['profile_attachments', 'user_id'],
} as const;
async function insertLink(
  c: PoolClient,
  source: Source,
  target: string,
  attachment: string,
  position: number
) {
  const [table, column] = links[source];
  await c.query(
    `INSERT INTO ${table}(${column},attachment_id,position) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
    [target, attachment, position]
  );
}
export async function linkAttachment(
  pool: Pool,
  source: Source,
  target: string,
  attachment: string,
  position: number
) {
  const c = await pool.connect();
  try {
    await tx(c, async () => {
      await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
      await insertLink(c, source, target, attachment, position);
    });
  } finally {
    c.release();
  }
}
export async function runBackfill(
  pool: Pool,
  root: string,
  origins: string[],
  budget: Budget,
  clock: Clock = () => new Date(),
  after: (phase: Phase) => Promise<void> = async () => {},
  decisions: Decision[] = []
): Promise<{ transiciones_decision_operador: number; omitidos_borrado_en_curso: number }> {
  const c = await pool.connect();
  const summary = { transiciones_decision_operador: 0, omitidos_borrado_en_curso: 0 };
  try {
    await c.query('SELECT pg_advisory_lock(10010,1)');
    const refs = await tx(c, () => readLegacyRefs(c));
    const inventory = await scanInventory(
      root,
      refs,
      origins,
      () => false,
      await managedStoragePaths(c)
    );
    const snapshot = (await c.query('SELECT * FROM attachment_inventory ORDER BY physical_id'))
      .rows;
    const seeded = snapshot.length > 0;
    if (inventory.objects.some(o => o.changed)) {
      throw new Error('inventario_cambiado');
    }
    if (seeded) {
      const stored = snapshot
        .map(r =>
          objectDecisionId({
            physicalId: r.physical_id,
            paths: r.paths,
            bytes: Number(r.bytes),
            fingerprint: r.fingerprint,
            category: r.category,
          })
        )
        .sort();
      const current = inventory.objects.map(objectDecisionId).sort();
      if (JSON.stringify(stored) !== JSON.stringify(current)) {
        throw new Error('inventario_cambiado');
      }
    }
    const recorded = await persistedDecisions(c);
    const selected = mergeDecisions(recorded, decisions);
    const selection = selectDecisions(inventory, selected);
    if (!capacity(inventory, budget, selection.approved).fits) {
      throw new Error('capacidad');
    }
    const already = new Set(recorded.map(decisionKey));
    await tx(c, async () => {
      await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
      await c.query('UPDATE attachment_budget SET max_bytes=$1,reserve_bytes=$2', [
        budget.maxBytes,
        budget.reserveBytes,
      ]);
      if (!seeded) {
        for (const o of inventory.objects) {
          await c.query(
            `INSERT INTO attachment_inventory(physical_id,paths,bytes,fingerprint,category,inspection,updated_at)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [o.physicalId, o.paths, o.bytes, o.fingerprint, o.category, o.inspection, clock()]
          );
        }
        for (const r of inventory.refs) {
          await c.query(
            `INSERT INTO attachment_legacy_refs(source,target_id,position,owner_id,raw_ref,inventory_id,category)
            SELECT $1,$2,$3,$4,$5,id,$7 FROM attachment_inventory WHERE physical_id=$6`,
            [r.source, r.target, r.position, r.owner, r.raw, r.physicalId, r.category]
          );
        }
      } else {
        const stored = (
          await c.query(
            'SELECT source,target_id::text AS target,owner_id::text AS owner,position,raw_ref AS raw FROM attachment_legacy_refs ORDER BY source,target_id,position'
          )
        ).rows;
        const order = (
          a: { source: string; target: string; position: number },
          b: { source: string; target: string; position: number }
        ) =>
          a.source.localeCompare(b.source) ||
          a.target.localeCompare(b.target) ||
          a.position - b.position;
        const normalized = (rows: typeof refs) =>
          rows.sort(order).map(r => [r.source, r.target, r.owner, r.position, r.raw]);
        if (JSON.stringify(normalized(stored)) !== JSON.stringify(normalized(refs))) {
          throw new Error('referencias_cambiadas');
        }
      }
    });
    if (!seeded) {
      await after('discovered');
    }
    const rows = (await c.query('SELECT * FROM attachment_inventory ORDER BY id')).rows;
    for (const row of rows) {
      const current = inventory.objects.find(o => o.physicalId === row.physical_id);
      const original: DiskObject = current || {
        physicalId: row.physical_id,
        paths: row.paths,
        bytes: Number(row.bytes),
        fingerprint: row.fingerprint,
        category: 'missing',
        inspection: null,
        references: [],
        ambiguous: true,
        changed: true,
      };
      const pending = (
        await c.query('SELECT state FROM attachments WHERE inventory_id=$1', [row.id])
      ).rows[0];
      if (pending && ['deletion_pending', 'deleted'].includes(pending.state)) {
        await tx(c, async () => {
          await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
          await c.query(
            "UPDATE attachment_inventory SET skip_reason='borrado_en_curso' WHERE id=$1",
            [row.id]
          );
        });
        summary.omitidos_borrado_en_curso++;
        continue;
      }
      let changed = original.changed || original.fingerprint !== row.fingerprint;
      if (row.category === 'regular' && row.fingerprint) {
        try {
          const read = await readRegular(root, row.paths[0]);
          changed ||=
            read.changed ||
            read.fingerprint !== row.fingerprint ||
            read.physicalId !== row.physical_id;
        } catch {
          changed = true;
        }
      }
      if (changed) {
        throw new Error('inventario_cambiado');
      }
      const refsFor = original.references;
      const overNote = refsFor.some(r => {
        const related = inventory.refs.filter(x => x.source === r.source && x.target === r.target);
        return new Set(related.map(x => x.physicalId)).size > (r.source === 'perfiles' ? 1 : 10);
      });
      const image = original.inspection;
      const valid =
        !selection.touched.has(original.physicalId) &&
        !changed &&
        !original.ambiguous &&
        original.category === 'regular' &&
        refsFor.length > 0 &&
        !overNote &&
        image &&
        ['jpeg', 'png', 'webp', 'gif'].includes(image.category) &&
        !image.overInput &&
        !image.overPixels &&
        !image.overDimension &&
        !image.overOutput;
      let phase: Phase = row.phase;
      const persist = async (next: Phase, work: () => Promise<void | boolean>) => {
        if (row.category === 'regular' && row.fingerprint) {
          try {
            const fresh = await readRegular(root, row.paths[0]);
            if (
              fresh.changed ||
              fresh.physicalId !== row.physical_id ||
              fresh.fingerprint !== row.fingerprint
            ) {
              throw new Error();
            }
          } catch {
            throw new Error('inventario_cambiado');
          }
        }
        const advanced = await tx(c, async () => {
          await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
          if ((await work()) === false) {
            return false;
          }
          await c.query('UPDATE attachment_inventory SET phase=$1,updated_at=$2 WHERE id=$3', [
            next,
            clock(),
            row.id,
          ]);
          return true;
        });
        if (advanced) {
          phase = next;
          await after(next);
        }
      };
      if (!valid) {
        const reason = selection.approved.has(original.physicalId)
          ? 'decision_operador'
          : selection.touched.has(original.physicalId)
            ? 'decision_parcial'
            : 'datos_no_admitidos';
        const pendingDecisions = selected.filter(
          d =>
            selection.targets.get(decisionKey(d)) === original.physicalId &&
            !already.has(decisionKey(d))
        );
        let applied = 0,
          skipped = false;
        if (phase !== 'quarantined' || row.reason !== reason || pendingDecisions.length) {
          await persist('quarantined', async () => {
            applied = 0;
            skipped = false;
            const state = (
              await c.query('SELECT state FROM attachments WHERE inventory_id=$1 FOR UPDATE', [
                row.id,
              ])
            ).rows[0]?.state;
            if (state && ['deletion_pending', 'deleted'].includes(state)) {
              await c.query(
                "UPDATE attachment_inventory SET skip_reason='borrado_en_curso' WHERE id=$1",
                [row.id]
              );
              skipped = true;
              return false;
            }
            for (const [table] of Object.values(links)) {
              await c.query(
                `DELETE FROM ${table} WHERE attachment_id IN (SELECT id FROM attachments WHERE inventory_id=$1)`,
                [row.id]
              );
            }
            await c.query(
              `INSERT INTO attachments(inventory_id,state,created_at,updated_at) VALUES($1,'quarantine',$2,$2)
            ON CONFLICT(inventory_id) DO UPDATE SET state='quarantine',updated_at=$2`,
              [row.id, clock()]
            );
            await c.query(
              'UPDATE attachment_inventory SET reason=$1,skip_reason=NULL WHERE id=$2',
              [reason, row.id]
            );
            for (const d of pendingDecisions) {
              const r = await c.query(
                `INSERT INTO attachment_quarantine_decisions(target_kind,target_key,inventory_id,action,applied_at)
              VALUES($1,$2,$3,'cuarentena',$4) ON CONFLICT DO NOTHING`,
                [d.tipo, d.id, row.id, clock()]
              );
              applied += r.rowCount || 0;
            }
          });
        }
        if (skipped) {
          summary.omitidos_borrado_en_curso++;
        }
        summary.transiciones_decision_operador += applied;
        continue;
      }
      if (phase === 'quarantined') {
        continue;
      }
      if (phase === 'discovered') {
        await persist('inspected', async () => {
          await c.query('UPDATE attachment_inventory SET inspection=$1 WHERE id=$2', [
            image,
            row.id,
          ]);
        });
      }
      if (phase === 'inspected') {
        await persist('registered', async () => {
          const ref = refsFor[0],
            group = ref.source === 'grupos',
            column = group ? 'group_id' : 'user_id';
          const scope = (
            await c.query(
              `INSERT INTO attachment_scopes(kind,${column}) VALUES($1,$2)
          ON CONFLICT(${column}) DO UPDATE SET ${column}=EXCLUDED.${column} RETURNING id`,
              [group ? 'group' : 'personal', ref.owner]
            )
          ).rows[0].id;
          await c.query(
            `INSERT INTO attachments(inventory_id,scope_id,bytes,format,width,height,state,created_at,updated_at)
          VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$7) ON CONFLICT(inventory_id) DO NOTHING`,
            [
              row.id,
              scope,
              image!.outputBytes,
              image!.category,
              image!.width,
              image!.height,
              clock(),
            ]
          );
        });
      }
      if (phase === 'registered') {
        await persist('associated', async () => {
          const attachment = (
            await c.query('SELECT id FROM attachments WHERE inventory_id=$1', [row.id])
          ).rows[0].id;
          const targets = [
            ...new Map(refsFor.map(r => [r.source + ':' + r.target, r])).values(),
          ].sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
          for (const r of targets) {
            const order = (
              await c.query(
                `SELECT inventory_id FROM attachment_legacy_refs WHERE source=$1 AND target_id=$2
            GROUP BY inventory_id ORDER BY min(position),inventory_id`,
                [r.source, r.target]
              )
            ).rows;
            const position = order.findIndex(x => x.inventory_id === row.id);
            await insertLink(c, r.source, r.target, attachment, position);
          }
        });
      }
    }
    return summary;
  } finally {
    await c.query('SELECT pg_advisory_unlock(10010,1)').catch(() => undefined);
    c.release();
  }
}
