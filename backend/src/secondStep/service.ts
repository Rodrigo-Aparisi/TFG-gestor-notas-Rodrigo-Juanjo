import { randomBytes } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../errors/AppError';
import { reauthenticate } from '../services/groupOperations';
import { sessionClock } from '../services/sessionCredentials';
import { authTransaction, lockSessionOwner, SessionOwner, WRONG_CODE } from '../services/sessions';
import {
  lockSecondStep,
  queueNotice,
  readSecret,
  rescueDigest,
  saveRescueCodes,
  seal,
  SecondStep,
  secondStepKey,
  spendCode,
} from './check';
import { base32, matchingWindow, setupUri } from './totp';

const SETUP_MS = 900_000;

export interface SecondStepStatus {
  /** Si esta instalación deja encenderlo. */
  available: boolean;
  enabled: boolean;
  since: Date | null;
  rescueLeft: number;
}
export interface SecondStepSetup {
  secret: string;
  uri: string;
  rescueCodes: string[];
}

/**
 * Exige el código a quien ya ha dado la contraseña con la sesión abierta. Devuelve el error en vez
 * de lanzarlo: el llamante lo lanza tras el COMMIT para que el intento fallado quede apuntado.
 */
export async function requireSecondStep(
  c: PoolClient,
  userId: string,
  code: string | undefined,
  now: Date
): Promise<AppError | null> {
  const step = await lockSecondStep(c, userId);
  if (!step) {
    return null;
  }
  if (!code) {
    return new ForbiddenError(
      'Escribe también un código de tu aplicación o uno de rescate.',
      'SECOND_STEP_CODE_NEEDED'
    );
  }
  const checked = await spendCode(c, step, code, now);
  if (checked instanceof AppError) {
    return checked;
  }
  return checked ? null : new ForbiddenError(WRONG_CODE, 'SECOND_STEP_WRONG');
}

