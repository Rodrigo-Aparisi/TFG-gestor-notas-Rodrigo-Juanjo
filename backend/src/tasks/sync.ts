import { PoolClient } from 'pg';
import { sessionClock } from '../services/sessionCredentials';
import { NoteTask, readTasks } from './read';

const WAIT_MS = 60_000;
const GONE_MS = 24 * 60 * 60_000;

const perPerson = (tasks: NoteTask[]) => {
  const people = new Map<string, NoteTask[]>();
  for (const task of tasks) {
    people.set(task.userId, [...(people.get(task.userId) ?? []), task]);
  }
  return people;
};

/**
 * Pone al día las tareas de una nota de grupo con el texto que se acaba de guardar, DENTRO de la
 * misma transacción y con la nota bloqueada, y avisa a quien tenga alguna nueva por hacer: tiene
 * más que antes (cambiarle el texto a una no avisa) y su texto no estaba ni se acaba de quitar.
 *
 * Se guarda también la de quien ahora no está en el grupo: quien lee mira si es miembro, y así la
 * recupera si vuelve.
 */
export async function syncTasks(
  c: PoolClient,
  groupNoteId: string,
  author: string,
  content: string | null
): Promise<void> {
  const before = (
    await c.query<NoteTask>(
      `SELECT line,user_id AS "userId",due::text AS due,done,text FROM group_tasks
       WHERE group_note_id=$1 ORDER BY line`,
      [groupNoteId]
    )
  ).rows;
  const now = readTasks(content);
  const key = ({ line, userId, due, done, text }: NoteTask) =>
    JSON.stringify([line, userId, due, done, text]);
  if (before.map(key).join() === now.map(key).join()) {
    return;
  }

  await c.query('DELETE FROM group_tasks WHERE group_note_id=$1', [groupNoteId]);
  await c.query(
    `INSERT INTO group_tasks(group_note_id,line,user_id,due,done,text)
     SELECT $1,t.* FROM unnest($2::int[],$3::uuid[],$4::date[],$5::boolean[],$6::text[])
       AS t(line,user_id,due,done,text)
     WHERE EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id)`,
    [
      groupNoteId,
      now.map(task => task.line),
      now.map(task => task.userId),
      now.map(task => task.due),
      now.map(task => task.done),
      now.map(task => task.text),
    ]
  );

  const had = perPerson(before);
  const has = perPerson(now);
  const gone = await rememberGone(
    c,
    groupNoteId,
    before.filter(
      ({ userId, text }) =>
        had.get(userId)!.length > (has.get(userId)?.length ?? 0) &&
        !has.get(userId)?.some(task => task.text === text)
    )
  );
  const known = new Set([...before, ...gone].map(({ userId, text }) => `${userId} ${text}`));
  const assigned = [...has]
    .filter(
      ([id, tasks]) =>
        id !== author &&
        tasks.length > (had.get(id)?.length ?? 0) &&
        tasks.some(({ done, text }) => !done && !known.has(`${id} ${text}`))
    )
    .map(([id]) => id);
  if (assigned.length) {
    await enqueueAssigned(c, groupNoteId, author, assigned);
  }
}

/**
 * Apunta las que se acaban de quitar y devuelve las del último día. Si a esa persona le queda un
 * aviso de la nota por salir no se apuntan: puede que no salga, y al volver tienen que avisar.
 */
async function rememberGone(c: PoolClient, note: string, removed: NoteTask[]) {
  const now = sessionClock.now();
  await c.query('DELETE FROM group_tasks_gone WHERE group_note_id=$1 AND gone_at<$2', [
    note,
    new Date(+now - GONE_MS),
  ]);
  if (removed.length) {
    await c.query(
      `INSERT INTO group_tasks_gone(group_note_id,user_id,text,gone_at)
       SELECT DISTINCT $1::uuid,t.user_id,t.text,$2::timestamptz
       FROM unnest($3::uuid[],$4::text[]) AS t(user_id,text)
       WHERE NOT EXISTS(SELECT 1 FROM push_jobs j WHERE j.kind='task_assigned'
         AND j.group_note_id=$1 AND j.user_id=t.user_id AND j.sent_at IS NULL)
       ON CONFLICT (group_note_id,user_id,text) DO UPDATE SET gone_at=EXCLUDED.gone_at`,
      [note, now, removed.map(task => task.userId), removed.map(task => task.text)]
    );
  }
  return (
    await c.query<{ userId: string; text: string }>(
      'SELECT user_id AS "userId",text FROM group_tasks_gone WHERE group_note_id=$1',
      [note]
    )
  ).rows;
}

/**
 * Espera un minuto por si llegan más. `SKIP LOCKED`, por lo mismo que en `enqueueShared`: si esa
 * persona inicia sesión en ese instante, puede quedarse sin el aviso; la tarea la ve igual.
 */
async function enqueueAssigned(c: PoolClient, note: string, actor: string, people: string[]) {
  const now = sessionClock.now();
  await c.query(
    `INSERT INTO push_jobs(kind,user_id,group_note_id,actor_id,send_at,deadline_at,next_attempt_at,created_at)
     SELECT 'task_assigned',u.id,$1,$2,$3,$3::timestamptz+interval '1 day',$3,$4
     FROM users u JOIN push_settings s ON s.user_id=u.id
     WHERE u.id=ANY($5::uuid[]) AND s.tasks
       AND EXISTS(SELECT 1 FROM group_members m JOIN group_notes n ON n.group_id=m.group_id
         WHERE n.id=$1 AND m.user_id=u.id)
       AND EXISTS(SELECT 1 FROM push_devices d WHERE d.user_id=u.id)
     FOR KEY SHARE OF u SKIP LOCKED
     ON CONFLICT (user_id,group_note_id) WHERE kind='task_assigned' AND sent_at IS NULL
     DO UPDATE SET actor_id=
       CASE WHEN push_jobs.actor_id=EXCLUDED.actor_id THEN push_jobs.actor_id END`,
    [note, actor, new Date(+now + WAIT_MS), now, people]
  );
}
