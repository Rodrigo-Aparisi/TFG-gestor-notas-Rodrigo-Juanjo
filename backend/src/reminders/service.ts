import { Pool, PoolClient } from 'pg';
import { logger } from '../config/logger';
import { pool } from '../database';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/AppError';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import { escapeLikeValue, plain, plainSql } from '../utils/queryHelpers';
import { createReminderJobs } from './jobs';
import { isoWeekday, minGapDays, nextDate, RepeatFrequency, RepeatRule } from './repeat';

// Recordatorios y sus series. Cada vez de una serie es una fila normal de `reminders`; la regla
// (`reminder_recurrence`) apunta a la única viva, la que toca. Al completarla, saltarla o vencer se
// crea la siguiente y la regla pasa a ella; la anterior queda como una fila suelta.
//
// `date_time` guarda la hora de pared de Madrid. Todo lo que entra o sale es un instante.
//
// Orden de bloqueo, el mismo que siguen los borrados en cascada: usuario, notas, carpetas,
// recordatorio, regla. El del usuario pone en fila todos los cambios de una misma cuenta.

const PENDING = 1;
const DONE = 2;
const YEAR_MS = 366 * 86_400_000;
const MADRID = "AT TIME ZONE 'Europe/Madrid'";
const PENDING_LIMIT = 1000;

