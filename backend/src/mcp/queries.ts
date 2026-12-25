import { PoolClient } from 'pg';
import { IMAGE, LINK, noteName } from '../export/noteFile';
import { namePeople } from '../tasks/read';
import { FOLDER_SEEN, KeyScope, NOTE_SEEN } from '../noteAccess';

/** Lo que se lee en lugar de un enlace: el id de una nota que la llave no ve tampoco se da. */
const UNSEEN = 'nota que esta llave no ve';
const ELSEWHERE = '(enlace a otra nota)';
type Db = Pick<PoolClient, 'query'>;

/** Un argumento que no vale. Su texto es fijo y se le puede decir al asistente. */
export class AskError extends Error {}

export const PAGE = 50;
export const MAX_FOLDERS = 500;
const MAX_LINKS = 100;
const FRAGMENT = 240;
const LEAD = 80;
const MADRID = "AT TIME ZONE 'Europe/Madrid'";

const FOLDERS_OF_NOTE = `COALESCE((SELECT json_agg(x.name ORDER BY x.position,x.id) FROM (
  SELECT g.name,g.position,g.id FROM note_group_items i JOIN note_groups g ON g.id=i.group_id
  WHERE i.note_id=n.id AND ${FOLDER_SEEN} ORDER BY g.position,g.id LIMIT 20) x),'[]')`;

/** Sin mayúsculas ni tildes, como busca la web. */
const plain = (text: string) =>
  `regexp_replace(normalize(lower(${text}),NFD),'[\\u0300-\\u036f]','','g')`;
/** Las fechas de las notas se guardan en la zona de la base; se enseñan en la de Madrid. */
const moment = (column: string) => `to_char(${column}::timestamptz ${MADRID},'YYYY-MM-DD HH24:MI')`;

interface Position {
  at: string;
  id: string;
}
const AT = /^\d{4,6}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const cursorOf = (kind: string, p: Position): string =>
  Buffer.from(JSON.stringify([kind, p.at, p.id])).toString('base64url');

