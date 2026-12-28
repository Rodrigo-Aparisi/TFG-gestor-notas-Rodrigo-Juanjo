import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import {
  issueTicket,
  lockSecondStep,
  SecondStepRequiredError,
  spendCode,
  TICKET_ATTEMPTS,
  TICKET_MS,
} from '../secondStep/check';
import { checkPassword } from './passwordAttempts';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ServiceUnavailableError,
} from '../errors/AppError';
import {
  AccessClaims,
  SessionIdentity,
  digest,
  opaque,
  successorOf,
  mint,
  readAccess,
  sessionClock,
} from './sessionCredentials';
const dummyPasswordHash = bcrypt.hash('b15-cuenta-inexistente', 10);
export interface UserRow {
  id: string;
  username: string;
  email: string;
  password: string;
  auth_version: number;
  profile_image: string | null;
  created_at: Date;
}
interface SessionRow extends SessionIdentity {
  revoked_at: Date | null;
  /** La abrió la app de iPhone: su llave solo vale en las rutas de la app. */
  app: boolean;
}
interface RefreshRow {
  digest: string;
  session_id: string;
  expires_at: Date;
  consumed_at: Date | null;
  successor_digest: string | null;
}
export interface AccountChange {
  username?: string;
  email?: string;
  currentPassword: string;
  newPassword?: string;
}
/** La sesión desde la que se pide un cambio en la cuenta. */
export interface SessionOwner {
  id: string;
  sessionId: string;
  authVersion: number;
}
/**
 * Cuánto tiempo se vuelve a dar la misma llave nueva a quien no la recibió. A un teléfono se le corta
 * la red, o le cierran la app, a mitad de una renovación, y vuelve minutos después.
 */
const WEB_REPEAT_MS = 5000;
const APP_REPEAT_MS = 10 * 60_000;
const denied = () => new UnauthorizedError('Sesión no válida', 'SESSION_REVOKED');
const ticketGone = () =>
  new UnauthorizedError(
    'Ha pasado demasiado tiempo o ha habido demasiados intentos. Vuelve a entrar con tu contraseña.',
    'SECOND_STEP_EXPIRED'
  );
/** El mismo mensaje para uno malo y uno ya gastado. */
export const WRONG_CODE =
  'El código no es correcto o ya se ha usado. Espera al siguiente y vuelve a probar.';
export const passwordUnchanged = () =>
  new BadRequestError('La contraseña nueva debe ser distinta de la actual', 'PASSWORD_UNCHANGED');
