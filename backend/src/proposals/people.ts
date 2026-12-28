import { PoolClient } from 'pg';
import { pool } from '../database';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
} from '../errors/AppError';
import { IMAGE } from '../export/noteFile';
import { enqueueGroupProposal, enqueueProposal, TOLD_IN_GROUP } from '../push/proposals';
import { wakePushWorker } from '../push/worker';
import { lockPrincipals } from '../services/groupLocks';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import { lockNote } from '../utils/noteLocks';
import { projectSharedNote, sharedNoteColumns } from '../utils/sharedNoteProjection';
import type { PersonProposal } from '../validation/schemas/proposal.schema';
import { MAX_PER_HOUR, MAX_WAITING, WAITING_DAYS } from './ask';
import { NoteChangedError } from './decide';
import { DONE_DAYS, MAX_DONE } from './list';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
type NoteColumn = 'note_id' | 'group_note_id';

interface SeenNote {
  id: string;
  title: string;
  content: string | null;
  version: number;
}

interface SharedNote extends SeenNote {
  can_edit: boolean;
  include_images: boolean;
}

/** La nota tal como la ve quien propone. La misma respuesta exista o no, para no decir nada. */
async function seenNote(c: PoolClient, noteId: string, userId: string): Promise<SharedNote> {
  const { rows } = await c.query<SharedNote>(
    `SELECT ${sharedNoteColumns} FROM notes n JOIN shared_notes sn ON sn.note_id=n.id
    JOIN users u ON u.id=sn.owner_id
    WHERE n.id=$1 AND sn.shared_with_id=$2 AND sn.owner_id=n.user_id AND n.is_deleted IS FALSE`,
    [noteId, userId]
  );
  if (!rows[0]) {
    throw new NotFoundError('Nota no encontrada', 'NOTE_NOT_FOUND');
  }
  return rows[0];
}

/** Lo mismo en un grupo: la ven sus miembros. */
async function seenGroupNote(
  c: PoolClient,
  noteId: string,
  userId: string
): Promise<SeenNote & { group_id: string }> {
  const { rows } = await c.query<SeenNote & { group_id: string }>(
    `SELECT n.id,n.title,n.content,n.version,n.group_id
    FROM group_notes n JOIN group_members m ON m.group_id=n.group_id
    WHERE n.id=$1 AND m.user_id=$2`,
    [noteId, userId]
  );
  if (!rows[0]) {
    throw new NotFoundError('Nota no encontrada', 'NOTE_NOT_FOUND');
  }
  return rows[0];
}

const images = (text: string) => (text.match(IMAGE) ?? []).map(mark => mark.toLowerCase());

/** Solo cambia el texto. Una imagen que no esté ya en la nota sería una forma de tantear las ajenas. */
function checkChange(note: SeenNote, title: string, content: string): void {
  const before = note.content ?? '';
  if (title === note.title && content === before) {
    throw new BadRequestError('No has cambiado nada', 'NOTHING_CHANGED');
  }
  if (!title.trim() && !content.trim()) {
    throw new BadRequestError('La nota no puede quedar vacía', 'NOTE_EMPTY');
  }
  const present = new Set(images(before));
  if (images(content).some(mark => !present.has(mark))) {
    throw new BadRequestError('En una propuesta no se pueden poner imágenes', 'IMAGE_NOT_IN_NOTE');
  }
}

/** Veinte envíos por hora y persona: sustituir o retirar no devuelve el turno. */
async function countSent(
  c: PoolClient,
  userId: string,
  column: NoteColumn,
  noteId: string,
  now: Date
): Promise<void> {
  await c.query('DELETE FROM proposal_asks WHERE author_id=$1 AND asked_at<=$2', [
    userId,
    new Date(+now - HOUR_MS),
  ]);
  const { rows } = await c.query<{ hour: number; waiting: number }>(
    `SELECT (SELECT count(*)::int FROM proposal_asks WHERE author_id=$1) AS hour,
      (SELECT count(*)::int FROM proposals WHERE ${column}=$2 AND state='waiting'
        AND expires_at>$3 AND author_id<>$1) AS waiting`,
    [userId, noteId, now]
  );
  if (rows[0].hour >= MAX_PER_HOUR) {
    throw new TooManyRequestsError(
      `Has enviado ${MAX_PER_HOUR} propuestas en la última hora. Prueba más tarde`,
      undefined,
      'TOO_MANY_PROPOSALS'
    );
  }
  if (rows[0].waiting >= MAX_WAITING) {
    throw new ConflictError(
      'Esta nota ya tiene demasiadas propuestas esperando',
      'TOO_MANY_WAITING'
    );
  }
  await c.query('INSERT INTO proposal_asks(author_id,asked_at) VALUES($1,$2)', [userId, now]);
}

