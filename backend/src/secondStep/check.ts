import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { PoolClient } from 'pg';
import { validateRateLimitEnv } from '../config/env';
import { log, logger } from '../config/logger';
import { AppError, ServiceUnavailableError, TooManyRequestsError } from '../errors/AppError';
import { digest, opaque } from '../services/sessionCredentials';
import { base32, matchingWindow } from './totp';

export const TICKET_MS = 300_000;
export const TICKET_ATTEMPTS = 5;
export const RESCUE_CODES = 10;

export interface SecondStep {
  user_id: string;
  secret: Buffer;
  last_window: string | null;
  failures: number;
  failures_until: Date | null;
  enabled_at: Date | null;
  setup_expires_at: Date;
}
export type SecondStepNotice = 'second_step_on' | 'second_step_off' | 'second_step_blocked';

/**
 * La contraseña es buena, pero falta el código. Viaja como error para que nadie que llame al login
 * pueda confundirla con una sesión abierta.
 */
export class SecondStepRequiredError extends AppError {
  constructor(
    readonly ticket: string,
    readonly expiresIn: number
  ) {
    super(
      'Tu cuenta tiene el segundo paso encendido y esta versión no sabe pedirlo. Actualiza la aplicación o entra desde la web.',
      403,
      true,
      'SECOND_STEP_REQUIRED'
    );
    Object.setPrototypeOf(this, SecondStepRequiredError.prototype);
  }
}

/** La clave que cifra los secretos. Sin ella esta instalación no ofrece el segundo paso. */
export function secondStepKey(): Buffer | undefined {
  const key = process.env.SECOND_STEP_KEY;
  return key ? Buffer.from(key, 'hex') : undefined;
}
// El secreto va atado a su cuenta: copiado a la fila de otra, no se abre.
const owner = (userId: string) => Buffer.from(`second-step:${userId}`);

export function seal(key: Buffer, userId: string, secret: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(owner(userId));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
/** Null si falta la clave o no es la que lo cifró. Nunca quiere decir "sin segundo paso". */
function unseal(userId: string, sealed: Buffer): Buffer | null {
  const key = secondStepKey();
  if (!key) {
    return null;
  }
  try {
    const open = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12), { authTagLength: 16 })
      .setAAD(owner(userId))
      .setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([open.update(sealed.subarray(28)), open.final()]);
  } catch {
    return null;
  }
}

/** Diez códigos de 80 bits, para leer y copiar a mano: ABCD-EFGH-IJKL-MNOP. */
export const newRescueCodes = (): string[] =>
  Array.from({ length: RESCUE_CODES }, () => base32(randomBytes(10)).match(/.{4}/g)!.join('-'));
export const rescueDigest = (code: string): string =>
  digest(code.toUpperCase().replace(/[^A-Z2-7]/g, ''));

export async function saveRescueCodes(c: PoolClient, userId: string): Promise<string[]> {
  const codes = newRescueCodes();
  await c.query('DELETE FROM second_step_rescue WHERE user_id=$1', [userId]);
  await c.query('INSERT INTO second_step_rescue(user_id,digest) SELECT $1,unnest($2::text[])', [
    userId,
    codes.map(rescueDigest),
  ]);
  return codes;
}

export async function queueNotice(
  c: PoolClient,
  kind: SecondStepNotice,
  userId: string,
  now: Date
): Promise<void> {
  await c.query(
    `INSERT INTO email_jobs(kind,user_id,send_at,deadline_at,next_attempt_at,created_at)
     VALUES($1,$2,$3,$3::timestamptz + interval '1 day',$3,$3)`,
    [kind, userId, now]
  );
}

/** El segundo paso de una cuenta que lo tiene encendido. El llamante ya tiene bloqueada la cuenta. */
export async function lockSecondStep(
  c: PoolClient,
  userId: string
): Promise<SecondStep | undefined> {
  return (
    await c.query<SecondStep>(
      'SELECT * FROM second_steps WHERE user_id=$1 AND enabled_at IS NOT NULL FOR UPDATE',
      [userId]
    )
  ).rows[0];
}

