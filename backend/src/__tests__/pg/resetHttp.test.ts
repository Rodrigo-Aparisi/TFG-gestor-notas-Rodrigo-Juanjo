import request from 'supertest';
import bcrypt from 'bcrypt';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';
import type { emailService } from '../../services/emailService';
let f: SharingFixture, now: Date, clock: { now(): Date }, id: string;
let mail: jest.SpyInstance, sent: string[];
const H = { Origin: 'http://localhost:3000', 'X-Requested-With': 'XMLHttpRequest' },
  email = 'ana@example.test';
const post = (path: string, body: object) =>
  request(f.app)
    .post('/api/password/' + path)
    .set(H)
    .send(body)
    .then(r => r);
const advanceWorker = () => jest.requireActual('../../email/worker').runEmailJob();
const issue = async () => {
  const response = await post('request-reset', { email });
  await advanceWorker();
  return response;
};
const confirm = (token: string) => post('reset', { token, newPassword: 'Nueva123' });
const validate = (token: string) => post('validate-token', { token });
beforeAll(async () => {
  f = await openSharingFixture();
  clock = (await import('../../services/sessionCredentials')).sessionClock;
});
beforeEach(async () => {
  await f.db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  sent = [];
  jest.spyOn(clock, 'now').mockImplementation(() => now);
  const emails = (await import('../../services/emailService')).emailService;
  mail = jest.spyOn(emails, 'sendPasswordResetEmail').mockImplementation(async (_email, token) => {
    sent.push(token);
    return true;
  });
  id = (
    await f.db.pool.query(
      'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',
      ['Ana', email, await bcrypt.hash('Clave123', 4)]
    )
  ).rows[0].id;
});
afterEach(async () => {
  await f.db.pool.query(
    'DROP TRIGGER IF EXISTS b9_pause ON auth_reset_digests; DROP FUNCTION IF EXISTS b9_pause(); DROP TRIGGER IF EXISTS b9_fail ON auth_sessions; DROP TRIGGER IF EXISTS b9_fail ON auth_reset_digests; DROP FUNCTION IF EXISTS b9_fail()'
  );
  jest.restoreAllMocks();
});
afterAll(async () => {
  await f.close();
});
async function blockedBy(pid: number): Promise<number> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const r = await f.db.pool.query(
      'SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))',
      [pid]
    );
    if (r.rows.length) {
      return r.rows[0].pid;
    }
  }
  throw new Error('bloqueo_no_observado');
}
async function fail(table: 'auth_sessions' | 'auth_reset_digests', event: 'UPDATE' | 'INSERT') {
  await f.db.pool
    .query(`CREATE FUNCTION b9_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$;
    CREATE TRIGGER b9_fail BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION b9_fail()`);
}
it('dos confirmaciones HTTP simultáneas tienen exactamente un éxito', async () => {
  await issue();
  const token = sent[0];
  const c = await f.db.pool.connect();
  let a: Promise<request.Response> | undefined, b: Promise<request.Response> | undefined;
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    a = confirm(token);
    const first = await blockedBy(pid);
    b = confirm(token);
    // La segunda espera directamente al dueño de la fila o al primer solicitante.
    const deadline = Date.now() + 5000;
    let queued = false;
    while (Date.now() < deadline) {
      const r = await f.db.pool.query(
        'SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND pid<>$1 AND cardinality(pg_blocking_pids(pid))>0',
        [first]
      );
      if (r.rows[0].n >= 1) {
        queued = true;
        break;
      }
    }
    expect(queued).toBe(true);
    await c.query('COMMIT');
    const results = await Promise.all([a, b]);
    expect(results.map(r => r.status).sort()).toEqual([200, 400]);
    expect(
      (await f.db.pool.query('SELECT auth_version FROM users WHERE id=$1', [id])).rows[0]
        .auth_version
    ).toBe(2);
    expect(
      (
        await f.db.pool.query(
          'SELECT count(*)::int n FROM auth_reset_digests WHERE used_at IS NOT NULL'
        )
      ).rows[0].n
    ).toBe(1);
  } finally {
    await c.query('ROLLBACK');
    c.release();
    await Promise.allSettled([a, b]);
  }
});
it.each(['emision', 'confirmacion'])(
  'serializa emisión y confirmación con %s primero',
  async first => {
    await issue();
    const old = sent[0];
    const event = first === 'emision' ? 'INSERT' : 'UPDATE OF used_at';
    await f.db.pool
      .query(`CREATE FUNCTION b9_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(9009); RETURN NEW; END $$;
    CREATE TRIGGER b9_pause BEFORE ${event} ON auth_reset_digests FOR EACH ROW EXECUTE FUNCTION b9_pause()`);
    const c = await f.db.pool.connect();
    let a: Promise<request.Response> | undefined, b: Promise<request.Response> | undefined;
    try {
      await c.query('SELECT pg_advisory_lock(9009)');
      const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      a = first === 'emision' ? issue() : confirm(old);
      const owner = await blockedBy(pid);
      b = first === 'emision' ? confirm(old) : issue();
      await blockedBy(owner);
      await c.query('SELECT pg_advisory_unlock(9009)');
      expect((await a).status).toBe(200);
      expect((await b).status).toBe(first === 'emision' ? 400 : 200);
      expect((await validate(old)).status).toBe(400);
      expect((await validate(sent[1])).status).toBe(200);
      expect(
        (await f.db.pool.query('SELECT auth_version FROM users WHERE id=$1', [id])).rows[0]
          .auth_version
      ).toBe(first === 'emision' ? 1 : 2);
    } finally {
      await c.query('SELECT pg_advisory_unlock_all()');
      c.release();
      await Promise.allSettled([a, b]);
    }
  }
);
it('rollback de confirmación conserva contraseña, versión, token, hermano y sesión', async () => {
  const login = await request(f.app)
    .post('/api/auth/login')
    .set(H)
    .send({ email, password: 'Clave123' });
  await issue();
  const old = sent[0];
  const { digest, opaque } = await import('../../services/sessionCredentials');
  const sibling = opaque();
  await f.db.pool.query(
    'INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)',
    [digest(sibling), id, now, new Date(now.getTime() + 3600000)]
  );
  await fail('auth_sessions', 'UPDATE');
  const r = await confirm(old);
  expect(r.status).toBe(503);
  expect(r.headers['set-cookie']).toBeUndefined();
  const u = (await f.db.pool.query('SELECT password,auth_version FROM users WHERE id=$1', [id]))
    .rows[0];
  expect(u.auth_version).toBe(1);
  expect(await bcrypt.compare('Clave123', u.password)).toBe(true);
  expect((await validate(old)).status).toBe(200);
  expect((await validate(sibling)).status).toBe(200);
  expect(
    (
      await f.db.pool.query(
        'SELECT count(*)::int n FROM auth_reset_digests WHERE used_at IS NOT NULL OR invalidated_at IS NOT NULL'
      )
    ).rows[0].n
  ).toBe(0);
  expect(
    (
      await request(f.app)
        .get('/api/account/profile')
        .set('Authorization', 'Bearer ' + login.body.token)
    ).status
  ).toBe(200);
});
it('rollback de emisión conserva el enlace anterior y no envía otro correo', async () => {
  await issue();
  await fail('auth_reset_digests', 'INSERT');
  const r = await issue();
  expect(r.status).toBe(200);
  expect(sent).toHaveLength(1);
  expect((await validate(sent[0])).status).toBe(200);
});
it('validación previa HTTP no consume y el path antiguo sigue retirado', async () => {
  await issue();
  const token = sent[0];
  expect((await validate(token)).status).toBe(200);
  expect((await validate(token)).status).toBe(200);
  const old = await request(f.app).get('/api/password/validate-token/' + token);
  expect(old.status).toBe(404);
  expect(JSON.stringify(old.body).includes(token)).toBe(false);
  expect((await confirm(token)).status).toBe(200);
});
it('invalida hermanos y deniega acceso y refresh de todas las sesiones anteriores', async () => {
  const logins = await Promise.all(
    [1, 2].map(() =>
      request(f.app).post('/api/auth/login').set(H).send({ email, password: 'Clave123' })
    )
  );
  await issue();
  const old = sent[0];
  await issue();
  expect((await confirm(old)).status).toBe(400);
  const result = await confirm(sent[1]);
  expect(result.status).toBe(200);
  expect(result.body.token).toBeUndefined();
  expect(result.body.reloginRequired).toBe(true);
  for (const login of logins) {
    expect(
      (
        await request(f.app)
          .get('/api/account/profile')
          .set('Authorization', 'Bearer ' + login.body.token)
      ).status
    ).toBe(401);
    const cookie = ([] as string[])
      .concat(login.headers['set-cookie'] || [])
      .find(c => c.startsWith('refresh_token='))!
      .split(';')[0];
    expect(
      (await request(f.app).post('/api/auth/refresh').set(H).set('Cookie', cookie)).status
    ).toBe(401);
  }
});
it('la caducidad se revalida después de esperar el bloqueo de usuario', async () => {
  await issue();
  const c = await f.db.pool.connect();
  let pending: Promise<request.Response> | undefined;
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    pending = confirm(sent[0]);
    await blockedBy(pid);
    now = new Date(now.getTime() + 3600000);
    await c.query('COMMIT');
    expect((await pending).status).toBe(400);
  } finally {
    await c.query('ROLLBACK');
    c.release();
    await Promise.allSettled([pending]);
  }
});
it('caída SQL distingue temporal de enlace inválido sin detalles', async () => {
  await issue();
  await f.db.pool.query('ALTER TABLE auth_reset_digests RENAME TO b9_unavailable');
  try {
    for (const r of [await validate(sent[0]), await confirm(sent[0])]) {
      expect(r.status).toBe(503);
      expect(r.body.code).toBe('RESET_UNAVAILABLE');
      expect(JSON.stringify(r.body)).not.toMatch(/relation|b9_unavailable|SELECT/);
    }
  } finally {
    await f.db.pool.query('ALTER TABLE b9_unavailable RENAME TO auth_reset_digests');
  }
});
it('el correo solo se intenta después del COMMIT visible en otra conexión', async () => {
  const seen: number[] = [];
  mail.mockImplementation(
    async (...args: Parameters<typeof emailService.sendPasswordResetEmail>) => {
      const { digest } = await import('../../services/sessionCredentials');
      const result = await f.db.pool.query(
        'SELECT count(*)::int n FROM auth_reset_digests WHERE digest=$1',
        [digest(args[1])]
      );
      seen.push(result.rows[0].n);
      return false;
    }
  );
  const known = await post('request-reset', { email }),
    absent = await post('request-reset', { email: 'ausente@example.test' });
  expect(known.status).toBe(200);
  expect(absent.status).toBe(200);
  expect(known.body).toEqual(absent.body);
  expect(mail).not.toHaveBeenCalled();
  await advanceWorker();
  expect(mail).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([1]);
});
it('repetir la contraseña al recuperarla responde 400 con su código', async () => {
  await issue();
  const response = await post('reset', { token: sent[0], newPassword: 'Clave123' });
  expect(response.status).toBe(400);
  expect(response.body.error.code).toBe('PASSWORD_UNCHANGED');
  expect((await confirm(sent[0])).status).toBe(200);
});
