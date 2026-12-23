import bcrypt from 'bcrypt';
import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import { AppError, BadRequestError, ServiceUnavailableError } from '../errors/AppError';
import { digest, opaque, sessionClock } from './sessionCredentials';
import { passwordUnchanged, revokeUserCredentials } from './sessions';
const invalid = () => new BadRequestError('Enlace inválido o expirado', 'RESET_INVALID');
const usable = (raw: unknown): raw is string =>
  typeof raw === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw);
export function createPasswordResetService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  async function database<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new ServiceUnavailableError(
        'Servicio temporalmente no disponible',
        'RESET_UNAVAILABLE'
      );
    }
  }
  async function tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    return database(async () => {
      const c = await db.connect();
      try {
        await c.query('BEGIN');
        const result = await work(c);
        await c.query('COMMIT');
        return result;
      } catch (error) {
        await c.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        c.release();
      }
    });
  }
  async function issue(value: string, byId: boolean) {
    return tx(async c => {
      const u = (
        await c.query<{ id: string; email: string; username: string }>(
          `SELECT id,email_key AS email,username FROM users WHERE ${byId ? 'id = $1' : 'email_key = lower(btrim($1))'} FOR UPDATE`,
          [value]
        )
      ).rows[0];
      if (!u) {
        return undefined;
      }
      await c.query(
        'SELECT digest FROM auth_reset_digests WHERE user_id=$1 ORDER BY digest FOR UPDATE',
        [u.id]
      );
      const now = clock(),
        expiresAt = new Date(now.getTime() + 3600000),
        token = opaque();
      await c.query(
        'UPDATE auth_reset_digests SET invalidated_at=COALESCE(invalidated_at,$2) WHERE user_id=$1',
        [u.id, now]
      );
      await c.query(
        'INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)',
        [digest(token), u.id, now, expiresAt]
      );
      return { email: u.email, username: u.username, token, expiresAt };
    });
  }
  return {
    issue: (email: string) => issue(email, false),
    issueForUser: (userId: string) => issue(userId, true),
    validate: (raw: string) =>
      database(async () => {
        if (!usable(raw)) {
          return false;
        }
        const r = await db.query(
          'SELECT 1 FROM auth_reset_digests WHERE digest=$1 AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>$2',
          [digest(raw), clock()]
        );
        return r.rowCount === 1;
      }),
    confirm: (raw: string, password: string) =>
      tx(async c => {
        if (!usable(raw)) {
          throw invalid();
        }
        const key = digest(raw);
        const found = (
          await c.query<{ user_id: string }>(
            'SELECT user_id FROM auth_reset_digests WHERE digest=$1',
            [key]
          )
        ).rows[0];
        if (!found) {
          throw invalid();
        }
        const user = (
          await c.query<{ password: string }>('SELECT password FROM users WHERE id=$1 FOR UPDATE', [
            found.user_id,
          ])
        ).rows[0];
        if (!user) {
          throw invalid();
        }
        await c.query('SELECT id FROM auth_sessions WHERE user_id=$1 ORDER BY id FOR UPDATE', [
          found.user_id,
        ]);
        await c.query(
          'SELECT digest FROM auth_reset_digests WHERE user_id=$1 ORDER BY digest FOR UPDATE',
          [found.user_id]
        );
        const now = clock();
        const consumed = await c.query(
          'UPDATE auth_reset_digests SET used_at=$3 WHERE digest=$1 AND user_id=$2 AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>$3 RETURNING digest',
          [key, found.user_id, now]
        );
        if (consumed.rowCount !== 1) {
          throw invalid();
        }
        // Después de comprobar el enlace; al deshacerse la transacción, el enlace sigue sin usar.
        if (await bcrypt.compare(password, user.password)) {
          throw passwordUnchanged();
        }
        const hash = await bcrypt.hash(password, 10);
        await c.query(
          'UPDATE users SET password=$2,auth_version=auth_version+1,updated_at=$3 WHERE id=$1',
          [found.user_id, hash, now]
        );
        await revokeUserCredentials(c, found.user_id, now);
      }),
  };
}
export const passwordResets = createPasswordResetService(pool);
