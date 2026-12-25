import { PoolClient } from 'pg';
import { sessionClock } from '../services/sessionCredentials';
import { NoteTask, readTasks } from './read';

const WAIT_MS = 60_000;

const perPerson = (tasks: NoteTask[]) => {
  const counts = new Map<string, { all: number; open: number }>();
  for (const { userId, done } of tasks) {
    const count = counts.get(userId) ?? { all: 0, open: 0 };
    counts.set(userId, { all: count.all + 1, open: count.open + (done ? 0 : 1) });
  }
  return counts;
};

/**
 * Pone al día las tareas de una nota de grupo con el texto que se acaba de guardar, DENTRO de la
 * misma transacción y con la nota bloqueada, y avisa a quien tenga alguna más que antes.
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
  const assigned = [...perPerson(now)]
    .filter(([id, { all, open }]) => id !== author && open > 0 && all > (had.get(id)?.all ?? 0))
    .map(([id]) => id);
  if (assigned.length) {
    await enqueueAssigned(c, groupNoteId, author, assigned);
  }
}

/** Espera un minuto por si llegan más. `SKIP LOCKED`, por lo mismo que en `enqueueShared`. */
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
