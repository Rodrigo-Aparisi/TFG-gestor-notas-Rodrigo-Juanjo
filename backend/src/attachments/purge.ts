import { PoolClient } from 'pg';
import { enqueueUnreferenced, unlinkTargets } from './repository';
export async function purgeTargets(
  c: PoolClient,
  now: Date,
  targets: { personal?: string[]; group?: string[]; profile?: string[] },
  scopes: string[] = [],
  uploader: string | null = null
) {
  const personal = targets.personal ?? [],
    group = targets.group ?? [],
    profile = targets.profile ?? [];
  const notes = (
    await c.query<{ id: string; kind: 'personal' | 'group' }>(
      `
    SELECT id,'personal' AS kind FROM notes WHERE id=ANY($1::uuid[])
    UNION ALL SELECT id,'group' AS kind FROM group_notes WHERE id=ANY($2::uuid[]) OR user_id=$3
    ORDER BY id,kind`,
      [personal, group, uploader]
    )
  ).rows;
  for (const n of notes) {
    await c.query(
      `SELECT id FROM ${n.kind === 'personal' ? 'notes' : 'group_notes'} WHERE id=$1 FOR UPDATE`,
      [n.id]
    );
  }
  const ids = (
    await c.query<{ id: string }>(
      `SELECT id FROM attachments WHERE scope_id=ANY($1::uuid[]) OR uploader_id=$5
    OR id IN(SELECT attachment_id FROM note_attachments WHERE note_id=ANY($2::uuid[])
      UNION SELECT attachment_id FROM group_note_attachments WHERE note_id=ANY($3::uuid[])
      UNION SELECT attachment_id FROM profile_attachments WHERE user_id=ANY($4::uuid[])) ORDER BY id FOR UPDATE`,
      [scopes, personal, group, profile, uploader]
    )
  ).rows.map(r => r.id);
  await c.query(
    'SELECT attachment_id FROM attachment_reservations WHERE attachment_id=ANY($1::uuid[]) ORDER BY attachment_id FOR UPDATE',
    [ids]
  );
  await c.query(
    'SELECT attachment_id FROM file_deletion_jobs WHERE attachment_id=ANY($1::uuid[]) ORDER BY attachment_id FOR UPDATE',
    [ids]
  );
  await unlinkTargets(c, 'personal', personal, now);
  await unlinkTargets(c, 'group', group, now);
  await unlinkTargets(c, 'profile', profile, now);
  // Incluye pendientes y reservas del ámbito que desaparece, además de enlaces retirados.
  const scoped = (
    await c.query('SELECT id FROM attachments WHERE scope_id=ANY($1::uuid[]) ORDER BY id', [scopes])
  ).rows.map(r => r.id);
  await enqueueUnreferenced(c, scoped, now);
}
