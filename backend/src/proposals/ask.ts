import { Pool, PoolClient } from 'pg';
import { AppError } from '../errors/AppError';
import { AskError, readNote } from '../mcp/queries';
import { FOLDER_SEEN, KeyScope, NOTE_SEEN } from '../noteAccess';
import { enqueueProposal } from '../push/proposals';
import { wakePushWorker } from '../push/worker';
import { lockPrincipals } from '../services/groupLocks';
import { digest, sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import {
  MAX_CONTENT,
  MAX_DESCRIPTION,
  MAX_REASON,
  MAX_TITLE,
} from '../validation/schemas/proposal.schema';
import type { KeyAutonomy } from '../validation/schemas/readKey.schema';
import { acceptIn, isPast } from './decide';

export const MAX_WAITING = 50;
export const MAX_PER_HOUR = 20;
export const WAITING_DAYS = 30;
const STATEMENT_MS = 4000;
const HOUR_MS = 3_600_000;

interface Key {
  name: string;
  autonomy: KeyAutonomy;
  all: boolean;
  reminders: boolean;
}
/** Qué clases hace sin preguntar cada nivel. */
const ALONE: Record<KeyAutonomy, readonly Kind[]> = {
  lee: [],
  propone: [],
  apunta: ['note', 'reminder'],
  escribe: ['note', 'reminder', 'change'],
};
type Kind = 'note' | 'change' | 'reminder';

export interface Asked {
  id: string;
  /** Ya está hecho, porque el nivel de la llave lo permite. Si no, espera a la persona. */
  done: boolean;
  noteId: string | null;
  /** La nota cambió después de leerla: por eso espera, aunque el nivel dejara hacerlo. */
  stale: boolean;
}
interface Draft {
  kind: Kind;
  title: string;
  content: string | null;
  noteId?: string;
  folderId?: number;
  base?: { title: string; content: string; version: number };
  remindAt?: Date;
  hasTime?: boolean;
  stale?: boolean;
}

function fits(text: string, max: number, what: string): string {
  if (text.length > max) {
    throw new AskError(`${what} no puede pasar de ${max} caracteres.`);
  }
  if (text.includes('\0')) {
    throw new AskError(`${what} tiene un carácter que no se puede guardar.`);
  }
  return text;
}
const PICTURES = 'Un asistente no puede poner imágenes en una nota.';
const noteText = (text: string) => {
  if (/!\[\[img:/i.test(text)) {
    throw new AskError(PICTURES);
  }
  return fits(text, MAX_CONTENT, 'El texto');
};

/**
 * Una petición de la llave, en su propia transacción de escritura. El nivel, las carpetas y la
 * caducidad se leen aquí, con la cuenta bloqueada: bajar el nivel o quitar la llave vale al momento.
 */
async function asking(
  scope: KeyScope,
  reason: string | undefined,
  prepare: (c: PoolClient, key: Key) => Promise<Draft>,
  db?: Pick<Pool, 'connect'>
): Promise<Asked> {
  const why = reason === undefined ? null : fits(reason, MAX_REASON, 'El motivo').trim() || null;
  const asked = await withTransaction(async c => {
    await c.query(`SET LOCAL statement_timeout=${STATEMENT_MS}`);
    await lockPrincipals(c, [scope.userId]);
    const now = sessionClock.now();
    const key = (
      await c.query<Key>(
        `SELECT name,autonomy,all_notes AS all,reminders FROM read_keys
        WHERE id=$1 AND user_id=$2 AND purpose='asistente' AND expires_at>$3 FOR KEY SHARE`,
        [scope.keyId, scope.userId, now]
      )
    ).rows[0];
    if (!key || key.autonomy === 'lee') {
      throw new AskError('Esta llave ya no puede proponer nada: solo lee.');
    }
    await countAsk(c, scope, now);
    const draft = await prepare(c, key);
    const id = await insert(c, scope, key, draft, why, now);
    const done = ALONE[key.autonomy].includes(draft.kind) && !draft.stale;
    const outcome = done ? await acceptIn(c, scope.userId, id, 'level') : undefined;
    await enqueueProposal(c, id, scope.userId);
    return { id, done, noteId: outcome?.note_id ?? null, stale: draft.stale ?? false };
  }, db).catch(error => {
    // Los avisos de la aplicación están escritos para leerse; los demás fallos no salen de aquí.
    throw error instanceof AppError ? new AskError(`${error.message}.`) : error;
  });
  wakePushWorker();
  return asked;
}

/** Hacer y proponer gastan lo mismo. La cuenta va aparte: rechazar o borrar no devuelve el turno. */
async function countAsk(c: PoolClient, scope: KeyScope, now: Date): Promise<void> {
  await c.query('DELETE FROM proposal_asks WHERE key_id=$1 AND asked_at<=$2', [
    scope.keyId,
    new Date(+now - HOUR_MS),
  ]);
  const { rows } = await c.query<{ hour: number; waiting: number }>(
    `SELECT (SELECT count(*)::int FROM proposal_asks WHERE key_id=$1) AS hour,
      (SELECT count(*)::int FROM proposals
        WHERE user_id=$2 AND state='waiting' AND expires_at>$3 AND key_name IS NOT NULL) AS waiting`,
    [scope.keyId, scope.userId, now]
  );
  if (rows[0].hour >= MAX_PER_HOUR) {
    throw new AskError(
      `Esta llave ya ha pedido ${MAX_PER_HOUR} cosas en la última hora. No se ha guardado nada: prueba más tarde.`
    );
  }
  if (rows[0].waiting >= MAX_WAITING) {
    throw new AskError(
      `Ya hay ${MAX_WAITING} propuestas esperando. No se ha guardado nada: la persona tiene que revisarlas antes.`
    );
  }
  await c.query('INSERT INTO proposal_asks(key_id,asked_at) VALUES($1,$2)', [scope.keyId, now]);
}

async function insert(
  c: PoolClient,
  scope: KeyScope,
  key: Key,
  draft: Draft,
  reason: string | null,
  now: Date
): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO proposals(user_id,key_id,key_name,asked_by,kind,reason,note_id,folder_id,title,content,
      base_title,base_content,base_version,base_read,remind_at,has_time,created_at,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
    [
      scope.userId,
      scope.keyId,
      key.name,
      digest(scope.keyId),
      draft.kind,
      reason,
      draft.noteId ?? null,
      draft.folderId ?? null,
      draft.title,
      draft.content,
      draft.base?.title ?? null,
      draft.base?.content ?? null,
      draft.base?.version ?? null,
      !draft.stale,
      draft.remindAt ?? null,
      draft.hasTime ?? null,
      now,
      new Date(+now + WAITING_DAYS * 24 * HOUR_MS),
    ]
  );
  return rows[0].id;
}

/** Bloquea una nota que la llave ve y que no comparte nadie. */
async function lockNote(c: PoolClient, scope: KeyScope, id: string) {
  const note = (
    await c.query<{ id: string; title: string; content: string; version: number; shared: boolean }>(
      `SELECT n.id,n.title,COALESCE(n.content,'') AS content,n.version,
        EXISTS(SELECT 1 FROM shared_notes s WHERE s.note_id=n.id) AS shared
      FROM notes n WHERE n.id=$3 AND ${NOTE_SEEN} FOR UPDATE OF n`,
      [scope.keyId, scope.userId, id]
    )
  ).rows[0];
  if (!note) {
    throw new AskError('Esa nota no existe o esta llave no la ve.');
  }
  if (note.shared) {
    throw new AskError(
      'Esa nota está compartida con otras personas: un asistente no puede tocarla.'
    );
  }
  return note;
}

export interface NoteAsk {
  title?: string;
  content?: string;
  folderId?: number;
  reason?: string;
}
export const askNote = (scope: KeyScope, ask: NoteAsk, db?: Pick<Pool, 'connect'>) =>
  asking(
    scope,
    ask.reason,
    async (c, key) => {
      const title = fits((ask.title ?? '').trim(), MAX_TITLE, 'El título');
      const content = noteText(ask.content ?? '');
      if (!title && !content.trim()) {
        throw new AskError('La nota no puede estar vacía.');
      }
      if (ask.folderId === undefined) {
        if (!key.all) {
          throw new AskError('Esta llave solo llega a unas carpetas: di en cuál va la nota.');
        }
        return { kind: 'note', title, content };
      }
      const folder = await c.query(
        `SELECT 1 FROM note_groups g WHERE g.id=$3 AND ${FOLDER_SEEN} FOR KEY SHARE OF g`,
        [scope.keyId, scope.userId, ask.folderId]
      );
      if (!folder.rowCount) {
        throw new AskError('Esa carpeta no existe o esta llave no la ve.');
      }
      return { kind: 'note', title, content, folderId: ask.folderId };
    },
    db
  );

export interface ChangeAsk {
  id: string;
  /** La versión que dio leer_nota. */
  version: number;
  title?: string;
  content?: string;
  reason?: string;
}
export const askChange = (scope: KeyScope, ask: ChangeAsk, db?: Pick<Pool, 'connect'>) =>
  asking(
    scope,
    ask.reason,
    async c => {
      const note = await lockNote(c, scope, ask.id);
      if (ask.version > note.version) {
        throw new AskError('Esa versión no existe. Vuelve a leer la nota con leer_nota.');
      }
      const shown = await readNote(c, scope, note.id);
      if (ask.content !== undefined && shown.content !== note.content) {
        throw new AskError(
          'Esa nota tiene imágenes o enlaces que esta llave no ve, y cambiar su texto los borraría. Solo se puede cambiar el título.'
        );
      }
      const asked = ask.title?.trim();
      // Una nota sin título se lee con el principio de su texto: devolverlo igual no es ponérselo.
      const title =
        asked === undefined || asked === shown.title
          ? note.title
          : fits(asked, MAX_TITLE, 'El título');
      const content = ask.content === undefined ? note.content : noteText(ask.content);
      if (title === note.title && content === note.content) {
        throw new AskError('La nota ya está así: no hay nada que cambiar.');
      }
      if (!title.trim() && !content.trim()) {
        throw new AskError('La nota no puede quedar vacía.');
      }
      const { title: baseTitle, content: baseContent } = note;
      return {
        kind: 'change',
        noteId: note.id,
        title,
        content,
        // Con la versión que leyó: si ya no es la de ahora, la persona lo ve como cambiada.
        base: { title: baseTitle, content: baseContent, version: ask.version },
        stale: ask.version !== note.version,
      };
    },
    db
  );

const madridDay = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', dateStyle: 'short' }).format(at);

export interface ReminderAsk {
  title: string;
  description?: string;
  /** Día y hora de Madrid. Sin hora es para todo el día. */
  day: string;
  time?: string;
  noteId?: string;
  reason?: string;
}
export const askReminder = (scope: KeyScope, ask: ReminderAsk, db?: Pick<Pool, 'connect'>) =>
  asking(
    scope,
    ask.reason,
    async (c, key) => {
      if (!key.reminders) {
        throw new AskError('Esta llave no llega a los recordatorios.');
      }
      const title = fits(ask.title.trim(), MAX_TITLE, 'El título');
      if (!title) {
        throw new AskError('El recordatorio necesita un título.');
      }
      const content = fits(ask.description ?? '', MAX_DESCRIPTION, 'La descripción');
      // Antes de PostgreSQL, que no entiende el año 0000.
      if (ask.day < madridDay(sessionClock.now())) {
        throw new AskError('Esa fecha ya ha pasado.');
      }
      const noteId = ask.noteId && (await lockNote(c, scope, ask.noteId)).id;
      const hasTime = ask.time !== undefined;
      const { rows } = await c.query<{ at: Date }>(
        "SELECT ($1::date+$2::time) AT TIME ZONE 'Europe/Madrid' AS at",
        [ask.day, ask.time ?? '00:00']
      );
      if (await isPast(c, rows[0].at, hasTime)) {
        throw new AskError('Esa fecha ya ha pasado.');
      }
      return { kind: 'reminder', title, content, noteId, remindAt: rows[0].at, hasTime };
    },
    db
  );

/** Lo último que ha pedido esta llave y en qué quedó. Nunca lo que la persona escribió al aceptar. */
export async function myProposals(c: Pick<PoolClient, 'query'>, scope: KeyScope) {
  return (
    await c.query<{
      id: string;
      kind: Kind;
      state: 'waiting' | 'expired' | 'accepted' | 'done' | 'rejected' | 'undone';
      created: string;
      decided: string | null;
      reason: string | null;
      noteId: string | null;
    }>(
      `SELECT p.id,p.kind,p.reason,
        CASE WHEN p.state='waiting' AND p.expires_at<=$4 THEN 'expired'
          WHEN p.state='accepted' AND p.decided_by='level' THEN 'done' ELSE p.state END AS state,
        to_char(p.created_at AT TIME ZONE 'Europe/Madrid','YYYY-MM-DD HH24:MI') AS created,
        to_char(p.decided_at AT TIME ZONE 'Europe/Madrid','YYYY-MM-DD HH24:MI') AS decided,
        (SELECT n.id FROM notes n WHERE n.id=p.note_id AND ${NOTE_SEEN}) AS "noteId"
      FROM proposals p
      WHERE p.user_id=$2 AND p.asked_by=$3 AND EXISTS(SELECT 1 FROM read_keys k WHERE k.id=$1)
      ORDER BY p.created_at DESC,p.id LIMIT ${MAX_WAITING}`,
      [scope.keyId, scope.userId, digest(scope.keyId), sessionClock.now()]
    )
  ).rows;
}
