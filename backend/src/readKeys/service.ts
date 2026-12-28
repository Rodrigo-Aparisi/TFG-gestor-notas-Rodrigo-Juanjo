import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../errors/AppError';
import { reauthenticate } from '../services/groupOperations';
import { digest, opaque, sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import {
  KEY_AUTONOMY,
  KeyAutonomy,
  KeyAutonomyInput,
  KeyPurpose,
  ReadKeyInput,
} from '../validation/schemas/readKey.schema';

export const MAX_READ_KEYS = 10;
const PREFIX = 'olk_';
const DAY = 86_400_000;
const FORMAT = /^olk_[A-Za-z0-9_-]{43}$/;

export interface ReadKey {
  id: string;
  name: string;
  purpose: KeyPurpose;
  allNotes: boolean;
  folders: { id: number; name: string }[];
  reminders: boolean;
  autonomy: KeyAutonomy;
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt: Date | null;
  expired: boolean;
}
/** La sesión desde la que se pide la llave. */
export interface KeyRequester {
  id: string;
  sessionId: string;
  authVersion: number;
}
/** Una llave que acaba de presentarse y vale. Antes de escribir hay que volver a leerla. */
export interface KeyHolder {
  keyId: string;
  userId: string;
  reminders: boolean;
  autonomy: KeyAutonomy;
}

const KEYS = `SELECT k.id,k.name,k.purpose,k.all_notes AS "allNotes",k.reminders,k.autonomy,k.created_at AS "createdAt",
  k.expires_at AS "expiresAt",k.last_used_at AS "lastUsedAt",k.expires_at<=$2 AS expired,
  COALESCE((SELECT json_agg(json_build_object('id',g.id,'name',g.name) ORDER BY g.position,g.id)
    FROM read_key_folders f JOIN note_groups g ON g.id=f.folder_id WHERE f.key_id=k.id),'[]') AS folders
  FROM read_keys k WHERE k.user_id=$1`;

export async function listReadKeys(
  user: string,
  db: Pick<Pool, 'query'> = pool
): Promise<ReadKey[]> {
  const r = await db.query<ReadKey>(`${KEYS} ORDER BY k.created_at DESC,k.id`, [
    user,
    sessionClock.now(),
  ]);
  return r.rows;
}

/** Bloquea la cuenta y comprueba que la sesión que pide sigue abierta. */
async function holdSession(c: PoolClient, who: KeyRequester) {
  const user = (
    await c.query<{ password: string; auth_version: number }>(
      'SELECT password,auth_version FROM users WHERE id=$1 FOR UPDATE',
      [who.id]
    )
  ).rows[0];
  const now = sessionClock.now();
  const open = await c.query(
    `SELECT 1 FROM auth_sessions WHERE id=$1 AND user_id=$2 AND auth_version=$3
    AND revoked_at IS NULL AND expires_at>$4`,
    [who.sessionId, who.id, who.authVersion, now]
  );
  if (!user || user.auth_version !== who.authVersion || !open.rowCount) {
    throw new UnauthorizedError('Sesión no válida', 'SESSION_REVOKED');
  }
  return { password: user.password, now };
}

/**
 * Crea la llave y devuelve su texto, que no se puede volver a ver. La cuenta queda bloqueada
 * mientras tanto: ni dos peticiones a la vez pasan del máximo, ni entra una llave nueva detrás de
 * un cambio de contraseña que acaba de borrarlas todas.
 */
export async function createReadKey(
  who: KeyRequester,
  input: ReadKeyInput,
  db: Pool = pool
): Promise<{ key: ReadKey; token: string }> {
  return withTransaction(async c => {
    const { password, now } = await holdSession(c, who);
    await reauthenticate(who.id, password, input.password);
    const held = await c.query('SELECT 1 FROM read_keys WHERE user_id=$1', [who.id]);
    if ((held.rowCount ?? 0) >= MAX_READ_KEYS) {
      throw new ConflictError(
        `Ya tienes ${MAX_READ_KEYS} llaves. Borra alguna para crear otra.`,
        'READ_KEY_LIMIT'
      );
    }
    const token = PREFIX + opaque();
    const id = (
      await c.query<{ id: string }>(
        `INSERT INTO read_keys(user_id,name,digest,all_notes,reminders,created_at,expires_at,purpose,
          autonomy)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          who.id,
          input.name,
          digest(token),
          input.allNotes,
          input.reminders,
          now,
          new Date(now.getTime() + input.days * DAY),
          input.purpose,
          input.autonomy,
        ]
      )
    ).rows[0].id;
    if (!input.allNotes) {
      const kept = await c.query(
        `INSERT INTO read_key_folders(key_id,folder_id,owner_id)
        SELECT $1,g.id,g.user_id FROM note_groups g WHERE g.user_id=$2 AND g.id=ANY($3::int[])`,
        [id, who.id, input.folderIds]
      );
      if (kept.rowCount !== input.folderIds.length) {
        throw new BadRequestError('Alguna de esas carpetas ya no existe', 'FOLDER_NOT_FOUND');
      }
    }
    const key = (await c.query<ReadKey>(`${KEYS} AND k.id=$3`, [who.id, now, id])).rows[0];
    return { key, token };
  }, db);
}

/**
 * Cambia lo que el asistente puede hacer sin preguntar. Subirlo pide la contraseña. Con la cuenta
 * bloqueada, bajarlo espera a lo que la llave esté escribiendo y vale para todo lo que venga después.
 */
export async function setKeyAutonomy(
  who: KeyRequester,
  id: string,
  input: KeyAutonomyInput,
  db: Pool = pool
): Promise<ReadKey> {
  return withTransaction(async c => {
    const { password, now } = await holdSession(c, who);
    const key = (
      await c.query<{ autonomy: KeyAutonomy }>(
        "SELECT autonomy FROM read_keys WHERE id=$1 AND user_id=$2 AND purpose='asistente'",
        [id, who.id]
      )
    ).rows[0];
    if (!key) {
      throw new NotFoundError('Esa llave ya no existe');
    }
    if (KEY_AUTONOMY.indexOf(input.autonomy) > KEY_AUTONOMY.indexOf(key.autonomy)) {
      if (!input.password) {
        throw new BadRequestError(
          'Para dar más permiso hace falta tu contraseña',
          'PASSWORD_REQUIRED'
        );
      }
      await reauthenticate(who.id, password, input.password);
    }
    await c.query('UPDATE read_keys SET autonomy=$2 WHERE id=$1', [id, input.autonomy]);
    return (await c.query<ReadKey>(`${KEYS} AND k.id=$3`, [who.id, now, id])).rows[0];
  }, db);
}

export async function deleteReadKey(
  user: string,
  id: string,
  db: Pick<Pool, 'query'> = pool
): Promise<void> {
  const r = await db.query('DELETE FROM read_keys WHERE id=$1 AND user_id=$2', [id, user]);
  if (!r.rowCount) {
    throw new NotFoundError('Esa llave ya no existe');
  }
}

/** Quién presenta la llave, si vale para eso: la de un asistente no abre la puerta de Obsidian. */
export async function holderOf(
  token: string,
  purpose: KeyPurpose,
  db: Pick<Pool, 'query'> = pool
): Promise<KeyHolder | undefined> {
  if (!FORMAT.test(token)) {
    return undefined;
  }
  const r = await db.query<KeyHolder>(
    `SELECT id AS "keyId",user_id AS "userId",reminders,autonomy FROM read_keys
    WHERE digest=$1 AND expires_at>$2 AND purpose=$3`,
    [digest(token), sessionClock.now(), purpose]
  );
  return r.rows[0];
}

/** Apunta el último uso, como mucho una vez por minuto. Si otra petición tiene la llave, no espera. */
export async function noteUse(keyId: string, db: Pick<Pool, 'query'> = pool): Promise<void> {
  await db.query(
    `UPDATE read_keys SET last_used_at=$2::timestamptz WHERE id IN (
      SELECT id FROM read_keys WHERE id=$1
      AND (last_used_at IS NULL OR last_used_at<$2::timestamptz-interval '1 minute')
      FOR NO KEY UPDATE SKIP LOCKED)`,
    [keyId, sessionClock.now()]
  );
}