export interface ReminderStep {
  id: string;
  text: string;
  done: boolean;
}
export interface RepeatInput {
  freq: RepeatFrequency;
  every: number;
  days?: number[] | null;
  until?: string | null;
}
export interface ReminderInput {
  title: string;
  description?: string;
  dateTime: Date;
  hasTime: boolean;
  sendEmail?: boolean;
  /** En los aparatos con avisos activados. */
  sendPush?: boolean;
  statusId?: number;
  /** Con hora, minutos antes (0, 15, 60, 1440); todo el día, días antes (0, 1, 7). */
  noticeBefore?: number | null;
  folderId?: number | null;
  noteId?: string | null;
  steps?: ReminderStep[];
  /** Sin poner: no se toca. null: deja de repetirse. */
  repeat?: RepeatInput | null;
}
/** Volver a crear uno recién borrado, con lo que `remove` dijo de su aviso. */
export interface ReminderRestore {
  emailSent: boolean;
  snoozedUntil?: Date | null;
}
export interface Reminder {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  dateTime: Date;
  hasTime: boolean;
  sendEmail: boolean;
  sendPush: boolean;
  /** Avisa otra vez a esta hora; `dateTime` no se mueve. */
  snoozedUntil: Date | null;
  statusId: number;
  statusName: string | null;
  noticeBefore: number | null;
  folderId: number | null;
  noteId: string | null;
  note: { id: string; title: string | null; content: string | null; isDeleted: boolean } | null;
  steps: ReminderStep[];
  seriesId: string | null;
  /** Solo en la fila viva de la serie. */
  repeat: RepeatRule | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface ReminderChange {
  reminder: Reminder;
  /** La vez siguiente, si este cambio la ha creado. */
  next?: Reminder;
  /** La vez siguiente que deshacer un completado ha quitado. */
  removedId?: string;
}

/** Lo que se puede hacer desde un aviso: posponerlo hasta una hora o, sin ella, darlo por hecho. */
export interface DeliveryAction {
  until?: Date;
}
/** Sin título ni texto: quien tiene la llave de un aviso no tiene la cuenta. */
export interface DeliveryResult {
  reminderId: string;
  statusId: number;
  snoozedUntil: Date | null;
}

type When = Pick<ReminderInput, 'dateTime' | 'hasTime' | 'noticeBefore'>;
/** Un cambio de estado o de fecha dentro de un lote. */
export type ReminderBatchItem = { id: string } & (
  | { statusId: number }
  /** `expected`: solo si sigue teniendo esta fecha. */
  | (When & { expected?: When })
);

type Links = { noteId: string | null; folderId: number | null };

/** Una fila bloqueada, con lo que hace falta para decidir. */
interface Row {
  id: string;
  day: string;
  dateTime: Date;
  status: number;
  hasTime: boolean;
  sendEmail: boolean;
  sendPush: boolean;
  snoozedUntil: Date | null;
  notice: number | null;
  steps: ReminderStep[];
  expired: boolean;
  seriesId: string | null;
  rule: RepeatRule | null;
  /** La fila viva de su serie; si es esta, `live` es true. */
  currentId: string | null;
  live: boolean;
}

// $1 es siempre el usuario en las lecturas públicas.
export const REMINDERS_OF_USER = `
  SELECT r.id, r.user_id AS "userId", r.title, r.description,
    r.date_time ${MADRID} AS "dateTime", r.has_time IS TRUE AS "hasTime",
    r.send_email IS TRUE AS "sendEmail", r.send_push AS "sendPush",
    r.snoozed_until AS "snoozedUntil", COALESCE(r.status_id,1) AS "statusId",
    rs.name AS "statusName", r.notice_before AS "noticeBefore", r.folder_id AS "folderId",
    r.note_id AS "noteId", r.steps, r.series_id AS "seriesId",
    CASE WHEN n.id IS NOT NULL THEN jsonb_build_object('id',n.id,'title',n.title,
      'content',left(n.content,500),'isDeleted',n.is_deleted IS TRUE) END AS note,
    CASE WHEN rr.id IS NOT NULL THEN jsonb_build_object('freq',rr.frequency,'every',rr.interval_value,
      'days',rr.weekdays,'until',to_char(rr.end_date,'YYYY-MM-DD'),'anchorDay',rr.anchor_day) END AS repeat,
    r.created_at AS "createdAt", r.updated_at AS "updatedAt"
  FROM reminders r
  LEFT JOIN reminder_status rs ON rs.id=r.status_id
  LEFT JOIN reminder_recurrence rr ON rr.reminder_id=r.id
  LEFT JOIN notes n ON n.id=r.note_id AND n.user_id=r.user_id
  WHERE r.user_id=$1`;

/** Con hora vence al llegar; todo el día, al acabar el día en Madrid. */
const expired = (now: string) => `CASE WHEN r.has_time IS TRUE THEN r.date_time ${MADRID} <= ${now}
  ELSE r.date_time::date < (${now}::timestamptz ${MADRID})::date END`;

/** Donde se busca: título, descripción, pasos y el nombre de su nota (o la línea que hace de título). */
const WRITTEN = plainSql(`concat_ws(E'\\n',r.title,r.description,
  (SELECT string_agg(step->>'text',E'\\n') FROM jsonb_array_elements(r.steps) step),
  CASE WHEN n.is_deleted IS NOT TRUE THEN COALESCE(NULLIF(btrim(n.title),''),
    split_part(ltrim(n.content,E' \\t\\r\\n'),E'\\n',1)) END)`);

const notFound = () => new NotFoundError('Recordatorio no encontrado');
const inPast = () =>
  new BadRequestError('La fecha del recordatorio ya ha pasado', 'REMINDER_IN_PAST');
const notCurrent = () =>
  new ConflictError(
    'Este recordatorio ya no es el que toca en su serie. Vuelve a cargar la página.',
    'REMINDER_NOT_CURRENT'
  );

function checkNotice(row: Row): void {
  if (row.notice !== null && !(row.hasTime ? [0, 15, 60, 1440] : [0, 1, 7]).includes(row.notice)) {
    throw new BadRequestError('Ese aviso no vale para este recordatorio');
  }
}

function checkRule(row: Row, rule: RepeatRule): void {
  if (rule.until !== null && rule.until < row.day) {
    throw new BadRequestError('La repetición no puede terminar antes de la fecha del recordatorio');
  }
  // La primera vez puede caer fuera de los días elegidos y quedar más cerca de la segunda.
  const second = nextDate(rule, row.day);
  const first = second ? (Date.parse(second) - Date.parse(row.day)) / 86_400_000 : Infinity;
  // Con hora el aviso más largo es un día antes, a la misma hora: siempre cabe.
  const notifies = row.sendEmail || row.sendPush;
  if (notifies && !row.hasTime && (row.notice ?? 1) >= Math.min(first, minGapDays(rule))) {
    throw new BadRequestError('El aviso llegaría antes de la vez anterior: elige uno más corto');
  }
}

/** El día del mes solo se conserva si no cambian la fecha ni el tipo de regla: 31 de enero, 28 de febrero, 31 de marzo. */
function buildRule(input: RepeatInput, before: Row | null, day: string): RepeatRule {
  const byMonth = (freq: RepeatFrequency) => freq === 'monthly' || freq === 'yearly';
  const old = before?.live ? before.rule : null;
  const keep = old && before?.day === day && byMonth(old.freq) && byMonth(input.freq);
  return {
    freq: input.freq,
    every: input.every,
    days: input.freq !== 'weekly' ? null : input.days?.length ? input.days : [isoWeekday(day)],
    anchorDay: keep ? old.anchorDay : Number(day.slice(8)),
    until: input.until ?? null,
  };
}

export function createReminderService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  const { syncReminderJobs } = createReminderJobs(clock);
  const transaction = <T>(fn: (c: PoolClient) => Promise<T>) => withTransaction(fn, db);

