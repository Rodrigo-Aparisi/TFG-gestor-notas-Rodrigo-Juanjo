import { PoolClient } from 'pg';
import { pool } from '../database';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/AppError';
import { FOLDER_SEEN, NOTE_SEEN } from '../noteAccess';
import { enqueueProposal } from '../push/proposals';
import { wakePushWorker } from '../push/worker';
import { reminderService } from '../reminders/service';
import { lockPrincipals } from '../services/groupLocks';
import { NoteTarget, ProposedBy, saveNoteText, startHistory } from '../services/noteHistory';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import { settleDiary } from '../utils/diary';
import { mutateOwnedNotes } from '../utils/noteLifecycle';
import { AcceptProposal, MAX_DESCRIPTION, MAX_TITLE } from '../validation/schemas/proposal.schema';
import { decidedBy } from './groupNotes';

/** Quién dice que sí: la persona con el botón, o el nivel que ella le puso a la llave. */
export type Decider = 'person' | 'level';

interface Proposal {
  id: string;
  /** La cuenta que decide. En las de una nota de grupo, quien está decidiendo. */
  user_id: string;
  key_id: string | null;
  /** El asistente que la hizo; en las de una persona, `author_id`. */
  key_name: string | null;
  author_id: string | null;
  kind: 'note' | 'change' | 'reminder';
  state: 'waiting' | 'accepted' | 'rejected' | 'undone';
  note_id: string | null;
  group_note_id: string | null;
  folder_id: number | null;
  reminder_id: string | null;
  title: string;
  content: string | null;
  base_title: string | null;
  base_content: string | null;
  base_version: number | null;
  remind_at: Date | null;
  has_time: boolean | null;
  result_version: number | null;
  expires_at: Date;
}
export interface NoteNow {
  id: string;
  title: string;
  content: string;
  version: number;
}
/** Cómo queda la propuesta aceptada. Lo que no se diga se queda como estaba. */
type Outcome = Partial<
  Pick<
    Proposal,
    | 'note_id'
    | 'reminder_id'
    | 'title'
    | 'content'
    | 'base_title'
    | 'base_content'
    | 'base_version'
    | 'remind_at'
    | 'has_time'
    | 'result_version'
  >
>;

/** La nota ya no es la que se vio: la respuesta lleva la de ahora. */
export class NoteChangedError extends Error {
  constructor(readonly note: object) {
    super('NOTE_CONFLICT');
  }
}

const gone = () => new NotFoundError('Esta propuesta ya no está', 'PROPOSAL_NOT_FOUND');
const unreachable = () =>
  new ConflictError('El asistente ya no llega a esa nota o carpeta', 'PROPOSAL_OUT_OF_REACH');

const MINE = `p.id=$1 AND ${decidedBy('$2')}`;

/** Con qué nombre queda en el historial. */
const signed = (p: Proposal, by: Decider): ProposedBy =>
  p.author_id ? { person: p.author_id } : { name: p.key_name!, byLevel: by === 'level' };

const targetOf = (p: Proposal): NoteTarget =>
  p.group_note_id ? { kind: 'group', id: p.group_note_id } : { kind: 'personal', id: p.note_id! };

/**
 * Bloquea las cuentas de quien decide y de quien propuso, el grupo, la nota, la carpeta y al final la
 * propuesta. Es el orden de quien borra una nota o una carpeta, que se lleva por delante sus
 * propuestas: al revés se esperarían los dos. Quién decide se vuelve a mirar con todo bloqueado.
 */