export function createSecondStepService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  /** Cuenta bloqueada, contraseña y código buenos: entonces, `work`. */
  const guarded = async <T>(
    who: SessionOwner,
    password: string,
    code: string,
    work: (c: PoolClient, now: Date) => Promise<T>
  ): Promise<T> => {
    const result = await authTransaction(db, async c => {
      const user = await lockSessionOwner(c, who, clock());
      await reauthenticate(who.id, user.password, password);
      if (!(await lockSecondStep(c, who.id))) {
        throw new NotFoundError('El segundo paso ya está apagado', 'SECOND_STEP_OFF');
      }
      const now = clock();
      const error = await requireSecondStep(c, who.id, code, now);
      return error ? { error } : { value: await work(c, now) };
    });
    if (result.error) {
      throw result.error;
    }
    return result.value as T;
  };

  return {
    status: async (userId: string): Promise<SecondStepStatus> => {
      const row = (
        await db.query<{ since: Date; left: number }>(
          `SELECT enabled_at AS since,(SELECT count(*)::int FROM second_step_rescue r
             WHERE r.user_id=s.user_id AND used_at IS NULL) AS left
           FROM second_steps s WHERE user_id=$1 AND enabled_at IS NOT NULL`,
          [userId]
        )
      ).rows[0];
      return {
        available: Boolean(secondStepKey()),
        enabled: Boolean(row),
        since: row?.since ?? null,
        rescueLeft: row?.left ?? 0,
      };
    },

    /** Prepara el secreto y los códigos de rescate. Hasta confirmarlo no protege ni estorba. */
    start: async (who: SessionOwner, password: string): Promise<SecondStepSetup> => {
      const key = secondStepKey();
      if (!key) {
        throw new NotFoundError('Ruta no encontrada');
      }
      return authTransaction(db, async c => {
        const user = await lockSessionOwner(c, who, clock());
        await reauthenticate(who.id, user.password, password);
        if (await lockSecondStep(c, who.id)) {
          throw new ConflictError('El segundo paso ya está encendido', 'SECOND_STEP_ON');
        }
        const secret = randomBytes(20);
        await c.query('DELETE FROM second_steps WHERE user_id=$1', [who.id]);
        await c.query(
          'INSERT INTO second_steps(user_id,secret,setup_expires_at) VALUES($1,$2,$3)',
          [who.id, seal(key, who.id, secret), new Date(clock().getTime() + SETUP_MS)]
        );
        const text = base32(secret);
        return {
          secret: text,
          uri: setupUri(text, user.email),
          rescueCodes: await saveRescueCodes(c, who.id),
        };
      });
    },

    /** Solo se enciende si la aplicación da códigos buenos y los de rescate están guardados. */
    confirm: async (who: SessionOwner, code: string, rescueCode: string): Promise<void> =>
      authTransaction(db, async c => {
        await lockSessionOwner(c, who, clock());
        const step = (
          await c.query<SecondStep>('SELECT * FROM second_steps WHERE user_id=$1 FOR UPDATE', [
            who.id,
          ])
        ).rows[0];
        if (step?.enabled_at) {
          throw new ConflictError('El segundo paso ya está encendido', 'SECOND_STEP_ON');
        }
        const now = clock();
        if (!step || step.setup_expires_at <= now) {
          throw new BadRequestError(
            'Ha pasado demasiado tiempo. Empieza otra vez.',
            'SECOND_STEP_SETUP_EXPIRED'
          );
        }
        const secret = readSecret(step);
        if (secret instanceof AppError) {
          throw secret;
        }
        const window = matchingWindow(secret, code.replace(/\s/g, ''), now, null);
        if (window === null) {
          throw new BadRequestError(
            'El código de la aplicación no es correcto. Espera al siguiente y vuelve a probar.',
            'SECOND_STEP_WRONG'
          );
        }
        const kept = await c.query(
          'SELECT 1 FROM second_step_rescue WHERE user_id=$1 AND digest=$2',
          [who.id, rescueDigest(rescueCode)]
        );
        if (!kept.rowCount) {
          throw new BadRequestError(
            'Ese código de rescate no es de los que te acabamos de dar.',
            'SECOND_STEP_RESCUE_WRONG'
          );
        }
        await c.query('UPDATE second_steps SET enabled_at=$2,last_window=$3 WHERE user_id=$1', [
          who.id,
          now,
          window,
        ]);
        // Las demás sesiones se abrieron solo con la contraseña: se cierran y dejan de recibir avisos.
        await c.query(
          'UPDATE auth_sessions SET revoked_at=$3 WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL',
          [who.id, who.sessionId, now]
        );
        await c.query(
          'DELETE FROM push_devices WHERE user_id=$1 AND session_id IS DISTINCT FROM $2',
          [who.id, who.sessionId]
        );
        await queueNotice(c, 'second_step_on', who.id, now);
      }),

    disable: (who: SessionOwner, password: string, code: string): Promise<void> =>
      guarded(who, password, code, async (c, now) => {
        await c.query('DELETE FROM second_steps WHERE user_id=$1', [who.id]);
        await queueNotice(c, 'second_step_off', who.id, now);
      }),

    /** Diez nuevos. Los anteriores, gastados o no, dejan de valer. */
    newRescue: (who: SessionOwner, password: string, code: string): Promise<string[]> =>
      guarded(who, password, code, c => saveRescueCodes(c, who.id)),
  };
}
export const secondSteps = createSecondStepService(pool);

/**
 * Para quien lo ha perdido todo: lo ejecuta en el servidor quien lo administra, cuando ya sabe que
 * es la persona. Avisa por correo, como apagarlo desde Ajustes. False si no había nada que quitar.
 */
export async function removeSecondStep(
  db: Pool,
  email: string,
  clock: () => Date = () => sessionClock.now()
): Promise<boolean> {
  return authTransaction(db, async c => {
    const user = (
      await c.query<{ id: string }>(
        'SELECT id FROM users WHERE email_key=lower(btrim($1)) FOR UPDATE',
        [email]
      )
    ).rows[0];
    if (!user || !(await lockSecondStep(c, user.id))) {
      return false;
    }
    await c.query('DELETE FROM second_steps WHERE user_id=$1', [user.id]);
    await queueNotice(c, 'second_step_off', user.id, clock());
    return true;
  });
}