  async function read(c: Pool | PoolClient, userId: string, id: string): Promise<Reminder> {
    const { rows } = await c.query<Reminder>(`${REMINDERS_OF_USER} AND r.id=$2`, [userId, id]);
    if (!rows[0]) {
      throw notFound();
    }
    return rows[0];
  }

  /** Bloquea la cuenta; false si ya no existe. */
  async function lockUser(c: PoolClient, userId: string): Promise<boolean> {
    return (
      (await c.query('SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE', [userId])).rowCount === 1
    );
  }

  /** Bloquea lo enlazado y comprueba solo los enlaces nuevos: uno que ya estaba no impide guardar. */
  async function lockLinks(
    c: PoolClient,
    userId: string,
    links: Pick<ReminderInput, 'noteId' | 'folderId'>,
    old: Links[] = []
  ): Promise<void> {
    const notes = await c.query<{ id: string; usable: boolean }>(
      `SELECT id, user_id=$2 AND is_deleted IS NOT TRUE AS usable
       FROM notes WHERE id=ANY($1::uuid[]) ORDER BY id FOR KEY SHARE`,
      [[...old.map(o => o.noteId), links.noteId].filter(Boolean), userId]
    );
    const folders = await c.query<{ id: number; usable: boolean }>(
      `SELECT id, user_id=$2 AS usable
       FROM note_groups WHERE id=ANY($1::int[]) ORDER BY id FOR KEY SHARE`,
      [[...old.map(o => o.folderId), links.folderId].filter(id => typeof id === 'number'), userId]
    );
    const { noteId, folderId } = links;
    if (
      noteId &&
      !old.some(o => o.noteId === noteId) &&
      !notes.rows.some(n => n.id === noteId && n.usable)
    ) {
      throw new BadRequestError('Esa nota no existe o está en la papelera');
    }
    if (
      typeof folderId === 'number' &&
      !old.some(o => o.folderId === folderId) &&
      !folders.rows.some(f => f.id === folderId && f.usable)
    ) {
      throw new BadRequestError('Esa carpeta no existe');
    }
  }

  /** La fila ya bloqueada, tal y como está ahora dentro de la transacción. */
  async function load(c: PoolClient, id: string): Promise<Row> {
    const { rows } = await c.query(
      `SELECT r.id, to_char(r.date_time,'YYYY-MM-DD') AS day, r.date_time ${MADRID} AS "dateTime",
         COALESCE(r.status_id,1) AS status, r.has_time IS TRUE AS "hasTime",
         r.send_email IS TRUE AS "sendEmail", r.send_push AS "sendPush",
         r.snoozed_until AS "snoozedUntil", r.notice_before AS notice, r.steps,
         ${expired('$2')} AS expired, r.series_id AS "seriesId", rr.reminder_id AS "currentId",
         rr.reminder_id IS NOT DISTINCT FROM r.id AS live,
         CASE WHEN rr.id IS NOT NULL THEN jsonb_build_object('freq',rr.frequency,
           'every',rr.interval_value,'days',rr.weekdays,'anchorDay',rr.anchor_day,
           'until',to_char(rr.end_date,'YYYY-MM-DD')) END AS rule
       FROM reminders r LEFT JOIN reminder_recurrence rr ON rr.id=r.series_id WHERE r.id=$1`,
      [id, clock()]
    );
    return rows[0];
  }