async function hold(
  c: PoolClient,
  userId: string,
  id: string,
  state: Proposal['state']
): Promise<Proposal> {
  const about = (
    await c.query<
      Pick<Proposal, 'note_id' | 'group_note_id' | 'folder_id' | 'author_id'> & {
        group_id: string | null;
      }
    >(
      `SELECT p.note_id,p.group_note_id,p.folder_id,p.author_id,n.group_id
      FROM proposals p LEFT JOIN group_notes n ON n.id=p.group_note_id WHERE ${MINE}`,
      [id, userId]
    )
  ).rows[0];
  // Sin saber de qué nota es no se sabe qué bloquear: quien acaba de ganar el permiso lo repite.
  if (!about) {
    throw gone();
  }
  await lockPrincipals(
    c,
    about.author_id ? [userId, about.author_id] : [userId],
    about.group_id ? [about.group_id] : []
  );
  if (about.note_id) {
    await c.query('SELECT 1 FROM notes WHERE id=$1 FOR UPDATE', [about.note_id]);
  }
  if (about.group_note_id) {
    await c.query('SELECT 1 FROM group_notes WHERE id=$1 FOR UPDATE', [about.group_note_id]);
  }
  if (about.folder_id) {
    await c.query('SELECT 1 FROM note_groups WHERE id=$1 FOR KEY SHARE', [about.folder_id]);
  }
  const proposal = (
    await c.query<Proposal>(`SELECT p.* FROM proposals p WHERE ${MINE} FOR UPDATE OF p`, [
      id,
      userId,
    ])
  ).rows[0];
  if (!proposal) {
    throw gone();
  }
  if (proposal.state !== state) {
    throw state === 'waiting'
      ? new ConflictError('Esta propuesta ya está decidida', 'PROPOSAL_DECIDED')
      : new ConflictError('Esto ya no se puede deshacer', 'PROPOSAL_NOT_UNDOABLE');
  }
  if (state === 'waiting' && proposal.expires_at <= sessionClock.now()) {
    throw gone();
  }
  return { ...proposal, user_id: userId };
}

/** La nota de grupo de la propuesta, si quien la hizo sigue en el grupo. */
async function reachableGroupNote(c: PoolClient, p: Proposal): Promise<NoteNow> {
  const note = await groupNoteNow(c, p);
  const { rowCount } = await c.query(
    `SELECT 1 FROM group_members m JOIN group_notes n ON n.group_id=m.group_id
    WHERE n.id=$1 AND m.user_id=$2`,
    [note.id, p.author_id]
  );
  if (!rowCount) {
    throw new ConflictError('Quien lo propuso ya no ve esta nota', 'PROPOSAL_OUT_OF_REACH');
  }
  return note;
}

async function groupNoteNow(c: PoolClient, p: Proposal): Promise<NoteNow> {
  const { rows } = await c.query<NoteNow>(
    `SELECT id,title,COALESCE(content,'') AS content,version FROM group_notes WHERE id=$1`,
    [p.group_note_id]
  );
  if (!rows[0]) {
    throw gone();
  }
  return rows[0];
}

/**
 * La nota de la propuesta, si quien la hizo sigue llegando a ella. La de un asistente no puede estar
 * compartida; la de una persona tiene que seguir compartida con ella.
 */
async function reachableNote(c: PoolClient, p: Proposal): Promise<NoteNow> {
  if (p.group_note_id) {
    return reachableGroupNote(c, p);
  }
  const note = (
    await c.query<NoteNow & { trashed: boolean; shared: boolean; seen: boolean }>(
      `SELECT n.id,n.title,COALESCE(n.content,'') AS content,n.version,
        n.is_deleted IS NOT FALSE AS trashed,(${NOTE_SEEN}) AS seen,
        EXISTS(SELECT 1 FROM shared_notes s WHERE s.note_id=n.id AND ($4::uuid IS NULL
          OR s.shared_with_id=$4 AND s.owner_id=n.user_id)) AS shared
      FROM notes n WHERE n.id=$3 AND n.user_id=$2`,
      [p.key_id, p.user_id, p.note_id, p.author_id]
    )
  ).rows[0];
  if (!note) {
    throw gone();
  }
  if (note.trashed) {
    throw new ConflictError('La nota está en la papelera', 'NOTE_IN_TRASH');
  }
  if (p.author_id && !note.shared) {
    throw new ConflictError('Quien lo propuso ya no ve esta nota', 'PROPOSAL_OUT_OF_REACH');
  }
  if (!p.author_id && note.shared) {
    throw new ConflictError(
      'La nota está compartida: un asistente no puede cambiarla',
      'NOTE_SHARED'
    );
  }
  if (!p.author_id && !note.seen) {
    throw unreachable();
  }
  const { id, title, content, version } = note;
  return { id, title, content, version };
}

