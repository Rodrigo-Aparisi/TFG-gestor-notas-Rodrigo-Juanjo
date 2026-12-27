import bcrypt from 'bcrypt';
import { createPasskeyService } from '../../passkeys/service';
import { finalizeLegacy } from '../../scripts/finalizeB';
import { cleanupPasskeyChallenges } from '../../services/sessionCleanup';
import { AccessClaims, readAccess } from '../../services/sessionCredentials';
import { createSessionService } from '../../services/sessions';
import { Ceremony, createAuthenticator, RP_ID } from '../helpers/authenticator';
import { createTestDb, TestDb } from '../helpers/testDb';

const PASSWORD = 'Clave1234';
const NO_ENTRY = { statusCode: 401, code: 'INVALID_CREDENTIALS' };
const NOT_ADDED = { statusCode: 400, code: 'PASSKEY_REJECTED' };
const previousRp = process.env.PASSKEY_RP_ID;
let db: TestDb;
let now: Date;
let sessions: ReturnType<typeof createSessionService>;
let passkeys: ReturnType<typeof createPasskeyService>;

beforeAll(async () => {
  process.env.PASSKEY_RP_ID = RP_ID;
  db = await createTestDb();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users,passkey_challenges CASCADE');
  now = new Date();
  sessions = createSessionService(db.pool, () => now);
  passkeys = createPasskeyService(db.pool, () => now);
});
afterAll(async () => {
  if (previousRp === undefined) {
    delete process.env.PASSKEY_RP_ID;
  } else {
    process.env.PASSKEY_RP_ID = previousRp;
  }
  await db.drop();
});

const requester = (c: AccessClaims) => ({ id: c.id, sessionId: c.sid, authVersion: c.ver });
async function account(name: string) {
  const email = `${name}@example.test`;
  await db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)', [
    name,
    email,
    await bcrypt.hash(PASSWORD, 4),
  ]);
  const claims = readAccess((await sessions.login(email, PASSWORD)).token, now);
  return { email, claims, who: requester(claims) };
}
type Account = Awaited<ReturnType<typeof account>>;
async function withPasskey(a: Account, ceremony: Ceremony = {}, name = 'Portátil') {
  const device = createAuthenticator();
  const options = await passkeys.addOptions(a.who, PASSWORD);
  const passkey = await passkeys.add(a.who, { name, response: device.add(options, ceremony) });
  return { device, passkey };
}
const count = async (table: string, where = 'true') =>
  (await db.pool.query(`SELECT count(*)::int n FROM ${table} WHERE ${where}`)).rows[0].n;
const live = () => count('auth_sessions', 'revoked_at IS NULL');
async function blocked(n: number) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const r = await db.pool.query(
      "SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'"
    );
    if (r.rows[0].n >= n) {
      return;
    }
  }
  throw new Error('no_se_observo_el_bloqueo');
}

