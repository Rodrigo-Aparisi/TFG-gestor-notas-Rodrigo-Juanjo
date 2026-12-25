import { PoolClient } from 'pg';
import { NotFoundError } from '../errors/AppError';
import { enqueueShared } from '../push/shared';
import { syncTasks } from '../tasks/sync';

/**
 * Historial de las notas. La versión más reciente es siempre igual al texto actual, así que guardar
 * encima nunca pierde lo que había. Quien llama ya ha comprobado el permiso.
 */
export type NoteTarget = { kind: 'personal' | 'group'; id: string };
type Text = { title: string; content: string };
type Origin = 'start' | 'edit' | 'restore' | 'before_format' | 'proposal';
interface VersionRow extends Text {
  id: string;
  author_id: string | null;
  origin: Origin;
  peak_length: number | null;
  started_at: Date;
  saved_at: Date;
}
export interface TextChange {
  title?: string;
  content?: string;
  /** La versión de la que partió quien escribe. Sin ella no se comprueba (pestañas antiguas). */
  version?: number;
  /** No juntar con la versión anterior: quien elige entre dos textos conserva los dos. */
  separate?: boolean;
}
/**
 * El asistente que escribió el texto, y si entró por el nivel de su llave sin preguntar. O la
 * persona: solo su id, para que al borrar su cuenta no quede su nombre.
 */
export type ProposedBy = { name: string; byLevel: boolean } | { person: string };

export const JOIN_MS = 10 * 60_000;
export const BIG_LOSS = 100;
export const KEEP_ALL_DAYS = 30;

const tables = {
  personal: { note: 'notes', key: 'note_id' },
  group: { note: 'group_notes', key: 'group_note_id' },
} as const;

/** La respuesta 409 cuando la nota cambió mientras alguien la editaba: lleva la de ahora. */
export const noteConflict = (note: unknown) => ({
  error: { message: 'La nota ha cambiado desde que empezaste a editar', code: 'NOTE_CONFLICT' },
  note,
});

/** Cuántos caracteres seguidos cambia una edición: los que quita y los que pone. */
export function changedSpan(before: string, after: string) {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) {
    start++;
  }
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return { removed: before.length - start - end, added: after.length - start - end };
}

const whole = (text: Text) => `${text.title}\n${text.content}`;

/**
 * Los guardados seguidos de una persona son una sola versión, salvo que se pierda texto escrito en
 * ella: de golpe o borrando poco a poco. Mientras solo se borra, lo borrado ya está en la anterior.
 */
export function planVersion(
  last: Pick<
    VersionRow,
    'title' | 'content' | 'author_id' | 'origin' | 'peak_length' | 'started_at'
  >,
  next: Text & { author: string },
  now: Date
): { join: boolean; peak: number | null } {
  const text = whole(next);
  const { removed, added } = changedSpan(whole(last), text);
  const loses =
    last.peak_length !== null &&
    (removed >= BIG_LOSS || last.peak_length - text.length >= BIG_LOSS);
  const join =
    last.origin === 'edit' &&
    last.author_id === next.author &&
    +now - +last.started_at < JOIN_MS &&
    !loses;
  if (!added) {
    return { join, peak: join ? last.peak_length : null };
  }
  return { join, peak: join ? Math.max(last.peak_length ?? 0, text.length) : text.length };
}

async function insertVersion(
  c: PoolClient,
  target: NoteTarget,
  text: Text,
  row: {
    origin: Origin;
    author: string | null;
    peak: number | null;
    restoredFrom?: Date;
    proposal?: ProposedBy;
  }
): Promise<void> {
  const by = row.proposal;
  const [assistant, person] = by && 'person' in by ? [undefined, by.person] : [by, null];
  await c.query(
    `INSERT INTO note_versions(${tables[target.kind].key},title,content,origin,author_id,peak_length,
      restored_from,proposed_by,by_level,proposer_id,started_at,saved_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp(),clock_timestamp())`,
    [
      target.id,
      text.title,
      text.content,
      row.origin,
      row.author,
      row.peak,
      row.restoredFrom ?? null,
      assistant?.name ?? null,
      assistant?.byLevel ?? false,
      person,
    ]
  );
}

const newest = async (c: PoolClient, target: NoteTarget) =>
  (
    await c.query<VersionRow>(
      `SELECT * FROM note_versions WHERE ${tables[target.kind].key}=$1 ORDER BY id DESC LIMIT 1`,
      [target.id]
    )
  ).rows[0];

/** La primera versión de una nota recién creada. */
export async function startHistory(
  c: PoolClient,
  target: NoteTarget,
  author: string,
  note: { title: string; content: string | null },
  proposal?: ProposedBy
): Promise<void> {
  const text = { title: note.title, content: note.content ?? '' };
  const origin = proposal ? 'proposal' : 'edit';
  await insertVersion(c, target, text, { origin, author, peak: whole(text).length, proposal });
  if (target.kind === 'group') {
    await syncTasks(c, target.id, author, note.content);
  }
}

/** Bloquea la nota y, si algo la cambió sin apuntarlo, apunta su texto antes de seguir. */
async function lockWithHistory(c: PoolClient, target: NoteTarget) {
  const note = (
    await c.query<{ title: string; content: string | null; version: number }>(
      `SELECT title,content,version FROM ${tables[target.kind].note} WHERE id=$1 FOR UPDATE`,
      [target.id]
    )
  ).rows[0];
  if (!note) {
    throw new NotFoundError('Nota no encontrada');
  }
  const text = { title: note.title, content: note.content ?? '' };
  let last = await newest(c, target);
  if (!last || last.title !== text.title || last.content !== text.content) {
    await insertVersion(c, target, text, { origin: 'start', author: null, peak: null });
    last = await newest(c, target);
  }
  return { note, last };
}

