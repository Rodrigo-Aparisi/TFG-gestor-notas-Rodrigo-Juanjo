import { ClientBase } from 'pg';
import { Decision } from '../attachments/decisions';
import { LegacyRef } from '../attachments/inventory';
export const requiredPostTables = [
  'users',
  'notes',
  'group_notes',
  'user_groups',
  'group_members',
  'shared_notes',
  'auth_sessions',
  'auth_refresh_digests',
  'auth_reset_digests',
  'group_invitations',
  'attachment_scopes',
  'attachment_budget',
  'attachment_inventory',
  'attachments',
  'note_attachments',
  'group_note_attachments',
  'profile_attachments',
  'attachment_legacy_refs',
  'attachment_quarantine_decisions',
  'attachment_reservations',
  'file_deletion_jobs',
];
export const postflightKeys = [
  'post_tablas_ausentes',
  'post_decisiones_no_aplicadas',
  'post_cuarentenas_inconsistentes',
  'sesiones_activas',
  'sesiones_revocadas',
  'refresh_digests_vigentes',
  'refresh_digests_consumidos',
];
export async function storedReferences(c: ClientBase): Promise<LegacyRef[]> {
  const r = await c.query<LegacyRef>(
    'SELECT source,target_id::text AS target,owner_id::text AS owner,position,raw_ref AS raw FROM attachment_legacy_refs ORDER BY source,target_id,position LIMIT 100001'
  );
  if (r.rows.length > 100000) {
    throw new Error('limite');
  }
  return r.rows;
}
export async function postflightMetrics(c: ClientBase, planned: Decision[]) {
  const m: Record<string, number | 'no_medido'> = Object.fromEntries(
    postflightKeys.map(k => [k, 'no_medido'])
  );
  let absent = 0;
  for (const t of requiredPostTables) {
    if (!(await c.query('SELECT to_regclass($1) t', [t])).rows[0].t) {
      absent++;
    }
  }
  m.post_tablas_ausentes = absent;
  if (absent) {
    return m;
  }
  const queries: Record<string, string> = {
    sesiones_activas:
      'SELECT count(*)::text n FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NULL AND s.expires_at>now() AND s.auth_version=u.auth_version',
    sesiones_revocadas:
      'SELECT count(*)::text n FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NOT NULL OR s.auth_version<>u.auth_version',
    refresh_digests_vigentes:
      'SELECT count(*)::text n FROM auth_refresh_digests r JOIN auth_sessions s ON s.id=r.session_id JOIN users u ON u.id=s.user_id WHERE r.consumed_at IS NULL AND r.expires_at>now() AND s.revoked_at IS NULL AND s.expires_at>now() AND s.auth_version=u.auth_version',
    refresh_digests_consumidos:
      'SELECT count(*)::text n FROM auth_refresh_digests WHERE consumed_at IS NOT NULL',
    post_cuarentenas_inconsistentes: `SELECT count(*)::text n FROM attachment_quarantine_decisions d
 LEFT JOIN attachment_inventory i ON i.id=d.inventory_id LEFT JOIN attachments a ON a.inventory_id=i.id
 WHERE d.reason IS DISTINCT FROM 'decision_operador' OR i.phase IS DISTINCT FROM 'quarantined'
 OR i.reason IS DISTINCT FROM 'decision_operador' OR a.state IS DISTINCT FROM 'quarantine'
 OR EXISTS(SELECT 1 FROM note_attachments l WHERE l.attachment_id=a.id)
 OR EXISTS(SELECT 1 FROM group_note_attachments l WHERE l.attachment_id=a.id)
 OR EXISTS(SELECT 1 FROM profile_attachments l WHERE l.attachment_id=a.id)`,
  };
  for (const [key, sql] of Object.entries(queries)) {
    m[key] = Number((await c.query(sql)).rows[0].n);
  }
  m.post_decisiones_no_aplicadas = Number(
    (
      await c.query(
        `SELECT count(*)::text n FROM jsonb_to_recordset($1::jsonb) AS p(tipo text,id text,accion text)
 WHERE NOT EXISTS(SELECT 1 FROM attachment_quarantine_decisions d WHERE d.target_kind=p.tipo AND d.target_key=p.id
 AND d.action=p.accion AND d.reason='decision_operador' AND d.applied_at IS NOT NULL)`,
        [JSON.stringify(planned)]
      )
    ).rows[0].n
  );
  return m;
}