interface Place {
  note: SeenNote;
  column: NoteColumn;
  owner: string | null;
  /** La nota de ahora, como la ve quien propone, por si ha cambiado. */
  shown: object;
}

/**
 * Comprueba y guarda lo que alguien propone, con la nota ya bloqueada. La que ya esperaba se
 * sustituye. `owner` es quien decide; en un grupo no hay una sola persona y va vacío.
 */
async function saveChange(
  c: PoolClient,
  userId: string,
  { note, column, owner, shown }: Place,
  { version, title, content, reason }: PersonProposal
): Promise<string> {
  if (note.version !== version) {
    throw new NoteChangedError(shown);
  }
  checkChange(note, title, content);
  const now = sessionClock.now();
  await countSent(c, userId, column, note.id, now);
  await c.query(`DELETE FROM proposals WHERE author_id=$1 AND ${column}=$2 AND state='waiting'`, [
    userId,
    note.id,
  ]);
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO proposals(user_id,author_id,kind,reason,${column},title,content,
      base_title,base_content,base_version,created_at,expires_at)
    VALUES($1,$2,'change',$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      owner,
      userId,
      reason?.trim() || null,
      note.id,
      title,
      content,
      note.title,
      note.content ?? '',
      note.version,
      now,
      new Date(+now + WAITING_DAYS * DAY_MS),
    ]
  );
  return rows[0].id;
}

/** Quien solo puede leer una nota compartida propone cómo dejarla. */
export async function sendProposal(
  userId: string,
  noteId: string,
  change: PersonProposal
): Promise<string> {
  const id = await withTransaction(async c => {
    // Primero sin bloquear: quien no ve la nota no hace esperar a nadie.
    await seenNote(c, noteId, userId);
    const owner = (
      await c.query<{ user_id: string }>('SELECT user_id FROM notes WHERE id=$1', [noteId])
    ).rows[0]?.user_id;
    await lockPrincipals(c, owner ? [userId, owner] : [userId]);
    await lockNote(c, noteId);
    const note = await seenNote(c, noteId, userId);
    if (note.can_edit) {
      throw new ConflictError('Ya puedes editar esta nota: cámbiala tú', 'CAN_EDIT');
    }
    const shown = projectSharedNote({ ...note, content: note.content ?? '' });
    const saved = await saveChange(
      c,
      userId,
      { note, column: 'note_id', owner: owner!, shown },
      change
    );
    await enqueueProposal(c, saved, owner!);
    return saved;
  });
  wakePushWorker();
  return id;
}

/**
 * Lo mismo en una nota de grupo, cualquier miembro, también quien puede editarla. Decide otra persona
 * que pueda editarla: si no hay ninguna, no se guarda.
 */
export async function sendGroupProposal(
  userId: string,
  noteId: string,
  change: PersonProposal
): Promise<string> {
  const id = await withTransaction(async c => {
    const { group_id } = await seenGroupNote(c, noteId, userId);
    const told = await c.query<{ user_id: string }>(TOLD_IN_GROUP, [noteId, userId]);
    await lockPrincipals(c, [userId, ...told.rows.map(row => row.user_id)], [group_id]);
    await c.query('SELECT 1 FROM group_notes WHERE id=$1 FOR UPDATE', [noteId]);
    const note = await seenGroupNote(c, noteId, userId);
    if (!(await c.query(TOLD_IN_GROUP, [noteId, userId])).rowCount) {
      throw new ConflictError(
        'Nadie más puede decidir sobre esta nota: cámbiala tú',
        'NO_ONE_TO_DECIDE'
      );
    }
    const { title, content, version } = note;
    const shown = { id: noteId, title, content: content ?? '', version };
    const saved = await saveChange(
      c,
      userId,
      { note, column: 'group_note_id', owner: null, shown },
      change
    );
    await enqueueGroupProposal(c, saved, noteId, userId);
    return saved;
  });
  wakePushWorker();
  return id;
}