const written = (title: string, content: string) => {
  if (!title.trim() && !content.trim()) {
    throw new BadRequestError('La nota no puede quedar vacía', 'NOTE_EMPTY');
  }
};

async function acceptNote(
  c: PoolClient,
  p: Proposal,
  by: Decider,
  final: AcceptProposal
): Promise<Outcome> {
  const title = final.title ?? p.title;
  const content = final.content ?? p.content!;
  written(title, content);
  const reach = (
    await c.query<{ all: boolean; seen: boolean }>(
      `SELECT k.all_notes AS all,EXISTS(SELECT 1 FROM note_groups g
        WHERE g.id=$3 AND ${FOLDER_SEEN}) AS seen FROM read_keys k WHERE k.id=$1 AND k.user_id=$2`,
      [p.key_id, p.user_id, p.folder_id]
    )
  ).rows[0];
  // Si la llave ve todas las notas y su carpeta se borró, la nota entra sin carpeta.
  if (!reach?.seen && (!reach?.all || p.folder_id !== null)) {
    throw unreachable();
  }
  if (by === 'person' && final.folderId !== p.folder_id) {
    throw new ConflictError(
      'La carpeta de la propuesta ya no es la que se veía',
      'PROPOSAL_FOLDER_CHANGED'
    );
  }
  const note = (
    await c.query<NoteNow>(
      'INSERT INTO notes(title,content,user_id) VALUES($1,$2,$3) RETURNING id,title,content,version',
      [title, content, p.user_id]
    )
  ).rows[0];
  await startHistory(c, { kind: 'personal', id: note.id }, p.user_id, note, signed(p, by));
  if (p.folder_id !== null) {
    await c.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [
      p.folder_id,
      note.id,
    ]);
    await settleDiary(c, p.user_id, note.id);
  }
  return { note_id: note.id, title, content, result_version: note.version };
}

async function acceptChange(
  c: PoolClient,
  p: Proposal,
  by: Decider,
  final: AcceptProposal
): Promise<Outcome> {
  const note = await reachableNote(c, p);
  const seen = by === 'level' ? p.base_version : final.version;
  if (typeof seen !== 'number') {
    throw new BadRequestError('Falta la versión de la nota', 'VERSION_REQUIRED');
  }
  const whole = final.title !== undefined && final.content !== undefined;
  // Lo propuesto entero solo vale sobre el texto del que partió. Sobre otro hace falta el que la
  // persona ha dejado en pantalla.
  if (note.version !== seen || (note.version !== p.base_version && !whole)) {
    throw new NoteChangedError(note);
  }
  const title = final.title ?? p.title;
  const content = final.content ?? p.content!;
  written(title, content);
  const change = { title, content, version: note.version };
  const outcome = await saveNoteText(c, targetOf(p), p.user_id, change, {
    proposal: signed(p, by),
  });
  return {
    title,
    content,
    base_title: note.title,
    base_content: note.content,
    base_version: note.version,
    result_version: note.version + (outcome === 'saved' ? 1 : 0),
  };
}

