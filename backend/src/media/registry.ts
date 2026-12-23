import { Pool, PoolClient } from 'pg';
export type MediaKind = 'notes' | 'group-notes' | 'profiles' | 'pending';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface MediaRow {
  id: string;
  object_key: string;
  bytes: string;
  format: 'jpeg' | 'png' | 'webp';
  width: number;
  height: number;
  position: number;
}
export interface MediaDescriptor {
  id: string;
  width: number;
  height: number;
  type: string;
  url: string;
}
const permission: Record<MediaKind, string> = {
  notes: `JOIN note_attachments l ON l.attachment_id=a.id JOIN notes n ON n.id=l.note_id
    WHERE n.id=$2 AND a.state='active' AND s.kind='personal' AND s.user_id=n.user_id
    AND (n.user_id=$1 OR (NOT n.is_deleted AND EXISTS(SELECT 1 FROM shared_notes sn
      WHERE sn.note_id=n.id AND sn.shared_with_id=$1 AND sn.include_images IS TRUE)))`,
  'group-notes': `JOIN group_note_attachments l ON l.attachment_id=a.id JOIN group_notes n ON n.id=l.note_id
    WHERE n.id=$2 AND a.state='active' AND s.kind='group' AND s.group_id=n.group_id
    AND EXISTS(SELECT 1 FROM group_members m WHERE m.group_id=n.group_id AND m.user_id=$1)`,
  profiles: `JOIN profile_attachments l ON l.attachment_id=a.id
    WHERE l.user_id=$2 AND a.state='active' AND s.kind='personal' AND s.user_id=l.user_id
    AND (l.user_id=$1 OR EXISTS(SELECT 1 FROM shared_notes sn JOIN notes n ON n.id=sn.note_id
      WHERE NOT n.is_deleted AND ((n.user_id=$1 AND sn.shared_with_id=l.user_id)
        OR (n.user_id=l.user_id AND sn.shared_with_id=$1)))
      OR EXISTS(SELECT 1 FROM group_members x JOIN group_members y ON y.group_id=x.group_id
        WHERE x.user_id=$1 AND y.user_id=l.user_id))`,
  pending: `CROSS JOIN (SELECT 0 AS position) l WHERE a.id=$2 AND a.state='pending'
    AND a.uploader_id=$1 AND a.pending_expires_at>$3::timestamptz
    AND ((s.kind='personal' AND s.user_id=$1) OR (s.kind='group' AND EXISTS(
      SELECT 1 FROM group_members m WHERE m.group_id=s.group_id AND m.user_id=$1)))`,
};
export async function visibleAttachments(
  db: Pool | PoolClient,
  user: string,
  kind: MediaKind,
  context: string,
  now: Date
): Promise<MediaRow[]> {
  if (!uuid.test(user) || !uuid.test(context)) {
    return [];
  }
  return (
    await db.query<MediaRow>(
      `SELECT a.id,a.object_key,a.bytes,a.format,a.width,a.height,l.position
    FROM attachments a JOIN attachment_scopes s ON s.id=a.scope_id ${permission[kind]}
    AND a.canonical_ready AND a.format IN ('jpeg','png','webp') AND a.width>0 AND a.height>0
    AND a.bytes BETWEEN 1 AND 10485760 AND $3::timestamptz IS NOT NULL
    ORDER BY l.position,a.id`,
      [user, context, now]
    )
  ).rows;
}
export function descriptor(kind: MediaKind, context: string, a: MediaRow): MediaDescriptor {
  return {
    id: a.id,
    width: a.width,
    height: a.height,
    type: 'image/' + a.format,
    url: `/api/media/${kind}/${context}/attachments/${a.id}`,
  };
}
