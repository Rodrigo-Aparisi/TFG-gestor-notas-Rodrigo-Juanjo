import { pool } from '../database';
import { attachmentRepository } from '../attachments/runtime';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { lockPrincipals } from '../services/groupLocks';
import { saveNoteText } from '../services/noteHistory';
import { MAX_TEXT, readTasks } from './read';

const MAX_LISTED = 500;

export interface AssignedTask {
  groupNoteId: string;
  line: number;
  text: string;
  due: string | null;
  /** La de la nota: con ella se sabe si la línea sigue siendo la misma. */
  version: number;
  title: string;
  group: { id: string; name: string };
}

/** Lo que le queda por hacer a una persona en los grupos en los que está ahora. */
export async function listTasks(userId: string): Promise<AssignedTask[]> {
  const found = await pool.query<AssignedTask>(
    `SELECT t.group_note_id AS "groupNoteId",t.line,t.text,t.due::text AS due,n.version,n.title,
       jsonb_build_object('id',g.id,'name',g.name) AS "group"
     FROM group_tasks t JOIN group_notes n ON n.id=t.group_note_id
     JOIN user_groups g ON g.id=n.group_id
     JOIN group_members m ON m.group_id=g.id AND m.user_id=t.user_id
     WHERE t.user_id=$1 AND NOT t.done
     ORDER BY t.due NULLS LAST,n.created_at,n.id,t.line LIMIT ${MAX_LISTED}`,
    [userId]
  );
  return found.rows;
}

export interface TaskCheck {
  groupNoteId: string;
  version: number;
  line: number;
  text: string;
  due: string | null;
  done: boolean;
}

/**
 * Marca o desmarca una tarea en el texto de su nota. Quien la tiene asignada puede aunque no pueda
 * editar la nota, y por eso aquí no se cambia nada más que su casilla. `current` dice si la versión
 * que tenía delante era la de la nota: solo entonces valen las líneas de sus otras tareas.
 */
export async function checkTask(
  userId: string,
  { groupNoteId, version, line, text, due, done }: TaskCheck
): Promise<{ version: number; line: number; done: boolean; current: boolean }> {
  return attachmentRepository().tx(async c => {
    const missing = () => new NotFoundError('Nota no encontrada');
    const [where] = (
      await c.query<{ group_id: string }>('SELECT group_id FROM group_notes WHERE id=$1', [
        groupNoteId,
      ])
    ).rows;
    if (!where) {
      throw missing();
    }
    await lockPrincipals(c, [userId], [where.group_id]);
    const [note] = (
      await c.query<{ content: string | null; version: number }>(
        `SELECT n.content,n.version FROM group_notes n
         WHERE n.id=$1 AND n.group_id=$2
           AND EXISTS(SELECT 1 FROM group_members m WHERE m.group_id=$2 AND m.user_id=$3)
         FOR UPDATE OF n`,
        [groupNoteId, where.group_id, userId]
      )
    ).rows;
    if (!note) {
      throw missing();
    }

    // Con la nota cambiada, la línea ya no dice nada: tiene que haber una sola igual. Si el texto
    // llegó al tope (con uno menos si acababa en medio emoji), puede haber cambiado lo que no se ve.
    const current = note.version === version;
    const same = readTasks(note.content).filter(
      task => task.userId === userId && task.text === text && task.due === due
    );
    const here = current ? same.filter(task => task.line === line) : same;
    if (here.length !== 1 || (!current && text.length >= MAX_TEXT - 1)) {
      throw new ConflictError('La nota ha cambiado y esa tarea ya no está igual', 'TASK_CHANGED');
    }
    const [task] = here;
    if (task.done !== done) {
      const lines = (note.content ?? '').split('\n');
      lines[task.line] = lines[task.line].replace(/\[[ xX]\]/, done ? '[x]' : '[ ]');
      await saveNoteText(c, { kind: 'group', id: groupNoteId }, userId, {
        content: lines.join('\n'),
      });
    }
    return {
      version: note.version + (task.done === done ? 0 : 1),
      line: task.line,
      done,
      current,
    };
  });
}
