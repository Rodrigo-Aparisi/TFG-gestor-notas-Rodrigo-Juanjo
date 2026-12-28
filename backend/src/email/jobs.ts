import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { pool } from '../database';
import { logger } from '../config/logger';
import { SecondStepNotice } from '../secondStep/check';
import { sessionClock } from '../services/sessionCredentials';

export interface EmailJob {
  id: string;
  kind: 'reminder' | 'password_reset' | 'passkey_added' | 'email_changed' | SecondStepNotice;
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
        "DELETE FROM email_jobs WHERE kind<>'reminder' AND created_at<$1::timestamptz-interval '1 day'",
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
    async readAccount(job: EmailJob) {
      const result = await db.query<{ email: string; username: string }>(
        `SELECT COALESCE(j.to_email,u.email) AS email,u.username FROM users u JOIN email_jobs j ON j.user_id=u.id
         WHERE j.id=$1 AND j.lease_token=$2 AND j.lease_until>$3 AND j.deadline_at>$3
           AND j.sent_at IS NULL`,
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
export const { enqueuePasswordReset, claimEmailJob, finishEmailJob } = emailJobs;