  /** Bloquea los recordatorios en el orden de arriba; false si alguno ya no existe o es de otra cuenta. */
  async function lockAll(
    c: PoolClient,
    userId: string,
    ids: string[],
    links: Pick<ReminderInput, 'noteId' | 'folderId'> = {}
  ): Promise<boolean> {
    if (!(await lockUser(c, userId))) {
      return false;
    }
    const mine = 'FROM reminders r WHERE r.id=ANY($1::uuid[]) AND r.user_id=$2';
    const old = await c.query<Links>(
      `SELECT r.note_id AS "noteId", r.folder_id AS "folderId" ${mine}`,
      [ids, userId]
    );
    if (old.rowCount !== ids.length) {
      return false;
    }
    await lockLinks(c, userId, links, old.rows);
    const locked = await c.query(`SELECT 1 ${mine} ORDER BY r.id FOR UPDATE OF r`, [ids, userId]);
    if (locked.rowCount !== ids.length) {
      return false;
    }
    await c.query(
      `SELECT 1 FROM reminder_recurrence
       WHERE id IN (SELECT series_id FROM reminders WHERE id=ANY($1::uuid[])) ORDER BY id FOR UPDATE`,
      [ids]
    );
    return true;
  }

  async function lock(
    c: PoolClient,
    userId: string,
    id: string,
    links?: Pick<ReminderInput, 'noteId' | 'folderId'>
  ): Promise<Row | null> {
    return (await lockAll(c, userId, [id], links)) ? load(c, id) : null;
  }

  async function lockOrFail(...args: Parameters<typeof lock>): Promise<Row> {
    const row = await lock(...args);
    if (!row) {
      throw notFound();
    }
    return row;
  }

  const freshSteps = (row: Row) =>
    JSON.stringify(row.steps.map(step => ({ ...step, done: false })));

