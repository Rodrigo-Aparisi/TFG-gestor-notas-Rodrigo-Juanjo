import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { logger } from '../config/logger';
import { pool } from '../database';
import { decidedBy } from '../proposals/groupNotes';
import { WANTS_PUSH } from '../reminders/jobs';
import { sessionClock } from '../services/sessionCredentials';
import {
  DigestItem,
  ReminderContent,
  SharedContent,
  ProposalContent,
  TaskContent,
  TemplateContent,
} from './content';
import { PushTarget } from './transport';

export interface PushJob {
  id: string;
  kind:
    | 'reminder'
    | 'digest'
    | 'shared_new'
    | 'shared_changed'
    | 'template'
    | 'proposals'
    | 'task_assigned';
  user_id: string;
  reminder_id: string | null;
  note_id: string | null;
  group_note_id: string | null;
  template_id: string | null;
  proposal_id: string | null;
  send_at: Date;
  deadline_at: Date;
  attempts: number;
  lease_token: string;
}
export interface PushReminder extends ReminderContent {
  /** El instante de su fecha: ata la llave de los botones a esa fecha y a ninguna otra. */
  at: Date;
  description: string | null;
  sendEmail: boolean;
  /** Los ajustes de quien lo recibe. */
  allowed: boolean;
  showTitle: boolean;
}
export interface PushDevice extends PushTarget {
  id: string;
  received: boolean;
}

const MADRID = "AT TIME ZONE 'Europe/Madrid'";
/** La reserva sigue siendo nuestra: nadie movió el recordatorio ni venció el plazo mientras tanto. */
const HELD = 'j.id=$1 AND j.lease_token=$2 AND j.lease_until>$3 AND j.deadline_at>$3';
const DELIVERY_DAYS = 7;

/** Cuándo tocaría volver a probar si este intento falla. */
const nextTry = (job: PushJob, now: Date) =>
  new Date(+now + ([1, 5, 15, 30][job.attempts - 1] ?? 60) * 60000);