/** Cambia el texto de una nota y lo apunta en su historial. Es el único sitio que lo hace. */
export async function saveNoteText(
  c: PoolClient,
  target: NoteTarget,
  author: string,
  change: TextChange,
  how: { restoredFrom?: Date; proposal?: ProposedBy } = {}
): Promise<'saved' | 'unchanged' | 'conflict'> {
  const { note, last } = await lockWithHistory(c, target);
  if (change.version !== undefined && change.version !== note.version) {
    return 'conflict';
  }
  const title = change.title ?? note.title;
  const content = change.content ?? note.content;
  if (title === note.title && content === note.content) {
    return 'unchanged';
  }
  await c.query(
    `UPDATE ${tables[target.kind].note} SET title=$2,content=$3,version=version+1 WHERE id=$1`,
    [target.id, title, content]
  );
  // A quien lo propuso ya se le dice que se lo han aceptado.
  const proposer = how.proposal && 'person' in how.proposal ? how.proposal.person : null;
  await enqueueShared(c, 'shared_changed', target, author, { skip: proposer });
  if (target.kind === 'group') {
    await syncTasks(c, target.id, author, content);
  }
  const text = { title, content: content ?? '' };
  if (how.restoredFrom || how.proposal) {
    const origin = how.proposal ? 'proposal' : 'restore';
    await insertVersion(c, target, text, { origin, author, peak: whole(text).length, ...how });
    return 'saved';
  }
  const plan = planVersion(last, { ...text, author }, new Date());
  if (plan.join && !change.separate) {
    await c.query(
      `UPDATE note_versions SET title=$2,content=$3,peak_length=$4,saved_at=clock_timestamp() WHERE id=$1`,
      [last.id, text.title, text.content, plan.peak]
    );
  } else {
    const peak = change.separate ? whole(text).length : plan.peak;
    await insertVersion(c, target, text, { origin: 'edit', author, peak });
  }
  return 'saved';
}

const summary = `v.id,v.origin,v.restored_from AS "restoredFrom",v.saved_at AS "savedAt",
  CASE WHEN v.origin='proposal' THEN COALESCE(v.proposed_by,w.username,'Cuenta eliminada')
    END AS "proposedBy",v.by_level AS "byLevel",
  CASE WHEN u.id IS NOT NULL THEN u.username
    WHEN v.origin IN ('edit','restore','proposal') THEN 'Cuenta eliminada' END AS author`;
const people = 'LEFT JOIN users u ON u.id=v.author_id LEFT JOIN users w ON w.id=v.proposer_id';

/** Las versiones de una nota, de la más nueva a la más antigua y sin sus textos. */
export async function listVersions(c: PoolClient, target: NoteTarget) {
  const { note } = await lockWithHistory(c, target);
  const versions = (
    await c.query(
      `SELECT ${summary} FROM note_versions v ${people}
      WHERE v.${tables[target.kind].key}=$1 ORDER BY v.id DESC`,
      [target.id]
    )
  ).rows;
  return { version: note.version, versions };
}

/** Una versión con su texto, y el de la anterior para compararlas. */
export async function readVersion(c: PoolClient, target: NoteTarget, id: string) {
  const rows = (
    await c.query(
      `SELECT ${summary},v.title,v.content FROM note_versions v ${people}
      WHERE v.${tables[target.kind].key}=$1 AND v.id<=$2 ORDER BY v.id DESC LIMIT 2`,
      [target.id, id]
    )
  ).rows;
  if (rows[0]?.id !== id) {
    throw new NotFoundError('Versión no encontrada');
  }
  const [version, before] = rows;
  return { version, previous: before ? { title: before.title, content: before.content } : null };
}

/** Devuelve la nota al texto de una versión. No borra nada: lo de ahora sigue en el historial. */
export async function restoreVersion(
  c: PoolClient,
  target: NoteTarget,
  author: string,
  id: string,
  version: number
) {
  const { last } = await lockWithHistory(c, target);
  const chosen = await readVersion(c, target, id);
  const { title, content, savedAt } = chosen.version;
  const outcome = await saveNoteText(
    c,
    target,
    author,
    { title, content, version },
    {
      restoredFrom: savedAt,
    }
  );
  return { conflict: outcome === 'conflict', replaced: last.id };
}

/** Pasados 30 días queda la última versión de cada día. La actual y las copias previas no se tocan. */
export async function pruneVersions(c: Pick<PoolClient, 'query'>, now: Date): Promise<number> {
  const result = await c.query(
    `DELETE FROM note_versions v WHERE v.saved_at < $1 AND v.origin <> 'before_format'
      AND EXISTS (SELECT 1 FROM note_versions n
        WHERE (n.note_id = v.note_id OR n.group_note_id = v.group_note_id) AND n.id > v.id
          AND (n.saved_at AT TIME ZONE 'Europe/Madrid')::date
            = (v.saved_at AT TIME ZONE 'Europe/Madrid')::date)`,
    [new Date(+now - KEEP_ALL_DAYS * 86_400_000)]
  );
  return result.rowCount ?? 0;
}
