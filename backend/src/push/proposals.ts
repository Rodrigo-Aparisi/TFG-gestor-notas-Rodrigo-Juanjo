import { PoolClient } from 'pg';
import { sessionClock } from '../services/sessionCredentials';

/**
 * Un aviso por cada propuesta y persona, DENTRO de la transacción que la guarda o la decide: al
 * dueño cuando le proponen o le hacen algo, y a la persona que propuso cuando le contestan.
 * Solo si la persona tiene los avisos encendidos en algún aparato.
 */
export async function enqueueProposal(c: PoolClient, id: string, userId: string): Promise<void> {
  await c.query(
    `INSERT INTO push_jobs(kind,user_id,proposal_id,send_at,deadline_at,next_attempt_at,created_at)
     SELECT 'proposals',s.user_id,$1,$3,$3::timestamptz+interval '1 day',$3,$3
     FROM push_settings s
     WHERE s.user_id=$2 AND EXISTS(SELECT 1 FROM push_devices d WHERE d.user_id=s.user_id)
     ON CONFLICT DO NOTHING`,
    [id, userId, sessionClock.now()]
  );
}

/** A quién se avisa en una nota de grupo: a quien la creó o, si salió, a cada persona que administra. */
export const TOLD_IN_GROUP = `SELECT m.user_id FROM group_notes n
  JOIN group_members m ON m.group_id=n.group_id WHERE n.id=$1 AND CASE
    WHEN EXISTS(SELECT 1 FROM group_members x WHERE x.group_id=n.group_id AND x.user_id=n.user_id)
    THEN m.user_id=n.user_id ELSE m.role IN ('owner','admin') END`;

/**
 * El aviso de una propuesta nueva en un grupo. `SKIP LOCKED`, como en las notas compartidas: esperar a
 * quien está saliendo, con el grupo bloqueado, podría dejar a los dos esperándose.
 */
export async function enqueueGroupProposal(
  c: PoolClient,
  id: string,
  groupNoteId: string
): Promise<void> {
  await c.query(
    `INSERT INTO push_jobs(kind,user_id,proposal_id,send_at,deadline_at,next_attempt_at,created_at)
     SELECT 'proposals',u.id,$2,$3,$3::timestamptz+interval '1 day',$3,$3
     FROM users u JOIN push_settings s ON s.user_id=u.id
     WHERE u.id IN (${TOLD_IN_GROUP}) AND EXISTS(SELECT 1 FROM push_devices d WHERE d.user_id=u.id)
     FOR KEY SHARE OF u SKIP LOCKED
     ON CONFLICT DO NOTHING`,
    [groupNoteId, id, sessionClock.now()]
  );
}
