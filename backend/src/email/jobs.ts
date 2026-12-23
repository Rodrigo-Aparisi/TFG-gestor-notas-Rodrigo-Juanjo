import { randomUUID } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import { logger } from '../config/logger';
import { sessionClock } from '../services/sessionCredentials';

export interface EmailJob {
  id: string;
  kind: 'reminder' | 'password_reset';
  user_id: string;
  reminder_id: string | null;
  send_at: Date;
  deadline_at: Date;
  attempts: number;
  lease_token: string;
  lease_until: Date;
}
export function createEmailJobs(db: Pool, clock: () => Date = () => sessionClock.now()) {
  return {
    /**
     * `alreadySent`: se restaura uno cuyo aviso ya había salido; se recuerda aunque no avise.
     * `quiet`: si la hora del aviso ya pasó se da por enviado, para que ningún cambio posterior lo mande.
     */
    async syncReminderJob(
      c: PoolClient,
      reminderId: string,
      { alreadySent = false, quiet = false }: { alreadySent?: boolean; quiet?: boolean } = {}
    ): Promise<void> {
      await c.query(
        `WITH schedule AS (
          SELECT r.*,
            CASE
              WHEN has_time IS NOT TRUE THEN
                (date_time::date - COALESCE(notice_before,1) + time '09:00') AT TIME ZONE 'Europe/Madrid'
              -- Un día antes es a la misma hora de Madrid, también la noche del cambio de hora.
              WHEN notice_before=1440 THEN (date_time - interval '1 day') AT TIME ZONE 'Europe/Madrid'
              ELSE (date_time AT TIME ZONE 'Europe/Madrid') - make_interval(mins => COALESCE(notice_before,60))
            END AS send_at,
            CASE
              WHEN has_time IS NOT TRUE THEN (date_time::date + 1)::timestamp AT TIME ZONE 'Europe/Madrid'
              -- "A la hora" necesita margen: sin él caducaría en el mismo instante en que toca salir.
              WHEN notice_before=0 THEN (date_time AT TIME ZONE 'Europe/Madrid') + interval '1 hour'
              ELSE date_time AT TIME ZONE 'Europe/Madrid'
            END AS deadline_at
          FROM reminders r WHERE id=$1 AND user_id IS NOT NULL
            AND (send_email IS TRUE OR $3 OR EXISTS (SELECT 1 FROM email_jobs WHERE reminder_id=r.id))
        )
        INSERT INTO email_jobs(kind,user_id,reminder_id,send_at,deadline_at,sent_at,next_attempt_at)
        SELECT 'reminder',user_id,id,send_at,deadline_at,CASE WHEN told THEN $2::timestamptz END,
          CASE WHEN NOT told AND send_email IS TRUE AND status_id=1 AND deadline_at>$2
            THEN greatest(send_at,$2) ELSE NULL END
        FROM (SELECT *, $3 OR ($4::boolean AND send_at<=$2) AS told FROM schedule) s
        ON CONFLICT (reminder_id) DO UPDATE SET
          send_at=EXCLUDED.send_at, deadline_at=EXCLUDED.deadline_at,
          sent_at=CASE WHEN email_jobs.send_at IS DISTINCT FROM EXCLUDED.send_at THEN EXCLUDED.sent_at
            ELSE COALESCE(email_jobs.sent_at,EXCLUDED.sent_at) END,
          attempts=CASE WHEN email_jobs.send_at IS DISTINCT FROM EXCLUDED.send_at THEN 0 ELSE email_jobs.attempts END,
          next_attempt_at=CASE
            WHEN EXCLUDED.next_attempt_at IS NULL THEN NULL
            WHEN email_jobs.send_at IS DISTINCT FROM EXCLUDED.send_at THEN EXCLUDED.next_attempt_at
            WHEN email_jobs.sent_at IS NOT NULL THEN NULL
            ELSE COALESCE(email_jobs.next_attempt_at,EXCLUDED.next_attempt_at) END,
          lease_token=CASE WHEN email_jobs.send_at IS DISTINCT FROM EXCLUDED.send_at THEN NULL ELSE email_jobs.lease_token END,
          lease_until=CASE WHEN email_jobs.send_at IS DISTINCT FROM EXCLUDED.send_at THEN NULL ELSE email_jobs.lease_until END`,
        [reminderId, clock(), alreadySent, quiet]
      );
    },
    async enqueuePasswordReset(email: string): Promise<void> {
      const now = clock();
      // Una sola sentencia, tanto para cuentas presentes como ausentes. Nunca emite un token.
      await db.query(
        `INSERT INTO email_jobs(kind,user_id,send_at,deadline_at,next_attempt_at,created_at)
         SELECT 'password_reset',id,$2,$2::timestamptz + interval '1 hour',$2,$2
         FROM users WHERE email_key=lower(btrim($1))
         ON CONFLICT (user_id) WHERE kind='password_reset' AND sent_at IS NULL
         DO UPDATE SET send_at=EXCLUDED.send_at,deadline_at=EXCLUDED.deadline_at,
           next_attempt_at=EXCLUDED.next_attempt_at,created_at=EXCLUDED.created_at,
           attempts=CASE WHEN email_jobs.lease_until>$2 THEN email_jobs.attempts ELSE 0 END`,
        [email, now]
      );
    },
    async claimEmailJob(now = clock()): Promise<EmailJob | null> {
      await db.query(
        "DELETE FROM email_jobs WHERE kind='password_reset' AND created_at<$1::timestamptz-interval '1 day'",
        [now]
      );
      const result = await db.query<EmailJob>(
        `WITH candidate AS (
          SELECT id FROM email_jobs WHERE sent_at IS NULL AND next_attempt_at<=$1 AND deadline_at>$1
            AND (lease_until IS NULL OR lease_until<=$1)
          ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE email_jobs j SET lease_token=$2,lease_until=$1::timestamptz+interval '5 minutes',attempts=attempts+1
        FROM candidate c WHERE j.id=c.id RETURNING j.*`,
        [now, randomUUID()]
      );
      return result.rows[0] || null;
    },
    async finishEmailJob(job: EmailJob, ok: boolean): Promise<void> {
      const now = clock();
      const minutes = [1, 5, 15, 30][job.attempts - 1] ?? 60;
      let willRetry: boolean | null = null;
      try {
        const result = await db.query<{ next_attempt_at: Date | null }>(
          `UPDATE email_jobs SET sent_at=CASE WHEN $3 THEN $4 ELSE sent_at END,
          next_attempt_at=CASE WHEN $3 OR next_attempt_at IS NULL OR $5::timestamptz>=deadline_at THEN NULL ELSE $5 END,
          lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2
          RETURNING next_attempt_at`,
          [job.id, job.lease_token, ok, now, new Date(+now + minutes * 60000)]
        );
        willRetry = Boolean(result.rows[0]?.next_attempt_at);
      } finally {
        if (!ok) {
          // Estado confirmado por la cola; null si no se pudo guardar. Nunca el error SMTP.
          logger.error('Fallo al enviar correo', {
            kind: job.kind,
            attempt: job.attempts,
            retryPending: willRetry,
          });
        }
      }
    },
    async releaseEmailJob(job: EmailJob): Promise<void> {
      await db.query(
        'UPDATE email_jobs SET lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2',
        [job.id, job.lease_token]
      );
    },
    async readReminder(job: EmailJob) {
      const result = await db.query<{
        user_id: string;
        title: string;
        description: string | null;
        date_time: Date;
        has_time: boolean;
      }>(
        `SELECT r.user_id,r.title,r.description,r.date_time AT TIME ZONE 'Europe/Madrid' AS date_time,r.has_time
         FROM reminders r JOIN email_jobs j ON j.reminder_id=r.id
         WHERE j.id=$1 AND j.lease_token=$2 AND j.lease_until>$3 AND j.deadline_at>$3
           AND j.sent_at IS NULL AND r.status_id=1 AND r.send_email IS TRUE`,
        [job.id, job.lease_token, clock()]
      );
      return result.rows[0] || null;
    },
    async isCurrent(job: EmailJob): Promise<boolean> {
      return (
        (
          await db.query(
            'SELECT 1 FROM email_jobs WHERE id=$1 AND lease_token=$2 AND lease_until>$3 AND deadline_at>$3',
            [job.id, job.lease_token, clock()]
          )
        ).rowCount === 1
      );
    },
  };
}
export type EmailJobs = ReturnType<typeof createEmailJobs>;
export const emailJobs = createEmailJobs(pool);
export const { syncReminderJob, enqueuePasswordReset, claimEmailJob, finishEmailJob } = emailJobs;