describe('añadir', () => {
  it('guarda la passkey, avisa por correo y no guarda el reto en claro', async () => {
    const a = await account('ana');
    const options = await passkeys.addOptions(a.who, PASSWORD);
    expect(options).toMatchObject({
      rp: { id: RP_ID },
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const stored = await db.pool.query('SELECT * FROM passkey_challenges');
    expect(JSON.stringify(stored.rows)).not.toContain(options.challenge);
    expect(stored.rows[0]).toMatchObject({ purpose: 'add', user_id: a.claims.id });
    const added = await passkeys.add(a.who, {
      name: 'Portátil',
      response: createAuthenticator().add(options),
    });
    expect(added).toMatchObject({ name: 'Portátil', lastUsedAt: null });
    expect(await passkeys.list(a.claims.id)).toEqual([added]);
    expect(await count('email_jobs', "kind='passkey_added'")).toBe(1);
    expect(await count('passkey_challenges')).toBe(0);
  });
  it('sin la contraseña no hay reto', async () => {
    const a = await account('ana');
    await expect(passkeys.addOptions(a.who, 'otra')).rejects.toMatchObject({
      statusCode: 403,
      code: 'REAUTH_FAILED',
    });
    expect(await count('passkey_challenges')).toBe(0);
  });
  it.each<[string, Ceremony]>([
    ['otro origen', { origin: 'https://malo.example' }],
    ['otro dominio', { rpId: 'malo.example' }],
    ['sin comprobar a la persona', { verified: false }],
  ])('rechaza una respuesta firmada con %s', async (_case, ceremony) => {
    const a = await account('ana');
    await expect(withPasskey(a, ceremony)).rejects.toMatchObject(NOT_ADDED);
    expect(await count('passkeys')).toBe(0);
    expect(await count('email_jobs')).toBe(0);
    expect(await count('passkey_challenges')).toBe(0);
  });
  it('el reto no vale dos veces, ni caducado, ni para otra cuenta o sesión, ni si era de entrar', async () => {
    const a = await account('ana');
    const b = await account('berta');
    const device = createAuthenticator();
    const add = async (who: Account['who'], options: Parameters<typeof device.add>[0]) =>
      passkeys.add(who, { name: 'x', response: device.add(options) });

    await expect(add(b.who, await passkeys.addOptions(a.who, PASSWORD))).rejects.toMatchObject(
      NOT_ADDED
    );
    const other = requester(readAccess((await sessions.login(a.email, PASSWORD)).token, now));
    await expect(add(other, await passkeys.addOptions(a.who, PASSWORD))).rejects.toMatchObject(
      NOT_ADDED
    );
    const enter = await passkeys.enterOptions();
    const options = await passkeys.addOptions(a.who, PASSWORD);
    await expect(add(a.who, { ...options, challenge: enter.challenge })).rejects.toMatchObject(
      NOT_ADDED
    );
    now = new Date(+now + 300_000);
    await expect(add(a.who, options)).rejects.toMatchObject(NOT_ADDED);
    const good = await passkeys.addOptions(a.who, PASSWORD);
    await add(a.who, good);
    await expect(add(a.who, good)).rejects.toMatchObject(NOT_ADDED);
    expect(await count('passkeys')).toBe(1);
  });
  it('con la sesión ya cerrada no se añade', async () => {
    const a = await account('ana');
    const options = await passkeys.addOptions(a.who, PASSWORD);
    await db.pool.query('UPDATE auth_sessions SET revoked_at=$1', [now]);
    await expect(
      passkeys.add(a.who, { name: 'x', response: createAuthenticator().add(options) })
    ).rejects.toMatchObject({ statusCode: 401, code: 'SESSION_REVOKED' });
    await expect(passkeys.addOptions(a.who, PASSWORD)).rejects.toMatchObject({
      code: 'SESSION_REVOKED',
    });
    expect(await count('passkeys')).toBe(0);
  });
  it('dos a la vez no pasan de diez', async () => {
    const a = await account('ana');
    for (let i = 0; i < 9; i++) {
      await withPasskey(a);
    }
    const [one, two] = [
      await passkeys.addOptions(a.who, PASSWORD),
      await passkeys.addOptions(a.who, PASSWORD),
    ];
    const results = await Promise.allSettled(
      [one, two].map(o =>
        passkeys.add(a.who, { name: 'x', response: createAuthenticator().add(o) })
      )
    );
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({
      reason: { statusCode: 409, code: 'PASSKEY_LIMIT' },
    });
    await expect(passkeys.addOptions(a.who, PASSWORD)).rejects.toMatchObject({
      code: 'PASSKEY_LIMIT',
    });
  });
});

describe('entrar', () => {
  it('abre una sesión como la de la contraseña y apunta el uso', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const options = await passkeys.enterOptions();
    expect(options).toMatchObject({ rpId: RP_ID, userVerification: 'required' });
    expect(options.allowCredentials ?? []).toEqual([]);
    const byKey = await passkeys.enter(device.enter(options, { counter: 1 }));
    const byPassword = await sessions.login(a.email, PASSWORD);
    expect(Object.keys(byKey).sort()).toEqual(Object.keys(byPassword).sort());
    expect(byKey.user).toEqual(byPassword.user);
    expect(byKey.settings).toEqual(byPassword.settings);
    expect(byKey.expiresAt).toEqual(byPassword.expiresAt);
    await sessions.rotate(byKey.refresh);
    expect((await passkeys.list(a.claims.id))[0].lastUsedAt).toEqual(now);
  });
  it('un reto usado dos veces, seguidas o a la vez, solo entra una', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const before = await live();
    const first = await passkeys.enterOptions();
    await passkeys.enter(device.enter(first));
    await expect(passkeys.enter(device.enter(first))).rejects.toMatchObject(NO_ENTRY);
    const second = device.enter(await passkeys.enterOptions());
    const results = await Promise.allSettled([passkeys.enter(second), passkeys.enter(second)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await live()).toBe(before + 2);
  });
  it('un intento fallido también gasta el reto', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const options = await passkeys.enterOptions();
    await expect(passkeys.enter(device.enter(options, { verified: false }))).rejects.toMatchObject(
      NO_ENTRY
    );
    await expect(passkeys.enter(device.enter(options))).rejects.toMatchObject(NO_ENTRY);
  });
  it.each<[string, Ceremony]>([
    ['otro origen', { origin: 'https://malo.example' }],
    ['otro dominio', { rpId: 'malo.example' }],
    ['sin comprobar a la persona', { verified: false }],
    ['otra persona dentro', { userHandle: Buffer.alloc(16).toString('base64url') }],
  ])('rechaza una respuesta firmada con %s', async (_case, ceremony) => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const before = await live();
    await expect(
      passkeys.enter(device.enter(await passkeys.enterOptions(), ceremony))
    ).rejects.toMatchObject(NO_ENTRY);
    expect(await live()).toBe(before);
  });
  it('rechaza la firma de otra clave, una passkey desconocida y un reto caducado o de añadir', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const { device: impostor } = await withPasskey(await account('berta'));
    const forged = impostor.enter(await passkeys.enterOptions());
    await expect(
      passkeys.enter({
        ...forged,
        id: device.id,
        rawId: device.id,
        response: {
          ...forged.response,
          userHandle: Buffer.from(a.claims.id.replace(/-/g, ''), 'hex').toString('base64url'),
        },
      })
    ).rejects.toMatchObject(NO_ENTRY);
    await expect(
      passkeys.enter(createAuthenticator().enter(await passkeys.enterOptions()))
    ).rejects.toMatchObject(NO_ENTRY);
    const adding = await passkeys.addOptions(a.who, PASSWORD);
    await expect(
      passkeys.enter(device.enter({ challenge: adding.challenge }))
    ).rejects.toMatchObject(NO_ENTRY);
    const old = await passkeys.enterOptions();
    now = new Date(+now + 300_000);
    await expect(passkeys.enter(device.enter(old))).rejects.toMatchObject(NO_ENTRY);
  });
  it('el contador no puede bajar ni repetirse, salvo que siempre sea cero', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const enter = async (counter: number) =>
      passkeys.enter(device.enter(await passkeys.enterOptions(), { counter }));
    await enter(0);
    await enter(0);
    await enter(5);
    for (const counter of [5, 4, 0]) {
      await expect(enter(counter)).rejects.toMatchObject(NO_ENTRY);
    }
    await enter(6);
  });
});

