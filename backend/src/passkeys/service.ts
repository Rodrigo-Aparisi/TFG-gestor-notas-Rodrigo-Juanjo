import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { randomBytes } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { log } from '../config/logger';
import { pool } from '../database';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../errors/AppError';
import { csrfOrigins } from '../middleware/csrf';
import { lockSecondStep } from '../secondStep/check';
import { requireSecondStep } from '../secondStep/service';
import { reauthenticate } from '../services/groupOperations';
import { digest, sessionClock } from '../services/sessionCredentials';
import {
  authTransaction,
  lockSessionOwner,
  OpenedSession,
  openSession,
  SessionOwner,
  UserRow,
} from '../services/sessions';

export const MAX_PASSKEYS = 10;
const CHALLENGE_MS = 300_000;
// EdDSA, ES256 y RS256: lo que usan los aparatos de hoy.
const ALGORITHMS = [-8, -7, -257];

export interface Passkey {
  id: string;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}
interface StoredPasskey {
  id: string;
  credential_id: string;
  public_key: Buffer;
  counter: string;
  auth_version: number;
}
interface Challenge {
  purpose: 'add' | 'enter';
  user_id: string | null;
  session_id: string | null;
  expires_at: Date;
  second_step_at: Date | null;
}

const COLUMNS = 'id,name,created_at AS "createdAt",last_used_at AS "lastUsedAt"';

/** El dominio de las passkeys. Sin él, esta instalación no las tiene. */
export const passkeyDomain = (): string | undefined => process.env.PASSKEY_RP_ID || undefined;
function domain(): string {
  const id = passkeyDomain();
  if (!id) {
    throw new NotFoundError('Ruta no encontrada');
  }
  return id;
}
const bytes = (data: Buffer) => new Uint8Array(data);
const userHandle = (userId: string) => Buffer.from(userId.replace(/-/g, ''), 'hex');
const gone = () => new NotFoundError('Esa passkey ya no existe');
const rejected = () =>
  new BadRequestError('No se ha podido añadir la passkey. Inténtalo de nuevo.', 'PASSKEY_REJECTED');
/** Hacia fuera, todos los fallos son el mismo. El motivo, sin datos de nadie, queda en el registro. */
function noEntry(reason: 'reto' | 'desconocida' | 'firma' | 'contador'): UnauthorizedError {
  log.security('Intento de entrada con passkey fallido', { reason: reason });
  return new UnauthorizedError('No se ha podido entrar con la passkey', 'INVALID_CREDENTIALS');
}