export async function issueTicket(
  c: PoolClient,
  user: { id: string; auth_version: number },
  now: Date,
  app: boolean
): Promise<string> {
  const ticket = opaque();
  await c.query(
    'INSERT INTO second_step_tickets(digest,user_id,auth_version,expires_at,app) VALUES($1,$2,$3,$4,$5)',
    [digest(ticket), user.id, user.auth_version, new Date(now.getTime() + TICKET_MS), app]
  );
  return ticket;
}

const unreadable = () =>
  new ServiceUnavailableError(
    'Los códigos de la aplicación no funcionan ahora mismo. Usa un código de rescate o una passkey.',
    'SECOND_STEP_UNAVAILABLE'
  );

/** Abre el secreto o explica, a la persona y en el registro, que ahora no se puede. */
export function readSecret(step: SecondStep): Buffer | AppError {
  const secret = unseal(step.user_id, step.secret);
  if (!secret) {
    logger.error('No se puede leer un segundo paso: falta SECOND_STEP_KEY o ha cambiado');
    return unreadable();
  }
  return secret;
}

async function spendRescue(c: PoolClient, userId: string, code: string, now: Date) {
  const spent = await c.query(
    'UPDATE second_step_rescue SET used_at=$3 WHERE user_id=$1 AND digest=$2 AND used_at IS NULL',
    [userId, rescueDigest(code), now]
  );
  return Boolean(spent.rowCount);
}

/**
 * Gasta un código. Devuelve true si vale, false si no, o el error que hay que dar. No lanza: el
 * fallo apuntado se perdería al deshacer la transacción, así que el llamante lanza tras el COMMIT.
 *
 * Los de seis cifras se pueden probar a ciegas, así que se cuentan por cuenta aunque cambie el vale o
 * la dirección. Los de rescate, con 80 bits, no: así quien agote los intentos no deja fuera al dueño.
 */
export async function spendCode(
  c: PoolClient,
  step: SecondStep,
  code: string,
  now: Date
): Promise<boolean | AppError> {
  const digits = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) {
    return spendRescue(c, step.user_id, code, now);
  }
  const { RATE_LIMIT_LOGIN_MAX: max, RATE_LIMIT_LOGIN_MS: ms } = validateRateLimitEnv(process.env);
  const running = step.failures_until !== null && step.failures_until > now;
  const failures = running ? step.failures : 0;
  const until = running ? step.failures_until! : new Date(now.getTime() + ms);
  if (failures >= max) {
    return new TooManyRequestsError(
      'Demasiados códigos fallados. Usa un código de rescate o inténtalo más tarde.',
      Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000)),
      'RATE_LIMITED'
    );
  }
  const secret = readSecret(step);
  if (secret instanceof AppError) {
    return secret;
  }
  const spent = step.last_window === null ? null : Number(step.last_window);
  const window = matchingWindow(secret, digits, now, spent);
  if (window !== null) {
    await c.query('UPDATE second_steps SET last_window=$2 WHERE user_id=$1', [
      step.user_id,
      window,
    ]);
    return true;
  }
  await c.query('UPDATE second_steps SET failures=$2,failures_until=$3 WHERE user_id=$1', [
    step.user_id,
    failures + 1,
    until,
  ]);
  if (failures + 1 >= max) {
    log.security('Códigos del segundo paso agotados', { reason: 'second_step_blocked' });
    // Quien llega aquí sabe la contraseña: el dueño tiene que enterarse, una vez al día.
    const told = await c.query(
      `SELECT 1 FROM email_jobs WHERE kind='second_step_blocked' AND user_id=$1
       AND created_at>$2::timestamptz - interval '1 day'`,
      [step.user_id, now]
    );
    if (!told.rowCount) {
      await queueNotice(c, 'second_step_blocked', step.user_id, now);
    }
  }
  return false;
}