  /** Crea la vez siguiente a la viva y le pasa la regla; sin siguiente, la serie termina. */
  async function advance(c: PoolClient, row: Row): Promise<string | null> {
    const day = row.rule && nextDate(row.rule, row.day);
    if (!day) {
      await c.query('DELETE FROM reminder_recurrence WHERE id=$1', [row.seriesId]);
      return null;
    }
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO reminders(user_id,title,description,date_time,has_time,send_email,send_push,status_id,
         notice_before,folder_id,note_id,series_id,steps)
       SELECT user_id,title,description,$2::date+date_time::time,has_time,send_email,send_push,${PENDING},
         notice_before,folder_id,note_id,series_id,$3::jsonb
       FROM reminders WHERE id=$1 RETURNING id`,
      [row.id, day, freshSteps(row)]
    );
    await c.query('UPDATE reminder_recurrence SET reminder_id=$2 WHERE id=$1', [
      row.seriesId,
      rows[0].id,
    ]);
    await syncReminderJobs(c, rows[0].id);
    return rows[0].id;
  }

  /**
   * Deshacer un completado: si la siguiente es justo la que saldría de esta, se quita y la serie
   * vuelve a esta. Si no (la movieron o la cambiaron solo a ella), la siguiente se queda.
   */
  async function takeBack(c: PoolClient, row: Row): Promise<string | null> {
    if (!row.rule || !row.currentId || row.live || row.expired) {
      return null;
    }
    const copied = (t: string) =>
      `(${t}.date_time::time,${t}.has_time,${t}.title,${t}.description,${t}.send_email,
        ${t}.send_push,${t}.notice_before,${t}.folder_id,${t}.note_id)`;
    const { rows } = await c.query<{ day: string; steps: ReminderStep[] }>(
      `SELECT to_char(n.date_time,'YYYY-MM-DD') AS day, n.steps
       FROM reminders n JOIN reminders r ON r.id=$2
       WHERE n.id=$1 AND n.updated_at=n.created_at AND n.status_id=${PENDING}
         AND ${copied('n')} IS NOT DISTINCT FROM ${copied('r')} FOR UPDATE OF n`,
      [row.currentId, row.id]
    );
    if (
      rows[0]?.day !== nextDate(row.rule, row.day) ||
      JSON.stringify(rows[0]?.steps) !== freshSteps(row)
    ) {
      return null;
    }
    // Primero la regla: borrar la fila a la que apunta se la llevaría en cascada.
    await c.query('UPDATE reminder_recurrence SET reminder_id=$2 WHERE id=$1', [
      row.seriesId,
      row.id,
    ]);
    await c.query('DELETE FROM reminders WHERE id=$1', [row.currentId]);
    return row.currentId;
  }

  async function applyStatus(
    c: PoolClient,
    row: Row,
    status: number,
    quiet = false
  ): Promise<{ nextId?: string | null; removedId?: string | null }> {
    if (status === row.status) {
      return {};
    }
    await c.query('UPDATE reminders SET status_id=$2 WHERE id=$1', [row.id, status]);
    await syncReminderJobs(c, row.id, { quiet });
    if (status === PENDING) {
      return { removedId: await takeBack(c, row) };
    }
    return row.live ? { nextId: await advance(c, row) } : {};
  }

  /**
   * Vuelve a avisar a esa hora, por donde ya avisaba. Una hora pasada es ahora: se pidió sin conexión
   * y ha llegado tarde. `null` lo deja como estaba, sin repetir un aviso cuya hora ya pasó.
   */
  async function postpone(c: PoolClient, row: Row, until: Date | null): Promise<void> {
    if (row.status !== PENDING) {
      throw new ConflictError('Este recordatorio ya está resuelto', 'REMINDER_RESOLVED');
    }
    const now = clock();
    if (until && +until > +now + YEAR_MS) {
      throw new BadRequestError('Como mucho, dentro de un año');
    }
    await c.query('UPDATE reminders SET snoozed_until=$2 WHERE id=$1', [
      row.id,
      until && new Date(Math.max(+until, +now)),
    ]);
    await syncReminderJobs(c, row.id, { quiet: until === null });
  }

  async function result(
    c: PoolClient,
    userId: string,
    id: string,
    { nextId, removedId }: { nextId?: string | null; removedId?: string | null }
  ): Promise<ReminderChange> {
    return {
      reminder: await read(c, userId, id),
      ...(nextId && { next: await read(c, userId, nextId) }),
      ...(removedId && { removedId }),
    };
  }

  async function saveRule(c: PoolClient, row: Row, rule: RepeatRule): Promise<void> {
    checkRule(row, rule);
    const values = [rule.freq, rule.every, rule.days, rule.anchorDay, rule.until];
    if (row.live) {
      await c.query(
        `UPDATE reminder_recurrence SET frequency=$2,interval_value=$3,weekdays=$4,anchor_day=$5,
           end_date=$6 WHERE id=$1`,
        [row.seriesId, ...values]
      );
      return;
    }
    await c.query(
      `WITH rule AS (
         INSERT INTO reminder_recurrence(reminder_id,frequency,interval_value,weekdays,anchor_day,end_date)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id
       ) UPDATE reminders SET series_id=rule.id FROM rule WHERE reminders.id=$1`,
      [row.id, ...values]
    );
  }

  /** Cambia una fila ya bloqueada; si es la viva, los cambios valen para su serie. */
  async function edit(
    c: PoolClient,
    before: Row,
    patch: Partial<ReminderInput>,
    quiet = false
  ): ReturnType<typeof applyStatus> {
    const { repeat } = patch;
    if (repeat !== undefined && before.seriesId && !before.live) {
      throw notCurrent();
    }
    if (repeat && before.status !== PENDING) {
      throw new BadRequestError('Solo se puede repetir un recordatorio pendiente');
    }
    // El mismo instante no se vuelve a escribir: una hora que no existe por el cambio de hora
    // se guardaría una hora más tarde.
    const moved = patch.dateTime !== undefined && +patch.dateTime !== +before.dateTime;
    const hasTime = patch.hasTime ?? before.hasTime;
    const newKind = hasTime !== before.hasTime;
    const notice =
      patch.noticeBefore !== undefined ? patch.noticeBefore : newKind ? null : before.notice;
    await c.query(
      `UPDATE reminders SET title=COALESCE($2,title), description=COALESCE($3,description),
         date_time=COALESCE($4::timestamptz ${MADRID},date_time), has_time=$5,
         send_email=COALESCE($6,send_email), send_push=COALESCE($13,send_push), notice_before=$7,
         snoozed_until=CASE WHEN $14 THEN NULL ELSE snoozed_until END,
         folder_id=CASE WHEN $8 THEN $9 ELSE folder_id END,
         note_id=CASE WHEN $10 THEN $11::uuid ELSE note_id END,
         steps=COALESCE($12::jsonb,steps)
       WHERE id=$1`,
      [
        before.id,
        patch.title,
        patch.description,
        moved ? patch.dateTime : null,
        hasTime,
        patch.sendEmail,
        notice,
        patch.folderId !== undefined,
        patch.folderId ?? null,
        patch.noteId !== undefined,
        patch.noteId ?? null,
        patch.steps && JSON.stringify(patch.steps),
        patch.sendPush,
        // Otra fecha u otro aviso es una decisión más nueva que haberlo pospuesto.
        moved || newKind || notice !== before.notice,
      ]
    );
    const row = await load(c, before.id);
    checkNotice(row);
    const repeats = repeat === undefined ? before.live && before.rule : repeat;
    if (repeats) {
      if (row.expired && (moved || newKind || !before.live)) {
        throw inPast();
      }
      await saveRule(c, row, buildRule(repeats, before, row.day));
    } else if (before.live) {
      await c.query('DELETE FROM reminder_recurrence WHERE id=$1', [before.seriesId]);
    }
    await syncReminderJobs(c, before.id, { quiet });
    return applyStatus(c, await load(c, before.id), patch.statusId ?? before.status, quiet);
  }

  /** Dentro de la transacción de quien llama: la nota que nace con su recordatorio. */
  async function createIn(
    c: PoolClient,
    userId: string,
    input: ReminderInput & { restore?: ReminderRestore }
  ): Promise<Reminder> {
    if (!(await lockUser(c, userId))) {
      throw notFound();
    }
    await lockLinks(c, userId, input);
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO reminders(user_id,title,description,date_time,has_time,send_email,status_id,
         notice_before,folder_id,note_id,steps,send_push,snoozed_until)
       VALUES($1,$2,$3,$4::timestamptz ${MADRID},$5,$6,${PENDING},$7,$8,$9,$10::jsonb,$11,$12)
       RETURNING id`,
      [
        userId,
        input.title,
        input.description ?? '',
        input.dateTime,
        input.hasTime,
        input.sendEmail ?? false,
        input.noticeBefore ?? null,
        input.folderId ?? null,
        input.noteId ?? null,
        JSON.stringify(input.steps ?? []),
        input.sendPush ?? false,
        input.restore?.snoozedUntil ?? null,
      ]
    );
    const row = await load(c, rows[0].id);
    checkNotice(row);
    if (input.repeat) {
      if (row.expired) {
        throw inPast();
      }
      await saveRule(c, row, buildRule(input.repeat, null, row.day));
    }
    await syncReminderJobs(c, row.id, { alreadySent: input.restore?.emailSent });
    await applyStatus(c, await load(c, row.id), input.statusId ?? PENDING);
    return read(c, userId, row.id);
  }

  return {
    createIn,

    get: (userId: string, id: string): Promise<Reminder> => read(db, userId, id),

    create(
      userId: string,
      input: ReminderInput & { restore?: ReminderRestore }
    ): Promise<Reminder> {
      return transaction(c => createIn(c, userId, input));
    },

    /** Con `one`, la vez siguiente se crea antes y en su día: lo que cambie es solo de esta. */
    update(
      userId: string,
      id: string,
      patch: Partial<ReminderInput>,
      scope?: 'one'
    ): Promise<ReminderChange> {
      return transaction(async c => {
        const before = await lockOrFail(c, userId, id, patch);
        if (scope !== 'one' || !before.live) {
          return result(c, userId, id, await edit(c, before, patch));
        }
        const nextId = await advance(c, before);
        await edit(c, await load(c, id), patch);
        return result(c, userId, id, { nextId });
      });
    },

    /** Varios a la vez, todo o nada. Un aviso cuya hora ya pasó no se manda: serían decenas de golpe. */
    batch(userId: string, items: ReminderBatchItem[]): Promise<ReminderChange[]> {
      return transaction(async c => {
        const ids = items.map(item => item.id);
        if (!(await lockAll(c, userId, ids))) {
          throw notFound();
        }
        const changes: ReminderChange[] = [];
        for (const item of items) {
          const row = await load(c, item.id);
          const expected = 'statusId' in item ? undefined : item.expected;
          if (
            expected &&
            (+expected.dateTime !== +row.dateTime ||
              expected.hasTime !== row.hasTime ||
              (expected.noticeBefore ?? null) !== row.notice)
          ) {
            throw new ConflictError('La fecha ha cambiado después', 'REMINDER_CHANGED');
          }
          const change =
            'statusId' in item
              ? await applyStatus(c, row, item.statusId, true)
              : await edit(c, row, item, true);
          changes.push(await result(c, userId, item.id, change));
        }
        return changes;
      });
    },

    setStatus(userId: string, id: string, status: number): Promise<ReminderChange> {
      return transaction(async c =>
        result(c, userId, id, await applyStatus(c, await lockOrFail(c, userId, id), status))
      );
    },

    snooze(userId: string, id: string, until: Date | null): Promise<Reminder> {
      return transaction(async c => {
        await postpone(c, await lockOrFail(c, userId, id), until);
        return read(c, userId, id);
      });
    },

    /**
     * "Hecho" o "Más tarde" desde el propio aviso, sin sesión: la llave del envío dice cuál es y vale
     * solo para él. Si le han cambiado la fecha después de avisar, el aviso ya no habla de lo mismo.
     */
    actOnDelivery(tokenDigest: string, action: DeliveryAction): Promise<DeliveryResult> {
      return transaction(async c => {
        const found = await c.query<{ id: string; reminderId: string; userId: string }>(
          `SELECT p.id, p.reminder_id AS "reminderId", r.user_id AS "userId"
           FROM push_deliveries p JOIN reminders r ON r.id=p.reminder_id
           WHERE p.token_digest=$1 AND p.expires_at>$2 AND r.user_id IS NOT NULL`,
          [tokenDigest, clock()]
        );
        const target = found.rows[0];
        const row = target && (await lock(c, target.userId, target.reminderId));
        // Se mira otra vez con la cuenta bloqueada: cerrar la sesión del aparato borra sus envíos.
        const delivery = row
          ? await c.query<{ at: Date; acted: string | null }>(
              'SELECT reminder_at AS at, acted FROM push_deliveries WHERE id=$1 FOR UPDATE',
              [target.id]
            )
          : null;
        if (!row || !delivery?.rows[0]) {
          throw new NotFoundError('Este aviso ya no sirve. Abre Olympus.');
        }
        const { at, acted } = delivery.rows[0];
        const what = action.until ? `later ${action.until.toISOString()}` : 'done';
        if (acted !== what) {
          if (+at !== +row.dateTime) {
            throw new ConflictError('La fecha ha cambiado después', 'REMINDER_CHANGED');
          }
          if (action.until) {
            await postpone(c, row, action.until);
          } else if (row.status === PENDING) {
            await applyStatus(c, row, DONE);
          }
          await c.query('UPDATE push_deliveries SET acted=$2 WHERE id=$1', [target.id, what]);
        }
        const { rows } = await c.query<DeliveryResult>(
          `SELECT id AS "reminderId", COALESCE(status_id,1) AS "statusId",
             snoozed_until AS "snoozedUntil" FROM reminders WHERE id=$1`,
          [row.id]
        );
        return rows[0];
      });
    },

    setStep(userId: string, id: string, stepId: string, done: boolean): Promise<Reminder> {
      return transaction(async c => {
        const { steps } = await lockOrFail(c, userId, id);
        if (!steps.some(step => step.id === stepId)) {
          throw new NotFoundError('Ese paso ya no existe');
        }
        await c.query('UPDATE reminders SET steps=$2::jsonb WHERE id=$1', [
          id,
          JSON.stringify(steps.map(step => (step.id === stepId ? { ...step, done } : step))),
        ]);
        return read(c, userId, id);
      });
    },

    /**
     * `one` salta esta vez y deja la siguiente; `all` termina la serie. Las ya pasadas se quedan.
     * `emailSent` dice si su aviso ya había salido: restaurarlo no debe mandarlo otra vez.
     */
    remove(
      userId: string,
      id: string,
      scope?: 'one' | 'all'
    ): Promise<{ next?: Reminder; emailSent: boolean }> {
      return transaction(async c => {
        const row = await lockOrFail(c, userId, id);
        if (row.live && !scope) {
          throw new BadRequestError('Elige si borras solo esta vez o todas las que quedan');
        }
        if (!row.live && scope === 'all') {
          throw notCurrent();
        }
        const nextId = row.live && scope === 'one' ? await advance(c, row) : null;
        const sent = await c.query(
          `SELECT 1 FROM email_jobs WHERE reminder_id=$1 AND sent_at IS NOT NULL
           UNION SELECT 1 FROM push_jobs WHERE reminder_id=$1 AND sent_at IS NOT NULL`,
          [id]
        );
        await c.query('DELETE FROM reminders WHERE id=$1', [id]);
        return {
          ...(nextId && { next: await read(c, userId, nextId) }),
          emailSent: sent.rowCount === 1,
        };
      });
    },

    /**
     * Pone al día las series cuya fila viva ya venció. Cada vuelta avanza una vez cada serie, en su
     * propia transacción, hasta que no queda ninguna: tras una caída salen todas las perdidas.
     */
    async advanceDue(stopped: () => boolean = () => false): Promise<void> {
      const failed: string[] = [];
      while (!stopped()) {
        const { rows } = await db.query<{ series: string; id: string; userId: string }>(
          `SELECT rr.id AS series, r.id, r.user_id AS "userId"
           FROM reminder_recurrence rr JOIN reminders r ON r.id=rr.reminder_id
           WHERE r.user_id IS NOT NULL AND rr.id<>ALL($2::uuid[])
             AND (r.status_id IS DISTINCT FROM ${PENDING} OR ${expired('$1')})
           ORDER BY r.date_time LIMIT 500`,
          [clock(), failed]
        );
        if (!rows.length) {
          return;
        }
        for (const { series, id, userId } of rows) {
          if (stopped()) {
            return;
          }
          try {
            await transaction(async c => {
              const row = await lock(c, userId, id);
              // Mientras esperaba, otro pudo completarla, moverla o borrarla.
              if (row?.live && (row.expired || row.status !== PENDING)) {
                await advance(c, row);
              }
            });
          } catch {
            failed.push(series);
            logger.error('No se pudo avanzar una serie de recordatorios', { seriesId: series });
          }
        }
      }
    },

    /** Todos los pendientes, atrasados incluidos. */
    async pending(userId: string): Promise<{ reminders: Reminder[]; more: boolean }> {
      const { rows } = await db.query<Reminder>(
        `${REMINDERS_OF_USER} AND COALESCE(r.status_id,1)=${PENDING}
         ORDER BY r.date_time,r.id LIMIT ${PENDING_LIMIT + 1}`,
        [userId]
      );
      return { reminders: rows.slice(0, PENDING_LIMIT), more: rows.length > PENDING_LIMIT };
    },

    /** Completados y cancelados, del último al primero. `cursor` es el `next` de la página anterior. */
    async done(
      userId: string,
      cursor: string | null = null,
      limit = 30
    ): Promise<{ reminders: Reminder[]; next: string | null }> {
      const [at, id] = cursor?.split('_') ?? [null, null];
      const { rows } = await db.query<Reminder & { cursor?: string }>(
        `SELECT p.*, to_char(p."updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US')||'_'||p.id AS cursor
         FROM (${REMINDERS_OF_USER} AND r.status_id IN (2,3)
           AND ($2::timestamp IS NULL OR (r.updated_at,r.id)<($2::timestamp,$3::uuid))) p
         ORDER BY p."updatedAt" DESC,p.id DESC LIMIT $4`,
        [userId, at, id, limit + 1]
      );
      const next = rows.length > limit ? (rows[limit - 1].cursor ?? null) : null;
      return {
        reminders: rows.slice(0, limit).map(({ cursor: _cursor, ...reminder }) => reminder),
        next,
      };
    },

    /** Los pendientes de una nota. */
    async ofNote(userId: string, noteId: string): Promise<Reminder[]> {
      const { rows } = await db.query<Reminder>(
        `${REMINDERS_OF_USER} AND r.note_id=$2 AND COALESCE(r.status_id,1)=${PENDING}
         ORDER BY r.date_time,r.id LIMIT ${PENDING_LIMIT}`,
        [userId, noteId]
      );
      return rows;
    },

    async range(userId: string, from: Date, to: Date): Promise<Reminder[]> {
      const { rows } = await db.query<Reminder>(
        `${REMINDERS_OF_USER} AND r.date_time >= $2::timestamptz ${MADRID}
         AND r.date_time < $3::timestamptz ${MADRID} ORDER BY r.date_time,r.id`,
        [userId, from, to]
      );
      return rows;
    },

    /** Con todas las palabras, en cualquier orden y sin mirar acentos. */
    async search(userId: string, text: string, from?: Date, to?: Date): Promise<Reminder[]> {
      const words = plain(text)
        .trim()
        .split(/\s+/)
        .map(word => `%${escapeLikeValue(word)}%`);
      const { rows } = await db.query<Reminder>(
        `${REMINDERS_OF_USER} AND ${WRITTEN} LIKE ALL($2::text[])
         AND ($3::timestamptz IS NULL OR r.date_time >= $3::timestamptz ${MADRID})
         AND ($4::timestamptz IS NULL OR r.date_time < $4::timestamptz ${MADRID})
         ORDER BY r.date_time,r.id`,
        [userId, words, from ?? null, to ?? null]
      );
      return rows;
    },
  };
}
export type ReminderService = ReturnType<typeof createReminderService>;
export const reminderService = createReminderService(pool);