function positionOf(kind: string, cursor: string | undefined): Position | null {
  if (cursor === undefined) {
    return null;
  }
  try {
    const [is, at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (is === kind && AT.test(at) && UUID.test(id)) {
      return { at, id };
    }
  } catch {
    // Cae en el mismo aviso que un cursor de otra lista.
  }
  throw new AskError('Ese cursor no vale. Repite la búsqueda desde el principio.');
}

/** La página y, si hay más, por dónde seguir. Las consultas piden una fila de más. */
function page<T extends Position>(kind: string, rows: T[]): { rows: T[]; next: string | null } {
  const kept = rows.slice(0, PAGE);
  return { rows: kept, next: rows.length > PAGE ? cursorOf(kind, kept[PAGE - 1]) : null };
}

async function needFolder(db: Db, scope: KeyScope, folder: number | undefined): Promise<void> {
  if (folder === undefined) {
    return;
  }
  const r = await db.query(`SELECT 1 FROM note_groups g WHERE ${FOLDER_SEEN} AND g.id=$3`, [
    scope.keyId,
    scope.userId,
    folder,
  ]);
  if (!r.rowCount) {
    throw new AskError('Esa carpeta no existe o esta llave no la ve.');
  }
}

export interface NoteSearch {
  words?: string;
  folder?: number;
  changedSince?: string;
  cursor?: string;
}
export interface NoteFound {
  id: string;
  title: string;
  fragment: string;
  folders: string[];
  images: number;
  created: string | null;
  changed: string | null;
}

/** Un enlace o una imagen que un corte dejó a medias, al final. */
const CUT_LINK = /(?:!?\[{1,2}(?:i(?:m(?:g:?)?)?)?[0-9a-f-]{0,36}\]?)$/i;
/** Lo mismo, al principio. */
const CUT_START = /^\[{0,2}(?:(?:(?:i?m)?g)?:)?[0-9a-f-]{0,36}\]{1,2}/i;
const PICTURE = '(imagen)';
/** Lo que se lee de una nota para sacar su nombre. */
const START = 2000;

/** Un trozo de nota sin los ids de sus enlaces, tampoco los que el corte dejó a medias. */
function fragmentOf(n: { fragment: string | null; before: boolean; after: boolean }): string {
  let text = namePeople(n.fragment ?? '', () => '@alguien')
    .replace(IMAGE, PICTURE)
    .replace(LINK, ELSEWHERE);
  if (n.before) {
    text = text.replace(CUT_START, '');
  }
  if (n.after) {
    text = text.replace(CUT_LINK, '');
  }
  return `${n.before ? '…' : ''}${text}${n.after ? '…' : ''}`;
}

/** El nombre de una nota sin ids: también se pueden escribir enlaces en un título. */
const nameOf = (
  note: { title: string; content: string },
  titleOf: (id: string) => string | undefined = () => undefined
): string => {
  const named = (text: string) =>
    text
      .replace(IMAGE, '')
      .replace(LINK, (_, id: string) => titleOf(id.toLowerCase()) ?? 'Nota enlazada');
  // Antes de que `noteName` corte la línea: un enlace a medias ya no se reconoce.
  const start = note.content.slice(0, START);
  const whole = note.content.length < START;
  return noteName(
    { title: named(note.title), content: named(whole ? start : start.replace(CUT_LINK, '')) },
    titleOf
  );
};
const withoutLinks = (text: string): string =>
  text.replace(IMAGE, PICTURE).replace(LINK, ELSEWHERE);

const IMAGES = `(SELECT count(*)::int FROM note_attachments na
  JOIN attachments a ON a.id=na.attachment_id WHERE na.note_id=n.id AND a.state='active')`;

/** De la más nueva a la más antigua. El orden es el de creación, que no cambia entre páginas. */
export async function searchNotes(
  db: Db,
  scope: KeyScope,
  ask: NoteSearch
): Promise<{ notes: NoteFound[]; next: string | null }> {
  const from = positionOf('notas', ask.cursor);
  await needFolder(db, scope, ask.folder);
  const words = (ask.words ?? '').split(/\s+/).filter(Boolean);
  const r = await db.query<
    Position & NoteFound & { start: string; before: boolean; after: boolean }
  >(
    `WITH words AS MATERIALIZED (
      SELECT ${plain('w')} AS w,o FROM unnest($3::text[]) WITH ORDINALITY u(w,o)),
    found AS MATERIALIZED (
      SELECT v.id,v.at FROM (
        SELECT n.id,n.title,n.content,COALESCE(n.created_at,'epoch'::timestamp) AS at
        FROM notes n WHERE ${NOTE_SEEN}
        AND ($4::int IS NULL OR EXISTS (
          SELECT 1 FROM note_group_items i WHERE i.note_id=n.id AND i.group_id=$4))
        AND ($5::date IS NULL OR n.updated_at::timestamptz>=($5::date::timestamp ${MADRID}))
        AND ($6::timestamp IS NULL OR
          (COALESCE(n.created_at,'epoch'::timestamp),n.id)<($6::timestamp,$7::uuid))
        ORDER BY 4 DESC,n.id DESC OFFSET 0) v
      WHERE cardinality($3::text[])=0 OR NOT EXISTS (
        SELECT 1 FROM words, LATERAL (
          SELECT ${plain("v.title||E'\\n'||COALESCE(v.content,'')")} AS t OFFSET 0) h
        WHERE strpos(h.t,words.w)=0)
      ORDER BY v.at DESC,v.id DESC LIMIT ${PAGE + 1})
    SELECT n.id,n.title,to_char(found.at,'YYYY-MM-DD HH24:MI:SS.US') AS at,
      left(n.content,${START}) AS start,substr(n.content,p.first,${FRAGMENT}) AS fragment,
      p.first>1 AS before,length(n.content)>=p.first+${FRAGMENT} AS after,
      ${FOLDERS_OF_NOTE} AS folders,${IMAGES} AS images,
      ${moment('n.created_at')} AS created,${moment('n.updated_at')} AS changed
    FROM found JOIN notes n ON n.id=found.id
    CROSS JOIN LATERAL (SELECT GREATEST(1,COALESCE((
      SELECT min(s.p) FROM (SELECT strpos(${plain("COALESCE(n.content,'')")},w) AS p FROM words) s
      WHERE s.p>0),1)-${LEAD}) AS first) p
    ORDER BY found.at DESC,found.id DESC`,
    [
      scope.keyId,
      scope.userId,
      words,
      ask.folder ?? null,
      ask.changedSince ?? null,
      from?.at ?? null,
      from?.id ?? null,
    ]
  );
  const { rows, next } = page('notas', r.rows);
  return {
    notes: rows.map(n => ({
      id: n.id,
      title: nameOf({ title: n.title, content: n.start ?? '' }),
      fragment: fragmentOf(n),
      folders: n.folders,
      images: n.images,
      created: n.created,
      changed: n.changed,
    })),
    next,
  };
}

export interface NoteRead {
  id: string;
  title: string;
  content: string;
  version: number;
  folders: string[];
  images: number;
  created: string | null;
  changed: string | null;
  /** Las notas que enlaza y que esta llave ve. De las demás no se dice nada. */
  links: { id: string; title: string }[];
}

export async function readNote(db: Db, scope: KeyScope, id: string): Promise<NoteRead> {
  const note = (
    await db.query<Omit<NoteRead, 'links'>>(
      `SELECT n.id,n.title,COALESCE(n.content,'') AS content,n.version,${FOLDERS_OF_NOTE} AS folders,
      ${IMAGES} AS images,${moment('n.created_at')} AS created,${moment('n.updated_at')} AS changed
      FROM notes n WHERE ${NOTE_SEEN} AND n.id=$3`,
      [scope.keyId, scope.userId, id]
    )
  ).rows[0];
  if (!note) {
    throw new AskError('Esa nota no existe o esta llave no la ve.');
  }
  const ids = [...new Set([...note.content.matchAll(LINK)].map(found => found[1].toLowerCase()))];
  const seen = ids.length
    ? (
        await db.query<{ id: string; title: string; content: string }>(
          `SELECT n.id,n.title,left(COALESCE(n.content,''),${START}) AS content
          FROM notes n WHERE ${NOTE_SEEN} AND n.id=ANY($3::uuid[])`,
          [scope.keyId, scope.userId, ids]
        )
      ).rows
    : [];
  const titles = new Map(seen.map(n => [n.id, nameOf(n)]));
  return {
    ...note,
    title: nameOf(note, link => titles.get(link)),
    content: note.content
      .replace(IMAGE, PICTURE)
      .replace(LINK, (link, to: string) => (titles.has(to.toLowerCase()) ? link : UNSEEN)),
    links: ids
      .flatMap(link => {
        const title = titles.get(link);
        return title === undefined ? [] : [{ id: link, title }];
      })
      .slice(0, MAX_LINKS),
  };
}

export interface FolderSeen {
  id: number;
  name: string;
  notes: number;
}

export async function listFolders(db: Db, scope: KeyScope): Promise<FolderSeen[]> {
  const r = await db.query<FolderSeen>(
    `SELECT g.id,g.name,(SELECT count(*)::int FROM note_group_items i JOIN notes n ON n.id=i.note_id
      WHERE i.group_id=g.id AND ${NOTE_SEEN}) AS notes
    FROM note_groups g WHERE ${FOLDER_SEEN} ORDER BY g.position,g.id LIMIT ${MAX_FOLDERS}`,
    [scope.keyId, scope.userId]
  );
  return r.rows;
}

export const REMINDER_STATES = ['pendiente', 'completado', 'cancelado'] as const;
export type ReminderState = (typeof REMINDER_STATES)[number];

export interface ReminderSearch {
  from?: string;
  to?: string;
  state?: ReminderState;
  cursor?: string;
}
export interface ReminderFound {
  id: string;
  title: string;
  description: string | null;
  day: string;
  time: string | null;
  state: ReminderState;
  folder: string | null;
  note: { id: string; title: string } | null;
  steps: { text: string; done: boolean }[];
  repeat: {
    freq: string;
    every: number;
    days: number[] | null;
    until: string | null;
  } | null;
}

/** Del primero al último. Una nota o carpeta que la llave no ve sale como si no la hubiera. */
export async function listReminders(
  db: Db,
  scope: KeyScope,
  ask: ReminderSearch
): Promise<{ reminders: ReminderFound[]; next: string | null }> {
  const from = positionOf('recordatorios', ask.cursor);
  const r = await db.query<
    Position &
      Omit<ReminderFound, 'note'> & { note: { id: string; title: string; content: string } | null }
  >(
    `SELECT r.id,to_char(r.date_time,'YYYY-MM-DD HH24:MI:SS.US') AS at,r.title,r.description,
      to_char(r.date_time,'YYYY-MM-DD') AS day,
      CASE WHEN r.has_time IS TRUE THEN to_char(r.date_time,'HH24:MI') END AS time,
      s.name AS state,r.steps,
      (SELECT g.name FROM note_groups g WHERE g.id=r.folder_id AND ${FOLDER_SEEN}) AS folder,
      (SELECT json_build_object('id',n.id,'title',n.title,
        'content',left(COALESCE(n.content,''),${START}))
        FROM notes n WHERE n.id=r.note_id AND ${NOTE_SEEN}) AS note,
      (SELECT json_build_object('freq',rr.frequency,'every',rr.interval_value,'days',rr.weekdays,
        'until',to_char(rr.end_date,'YYYY-MM-DD'))
        FROM reminder_recurrence rr WHERE rr.reminder_id=r.id LIMIT 1) AS repeat
    FROM reminders r JOIN reminder_status s ON s.id=COALESCE(r.status_id,1)
    WHERE r.user_id=$2
    AND EXISTS (SELECT 1 FROM read_keys k WHERE k.id=$1 AND k.user_id=r.user_id AND k.reminders)
    AND ($3::date IS NULL OR r.date_time>=$3::date)
    AND ($4::date IS NULL OR r.date_time<$4::date+1)
    AND ($5::text IS NULL OR s.name=$5)
    AND ($6::timestamp IS NULL OR (r.date_time,r.id)>($6::timestamp,$7::uuid))
    ORDER BY r.date_time,r.id LIMIT ${PAGE + 1}`,
    [
      scope.keyId,
      scope.userId,
      ask.from ?? null,
      ask.to ?? null,
      ask.state ?? null,
      from?.at ?? null,
      from?.id ?? null,
    ]
  );
  const { rows, next } = page('recordatorios', r.rows);
  return {
    reminders: rows.map(({ at: _at, note, ...reminder }) => ({
      ...reminder,
      title: withoutLinks(reminder.title),
      description: reminder.description && withoutLinks(reminder.description),
      steps: (reminder.steps ?? []).map(({ text, done }) => ({ text: withoutLinks(text), done })),
      note: note && { id: note.id, title: nameOf(note) },
    })),
    next,
  };
}
