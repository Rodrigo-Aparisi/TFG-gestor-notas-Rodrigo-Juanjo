import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import { NotFoundError } from '../errors/AppError';
import { sessionClock } from '../services/sessionCredentials';
import type { NoteNow } from './decide';
import { decidedBy } from './groupNotes';

export const DONE_DAYS = 30;
export const MAX_DONE = 50;
type Db = Pick<Pool | PoolClient, 'query'>;

export interface ListedProposal {
  id: string;
  kind: 'note' | 'change' | 'reminder';
  state: 'waiting' | 'accepted' | 'rejected' | 'undone';
  /** `level`: lo hizo el asistente sin preguntar. `null` mientras espera. */
  decidedBy: 'person' | 'level' | null;
  /** Quién la hizo. El de una persona es su nombre de ahora; el de un asistente, el de su llave. */
  by: 'assistant' | 'person';
  name: string;
  reason: string | null;
  title: string;
  /** En un recordatorio, su descripción. */
  content: string | null;
  /**
   * El texto del que partió; una vez aceptado, el que se sustituyó. Solo en los cambios.
   * Sin `read`, la nota ya había cambiado al pedirlo y ese texto no es el que leyó el asistente.
   */
  base: (Omit<NoteNow, 'id'> & { read: boolean }) | null;
  /** La nota como está ahora. Su texto solo viene en los cambios que esperan. */
  note: (Omit<NoteNow, 'content'> & { content: string | null; trashed: boolean }) | null;
  folder: { id: number; name: string } | null;
  /** El grupo de la nota, si es de uno, y quién decidió si no fue quien la lee. */
  group: { id: string; name: string } | null;
  decider: string | null;
  reminder: { id: string | null; dateTime: Date; hasTime: boolean } | null;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  undoable: boolean;
}

const LISTED = `SELECT p.id,p.kind,p.state,p.decided_by AS "decidedBy",p.reason,p.title,p.content,
  CASE WHEN p.author_id IS NULL THEN 'assistant' ELSE 'person' END AS by,
  COALESCE(p.key_name,a.username) AS name,
  CASE WHEN p.kind='change' THEN jsonb_build_object('title',p.base_title,'content',p.base_content,
    'version',p.base_version,'read',p.base_read) END AS base,
  CASE WHEN n.id IS NOT NULL THEN jsonb_build_object('id',n.id,'title',n.title,'version',n.version,
    'content',CASE WHEN p.kind='change' AND p.state='waiting' THEN COALESCE(n.content,'') END,
    'trashed',n.trashed) END AS note,
  CASE WHEN g.id IS NOT NULL THEN jsonb_build_object('id',g.id,'name',g.name) END AS folder,
  CASE WHEN ug.id IS NOT NULL THEN jsonb_build_object('id',ug.id,'name',ug.name) END AS "group",
  CASE WHEN ug.id IS NOT NULL AND p.state<>'waiting' AND p.decider_id IS DISTINCT FROM $1
    THEN COALESCE(d.username,'Cuenta eliminada') END AS decider,
  p.remind_at,p.has_time,p.reminder_id,
  p.created_at AS "createdAt",p.expires_at AS "expiresAt",p.decided_at AS "decidedAt",
  p.state='accepted' AND CASE p.kind
    WHEN 'reminder' THEN COALESCE(r.updated_at::timestamptz=p.result_at,false)
    ELSE COALESCE(NOT n.trashed AND n.version=p.result_version AND (p.kind='change'
      OR NOT EXISTS(SELECT 1 FROM shared_notes s WHERE s.note_id=n.id)),false) END AS undoable
  FROM proposals p LEFT JOIN LATERAL (
    SELECT id,title,content,version,is_deleted IS NOT FALSE AS trashed,NULL::uuid AS group_id
      FROM notes WHERE id=p.note_id
    UNION ALL SELECT id,title,content,version,false,group_id FROM group_notes
      WHERE id=p.group_note_id) n ON true
  LEFT JOIN user_groups ug ON ug.id=n.group_id LEFT JOIN users d ON d.id=p.decider_id
  LEFT JOIN note_groups g ON g.id=p.folder_id
  LEFT JOIN reminders r ON r.id=p.reminder_id LEFT JOIN users a ON a.id=p.author_id
  WHERE ${decidedBy('$1')}`;

type Row = Omit<ListedProposal, 'reminder'> & {
  remind_at: Date | null;
  has_time: boolean | null;
  reminder_id: string | null;
};
const listed = ({ remind_at, has_time, reminder_id, ...row }: Row): ListedProposal => ({
  ...row,
  reminder: remind_at && { id: reminder_id, dateTime: remind_at, hasTime: has_time! },
});

/** Las que esperan, de la más antigua a la más nueva, y lo aceptado o hecho hace poco, al revés. */
export async function listProposals(userId: string, db: Db = pool) {
  const now = sessionClock.now();
  const waiting = await db.query<Row>(
    `${LISTED} AND p.state='waiting' AND p.expires_at>$2 ORDER BY p.created_at,p.id`,
    [userId, now]
  );
  const done = await db.query<Row>(
    `${LISTED} AND p.state IN ('accepted','undone') AND p.decided_at>$2
    ORDER BY p.decided_at DESC,p.id LIMIT ${MAX_DONE}`,
    [userId, new Date(+now - DONE_DAYS * 86_400_000)]
  );
  return { waiting: waiting.rows.map(listed), done: done.rows.map(listed) };
}

export async function readProposal(
  userId: string,
  id: string,
  db: Db = pool
): Promise<ListedProposal> {
  const { rows } = await db.query<Row>(`${LISTED} AND p.id=$2`, [userId, id]);
  if (!rows[0]) {
    throw new NotFoundError('Esta propuesta ya no está', 'PROPOSAL_NOT_FOUND');
  }
  return listed(rows[0]);
}

/** Cada día: fuera las que caducaron sin decidir y lo decidido hace más de treinta días. */
export async function pruneProposals(db: Db, now: Date): Promise<number> {
  const result = await db.query(
    `DELETE FROM proposals WHERE CASE WHEN state='waiting' THEN expires_at<=$1
      ELSE decided_at<=$2 END`,
    [now, new Date(+now - DONE_DAYS * 86_400_000)]
  );
  return result.rowCount ?? 0;
}