// El llamante tiene usuario y sesiones bloqueados, dentro de su transacción.
export async function revokeUserCredentials(
  c: PoolClient,
  userId: string,
  now: Date
): Promise<void> {
  await c.query(
    'SELECT digest FROM auth_reset_digests WHERE user_id=$1 ORDER BY digest FOR UPDATE',
    [userId]
  );
  await c.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1', [
    userId,
    now,
  ]);
  // Quien cambia la contraseña porque alguien entró no quiere dejarle una llave de lectura.
  await c.query('DELETE FROM read_keys WHERE user_id=$1', [userId]);
  // Tampoco una passkey que pudo añadir quien entró, ni una a medio añadir.
  await c.query('DELETE FROM passkeys WHERE user_id=$1', [userId]);
  await c.query('DELETE FROM passkey_challenges WHERE user_id=$1', [userId]);
  // El segundo paso encendido se queda. Lo que estaba a medias, entrar o encenderlo, no.
  await c.query('DELETE FROM second_step_tickets WHERE user_id=$1', [userId]);
  await c.query('DELETE FROM second_steps WHERE user_id=$1 AND enabled_at IS NULL', [userId]);
  // Y sus aparatos dejan de recibir avisos: quien cambia la contraseña echa a todos.
  await c.query('DELETE FROM push_devices WHERE user_id=$1', [userId]);
  await c.query(
    'UPDATE auth_reset_digests SET invalidated_at=COALESCE(invalidated_at,$2) WHERE user_id=$1',
    [userId, now]
  );
}
async function database<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError || (error as { code?: string })?.code === '23505') {
      throw error;
    }
    throw new ServiceUnavailableError('Servicio temporalmente no disponible', 'AUTH_UNAVAILABLE');
  }
}
export async function authTransaction<T>(
  db: Pool,
  work: (c: PoolClient) => Promise<T>
): Promise<T> {
  return database(async () => {
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      const result = await work(c);
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      c.release();
    }
  });
}
const publicUser = (u: UserRow) => ({
  id: u.id,
  username: u.username,
  email: u.email,
  profile_image: u.profile_image,
  created_at: u.created_at,
});
async function grant(c: PoolClient, u: UserRow, s: SessionRow, refresh: string, now: Date) {
  const settings = (
    await c.query(
      'SELECT theme, notifications_enabled, language FROM settings WHERE user_id = $1',
      [u.id]
    )
  ).rows[0] || { theme: 'dark', notifications_enabled: true, language: 'es' };
  return {
    token: mint(s, now, 'access'),
    media: mint(s, now, 'media'),
    refresh,
    expiresAt: s.expires_at,
    issuedAt: now,
    sessionId: s.id,
    user: publicUser(u),
    settings,
  };
}
export type OpenedSession = Awaited<ReturnType<typeof grant>>;
/** Abre la sesión de quien ya ha demostrado quién es. El llamante tiene bloqueada la cuenta. */
export async function openSession(
  c: PoolClient,
  u: UserRow,
  now: Date,
  app = false
): Promise<OpenedSession> {
  const expires = new Date(now.getTime() + 604800000),
    raw = opaque();
  const s = (
    await c.query<SessionRow>(
      'INSERT INTO auth_sessions(id,user_id,auth_version,created_at,expires_at,app) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
      [randomUUID(), u.id, u.auth_version, now, expires, app]
    )
  ).rows[0];
  await c.query(
    'INSERT INTO auth_refresh_digests(digest,session_id,expires_at,created_at) VALUES($1,$2,$3,$4)',
    [digest(raw), s.id, expires, now]
  );
  return grant(c, u, s, raw, now);
}
/** Bloquea la cuenta y comprueba que la sesión que pide el cambio sigue abierta. */
export async function lockSessionOwner(
  c: PoolClient,
  who: SessionOwner,
  now: Date
): Promise<UserRow> {
  const user = (await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [who.id]))
    .rows[0];
  const open = await c.query(
    `SELECT 1 FROM auth_sessions WHERE id=$1 AND user_id=$2 AND auth_version=$3
    AND revoked_at IS NULL AND expires_at>$4`,
    [who.sessionId, who.id, who.authVersion, now]
  );
  if (!user || user.auth_version !== who.authVersion || !open.rowCount) {
    throw denied();
  }
  return user;
}
export function createSessionService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  const tx = <T>(work: (c: PoolClient) => Promise<T>) => authTransaction(db, work);
  function valid(s: SessionRow | undefined, u: UserRow | undefined, now: Date): s is SessionRow {
    return Boolean(
      s && u && !s.revoked_at && s.expires_at > now && s.auth_version === u.auth_version
    );
  }
  async function locate(c: PoolClient, raw: string, app: boolean) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) {
      return undefined;
    }
    return (
      await c.query<{ user_id: string; session_id: string }>(
        'SELECT s.user_id,r.session_id FROM auth_refresh_digests r JOIN auth_sessions s ON s.id=r.session_id WHERE r.digest=$1 AND s.app=$2',
        [digest(raw), app]
      )
    ).rows[0];
  }
  const service = {
    login: async (email: string, password: string, app = false): Promise<OpenedSession> => {
      const result = await tx(async c => {
        const u = (
          await c.query<UserRow>(
            'SELECT * FROM users WHERE email_key = lower(btrim($1)) FOR UPDATE',
            [email]
          )
        ).rows[0];
        const matches = await bcrypt.compare(password, u ? u.password : await dummyPasswordHash);
        if (!u || !matches) {
          throw new UnauthorizedError('Credenciales no válidas', 'INVALID_CREDENTIALS');
        }
        const now = clock();
        if (await lockSecondStep(c, u.id)) {
          return { ticket: await issueTicket(c, u, now, app) };
        }
        return { opened: await openSession(c, u, now, app) };
      });
      // Después de COMMIT: lanzarlo dentro borraría el vale.
      if (result.ticket !== undefined) {
        throw new SecondStepRequiredError(result.ticket, TICKET_MS / 1000);
      }
      return result.opened;
    },
    /** El segundo paso: el vale que dejó la contraseña y un código. */
    finishLogin: async (ticket: string, code: string, app = false): Promise<OpenedSession> => {
      const result = await tx(async c => {
        const held = (
          await c.query<{ user_id: string }>(
            'SELECT user_id FROM second_step_tickets WHERE digest=$1 AND app=$2',
            [digest(ticket), app]
          )
        ).rows[0];
        if (!held) {
          throw ticketGone();
        }
        const u = (
          await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [held.user_id])
        ).rows[0];
        const step = u && (await lockSecondStep(c, u.id));
        const t = (
          await c.query<{ auth_version: number; attempts: number; expires_at: Date }>(
            'SELECT auth_version,attempts,expires_at FROM second_step_tickets WHERE digest=$1 FOR UPDATE',
            [digest(ticket)]
          )
        ).rows[0];
        const now = clock();
        if (!step || !t || t.expires_at <= now || t.auth_version !== u.auth_version) {
          throw ticketGone();
        }
        const checked = await spendCode(c, step, code, now);
        if (checked instanceof AppError) {
          return { error: checked };
        }
        if (checked) {
          await c.query('DELETE FROM second_step_tickets WHERE digest=$1', [digest(ticket)]);
          return { opened: await openSession(c, u, now, app) };
        }
        if (t.attempts + 1 >= TICKET_ATTEMPTS) {
          await c.query('DELETE FROM second_step_tickets WHERE digest=$1', [digest(ticket)]);
          return { error: ticketGone() };
        }
        await c.query('UPDATE second_step_tickets SET attempts=attempts+1 WHERE digest=$1', [
          digest(ticket),
        ]);
        return { error: new UnauthorizedError(WRONG_CODE, 'SECOND_STEP_WRONG') };
      });
      // El fallo se responde después de COMMIT; lanzarlo dentro no lo dejaría apuntado.
      if (result.error) {
        throw result.error;
      }
      return result.opened;
    },
    rotate: async (raw: string, app = false) => {
      // El margen de repetición se mide al llegar la petición: lo que espere aquí dentro (un
      // bloqueo, un guardado lento) no puede convertir una recarga normal en una sesión cerrada.
      const arrived = clock();
      const result = await tx(async c => {
        const found = await locate(c, raw, app);
        if (!found) {
          throw denied();
        }
        const u = (
          await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [found.user_id])
        ).rows[0];
        const s = (
          await c.query<SessionRow>('SELECT * FROM auth_sessions WHERE id=$1 FOR UPDATE', [
            found.session_id,
          ])
        ).rows[0];
        const r = (
          await c.query<RefreshRow>(
            'SELECT * FROM auth_refresh_digests WHERE digest=$1 FOR UPDATE',
            [digest(raw)]
          )
        ).rows[0];
        const now = clock();
        if (!valid(s, u, now) || !r || r.expires_at <= now) {
          throw denied();
        }
        if (r.consumed_at) {
          const successor = (
            await c.query<RefreshRow>(
              'SELECT * FROM auth_refresh_digests WHERE digest=$1 AND session_id=$2',
              [r.successor_digest, s.id]
            )
          ).rows[0];
          if (
            successor &&
            !successor.consumed_at &&
            arrived.getTime() - r.consumed_at.getTime() <= (app ? APP_REPEAT_MS : WEB_REPEAT_MS)
          ) {
            // La página pudo irse antes de recibir la llave nueva (dos recargas seguidas, mala
            // cobertura): se le entrega otra vez la misma, y dos peticiones a la vez acaban igual.
            const again = successorOf(raw, s.id);
            if (digest(again) === successor.digest) {
              return { value: await grant(c, u, s, again, now) };
            }
            // Llave emitida antes de este cambio, o con otro secreto: no se puede repetir.
            return { error: new ConflictError('Renovación en curso', 'REFRESH_CONFLICT') };
          }
          await c.query('UPDATE auth_sessions SET revoked_at=$2 WHERE id=$1', [s.id, now]);
          // Alguien más tenía esa llave: sus aparatos tampoco siguen recibiendo avisos.
          await c.query('DELETE FROM push_devices WHERE session_id=$1', [s.id]);
          return { error: denied() };
        }
        const next = successorOf(raw, s.id),
          nextDigest = digest(next);
        await c.query(
          'UPDATE auth_refresh_digests SET consumed_at=$2,successor_digest=$3 WHERE digest=$1',
          [r.digest, now, nextDigest]
        );
        await c.query(
          'INSERT INTO auth_refresh_digests(digest,session_id,expires_at,created_at) VALUES($1,$2,$3,$4)',
          [nextDigest, s.id, s.expires_at, now]
        );
        return { value: await grant(c, u, s, next, now) };
      });
      // El replay se responde después de COMMIT; lanzarlo dentro revertiría la revocación.
      if (result.error) {
        throw result.error;
      }
      return result.value!;
    },
    authorize: async (p: AccessClaims) =>
      database(async () => {
        const r = await db.query(
          'SELECT u.id,u.email FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.auth_version=$3 AND u.auth_version=$3 AND s.revoked_at IS NULL AND s.expires_at>$4',
          [p.sid, p.id, p.ver, clock()]
        );
        if (!r.rows[0]) {
          throw denied();
        }
        return {
          id: r.rows[0].id as string,
          email: r.rows[0].email as string,
          sessionId: p.sid,
          authVersion: p.ver,
        };
      }),
    logout: async (raw?: string, bearer?: string, app = false) => {
      let access: AccessClaims | undefined;
      if (bearer) {
        try {
          access = readAccess(bearer, clock());
        } catch {
          /* Cookie válida sigue siendo suficiente. */
        }
      }
      if (!raw && !access) {
        return;
      }
      await tx(async c => {
        const cookie = raw ? await locate(c, raw, app) : undefined;
        const candidates = [
          cookie,
          access ? { user_id: access.id, session_id: access.sid } : undefined,
        ].filter((v): v is { user_id: string; session_id: string } => Boolean(v));
        for (const user of [...new Set(candidates.map(v => v.user_id))].sort()) {
          await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
        }
        for (const s of candidates.sort((a, b) => a.session_id.localeCompare(b.session_id))) {
          await c.query('SELECT id FROM auth_sessions WHERE id=$1 AND user_id=$2 FOR UPDATE', [
            s.session_id,
            s.user_id,
          ]);
          if (cookie?.session_id === s.session_id) {
            await c.query('SELECT digest FROM auth_refresh_digests WHERE digest=$1 FOR UPDATE', [
              digest(raw!),
            ]);
          }
          await c.query(
            'UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,$3) WHERE id=$1 AND user_id=$2',
            [s.session_id, s.user_id, clock()]
          );
          // El aparato en el que se cierra la sesión deja de recibir avisos en ese momento.
          await c.query('DELETE FROM push_devices WHERE session_id=$1 AND user_id=$2', [
            s.session_id,
            s.user_id,
          ]);
        }
      });
    },
    updateAccount: async (p: AccessClaims, input: AccountChange) =>
      tx(async c => {
        const u = (await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [p.id]))
          .rows[0];
        if (!u) {
          throw new NotFoundError('Usuario no encontrado');
        }
        // Bloquear todas las sesiones en orden antes de revocar, también la solicitante.
        const all = (
          await c.query<SessionRow>(
            'SELECT * FROM auth_sessions WHERE user_id=$1 ORDER BY id FOR UPDATE',
            [p.id]
          )
        ).rows;
        const s = all.find(row => row.id === p.sid),
          now = clock();
        if (!valid(s, u, now) || p.ver !== u.auth_version) {
          throw denied();
        }
        if (!(await checkPassword(u.id, () => bcrypt.compare(input.currentPassword, u.password)))) {
          throw new UnauthorizedError('Contraseña actual incorrecta');
        }
        // Contra el hash, como al recuperarla: bcrypt solo mira los primeros 72 bytes.
        if (input.newPassword && (await bcrypt.compare(input.newPassword, u.password))) {
          throw passwordUnchanged();
        }
        const changed = Boolean(input.newPassword);
        const hash = changed ? await bcrypt.hash(input.newPassword!, 10) : u.password;
        const updated = (
          await c.query<UserRow>(
            'UPDATE users SET username=$1,email=$2,password=$3,auth_version=auth_version+$4,updated_at=NOW() WHERE id=$5 RETURNING *',
            [input.username ?? u.username, input.email ?? u.email, hash, changed ? 1 : 0, u.id]
          )
        ).rows[0];
        // Quien deja de poder entrar con su dirección se entera en ella. Una al día por dirección:
        // cambiar de correo una y otra vez no sirve para llenar el buzón de nadie.
        await c.query(
          `INSERT INTO email_jobs(kind,user_id,to_email,send_at,deadline_at,next_attempt_at,created_at)
           SELECT 'email_changed',id,$2,$3,$3::timestamptz + interval '1 day',$3,$3
           FROM users WHERE id=$1 AND email_key<>lower(btrim($2)) AND NOT EXISTS (
             SELECT 1 FROM email_jobs
             WHERE kind='email_changed' AND lower(btrim(to_email))=lower(btrim($2))
               AND created_at>$3::timestamptz - interval '1 day')`,
          [u.id, u.email, now]
        );
        if (changed) {
          await revokeUserCredentials(c, u.id, now);
        }
        return { user: publicUser(updated), reloginRequired: changed };
      }),
  };
  return service;
}
export const sessions = createSessionService(pool);
