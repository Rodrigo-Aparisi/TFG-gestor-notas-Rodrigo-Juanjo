import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../errors/AppError';
import { createReminderJobs } from '../reminders/jobs';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import { testNotice } from './content';
import { pushKeys, PushSender, PushTarget, sendPush } from './transport';

/** Más que los aparatos de una persona; al pasarse, se va el que hace más tiempo que no se usa. */
const MAX_DEVICES = 20;

export interface PushSettings {
  reminders: boolean;
  digest: boolean;
  sharedNew: boolean;
  sharedChanged: boolean;
  tasks: boolean;
  showTitle: boolean;
}
export interface PushDeviceInput extends PushTarget {
  name: string;
}
export interface PushState {
  /** La llave con la que se suscribe el navegador; `null` si este servidor no manda avisos. */
  publicKey: string | null;
  /** `null` hasta que se activa el primer aparato. */
  settings: PushSettings | null;
  devices: {
    id: string;
    name: string;
    kind: 'web' | 'apple';
    /** El aparato desde el que se pregunta. */
    current: boolean;
    createdAt: Date;
    lastUsedAt: Date;
  }[];
}

const COLUMNS: Record<keyof PushSettings, string> = {
  reminders: 'reminders',
  digest: 'digest',
  sharedNew: 'shared_new',
  sharedChanged: 'shared_changed',
  tasks: 'tasks',
  showTitle: 'show_title',
};

export function createPushDevices(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  send: PushSender = sendPush
) {
  const { syncReminderJobs } = createReminderJobs(clock);

  /**
   * Con los avisos recién activados, los pendientes que ya avisan por correo avisan también en el
   * teléfono: es lo que espera quien acaba de encenderlos. Solo la primera vez de la cuenta.
   */
  async function firstDevice(c: PoolClient, userId: string): Promise<void> {
    const created = await c.query(
      'INSERT INTO push_settings(user_id) VALUES($1) ON CONFLICT DO NOTHING',
      [userId]
    );
    if (!created.rowCount) {
      return;
    }
    const { rows } = await c.query<{ id: string }>(
      `UPDATE reminders SET send_push=true
       WHERE user_id=$1 AND status_id=1 AND send_email IS TRUE AND send_push IS NOT TRUE RETURNING id`,
      [userId]
    );
    for (const { id } of rows) {
      await syncReminderJobs(c, id, { quiet: 'push' });
    }
  }

  return {
    async state(userId: string, sessionId: string | undefined): Promise<PushState> {
      const settings = await db.query<PushSettings>(
        `SELECT reminders,digest,shared_new AS "sharedNew",shared_changed AS "sharedChanged",
           tasks,show_title AS "showTitle" FROM push_settings WHERE user_id=$1`,
        [userId]
      );
      const devices = await db.query<PushState['devices'][number]>(
        `SELECT id,name,kind,session_id IS NOT DISTINCT FROM $2::uuid AS current,
           created_at AS "createdAt",last_used_at AS "lastUsedAt"
         FROM push_devices WHERE user_id=$1 ORDER BY current DESC,last_used_at DESC,id`,
        [userId, sessionId ?? null]
      );
      return {
        publicKey: pushKeys()?.publicKey ?? null,
        settings: settings.rows[0] ?? null,
        devices: devices.rows,
      };
    },

    /**
     * Activa los avisos en este aparato, o pone al día sus llaves: el navegador puede cambiarlas y
     * por eso la aplicación lo repite al arrancar. Va atado a la sesión, que al cerrarse lo borra.
     */
    register(
      userId: string,
      sessionId: string | undefined,
      device: PushDeviceInput
    ): Promise<string> {
      if (!pushKeys()) {
        throw new ServiceUnavailableError('Este servidor no manda avisos al teléfono');
      }
      return withTransaction(async c => {
        const now = clock();
        await c.query('SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE', [userId]);
        // Con la cuenta bloqueada: si la sesión se cerró entretanto, no puede quedar un aparato
        // que siga sonando.
        const session = await c.query(
          `SELECT 1 FROM auth_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL FOR SHARE`,
          [sessionId ?? null, userId]
        );
        if (!session.rowCount) {
          throw new UnauthorizedError('Vuelve a iniciar sesión para activar los avisos');
        }
        // Dos cuentas a la vez con el mismo aparato: sin turno, ninguna ve la fila de la otra y
        // quedaría a nombre de una con la sesión de la otra.
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [device.endpoint]);
        // El mismo navegador con otra cuenta: los avisos de la anterior dejan de sonar en él.
        await c.query('DELETE FROM push_devices WHERE endpoint=$1 AND user_id<>$2', [
          device.endpoint,
          userId,
        ]);
        const saved = await c.query<{ id: string }>(
          `INSERT INTO push_devices(user_id,kind,endpoint,p256dh,auth,name,session_id,created_at,last_used_at)
           VALUES($1,'web',$2,$3,$4,$5,$6,$7,$7)
           ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,
             name=EXCLUDED.name,session_id=EXCLUDED.session_id,last_used_at=EXCLUDED.last_used_at
           RETURNING id`,
          [userId, device.endpoint, device.p256dh, device.auth, device.name, sessionId, now]
        );
        const { id } = saved.rows[0];
        await c.query(
          `DELETE FROM push_devices WHERE user_id=$1 AND id IN (
             SELECT id FROM push_devices WHERE user_id=$1
             ORDER BY (id=$2) DESC,last_used_at DESC,id OFFSET $3
           )`,
          [userId, id, MAX_DEVICES]
        );
        await firstDevice(c, userId);
        return id;
      }, db);
    },

    /** Quitar un aparato que ya no está es lo mismo que haberlo quitado. */
    async remove(userId: string, id: string): Promise<void> {
      await db.query('DELETE FROM push_devices WHERE id=$1 AND user_id=$2', [id, userId]);
    },

    async configure(userId: string, change: Partial<PushSettings>): Promise<void> {
      const keys = (Object.keys(COLUMNS) as (keyof PushSettings)[]).filter(
        key => change[key] !== undefined
      );
      const result = await db.query(
        `UPDATE push_settings SET ${keys.map((key, i) => `${COLUMNS[key]}=$${i + 2}`).join(',')}
         WHERE user_id=$1`,
        [userId, ...keys.map(key => change[key])]
      );
      if (!result.rowCount) {
        throw new ConflictError('Activa antes los avisos en un aparato', 'PUSH_OFF');
      }
    },

    /** Manda un aviso ahora mismo, fuera de la cola: quien lo pide está mirando el teléfono. */
    async test(userId: string, id: string): Promise<void> {
      const { rows } = await db.query<PushTarget>(
        `SELECT endpoint,p256dh,auth FROM push_devices WHERE id=$1 AND user_id=$2 AND kind='web'`,
        [id, userId]
      );
      if (!rows[0]) {
        throw new NotFoundError('Ese aparato ya no recibe avisos');
      }
      const outcome = await send(rows[0], JSON.stringify(testNotice.message), testNotice.options);
      if (outcome === 'gone') {
        await db.query('DELETE FROM push_devices WHERE id=$1 AND endpoint=$2', [
          id,
          rows[0].endpoint,
        ]);
        throw new ConflictError(
          'Este teléfono ya no recibe avisos. Actívalos otra vez.',
          'PUSH_GONE'
        );
      }
      if (outcome === 'failed') {
        throw new ServiceUnavailableError('No se ha podido enviar el aviso. Prueba en un rato.');
      }
    },
  };
}
export type PushDevices = ReturnType<typeof createPushDevices>;
export const pushDevices = createPushDevices(pool);
