import { lockPrincipals } from '../services/groupLocks';
import { Pool, PoolClient } from 'pg';
import { randomUUID } from 'crypto';
import { readBudget } from './budget';
export type Target = { kind: 'personal' | 'group' | 'profile'; id?: string; groupId?: string };
export class AttachmentError extends Error {
  constructor(
    public code: string,
    public status = 400
  ) {
    super(code);
  }
}
export const references = `SELECT attachment_id FROM note_attachments UNION ALL
 SELECT attachment_id FROM group_note_attachments UNION ALL SELECT attachment_id FROM profile_attachments`;
export async function lockStorage(c: PoolClient, scopes?: string[]) {
  await c.query('SELECT singleton FROM attachment_budget WHERE singleton FOR UPDATE');
  await c.query(
    `SELECT id FROM attachment_scopes ${scopes ? 'WHERE id=ANY($1::uuid[])' : ''} ORDER BY id FOR UPDATE`,
    scopes ? [scopes] : []
  );
}
/**
 * Quita los ámbitos que se quedan sin dueño y sin nada que los use. Los que aún tienen registro de
 * imágenes se conservan: el borrado pendiente de sus ficheros los necesita.
 */
export async function dropEmptyScopes(c: PoolClient, scopes: string[]) {
  await c.query(
    `DELETE FROM attachment_scopes s WHERE s.id=ANY($1::uuid[])
      AND s.user_id IS NULL AND s.group_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM attachments WHERE scope_id=s.id)
      AND NOT EXISTS(SELECT 1 FROM attachment_reservations WHERE scope_id=s.id)
      AND NOT EXISTS(SELECT 1 FROM file_deletion_jobs WHERE scope_id=s.id)`,
    [scopes]
  );
}
export async function enqueueUnreferenced(c: PoolClient, ids: string[], now: Date) {
  for (const id of [...new Set(ids)].sort()) {
    const a = (await c.query('SELECT * FROM attachments WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!a || a.state === 'deleted') {
      continue;
    }
    if (
      (await c.query(`SELECT 1 FROM (${references}) r WHERE attachment_id=$1 LIMIT 1`, [id]))
        .rowCount
    ) {
      continue;
    }
    await c.query("UPDATE attachments SET state='deletion_pending',updated_at=$2 WHERE id=$1", [
      id,
      now,
    ]);
    await c.query(
      `INSERT INTO file_deletion_jobs(attachment_id,scope_id,next_run,updated_at)
   VALUES($1,$2,$3,$3) ON CONFLICT(attachment_id) DO NOTHING`,
      [id, a.scope_id, now]
    );
  }
}
const links = {
  personal: ['note_attachments', 'note_id'],
  group: ['group_note_attachments', 'note_id'],
  profile: ['profile_attachments', 'user_id'],
} as const;
export async function unlinkTargets(c: PoolClient, kind: Target['kind'], ids: string[], now: Date) {
  const [table, key] = links[kind];
  const removed = await c.query(
    `DELETE FROM ${table} WHERE ${key}=ANY($1::uuid[]) RETURNING attachment_id`,
    [ids]
  );
  await enqueueUnreferenced(
    c,
    removed.rows.map(r => r.attachment_id),
    now
  );
}
export class AttachmentRepository {
  constructor(
    public db: Pool,
    private env: NodeJS.ProcessEnv,
    public now: () => Date,
    private free: () => Promise<bigint>
  ) {}
  async tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const c = await this.db.connect();
      try {
        await c.query('BEGIN');
        await c.query("SET LOCAL lock_timeout='3s'");
        const out = await work(c);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK');
        if (attempt < 2 && ['40001', '40P01'].includes((e as { code: string }).code)) {
          continue;
        }
        throw e;
      } finally {
        c.release();
      }
    }
  }
  async target(c: PoolClient, actor: string, t: Target) {
    const kind = t.kind === 'group' ? 'group' : 'personal';
    const owner = kind === 'group' ? t.groupId : actor;
    if (!owner) {
      throw new AttachmentError('ATTACHMENT_DENIED', 404);
    }
    const p = await lockPrincipals(c, [actor], kind === 'group' ? [owner] : []);
    if (p.users.length !== 1 || (kind === 'group' && p.groups.length !== 1)) {
      throw new AttachmentError('ATTACHMENT_DENIED', 404);
    }
    let role = 'owner';
    if (kind === 'group') {
      const m = (
        await c.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [
          owner,
          actor,
        ])
      ).rows[0];
      if (!m) {
        throw new AttachmentError('ATTACHMENT_DENIED', 404);
      }
      role = m.role;
    }
    await c.query('SELECT singleton FROM attachment_budget WHERE singleton FOR UPDATE');
    const column = kind === 'group' ? 'group_id' : 'user_id';
    await c.query(
      `INSERT INTO attachment_scopes(kind,${column}) VALUES($1,$2) ON CONFLICT(${column}) DO NOTHING`,
      [kind, owner]
    );
    const scope = (
      await c.query(`SELECT * FROM attachment_scopes WHERE ${column}=$1 FOR UPDATE`, [owner])
    ).rows[0];
    if (t.id && t.kind !== 'profile') {
      const table = t.kind === 'group' ? 'group_notes' : 'notes';
      const n = (await c.query(`SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`, [t.id])).rows[0];
      if (
        !n ||
        (kind === 'personal' && (n.user_id !== actor || n.is_deleted)) ||
        (kind === 'group' &&
          (n.group_id !== owner || (n.user_id !== actor && !['owner', 'admin'].includes(role))))
      ) {
        throw new AttachmentError('ATTACHMENT_DENIED', 404);
      }
    }
    return scope;
  }
  async reserve(actor: string, t: Target, id: string = randomUUID()) {
    let b;
    try {
      b = readBudget(this.env);
    } catch {
      throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
    }
    return this.tx(async c => {
      const s = await this.target(c, actor, t),
        now = this.now();
      const use = (await c.query('SELECT * FROM attachment_scope_usage WHERE id=$1', [s.id]))
        .rows[0];
      const physical = (await c.query('SELECT * FROM attachment_storage_usage')).rows[0];
      const required =
        BigInt(physical.original_bytes) +
        BigInt(physical.canonical_bytes) +
        BigInt(physical.reserved_bytes) +
        20971520n;
      const backup = b.backupSameDevice ? required + BigInt(b.backupDbBytes) : 0n;
      if (
        BigInt(use.bytes) + 10485760n > BigInt(use.quota) ||
        required + backup > BigInt(b.maxBytes) ||
        (await this.free()) < BigInt(b.reserveBytes) + 20971520n + backup
      ) {
        throw new AttachmentError('ATTACHMENT_QUOTA', 409);
      }
      const held = (
        await c.query(
          `SELECT a.uploader_id FROM attachment_reservations r JOIN attachments a ON a.id=r.attachment_id WHERE r.state='held'`
        )
      ).rows;
      if (held.length >= 8 || held.some(r => r.uploader_id === actor)) {
        throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
      }
      await c.query('UPDATE attachment_budget SET max_bytes=$1,reserve_bytes=$2 WHERE singleton', [
        b.maxBytes,
        b.reserveBytes,
      ]);
      const a = (
        await c.query(
          `INSERT INTO attachments(id,object_key,scope_id,uploader_id,state,created_at,updated_at)
    VALUES($1,$2,$3,$4,'reserved',$5,$5) RETURNING *`,
          [id, randomUUID(), s.id, actor, now]
        )
      ).rows[0];
      await c.query(
        'INSERT INTO attachment_reservations(attachment_id,scope_id,lease_until,updated_at) VALUES($1,$2,$3,$4)',
        [a.id, s.id, new Date(+now + 60000), now]
      );
      return a;
    });
  }
  async addLocked(c: PoolClient, actor: string, t: Target, id: string) {
    const s = await this.target(c, actor, t),
      now = this.now();
    const a = (await c.query('SELECT * FROM attachments WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!a || a.scope_id !== s.id || (a.state === 'pending' && a.uploader_id !== actor)) {
      throw new AttachmentError('ATTACHMENT_DENIED', 404);
    }
    if (
      !a.canonical_ready ||
      !['pending', 'active'].includes(a.state) ||
      (a.state === 'pending' && (!a.pending_expires_at || +a.pending_expires_at <= +now))
    ) {
      throw new AttachmentError('ATTACHMENT_EXPIRED', 409);
    }
    const [table, key] = links[t.kind],
      context = t.kind === 'profile' ? actor : t.id;
    if (!context) {
      throw new AttachmentError('ATTACHMENT_DENIED', 404);
    }
    const existing = (
      await c.query(
        `SELECT attachment_id,position FROM ${table} WHERE ${key}=$1 ORDER BY position`,
        [context]
      )
    ).rows;
    if (existing.some(r => r.attachment_id === id)) {
      return;
    }
    if (t.kind === 'profile') {
      await unlinkTargets(c, 'profile', [actor], now);
    } else if (existing.length >= 10) {
      throw new AttachmentError('ATTACHMENT_LIMIT', 409);
    }
    const used = new Set(existing.map(r => r.position));
    let position = 0;
    if (t.kind !== 'profile') {
      while (used.has(position)) {
        position++;
      }
    }
    await c.query(`INSERT INTO ${table}(${key},attachment_id,position) VALUES($1,$2,$3)`, [
      context,
      id,
      position,
    ]);
    await c.query("UPDATE attachments SET state='active',updated_at=$2 WHERE id=$1", [id, now]);
  }
  async add(actor: string, t: Target, id: string) {
    return this.tx(c => this.addLocked(c, actor, t, id));
  }
  async remove(actor: string, t: Target, id: string) {
    return this.tx(async c => {
      await this.target(c, actor, t);
      const [table, key] = links[t.kind],
        context = t.kind === 'profile' ? actor : t.id;
      const r = await c.query(
        `DELETE FROM ${table} WHERE ${key}=$1 AND attachment_id=$2 RETURNING attachment_id`,
        [context, id]
      );
      if (!r.rowCount) {
        throw new AttachmentError('ATTACHMENT_DENIED', 404);
      }
      await enqueueUnreferenced(c, [id], this.now());
    });
  }
  async discard(actor: string, id: string) {
    return this.tx(async c => {
      const scopes = (await c.query('SELECT scope_id FROM attachments WHERE id=$1', [id])).rows.map(
        r => r.scope_id
      );
      await lockStorage(c, scopes);
      const a = (await c.query('SELECT * FROM attachments WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!a || a.uploader_id !== actor || a.state !== 'pending') {
        throw new AttachmentError('ATTACHMENT_DENIED', 404);
      }
      if (
        (await c.query(`SELECT 1 FROM (${references}) r WHERE attachment_id=$1`, [id])).rowCount
      ) {
        throw new AttachmentError('ATTACHMENT_DENIED', 404);
      }
      await enqueueUnreferenced(c, [id], this.now());
    });
  }
}
