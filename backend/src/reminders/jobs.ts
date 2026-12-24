import { PoolClient } from 'pg';
import { sessionClock } from '../services/sessionCredentials';

// Un recordatorio puede avisar por correo, en los aparatos o por los dos sitios. Cada vía tiene su
// cola, con la misma forma y la misma hora, y cada una falla y reintenta sin tocar a la otra.

/** Avisa en los aparatos. Uno sin ninguna vía también, si se pospuso: alguien pidió que volviera. */
export const WANTS_PUSH =
  '(send_push IS TRUE OR (snoozed_until IS NOT NULL AND send_email IS NOT TRUE))';

const QUEUES = [
  { table: 'email_jobs', wanted: 'send_email IS TRUE' },
  { table: 'push_jobs', wanted: WANTS_PUSH },
];

const syncSql = ({ table, wanted }: (typeof QUEUES)[number]) =>
  `WITH schedule AS (
    SELECT r.*,
      CASE
        WHEN snoozed_until IS NOT NULL THEN snoozed_until
        WHEN has_time IS NOT TRUE THEN
          (date_time::date - COALESCE(notice_before,1) + time '09:00') AT TIME ZONE 'Europe/Madrid'
        -- Un día antes es a la misma hora de Madrid, también la noche del cambio de hora.
        WHEN notice_before=1440 THEN (date_time - interval '1 day') AT TIME ZONE 'Europe/Madrid'
        ELSE (date_time AT TIME ZONE 'Europe/Madrid') - make_interval(mins => COALESCE(notice_before,60))
      END AS send_at,
      CASE
        WHEN snoozed_until IS NOT NULL THEN snoozed_until + interval '1 hour'
        WHEN has_time IS NOT TRUE THEN (date_time::date + 1)::timestamp AT TIME ZONE 'Europe/Madrid'
        -- "A la hora" necesita margen: sin él caducaría en el mismo instante en que toca salir.
        WHEN notice_before=0 THEN (date_time AT TIME ZONE 'Europe/Madrid') + interval '1 hour'
        ELSE date_time AT TIME ZONE 'Europe/Madrid'
      END AS deadline_at
    FROM reminders r WHERE id=$1 AND user_id IS NOT NULL
      AND (${wanted} OR $3 OR EXISTS (SELECT 1 FROM ${table} WHERE reminder_id=r.id))
  )
  INSERT INTO ${table}(kind,user_id,reminder_id,send_at,deadline_at,sent_at,next_attempt_at)
  SELECT 'reminder',user_id,id,send_at,deadline_at,CASE WHEN told THEN $2::timestamptz END,
    CASE WHEN NOT told AND ${wanted} AND status_id=1 AND deadline_at>$2
      THEN greatest(send_at,$2) ELSE NULL END
  FROM (SELECT *, $3 OR ($4::boolean AND send_at<=$2) AS told FROM schedule) s
  ON CONFLICT (reminder_id) DO UPDATE SET
    send_at=EXCLUDED.send_at, deadline_at=EXCLUDED.deadline_at,
    sent_at=CASE WHEN ${table}.send_at IS DISTINCT FROM EXCLUDED.send_at THEN EXCLUDED.sent_at
      ELSE COALESCE(${table}.sent_at,EXCLUDED.sent_at) END,
    attempts=CASE WHEN ${table}.send_at IS DISTINCT FROM EXCLUDED.send_at THEN 0 ELSE ${table}.attempts END,
    next_attempt_at=CASE
      WHEN EXCLUDED.next_attempt_at IS NULL THEN NULL
      WHEN ${table}.send_at IS DISTINCT FROM EXCLUDED.send_at THEN EXCLUDED.next_attempt_at
      WHEN ${table}.sent_at IS NOT NULL THEN NULL
      ELSE COALESCE(${table}.next_attempt_at,EXCLUDED.next_attempt_at) END,
    lease_token=CASE WHEN ${table}.send_at IS DISTINCT FROM EXCLUDED.send_at THEN NULL ELSE ${table}.lease_token END,
    lease_until=CASE WHEN ${table}.send_at IS DISTINCT FROM EXCLUDED.send_at THEN NULL ELSE ${table}.lease_until END`;
const SYNC = QUEUES.map(queue => ({ table: queue.table, sql: syncSql(queue) }));

export function createReminderJobs(clock: () => Date = () => sessionClock.now()) {
  return {
    /**
     * `alreadySent`: se restaura uno cuyo aviso ya había salido; se recuerda aunque no avise.
     * `quiet`: si la hora del aviso ya pasó se da por enviado, para que ningún cambio posterior lo mande.
     * Con 'push', solo el de los aparatos: un correo vencido que aún se reintenta tiene que salir.
     */
    async syncReminderJobs(
      c: PoolClient,
      reminderId: string,
      {
        alreadySent = false,
        quiet = false,
      }: { alreadySent?: boolean; quiet?: boolean | 'push' } = {}
    ): Promise<void> {
      for (const { table, sql } of SYNC) {
        const hush = quiet === true || (quiet === 'push' && table === 'push_jobs');
        await c.query(sql, [reminderId, clock(), alreadySent, hush]);
      }
    },
  };
}