/**
 * Lo que ha propuesto una persona. Los textos solo mientras espera y ella sigue viendo la nota: lo
 * que el dueño dejó escrito al aceptar se ve en la nota, no aquí. En un grupo, `owner` es quien creó
 * la nota (vacío si salió o si es quien propone) y, una vez decidida, quien decidió. El tope es solo
 * de las decididas: las que esperan salen todas, delante.
 */
export async function listMine(userId: string, id: string | null = null) {
  const now = sessionClock.now();
  const { rows } = await pool.query(
    `SELECT p.id,p.state,
      CASE WHEN p.group_note_id IS NULL THEN o.username WHEN p.state='waiting' THEN n.creator
        ELSE COALESCE(d.username,'Cuenta eliminada') END AS owner,
      CASE WHEN ug.id IS NOT NULL THEN jsonb_build_object('id',ug.id,'name',ug.name) END AS "group",
      CASE WHEN n.id IS NOT NULL THEN p.reason END AS reason,
      CASE WHEN w.open THEN p.title END AS title,CASE WHEN w.open THEN p.content END AS content,
      CASE WHEN w.open THEN jsonb_build_object('title',p.base_title,'content',p.base_content,
        'version',p.base_version) END AS base,
      CASE WHEN n.id IS NOT NULL THEN jsonb_build_object('id',n.id,'title',n.title,
        'version',n.version,'content',CASE WHEN w.open THEN COALESCE(n.content,'') END) END AS note,
      p.created_at AS "createdAt",p.expires_at AS "expiresAt",p.decided_at AS "decidedAt"
    FROM proposals p LEFT JOIN users o ON o.id=p.user_id LEFT JOIN users d ON d.id=p.decider_id
    LEFT JOIN LATERAL (
      SELECT id,title,content,version,NULL::uuid AS group_id,NULL AS creator FROM notes
        WHERE id=p.note_id AND is_deleted IS FALSE AND EXISTS(SELECT 1 FROM shared_notes s
          WHERE s.note_id=notes.id AND s.shared_with_id=$1 AND s.owner_id=notes.user_id)
      UNION ALL SELECT e.id,e.title,e.content,e.version,e.group_id,(SELECT u.username FROM users u
          JOIN group_members c ON c.user_id=u.id WHERE u.id=e.user_id AND u.id<>$1 AND c.group_id=e.group_id)
        FROM group_notes e JOIN group_members m ON m.group_id=e.group_id AND m.user_id=$1
        WHERE e.id=p.group_note_id) n ON true
    LEFT JOIN user_groups ug ON ug.id=n.group_id
    CROSS JOIN LATERAL (SELECT p.state='waiting' AND n.id IS NOT NULL AS open) w
    WHERE p.author_id=$1 AND ($4::uuid IS NULL OR p.id=$4)
      AND CASE p.state WHEN 'waiting' THEN p.expires_at>$2
        WHEN 'undone' THEN false ELSE p.decided_at>$3 END
    ORDER BY p.state='waiting' DESC,COALESCE(p.decided_at,p.created_at) DESC,p.id
    LIMIT ${MAX_DONE}+(SELECT count(*) FROM proposals
      WHERE author_id=$1 AND state='waiting' AND expires_at>$2)`,
    [userId, now, new Date(+now - DONE_DAYS * DAY_MS), id]
  );
  return rows;
}

/** Retirar la que espera. Si el dueño la está aceptando, espera a ver quién gana. */
export async function withdrawProposal(userId: string, id: string): Promise<void> {
  const gone = await pool.query(
    "DELETE FROM proposals WHERE id=$1 AND author_id=$2 AND state='waiting'",
    [id, userId]
  );
  if (gone.rowCount) {
    return;
  }
  const { rowCount } = await pool.query('SELECT 1 FROM proposals WHERE id=$1 AND author_id=$2', [
    id,
    userId,
  ]);
  throw rowCount
    ? new ConflictError('Esta propuesta ya está decidida', 'PROPOSAL_DECIDED')
    : new NotFoundError('Esta propuesta ya no está', 'PROPOSAL_NOT_FOUND');
}
