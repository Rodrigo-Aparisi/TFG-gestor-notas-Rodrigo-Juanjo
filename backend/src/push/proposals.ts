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