async function acceptReminder(
  c: PoolClient,
  p: Proposal,
  _by: Decider,
  final: AcceptProposal
): Promise<Outcome> {
  const title = (final.title ?? p.title).trim();
  const content = final.content ?? p.content ?? '';
  if (!title || title.length > MAX_TITLE || content.length > MAX_DESCRIPTION) {
    throw new BadRequestError('El título o la descripción no valen', 'REMINDER_TEXT');
  }
  const remind_at = final.dateTime === undefined ? p.remind_at! : new Date(final.dateTime);
  const has_time = final.hasTime ?? p.has_time!;
  if (await isPast(c, remind_at, has_time)) {
    throw new BadRequestError('La fecha del recordatorio ya ha pasado', 'REMINDER_IN_PAST');
  }
  if (p.note_id) {
    await reachableNote(c, p);
  }
  const reminder = await reminderService.createIn(c, p.user_id, {
    title,
    description: content,
    dateTime: remind_at,
    hasTime: has_time,
    sendPush: true,
    noticeBefore: 0,
    noteId: p.note_id,
  });
  return { reminder_id: reminder.id, title, content, remind_at, has_time };
}

/** Uno de todo el día vale hasta que acaba ese día en Madrid. */
export async function isPast(c: PoolClient, at: Date, hasTime: boolean): Promise<boolean> {
  const { rows } = await c.query<{ past: boolean }>(
    `SELECT CASE WHEN $2::boolean THEN $1::timestamptz<=$3::timestamptz
      ELSE ($1::timestamptz AT TIME ZONE 'Europe/Madrid')::date
        <($3::timestamptz AT TIME ZONE 'Europe/Madrid')::date END AS past`,
    [at, hasTime, sessionClock.now()]
  );
  return rows[0].past;
}

const accepting = { note: acceptNote, change: acceptChange, reminder: acceptReminder };

/**
 * El único camino por el que lo propuesto llega a las notas o a los recordatorios, tanto si acepta
 * la persona como si basta el nivel de la llave. Todo se comprueba aquí, con la nota bloqueada.
 */
export async function acceptIn(
  c: PoolClient,
  userId: string,
  id: string,
  by: Decider,
  final: AcceptProposal = {}
): Promise<Outcome> {
  const p = await hold(c, userId, id, 'waiting');
  if (p.author_id && by === 'level') {
    throw gone();
  }
  const outcome = await accepting[p.kind](c, p, by, final);
  const after = { ...p, ...outcome };
  // La fecha del recordatorio se copia dentro de la base: al pasar por aquí perdería los microsegundos.
  await c.query(
    `UPDATE proposals SET state='accepted',key_id=NULL,decided_by=$2,decided_at=$3,note_id=$4,
      reminder_id=$5,title=$6,content=$7,base_title=$8,base_content=$9,base_version=$10,
      remind_at=$11,has_time=$12,result_version=$13,decider_id=$14,
      result_at=(SELECT r.updated_at::timestamptz FROM reminders r WHERE r.id=$5)
    WHERE id=$1`,
    [
      id,
      by,
      sessionClock.now(),
      after.note_id,
      after.reminder_id,
      after.title,
      after.content,
      after.base_title,
      after.base_content,
      after.base_version,
      after.remind_at,
      after.has_time,
      after.result_version,
      deciderOf(p),
    ]
  );
  await answer(c, p);
  return outcome;
}

/** En un grupo se guarda quién decidió o deshizo; en una cuenta ya se sabe. */
const deciderOf = (p: Proposal) => (p.group_note_id ? p.user_id : null);

/** A la persona que propuso se le dice cómo quedó. Un asistente lo pregunta él. */
async function answer(c: PoolClient, p: Proposal): Promise<void> {
  if (p.author_id) {
    await enqueueProposal(c, p.id, p.author_id);
  }
}

export async function acceptProposal(
  userId: string,
  id: string,
  final: AcceptProposal
): Promise<void> {
  await withTransaction(c => acceptIn(c, userId, id, 'person', final));
  wakePushWorker();
}