export function createPasskeyService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  const tx = <T>(work: (c: PoolClient) => Promise<T>) => authTransaction(db, work);

  async function saveChallenge(c: PoolClient, value: Uint8Array, owner?: SessionOwner) {
    await c.query(
      `INSERT INTO passkey_challenges(digest,purpose,user_id,session_id,expires_at,second_step_at)
      VALUES($1,$2,$3,$4,$5,(SELECT enabled_at FROM second_steps WHERE user_id=$3))`,
      [
        digest(Buffer.from(value).toString('base64url')),
        owner ? 'add' : 'enter',
        owner?.id ?? null,
        owner?.sessionId ?? null,
        new Date(clock().getTime() + CHALLENGE_MS),
      ]
    );
  }
  /**
   * Gasta el reto antes de mirar la firma y en su propia transacción: aunque lo demás falle, no
   * vuelve a valer. Devuelve el reto, también en claro, si servía para esto.
   */
  async function spendChallenge(
    clientDataJSON: string,
    purpose: Challenge['purpose'],
    owner?: SessionOwner
  ): Promise<(Challenge & { value: string }) | null> {
    let value: unknown;
    try {
      value = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString())?.challenge;
    } catch {
      return null;
    }
    if (typeof value !== 'string') {
      return null;
    }
    const spent = (
      await tx(c =>
        c.query<Challenge>('DELETE FROM passkey_challenges WHERE digest=$1 RETURNING *', [
          digest(value),
        ])
      )
    ).rows[0];
    return spent &&
      spent.purpose === purpose &&
      spent.user_id === (owner?.id ?? null) &&
      spent.session_id === (owner?.sessionId ?? null) &&
      spent.expires_at > clock()
      ? { ...spent, value }
      : null;
  }
  /** Con la cuenta bloqueada. De paso quita las que un cambio de contraseña dejó sin valor. */
  async function heldWithRoom(c: PoolClient, userId: string, authVersion: number) {
    await c.query('DELETE FROM passkeys WHERE user_id=$1 AND auth_version<>$2', [
      userId,
      authVersion,
    ]);
    const held = await c.query<{ credential_id: string; transports: string[] }>(
      'SELECT credential_id,transports FROM passkeys WHERE user_id=$1',
      [userId]
    );
    if (held.rows.length >= MAX_PASSKEYS) {
      throw new ConflictError(
        `Ya tienes ${MAX_PASSKEYS} passkeys. Quita alguna para añadir otra.`,
        'PASSKEY_LIMIT'
      );
    }
    return held.rows;
  }

  return {
    list: async (userId: string): Promise<Passkey[]> =>
      (
        await db.query<Passkey>(
          `SELECT ${COLUMNS} FROM passkeys WHERE user_id=$1
           AND auth_version=(SELECT auth_version FROM users WHERE id=$1)
           ORDER BY created_at DESC,id`,
          [userId]
        )
      ).rows,

    addOptions: async (who: SessionOwner, password: string, code?: string) => {
      const asked = await tx(async c => {
        const user = await lockSessionOwner(c, who, clock());
        await reauthenticate(who.id, user.password, password);
        const held = await heldWithRoom(c, who.id, who.authVersion);
        const error = await requireSecondStep(c, who.id, code, clock());
        if (error) {
          return { error };
        }
        const challenge = bytes(randomBytes(32));
        await saveChallenge(c, challenge, who);
        const options = await generateRegistrationOptions({
          rpName: 'Olympus Scribe',
          rpID: domain(),
          userID: bytes(userHandle(user.id)),
          userName: user.email,
          userDisplayName: user.username,
          challenge,
          timeout: CHALLENGE_MS,
          attestationType: 'none',
          supportedAlgorithmIDs: ALGORITHMS,
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: held.map(p => ({ id: p.credential_id, transports: p.transports })),
        });
        return { options };
      });
      if (asked.error) {
        throw asked.error;
      }
      return asked.options;
    },

    add: async (
      who: SessionOwner,
      input: { name: string; response: RegistrationResponseJSON }
    ): Promise<Passkey> => {
      const { name, response } = input;
      const challenge = await spendChallenge(response.response.clientDataJSON, 'add', who);
      if (!challenge) {
        throw rejected();
      }
      return tx(async c => {
        await lockSessionOwner(c, who, clock());
        // Quien empezó antes de encender el segundo paso no dio el código: tiene que volver a empezar.
        const step = await lockSecondStep(c, who.id);
        if (step && step.enabled_at?.getTime() !== challenge.second_step_at?.getTime()) {
          throw rejected();
        }
        await heldWithRoom(c, who.id, who.authVersion);
        const check = await verifyRegistrationResponse({
          response,
          expectedChallenge: challenge.value,
          expectedOrigin: csrfOrigins(),
          expectedRPID: domain(),
          requireUserVerification: true,
          supportedAlgorithmIDs: ALGORITHMS,
        }).catch(() => null);
        if (!check?.verified) {
          throw rejected();
        }
        const { credential, credentialDeviceType, credentialBackedUp } = check.registrationInfo;
        const now = clock();
        const added = await c.query<Passkey>(
          `INSERT INTO passkeys(user_id,credential_id,public_key,counter,transports,device_type,
            backed_up,name,auth_version,created_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (credential_id) DO NOTHING
          RETURNING ${COLUMNS}`,
          [
            who.id,
            credential.id,
            Buffer.from(credential.publicKey),
            credential.counter,
            credential.transports ?? [],
            credentialDeviceType,
            credentialBackedUp,
            name,
            who.authVersion,
            now,
          ]
        );
        if (!added.rows[0]) {
          throw rejected();
        }
        await c.query(
          `INSERT INTO email_jobs(kind,user_id,send_at,deadline_at,next_attempt_at,created_at)
          VALUES('passkey_added',$1,$2,$2::timestamptz + interval '1 day',$2,$2)`,
          [who.id, now]
        );
        return added.rows[0];
      });
    },

    rename: async (userId: string, id: string, name: string): Promise<Passkey> => {
      const renamed = await db.query<Passkey>(
        `UPDATE passkeys SET name=$3 WHERE id=$1 AND user_id=$2 RETURNING ${COLUMNS}`,
        [id, userId, name]
      );
      if (!renamed.rows[0]) {
        throw gone();
      }
      return renamed.rows[0];
    },

    remove: async (who: SessionOwner, id: string, password: string): Promise<void> =>
      tx(async c => {
        const user = await lockSessionOwner(c, who, clock());
        await reauthenticate(who.id, user.password, password);
        const removed = await c.query('DELETE FROM passkeys WHERE id=$1 AND user_id=$2', [
          id,
          who.id,
        ]);
        if (!removed.rowCount) {
          throw gone();
        }
      }),

    /** No pregunta quién es ni da pistas: el aparato enseña las passkeys que tiene. */
    enterOptions: async () =>
      tx(async c => {
        const challenge = bytes(randomBytes(32));
        await saveChallenge(c, challenge);
        return generateAuthenticationOptions({
          rpID: domain(),
          challenge,
          timeout: CHALLENGE_MS,
          userVerification: 'required',
        });
      }),

    enter: async (response: AuthenticationResponseJSON): Promise<OpenedSession> => {
      const challenge = await spendChallenge(response.response.clientDataJSON, 'enter');
      if (!challenge) {
        throw noEntry('reto');
      }
      return tx(async c => {
        const owner = (
          await c.query<{ user_id: string }>(
            'SELECT user_id FROM passkeys WHERE credential_id=$1',
            [response.id]
          )
        ).rows[0];
        if (!owner) {
          throw noEntry('desconocida');
        }
        // Primero la cuenta, como el login: un cambio de contraseña a la vez va antes o después.
        const user = (
          await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [owner.user_id])
        ).rows[0];
        const passkey = (
          await c.query<StoredPasskey>(
            'SELECT * FROM passkeys WHERE credential_id=$1 AND user_id=$2 FOR UPDATE',
            [response.id, owner.user_id]
          )
        ).rows[0];
        if (!user || !passkey || passkey.auth_version !== user.auth_version) {
          throw noEntry('desconocida');
        }
        if (response.response.userHandle !== userHandle(user.id).toString('base64url')) {
          throw noEntry('firma');
        }
        const check = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge.value,
          expectedOrigin: csrfOrigins(),
          expectedRPID: domain(),
          requireUserVerification: true,
          credential: {
            id: passkey.credential_id,
            publicKey: bytes(passkey.public_key),
            // El contador se mira abajo, con la firma ya buena, para distinguir una copia.
            counter: 0,
          },
        }).catch(() => null);
        if (!check?.verified) {
          throw noEntry('firma');
        }
        const { newCounter, credentialBackedUp } = check.authenticationInfo;
        const held = Number(passkey.counter);
        if ((newCounter > 0 || held > 0) && newCounter <= held) {
          throw noEntry('contador');
        }
        const now = clock();
        await c.query('UPDATE passkeys SET counter=$2,backed_up=$3,last_used_at=$4 WHERE id=$1', [
          passkey.id,
          newCounter,
          credentialBackedUp,
          now,
        ]);
        return openSession(c, user, now);
      });
    },
  };
}
export const passkeys = createPasskeyService(pool);