describe('contraseña y cuenta', () => {
  it('cambiar la contraseña quita las passkeys y los retos pendientes', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    const pending = await passkeys.addOptions(a.who, PASSWORD);
    await sessions.updateAccount(a.claims, {
      currentPassword: PASSWORD,
      newPassword: 'Otra12345',
    });
    expect(await count('passkeys')).toBe(0);
    expect(await count('passkey_challenges')).toBe(0);
    await expect(passkeys.enter(device.enter(await passkeys.enterOptions()))).rejects.toMatchObject(
      NO_ENTRY
    );
    await expect(
      passkeys.add(a.who, { name: 'x', response: createAuthenticator().add(pending) })
    ).rejects.toMatchObject(NOT_ADDED);
  });
  it.each(['primero se entra', 'primero se cambia'])(
    'entrar mientras se cambia la contraseña no deja sesión viva: %s',
    async order => {
      const a = await account('ana');
      const { device } = await withPasskey(a);
      const response = device.enter(await passkeys.enterOptions());
      const enter = () => passkeys.enter(response);
      const change = () =>
        sessions.updateAccount(a.claims, {
          currentPassword: PASSWORD,
          newPassword: 'Otra12345',
        });
      const c = await db.pool.connect();
      let results: Promise<PromiseSettledResult<unknown>[]>;
      try {
        await c.query('BEGIN');
        await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [a.claims.id]);
        const [first, second] = order === 'primero se entra' ? [enter, change] : [change, enter];
        const one = first();
        await blocked(1);
        const two = second();
        results = Promise.allSettled([one, two]);
        await blocked(2);
      } finally {
        await c.query('COMMIT');
        c.release();
      }
      await results;
      const { auth_version } = (await db.pool.query('SELECT auth_version FROM users')).rows[0];
      expect(auth_version).toBe(a.claims.ver + 1);
      expect(await count('passkeys')).toBe(0);
      expect(
        await count('auth_sessions', `revoked_at IS NULL AND auth_version<${auth_version}`)
      ).toBe(0);
    }
  );
  it('una passkey que sobrevive a un cambio de contraseña no vale, no se ve y deja sitio', async () => {
    const a = await account('ana');
    const { device } = await withPasskey(a);
    // Lo que deja una versión anterior del programa: cambia la contraseña y no toca las passkeys.
    await db.pool.query('UPDATE users SET auth_version=auth_version+1 WHERE id=$1', [a.claims.id]);
    await expect(passkeys.enter(device.enter(await passkeys.enterOptions()))).rejects.toMatchObject(
      NO_ENTRY
    );
    expect(await passkeys.list(a.claims.id)).toEqual([]);
    const again = readAccess((await sessions.login(a.email, PASSWORD)).token, now);
    const options = await passkeys.addOptions(requester(again), PASSWORD);
    expect(options.excludeCredentials).toEqual([]);
    await passkeys.add(requester(again), { name: 'Nueva', response: device.add(options) });
    expect(await count('passkeys')).toBe(1);
    const entered = await passkeys.enter(device.enter(await passkeys.enterOptions()));
    expect(readAccess(entered.token, now).id).toBe(a.claims.id);
  });
  it('restaurar una copia cierra las sesiones y conserva solo las passkeys que valían', async () => {
    const a = await account('ana');
    const b = await account('berta');
    const { device } = await withPasskey(a);
    const { device: old } = await withPasskey(b);
    await db.pool.query('UPDATE users SET auth_version=auth_version+1 WHERE id=$1', [b.claims.id]);
    await finalizeLegacy(db.pool);
    expect(await live()).toBe(0);
    const entered = await passkeys.enter(device.enter(await passkeys.enterOptions()));
    expect(readAccess(entered.token, now).id).toBe(a.claims.id);
    await expect(passkeys.enter(old.enter(await passkeys.enterOptions()))).rejects.toMatchObject(
      NO_ENTRY
    );
  });
  it('nadie cambia ni quita la passkey de otra cuenta', async () => {
    const a = await account('ana');
    const b = await account('berta');
    const { passkey } = await withPasskey(a);
    await expect(passkeys.rename(b.claims.id, passkey.id, 'Mía')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(passkeys.remove(b.who, passkey.id, PASSWORD)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(passkeys.remove(a.who, passkey.id, 'otra')).rejects.toMatchObject({
      code: 'REAUTH_FAILED',
    });
    expect(await passkeys.rename(a.claims.id, passkey.id, 'Casa')).toMatchObject({ name: 'Casa' });
    await passkeys.remove(a.who, passkey.id, PASSWORD);
    expect(await count('passkeys')).toBe(0);
  });
  it('la limpieza borra solo los retos caducados', async () => {
    await passkeys.enterOptions();
    now = new Date(+now + 200_000);
    await passkeys.enterOptions();
    now = new Date(+now + 100_000);
    expect(await cleanupPasskeyChallenges(db.pool, () => now)).toBe(1);
    expect(await count('passkey_challenges')).toBe(1);
  });
  it('la limpieza no espera a un reto que otro está gastando', async () => {
    for (let i = 0; i < 5; i += 1) {
      await passkeys.enterOptions();
    }
    now = new Date(+now + 300_000);
    const c = await db.pool.connect();
    let cleaned: Promise<number>;
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM passkey_challenges ORDER BY expires_at LIMIT 1 FOR UPDATE');
      cleaned = cleanupPasskeyChallenges(db.pool, () => now, 2, 5);
      const late = new Promise(resolve => setTimeout(resolve, 2000, 'espera'));
      expect(await Promise.race([cleaned, late])).toBe(4);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
    await cleaned;
  });
  it('la limpieza va por lotes y tiene tope', async () => {
    for (let i = 0; i < 5; i += 1) {
      await passkeys.enterOptions();
    }
    now = new Date(+now + 300_000);
    expect(await cleanupPasskeyChallenges(db.pool, () => now, 2, 2)).toBe(4);
    expect(await cleanupPasskeyChallenges(db.pool, () => now, 2, 2)).toBe(1);
  });
});