export async function rejectProposal(userId: string, id: string): Promise<void> {
  await withTransaction(async c => {
    const p = await hold(c, userId, id, 'waiting');
    await c.query(
      `UPDATE proposals SET state='rejected',key_id=NULL,decided_by='person',decided_at=$2,
        decider_id=$3 WHERE id=$1`,
      [id, sessionClock.now(), deciderOf(p)]
    );
    await answer(c, p);
  });
  wakePushWorker();
}

const markUndone = (c: PoolClient, id: string, undoneBy: string | null = null) =>
  c.query("UPDATE proposals SET state='undone',decider_id=$2 WHERE id=$1", [id, undoneBy]);

/** La nota tal como la dejó la propuesta. Si alguien la tocó después, no se deshace. */
async function untouchedNote(c: PoolClient, p: Proposal): Promise<NoteNow> {
  const now = p.group_note_id ? await groupNoteNow(c, p) : await ownNoteNow(c, p);
  if (now.version !== p.result_version) {
    throw new NoteChangedError(now);
  }
  return now;
}

async function ownNoteNow(c: PoolClient, p: Proposal): Promise<NoteNow> {
  const note = (
    await c.query<NoteNow & { trashed: boolean }>(
      `SELECT id,title,COALESCE(content,'') AS content,version,is_deleted IS NOT FALSE AS trashed
      FROM notes WHERE id=$1 AND user_id=$2`,
      [p.note_id, p.user_id]
    )
  ).rows[0];
  if (!note) {
    throw gone();
  }
  const { trashed, ...now } = note;
  if (trashed) {
    throw new ConflictError('La nota está en la papelera', 'NOTE_IN_TRASH');
  }
  return now;
}

async function undoChange(c: PoolClient, userId: string, id: string): Promise<void> {
  const p = await hold(c, userId, id, 'accepted');
  const note = await untouchedNote(c, p);
  const target = targetOf(p);
  const [title, content] = [p.base_title!, p.base_content!];
  const before = (
    await c.query<{ saved_at: Date }>(
      `SELECT saved_at FROM note_versions
      WHERE ${target.kind === 'group' ? 'group_note_id' : 'note_id'}=$1 AND title=$2 AND content=$3
      ORDER BY id DESC LIMIT 1`,
      [note.id, title, content]
    )
  ).rows[0];
  await saveNoteText(
    c,
    target,
    userId,
    { title, content, version: note.version, separate: true },
    { restoredFrom: before?.saved_at }
  );
  await markUndone(c, id, deciderOf(p));
}

async function undoReminder(c: PoolClient, userId: string, id: string): Promise<void> {
  const p = await hold(c, userId, id, 'accepted');
  const removed = await c.query(
    `DELETE FROM reminders r USING proposals p
    WHERE p.id=$1 AND r.id=p.reminder_id AND r.user_id=$2 AND r.updated_at::timestamptz=p.result_at`,
    [p.id, userId]
  );
  if (!removed.rowCount) {
    throw new ConflictError(
      'El recordatorio ha cambiado después, así que se queda como está',
      'REMINDER_CHANGED'
    );
  }
  await markUndone(c, id);
}

/** Deja las cosas como estaban antes de aceptar. Una nota nueva va a la papelera, no se borra. */
export async function undoProposal(userId: string, id: string): Promise<void> {
  const p = (
    await pool.query<Pick<Proposal, 'kind' | 'state' | 'note_id'>>(
      `SELECT p.kind,p.state,p.note_id FROM proposals p WHERE ${MINE}`,
      [id, userId]
    )
  ).rows[0];
  if (!p) {
    throw gone();
  }
  if (p.kind === 'note' && p.note_id) {
    await mutateOwnedNotes(userId, [p.note_id], 'trash', false, async c => {
      await untouchedNote(c, await hold(c, userId, id, 'accepted'));
      await markUndone(c, id);
    });
    return;
  }
  await withTransaction(c =>
    p.kind === 'reminder' ? undoReminder(c, userId, id) : undoChange(c, userId, id)
  );
}
