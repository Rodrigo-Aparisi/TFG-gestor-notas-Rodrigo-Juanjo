import bcrypt from 'bcrypt';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createSessionService } from '../../services/sessions';
import { digest, readAccess } from '../../services/sessionCredentials';
let db: TestDb, svc: ReturnType<typeof createSessionService>, now: Date, id: string;
const password = ' Clave123 ';
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  svc = createSessionService(db.pool, () => now);
  id = (
    await db.pool.query(
      'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',
      ['Ana', 'ana@example.test', await bcrypt.hash(password, 4)]
    )
  ).rows[0].id;
});
afterEach(async () => {
  await db.pool.query(
    'DROP TRIGGER IF EXISTS fail_refresh ON auth_refresh_digests; DROP FUNCTION IF EXISTS fail_refresh(); DROP TRIGGER IF EXISTS fail_password ON auth_sessions; DROP FUNCTION IF EXISTS fail_password()'
  );
});
afterAll(async () => {
  await db.drop();
});
const login = () => svc.login(' ANA@example.test ', password);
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
async function race<T>(work: () => Promise<T>, waiting = 2, meanwhile?: () => void): Promise<T> {
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const result = work();
    try {
      await blocked(waiting);
      meanwhile?.();
    } finally {
      await c.query('COMMIT');
    }
    return await result;
  } finally {
    c.release();
  }
}
it('login conserva contraseña literal, normaliza identidad y guarda solo digests', async () => {
  const a = await login(),
    b = await login();
  expect(a.refresh).not.toBe(b.refresh);
  expect(a.token).not.toBe(b.token);
  const rows = (await db.pool.query('SELECT * FROM auth_refresh_digests')).rows;
  expect(rows).toHaveLength(2);
  expect(rows.map(r => r.digest)).toContain(digest(a.refresh));
  expect(JSON.stringify(rows)).not.toContain(a.refresh);
  expect(
    (await db.pool.query("SELECT to_regclass('public.refresh_tokens') IS NULL AS retired")).rows[0]
      .retired
  ).toBe(true);
  await expect(svc.login('ana@example.test', password.trim())).rejects.toMatchObject({
    statusCode: 401,
  });
});
it('rota, conserva el consumido y enlaza su sucesor en la misma familia', async () => {
  const a = await login(),
    b = await svc.rotate(a.refresh);
  expect(b.refresh).not.toBe(a.refresh);
  expect(b.sessionId).toBe(a.sessionId);
  expect(b.expiresAt).toEqual(a.expiresAt);
  const old = (
    await db.pool.query('SELECT * FROM auth_refresh_digests WHERE digest=$1', [digest(a.refresh)])
  ).rows[0];
  expect(old.consumed_at).toEqual(now);
  expect(old.successor_digest).toBe(digest(b.refresh));
});
it.each([0, 4999, 5000])(
  'repetición a %i ms: entrega otra vez la misma llave, sin crear otra ni revocar',
  async elapsed => {
    const a = await login(),
      b = await svc.rotate(a.refresh);
    now = new Date(now.getTime() + elapsed);
    const again = await svc.rotate(a.refresh);
    expect(again.refresh).toBe(b.refresh);
    expect(again.sessionId).toBe(a.sessionId);
    expect(again.expiresAt).toEqual(a.expiresAt);
    await expect(svc.authorize(readAccess(again.token, now))).resolves.toHaveProperty('id', id);
    expect(
      (await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n
    ).toBe(2);
    expect(
      (await db.pool.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at
    ).toBeNull();
  }
);
it('repetir no alarga el margen: cuenta desde que se gastó la llave', async () => {
  const a = await login();
  await svc.rotate(a.refresh);
  now = new Date(now.getTime() + 4000);
  await svc.rotate(a.refresh);
  now = new Date(now.getTime() + 1001);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('con la llave nueva ya usada, repetir la vieja revoca aunque no hayan pasado 5 s', async () => {
  const a = await login(),
    b = await svc.rotate(a.refresh),
    c = await svc.rotate(b.refresh);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.rotate(c.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('una llave emitida al azar, antes del cambio, sigue dando conflicto y no revoca', async () => {
  const a = await login(),
    old = digest('llave-al-azar-de-la-version-anterior');
  await db.pool.query(
    'INSERT INTO auth_refresh_digests(digest,session_id,expires_at,created_at,consumed_at) VALUES($1,$2,$3,$4,$4)',
    [old, a.sessionId, a.expiresAt, now]
  );
  await db.pool.query(
    'UPDATE auth_refresh_digests SET consumed_at=$2,successor_digest=$3 WHERE digest=$1',
    [digest(a.refresh), now, old]
  );
  await db.pool.query('UPDATE auth_refresh_digests SET consumed_at=NULL WHERE digest=$1', [old]);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({
    statusCode: 409,
    code: 'REFRESH_CONFLICT',
  });
  expect(
    (await db.pool.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at
  ).toBeNull();
});
it('a 5001 ms confirma revocación aunque la respuesta sea un error', async () => {
  const a = await login(),
    b = await svc.rotate(a.refresh);
  now = new Date(now.getTime() + 5001);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize(readAccess(b.token, now))).rejects.toMatchObject({ statusCode: 401 });
  expect((await db.pool.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at).toEqual(
    now
  );
});
it('dos renovaciones a la vez reciben la misma llave', async () => {
  const a = await login();
  const [first, second] = await race(() =>
    Promise.all([svc.rotate(a.refresh), svc.rotate(a.refresh)])
  );
  expect(first.refresh).toBe(second.refresh);
  expect(
    (
      await db.pool.query(
        'SELECT count(*)::int n FROM auth_refresh_digests WHERE consumed_at IS NULL'
      )
    ).rows[0].n
  ).toBe(1);
});
it('lo que la petición espera dentro del servidor no gasta el margen', async () => {
  const a = await login(),
    b = await svc.rotate(a.refresh);
  now = new Date(now.getTime() + 3000);
  const again = await race(
    () => svc.rotate(a.refresh),
    1,
    () => {
      now = new Date(now.getTime() + 3000);
    }
  );
  expect(again.refresh).toBe(b.refresh);
  // La misma llave, si llega ya fuera del margen, sigue siendo una repetición.
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('un error SQL revierte consumo y sucesor', async () => {
  const a = await login();
  await db.pool.query(
    "CREATE FUNCTION fail_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$; CREATE TRIGGER fail_refresh BEFORE INSERT ON auth_refresh_digests FOR EACH ROW EXECUTE FUNCTION fail_refresh()"
  );
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 503 });
  const r = (await db.pool.query('SELECT consumed_at,successor_digest FROM auth_refresh_digests'))
    .rows;
  expect(r).toEqual([{ consumed_at: null, successor_digest: null }]);
  await db.pool.query(
    'DROP TRIGGER fail_refresh ON auth_refresh_digests; DROP FUNCTION fail_refresh()'
  );
  await expect(svc.rotate(a.refresh)).resolves.toHaveProperty('token');
});
it('la respuesta perdida no convierte la tolerancia en acceso permanente', async () => {
  const a = await login();
  await svc.rotate(a.refresh);
  await svc.rotate(a.refresh);
  now = new Date(now.getTime() + 5001);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('siete días absolutos: la última rotación no amplía la sesión', async () => {
  const a = await login();
  now = new Date(a.expiresAt.getTime() - 1000);
  const b = await svc.rotate(a.refresh);
  expect(b.expiresAt).toEqual(a.expiresAt);
  now = a.expiresAt;
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(
    svc.authorize({ id, sid: a.sessionId, ver: 1, purpose: 'access' })
  ).rejects.toMatchObject({ statusCode: 401 });
});
it('logout reconoce el digest consumido y el Bearer de otra sesión', async () => {
  const a = await login(),
    b = await svc.rotate(a.refresh),
    c = await login();
  await svc.logout(a.refresh, c.token);
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize(readAccess(c.token, now))).rejects.toMatchObject({ statusCode: 401 });
  expect(
    (await db.pool.query("SELECT to_regclass('public.revoked_tokens') IS NULL AS retired")).rows[0]
      .retired
  ).toBe(true);
});
it('un Bearer inválido no impide logout con cookie', async () => {
  const a = await login();
  await svc.logout(a.refresh, 'invalido');
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('logout y rotación serializados nunca dejan acceso utilizable', async () => {
  const a = await login();
  const results = await race(() =>
    Promise.allSettled([svc.rotate(a.refresh), svc.logout(a.refresh)] as const)
  );
  expect(results[1].status).toBe('fulfilled');
  if (results[0].status === 'fulfilled') {
    await expect(svc.authorize(readAccess(results[0].value!.token, now))).rejects.toMatchObject({
      statusCode: 401,
    });
  }
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('cambiar contraseña revoca sesiones y digests de reset', async () => {
  const a = await login(),
    b = await login();
  await db.pool.query(
    'INSERT INTO auth_reset_digests(digest,user_id,expires_at) VALUES($1,$2,$3)',
    [digest('reset'), id, a.expiresAt]
  );
  await svc.updateAccount(readAccess(a.token, now), {
    currentPassword: password,
    newPassword: 'Nueva123',
  });
  await expect(svc.authorize(readAccess(b.token, now))).rejects.toMatchObject({ statusCode: 401 });
  expect((await db.pool.query('SELECT auth_version FROM users')).rows[0].auth_version).toBe(2);
  expect(
    (await db.pool.query('SELECT invalidated_at FROM auth_reset_digests')).rows[0].invalidated_at
  ).toEqual(now);
  expect(
    (
      await db.pool.query(
        'SELECT count(*)::int n FROM auth_reset_digests WHERE invalidated_at IS NULL'
      )
    ).rows[0].n
  ).toBe(0);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('login concurrente al cambio no sobrevive con la contraseña antigua', async () => {
  const a = await login();
  const r = await race(() =>
    Promise.allSettled([
      login(),
      svc.updateAccount(readAccess(a.token, now), {
        currentPassword: password,
        newPassword: 'Nueva123',
      }),
    ] as const)
  );
  expect(r[1].status).toBe('fulfilled');
  if (r[0].status === 'fulfilled') {
    await expect(svc.authorize(readAccess(r[0].value.token, now))).rejects.toMatchObject({
      statusCode: 401,
    });
  }
  await expect(login()).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.login('ana@example.test', 'Nueva123')).resolves.toHaveProperty('token');
});
it('refresh frente a cambio de contraseña no deja un sucesor autorizado', async () => {
  const a = await login();
  const r = await race(() =>
    Promise.allSettled([
      svc.rotate(a.refresh),
      svc.updateAccount(readAccess(a.token, now), {
        currentPassword: password,
        newPassword: 'Nueva123',
      }),
    ] as const)
  );
  expect(r[1].status).toBe('fulfilled');
  if (r[0].status === 'fulfilled') {
    await expect(svc.authorize(readAccess(r[0].value.token, now))).rejects.toMatchObject({
      statusCode: 401,
    });
  }
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('el fallo del cambio de contraseña revierte versión y revocaciones', async () => {
  const a = await login();
  await db.pool.query(
    "CREATE FUNCTION fail_password() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$; CREATE TRIGGER fail_password BEFORE UPDATE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION fail_password()"
  );
  await expect(
    svc.updateAccount(readAccess(a.token, now), {
      currentPassword: password,
      newPassword: 'Nueva123',
    })
  ).rejects.toMatchObject({ statusCode: 503 });
  expect((await db.pool.query('SELECT auth_version FROM users')).rows[0].auth_version).toBe(1);
  await expect(svc.authorize(readAccess(a.token, now))).resolves.toHaveProperty('id', id);
});
it('solo identidad no revoca y una petición con versión antigua no cambia contraseña', async () => {
  const a = await login();
  const changed = await svc.updateAccount(readAccess(a.token, now), {
    currentPassword: password,
    username: 'Nueva',
  });
  expect(changed.user.username).toBe('Nueva');
  expect(changed.reloginRequired).toBe(false);
  await svc.updateAccount(readAccess(a.token, now), {
    currentPassword: password,
    newPassword: 'Nueva123',
  });
  await expect(
    svc.updateAccount(readAccess(a.token, now), {
      currentPassword: 'Nueva123',
      newPassword: 'Otra123',
    })
  ).rejects.toMatchObject({ statusCode: 401 });
});
it('cambiar el correo avisa a la dirección antigua, una vez al día por dirección', async () => {
  const a = await login();
  const old = (await db.pool.query('SELECT email FROM users')).rows[0].email;
  const change = (email: string) =>
    svc.updateAccount(readAccess(a.token, now), { currentPassword: password, email });
  const queued = async () =>
    (await db.pool.query("SELECT to_email FROM email_jobs WHERE kind='email_changed' ORDER BY id"))
      .rows;
  await change(old.toUpperCase());
  expect(await queued()).toEqual([]);
  await change('nuevo@example.test');
  expect(await queued()).toEqual([{ to_email: old.toUpperCase() }]);
  await change(old);
  await change('nuevo@example.test');
  expect((await queued()).map(row => row.to_email).sort()).toEqual(
    [old.toUpperCase(), 'nuevo@example.test'].sort()
  );
});
it('un digest anterior al último consumido revoca incluso dentro de 5000 ms', async () => {
  const a = await login();
  const b = await svc.rotate(a.refresh);
  const c = await svc.rotate(b.refresh);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.rotate(c.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize(readAccess(c.token, now))).rejects.toMatchObject({ statusCode: 401 });
  expect((await db.pool.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at).toEqual(
    now
  );
});
it('una contraseña larga que bcrypt no distingue de la actual cuenta como la misma', async () => {
  const long = 'Aa1' + 'x'.repeat(77);
  await db.pool.query('UPDATE users SET password=$1', [await bcrypt.hash(long, 4)]);
  const a = await svc.login('ana@example.test', long);
  await expect(
    svc.updateAccount(readAccess(a.token, now), {
      currentPassword: long,
      newPassword: `${long}!`,
    })
  ).rejects.toMatchObject({ statusCode: 400, code: 'PASSWORD_UNCHANGED' });
});
it('no deja poner la misma contraseña ni cierra sesiones por intentarlo', async () => {
  const a = await login();
  const claims = readAccess(a.token, now);
  await expect(
    svc.updateAccount(claims, { currentPassword: password, newPassword: password })
  ).rejects.toMatchObject({ statusCode: 400, code: 'PASSWORD_UNCHANGED' });
  // Sin la contraseña actual correcta, lo que se dice es eso.
  await expect(
    svc.updateAccount(claims, { currentPassword: 'Otra1234', newPassword: 'Otra1234' })
  ).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize(claims)).resolves.toBeDefined();
});
