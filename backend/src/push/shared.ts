import { PoolClient } from 'pg';
import type { NoteTarget } from '../services/noteHistory';
import { sessionClock } from '../services/sessionCredentials';

const HOUR_MS = 3_600_000;

// Quién ve la nota: los miembros de su grupo, o su dueño y las personas con quienes la compartió.
const people = {
  group: `SELECT m.user_id FROM group_members m JOIN group_notes n ON n.group_id=m.group_id WHERE n.id=$2`,
  personal: `SELECT shared_with_id FROM shared_notes WHERE note_id=$2
    UNION SELECT user_id FROM notes WHERE id=$2`,
};
const column = { group: 'group_note_id', personal: 'note_id' };

/**
 * Pone en la cola el aviso de una nota compartida, DENTRO de la transacción que la cambia: si se
 * deshace, no queda aviso. Solo para quien lo tiene encendido y tiene algún aparato.
 *
 * `SKIP LOCKED`: quien está cerrando sesión o borrando su cuenta se queda sin este aviso. Esperarle
 * con la nota bloqueada podría dejar a los dos esperándose.
 */
export async function enqueueShared(
  c: PoolClient,
  kind: 'shared_new' | 'shared_changed',
  target: NoteTarget,
  actorId: string,
  { only = null, skip = null }: { only?: string | null; skip?: string | null } = {}
): Promise<void> {
  const now = sessionClock.now();
  const isNew = kind === 'shared_new';
  // Los cambios esperan una hora y se juntan en un solo aviso.
  const sendAt = isNew ? now : new Date(+now + HOUR_MS);
  await c.query(
    `INSERT INTO push_jobs(kind,user_id,${column[target.kind]},actor_id,send_at,deadline_at,next_attempt_at,created_at)
     SELECT $1,u.id,$2,$3,$4,$4::timestamptz+interval '1 day',$4,$5
     FROM users u JOIN push_settings s ON s.user_id=u.id
     WHERE u.id<>$3 AND s.${kind} AND ($6::uuid IS NULL OR u.id=$6)
       AND u.id IS DISTINCT FROM $7::uuid AND u.id IN (${people[target.kind]})
       AND EXISTS(SELECT 1 FROM push_devices d WHERE d.user_id=u.id)
     FOR KEY SHARE OF u SKIP LOCKED
     ON CONFLICT (user_id,(COALESCE(note_id,group_note_id))) ${
       isNew
         ? "WHERE kind='shared_new' DO NOTHING"
         : `WHERE kind='shared_changed' AND sent_at IS NULL DO UPDATE SET actor_id=
             CASE WHEN push_jobs.actor_id=EXCLUDED.actor_id THEN push_jobs.actor_id END`
     }`,
    [kind, target.id, actorId, sendAt, now, only, skip]
  );
}