export function createPushJobs(db: Pool, clock: () => Date = () => sessionClock.now()) {
  const held = (job: PushJob) => [job.id, job.lease_token, clock()];
  return {
    async claim(now = clock()): Promise<PushJob | null> {
      const result = await db.query<PushJob>(
        `WITH candidate AS (
          SELECT id FROM push_jobs WHERE sent_at IS NULL AND next_attempt_at<=$1 AND deadline_at>$1
            AND (lease_until IS NULL OR lease_until<=$1)
          ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE push_jobs j SET lease_token=$2,lease_until=$1::timestamptz+interval '5 minutes',attempts=attempts+1
        FROM candidate c WHERE j.id=c.id RETURNING j.*`,
        [now, randomUUID()]
      );
      return result.rows[0] || null;
    },

    /** El siguiente intento ya caería fuera de plazo: si hay otra vía, es ahora. */
    lastTry(job: PushJob): boolean {
      return nextTry(job, clock()) >= job.deadline_at;
    },
    async finish(job: PushJob, ok: boolean): Promise<void> {
      const now = clock();
      let willRetry: boolean | null = null;
      try {
        const result = await db.query<{ next_attempt_at: Date | null }>(
          `UPDATE push_jobs SET sent_at=CASE WHEN $3 THEN $4 ELSE sent_at END,
          next_attempt_at=CASE WHEN $3 OR next_attempt_at IS NULL OR $5::timestamptz>=deadline_at THEN NULL ELSE $5 END,
          lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2
          RETURNING next_attempt_at`,
          [job.id, job.lease_token, ok, now, nextTry(job, now)]
        );
        willRetry = Boolean(result.rows[0]?.next_attempt_at);
      } finally {
        if (!ok) {
          // Nunca el error del servicio: lleva la dirección del aparato.
          logger.error('Fallo al enviar un aviso', {
            kind: job.kind,
            attempt: job.attempts,
            retryPending: willRetry,
          });
        }
      }
    },

    async release(job: PushJob): Promise<void> {
      await db.query(
        'UPDATE push_jobs SET lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2',
        [job.id, job.lease_token]
      );
    },

    /** Los aparatos de su dueño y cuáles recibieron ya este mismo aviso en un intento anterior. */
    async devices(job: PushJob): Promise<PushDevice[]> {
      const result = await db.query<PushDevice>(
        `SELECT d.id,d.endpoint,d.p256dh,d.auth,EXISTS(
           SELECT 1 FROM push_deliveries p JOIN push_jobs j ON j.id=p.job_id
           WHERE p.device_id=d.id AND j.id=$1 AND p.send_at=j.send_at AND p.sent_at IS NOT NULL
         ) AS received
         FROM push_devices d WHERE d.user_id=$2 AND d.kind='web' ORDER BY d.created_at,d.id`,
        [job.id, job.user_id]
      );
      return result.rows;
    },

    /**
     * Apunta el envío ANTES de hacerlo. Si el servicio lo acepta y la respuesta se pierde, el aviso
     * llega igual y la llave de sus botones tiene que valer. `null`: la reserva ya no es nuestra
     * (lo pospusieron, por ejemplo) y no hay que mandarlo.
     */
    async startDelivery(
      job: PushJob,
      deviceId: string,
      reminder?: { id: string; at: Date; tokenDigest: string }
    ): Promise<string | null> {
      const [id, lease, now] = [job.id, job.lease_token, clock()];
      const result = await db.query<{ id: string }>(
        `INSERT INTO push_deliveries(job_id,device_id,reminder_id,token_digest,reminder_at,send_at,expires_at)
         SELECT j.id,$4,$5,$6,$7,j.send_at,$8 FROM push_jobs j
         WHERE ${HELD} AND j.sent_at IS NULL RETURNING id`,
        [
          id,
          lease,
          now,
          deviceId,
          reminder?.id ?? null,
          reminder?.tokenDigest ?? null,
          reminder?.at ?? null,
          new Date(+now + DELIVERY_DAYS * 86_400_000),
        ]
      );
      return result.rows[0]?.id ?? null;
    },
    async delivered(id: string): Promise<void> {
      await db.query('UPDATE push_deliveries SET sent_at=$2 WHERE id=$1', [id, clock()]);
    },
    async forgetDevice(id: string, endpoint: string): Promise<void> {
      await db.query('DELETE FROM push_devices WHERE id=$1 AND endpoint=$2', [id, endpoint]);
    },

    async readReminder(job: PushJob): Promise<PushReminder | null> {
      const result = await db.query<PushReminder>(
        `SELECT r.id,r.title,r.description,r.date_time ${MADRID} AS at,
           to_char(r.date_time,'YYYY-MM-DD') AS day,to_char(r.date_time,'HH24:MI') AS time,
           r.date_time::date-($3::timestamptz ${MADRID})::date AS days,
           r.has_time IS TRUE AS "hasTime",g.name AS folder,r.send_email IS TRUE AS "sendEmail",
           COALESCE(s.reminders,false) AS allowed,COALESCE(s.show_title,true) AS "showTitle"
         FROM push_jobs j JOIN (
           SELECT * FROM reminders WHERE status_id=1 AND ${WANTS_PUSH}
         ) r ON r.id=j.reminder_id
         LEFT JOIN note_groups g ON g.id=r.folder_id
         LEFT JOIN push_settings s ON s.user_id=r.user_id
         WHERE ${HELD} AND j.sent_at IS NULL`,
        held(job)
      );
      return result.rows[0] || null;
    },

    /** Justo antes del correo: el aviso sigue siendo de este trabajo y el recordatorio, pendiente. */
    async stillDue(job: PushJob): Promise<boolean> {
      // Sin mirar el plazo: si venció mientras se intentaba, el correo es lo único que queda.
      const result = await db.query(
        `SELECT 1 FROM push_jobs j JOIN (
           SELECT id FROM reminders WHERE status_id=1 AND ${WANTS_PUSH}
         ) r ON r.id=j.reminder_id
         WHERE j.id=$1 AND j.lease_token=$2 AND j.sent_at IS NULL`,
        [job.id, job.lease_token]
      );
      return Boolean(result.rowCount);
    },

    /**
     * Los pendientes de hoy y los atrasados, con la hora a la que se pospusieron si es el caso.
     * `ringsNow`: ese recordatorio ya suena por su cuenta a la hora del resumen.
     */
    async readDigest(
      job: PushJob
    ): Promise<{ showTitle: boolean; items: (DigestItem & { ringsNow: boolean })[] } | null> {
      const owner = await db.query<{ showTitle: boolean }>(
        `SELECT s.show_title AS "showTitle" FROM push_jobs j JOIN push_settings s ON s.user_id=j.user_id
         WHERE ${HELD} AND s.digest`,
        held(job)
      );
      if (!owner.rows[0]) {
        return null;
      }
      const items = await db.query<DigestItem & { ringsNow: boolean }>(
        `SELECT r.title,e.at::date-j.day AS days,to_char(e.at,'HH24:MI') AS time,
           (r.has_time IS TRUE OR r.snoozed_until IS NOT NULL) AS "hasTime",
           s.reminders AND EXISTS(
             SELECT 1 FROM push_jobs p WHERE p.reminder_id=r.id AND p.send_at=j.send_at
               AND (p.sent_at IS NOT NULL OR p.next_attempt_at IS NOT NULL)
           ) AS "ringsNow"
         FROM push_jobs j JOIN push_settings s ON s.user_id=j.user_id
         JOIN reminders r ON r.user_id=j.user_id AND r.status_id=1
         CROSS JOIN LATERAL (SELECT COALESCE(r.snoozed_until ${MADRID},r.date_time) AS at) e
         WHERE j.id=$1 AND e.at<j.day+1
         ORDER BY days,"hasTime",e.at,r.title,r.id`,
        [job.id]
      );
      return { showTitle: owner.rows[0].showTitle, items: items.rows };
    },

    /** Se vuelve a mirar todo al enviar: el ajuste, que la nota siga ahí y que aún pueda verla. */
    async readShared(job: PushJob): Promise<(SharedContent & { showTitle: boolean }) | null> {
      const result = await db.query<SharedContent & { showTitle: boolean }>(
        `SELECT COALESCE(n.id,g.id) AS "noteId",COALESCE(n.title,g.title) AS title,u.username AS actor,
           ug.name AS "group",s.show_title AS "showTitle"
         FROM push_jobs j JOIN push_settings s ON s.user_id=j.user_id
         LEFT JOIN users u ON u.id=j.actor_id
         LEFT JOIN notes n ON n.id=j.note_id
         LEFT JOIN group_notes g ON g.id=j.group_note_id
         LEFT JOIN user_groups ug ON ug.id=g.group_id
         WHERE ${HELD} AND CASE j.kind WHEN 'shared_new' THEN s.shared_new ELSE s.shared_changed END
           AND CASE WHEN n.id IS NOT NULL THEN n.is_deleted IS FALSE AND (n.user_id=j.user_id OR EXISTS(
               SELECT 1 FROM shared_notes x WHERE x.note_id=n.id AND x.shared_with_id=j.user_id))
             ELSE EXISTS(SELECT 1 FROM group_members m WHERE m.group_id=g.group_id AND m.user_id=j.user_id)
           END`,
        held(job)
      );
      return result.rows[0] || null;
    },

    /** Las que le quedan ahora en esa nota: si ya no le toca ninguna, o salió del grupo, nada. */
    async readTasks(job: PushJob): Promise<(TaskContent & { showTitle: boolean }) | null> {
      const result = await db.query<TaskContent & { showTitle: boolean }>(
        `SELECT n.id AS "noteId",n.title,u.username AS actor,g.name AS "group",
           s.show_title AS "showTitle",t.count
         FROM push_jobs j JOIN push_settings s ON s.user_id=j.user_id
         JOIN group_notes n ON n.id=j.group_note_id
         JOIN user_groups g ON g.id=n.group_id
         JOIN group_members m ON m.group_id=g.id AND m.user_id=j.user_id
         LEFT JOIN users u ON u.id=j.actor_id
         CROSS JOIN LATERAL (SELECT count(*)::int AS count FROM group_tasks x
           WHERE x.group_note_id=n.id AND x.user_id=j.user_id AND NOT x.done) t
         WHERE ${HELD} AND s.tasks AND t.count>0`,
        held(job)
      );
      return result.rows[0] || null;
    },

    /** Si entre tanto dejó de repetirse, o cambió de día u hora, este aviso ya no toca. */
    async readTemplate(job: PushJob): Promise<(TemplateContent & { showTitle: boolean }) | null> {
      const result = await db.query<TemplateContent & { showTitle: boolean }>(
        `SELECT t.id,t.name,s.show_title AS "showTitle"
         FROM push_jobs j JOIN push_settings s ON s.user_id=j.user_id
         JOIN note_templates t ON t.id=j.template_id
         WHERE ${HELD} AND t.repeat_since<=j.send_at`,
        held(job)
      );
      return result.rows[0] || null;
    },

    /**
     * Lo que ya decidió la persona, o caducó, no se avisa. Lo hecho sin preguntar, siempre. A quien
     * propuso, cómo quedó: entonces el nombre es el de quien decidió. En un grupo, quien ya no puede
     * decidirla tampoco recibe el aviso.
     */
    async readProposal(job: PushJob): Promise<(ProposalContent & { showTitle: boolean }) | null> {
      const result = await db.query<ProposalContent & { showTitle: boolean }>(
        `SELECT p.id,p.kind,p.state='accepted' AS done,s.show_title AS "showTitle",
           COALESCE(CASE WHEN j.user_id=p.user_id THEN p.key_name END,w.username,'Alguien') AS name,
           CASE WHEN j.user_id=p.author_id THEN 'answer' WHEN p.author_id IS NULL THEN 'assistant'
             ELSE 'person' END AS "from"
         FROM push_jobs j JOIN push_settings s ON s.user_id=j.user_id
         JOIN proposals p ON p.id=j.proposal_id 
           AND (j.user_id=p.author_id OR ${decidedBy('j.user_id')})
         LEFT JOIN users w ON w.id=CASE WHEN j.user_id=p.author_id 
           THEN COALESCE(p.decider_id,p.user_id) ELSE p.author_id END
         WHERE ${HELD} AND CASE WHEN j.user_id=p.author_id THEN p.state IN ('accepted','rejected')
           ELSE (p.state='waiting' AND p.expires_at>$3)
             OR (p.state='accepted' AND p.decided_by='level') END`,
        held(job)
      );
      return result.rows[0] || null;
    },

    /**
     * Quita los avisos sin enviar de una nota que ya no se repite a esa hora: si se quedaran,
     * ocuparían el sitio del de hoy a la hora nueva. El que ya llegó a algún aparato se queda:
     * esa nota ya avisó ese día. Con `job`, solo ese, que está reservado.
     */
    async dropOldTemplates(job?: PushJob): Promise<boolean> {
      const result = await db.query(
        `DELETE FROM push_jobs j USING note_templates t
         WHERE j.kind='template' AND t.id=j.template_id AND j.sent_at IS NULL
           AND (t.repeat_since<=j.send_at) IS NOT TRUE
           AND NOT EXISTS(SELECT 1 FROM push_deliveries p WHERE p.job_id=j.id AND p.sent_at IS NOT NULL)
           AND CASE WHEN $1::uuid IS NULL THEN j.lease_until IS NULL OR j.lease_until<=$3
             ELSE j.id=$1 AND j.lease_token=$2 END`,
        [job?.id ?? null, job?.lease_token ?? null, clock()]
      );
      return Boolean(result.rowCount);
    },

    /**
     * Las notas que se repiten y tocan ya, con doce horas de margen por si el servidor estaba parado:
     * por eso mira también lo de ayer. Solo salen por aparatos que ya estaban a esa hora.
     */
    async enqueueTemplates(now = clock()): Promise<number> {
      const result = await db.query(
        `INSERT INTO push_jobs(kind,user_id,template_id,day,send_at,deadline_at,next_attempt_at,created_at)
         SELECT 'template',t.user_id,t.id,d.day,h.at,h.at+interval '12 hours',h.at,$1
         FROM (SELECT ($1::timestamptz ${MADRID})::date-n AS day FROM generate_series(0,1) n) d
         CROSS JOIN note_templates t JOIN users u ON u.id=t.user_id
         CROSS JOIN LATERAL (SELECT (d.day+t.repeat_time::time) ${MADRID} AS at) h
         WHERE t.repeat IS NOT NULL AND t.repeat_since<=h.at
           AND $1>=h.at AND $1<h.at+interval '12 hours'
           AND CASE t.repeat WHEN 'daily' THEN true
             WHEN 'weekly' THEN extract(isodow FROM d.day)=t.repeat_day
             ELSE extract(day FROM d.day)=LEAST(t.repeat_day,
               extract(day FROM date_trunc('month',d.day::timestamp)+interval '1 month -1 day')) END
           AND EXISTS(SELECT 1 FROM push_devices v WHERE v.user_id=t.user_id AND v.created_at<h.at)
           AND NOT EXISTS(SELECT 1 FROM push_jobs j WHERE j.kind='template' AND j.template_id=t.id AND j.day=d.day)
         FOR KEY SHARE OF u,t SKIP LOCKED
         ON CONFLICT DO NOTHING`,
        [now]
      );
      return result.rowCount ?? 0;
    },

    /**
     * De 9:00 a 12:00 de Madrid, el resumen de cada cuenta que lo tiene encendido y un aparato de
     * antes de las 9:00. Si el servidor estaba parado a las nueve, sale al arrancar; pasado el
     * mediodía ya no es un resumen de la mañana. Devuelve cuántos ha puesto en la cola.
     */
    async enqueueDigests(now = clock()): Promise<number> {
      const result = await db.query(
        `INSERT INTO push_jobs(kind,user_id,day,send_at,deadline_at,next_attempt_at,created_at)
         SELECT 'digest',u.id,d.day,h.nine,h.noon,h.nine,$1
         FROM (SELECT ($1::timestamptz ${MADRID})::date AS day) d
         CROSS JOIN LATERAL (
           SELECT (d.day+time '09:00') ${MADRID} AS nine,(d.day+time '12:00') ${MADRID} AS noon
         ) h
         CROSS JOIN users u
         WHERE $1>=h.nine AND $1<h.noon
           AND EXISTS(SELECT 1 FROM push_settings s WHERE s.user_id=u.id AND s.digest)
           AND EXISTS(SELECT 1 FROM push_devices v WHERE v.user_id=u.id AND v.created_at<h.nine)
           AND NOT EXISTS(SELECT 1 FROM push_jobs j WHERE j.user_id=u.id AND j.kind='digest' AND j.day=d.day)
         FOR KEY SHARE OF u SKIP LOCKED
         ON CONFLICT DO NOTHING`,
        [now]
      );
      return result.rowCount ?? 0;
    },

    /**
     * Quita lo que ya no va a salir y lo viejo. Los trabajos de recordatorio no se tocan: su fila es
     * la que dice si ese aviso ya salió. Los demás guardan 30 días que esa nota ya avisó. El de una
     * nota que se repite, vencido pero que ya llegó a algún aparato, se queda mientras dure esa
     * entrega: sin él, moverla a una hora posterior del mismo día la avisaría otra vez.
     */
    async cleanUp(now = clock()): Promise<void> {
      await db.query(
        `DELETE FROM push_jobs j WHERE kind<>'reminder' AND (lease_until IS NULL OR lease_until<=$1)
           AND ((sent_at IS NULL AND deadline_at<=$1 AND NOT (kind='template' AND EXISTS(
               SELECT 1 FROM push_deliveries p WHERE p.job_id=j.id AND p.sent_at IS NOT NULL)))
             OR created_at<$1::timestamptz-interval '30 days')`,
        [now]
      );
      await db.query('DELETE FROM push_deliveries WHERE expires_at<=$1', [now]);
    },
  };
}
export type PushJobs = ReturnType<typeof createPushJobs>;
export const pushJobs = createPushJobs(pool);
