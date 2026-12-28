import { Pool } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
export async function finalizeLegacy(pool: Pool): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='3s'");
    await c.query("SET LOCAL statement_timeout='30s'");
    await c.query(
      'LOCK TABLE users,notes,group_notes,attachment_legacy_refs,attachment_inventory,attachments,auth_sessions,auth_reset_digests IN SHARE ROW EXCLUSIVE MODE'
    );
    const bad = Number(
      (
        await c.query(`WITH current_refs AS (
  SELECT 'notas' source,n.id target,(x.ord-1)::int position,x.raw FROM notes n CROSS JOIN LATERAL unnest(n.images) WITH ORDINALITY x(raw,ord)
  UNION ALL SELECT 'grupos',n.id,(x.ord-1)::int,x.raw FROM group_notes n CROSS JOIN LATERAL unnest(n.images) WITH ORDINALITY x(raw,ord)
  UNION ALL SELECT 'perfiles',id,0,profile_image FROM users WHERE profile_image IS NOT NULL AND profile_image<>'')
  SELECT count(*)::text n FROM current_refs x LEFT JOIN attachment_legacy_refs r ON r.source=x.source AND r.target_id=x.target AND r.position=x.position AND r.raw_ref IS NOT DISTINCT FROM x.raw
  LEFT JOIN attachment_inventory i ON i.id=r.inventory_id LEFT JOIN attachments a ON a.inventory_id=i.id
  WHERE r.inventory_id IS NULL OR NOT coalesce((
   (i.phase='quarantined' AND i.reason='decision_operador' AND a.state='quarantine'
    AND EXISTS(SELECT 1 FROM attachment_quarantine_decisions d WHERE d.inventory_id=i.id AND d.reason='decision_operador')
    AND NOT EXISTS(SELECT 1 FROM note_attachments l WHERE l.attachment_id=a.id)
    AND NOT EXISTS(SELECT 1 FROM group_note_attachments l WHERE l.attachment_id=a.id)
    AND NOT EXISTS(SELECT 1 FROM profile_attachments l WHERE l.attachment_id=a.id))
   OR (i.phase='associated' AND a.canonical_ready AND a.state='active' AND
    CASE x.source WHEN 'notas' THEN EXISTS(SELECT 1 FROM note_attachments l WHERE l.note_id=x.target AND l.attachment_id=a.id)
    WHEN 'grupos' THEN EXISTS(SELECT 1 FROM group_note_attachments l WHERE l.note_id=x.target AND l.attachment_id=a.id)
    ELSE EXISTS(SELECT 1 FROM profile_attachments l WHERE l.user_id=x.target AND l.attachment_id=a.id) END)),false)`)
      ).rows[0].n
    );
    if (bad) {
      throw new Error('reconciliacion_pendiente');
    }
    await c.query(
      'UPDATE notes SET images=ARRAY[]::text[] WHERE cardinality(images)>0; UPDATE group_notes SET images=ARRAY[]::text[] WHERE cardinality(images)>0; UPDATE users SET profile_image=NULL WHERE profile_image IS NOT NULL'
    );
    // Una passkey vale si coincide con su cuenta: las que valían suben con ella, las demás se quedan atrás.
    await c.query(
      'UPDATE passkeys p SET auth_version=u.auth_version+1 FROM users u WHERE u.id=p.user_id AND p.auth_version=u.auth_version'
    );
    await c.query(
      'UPDATE users SET auth_version=auth_version+1; UPDATE auth_sessions SET revoked_at=coalesce(revoked_at,now()); UPDATE auth_reset_digests SET invalidated_at=coalesce(invalidated_at,now())'
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
if (require.main === module) {
  void (async () => {
    let pool: Pool | undefined;
    try {
      if (process.env.B_ATTACHMENTS_CUTOVER !== 'writes-stopped') {
        throw new Error('pausa_requerida');
      }
      pool = new Pool(buildClientConfig());
      await finalizeLegacy(pool);
      process.stdout.write('finalizacion_completada\n');
    } catch {
      process.stderr.write('finalizacion_bloqueada\n');
      process.exitCode = 2;
    } finally {
      await pool?.end();
    }
  })();
}
