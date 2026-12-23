import bcrypt from 'bcrypt';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createPasswordResetService } from '../../services/passwordReset';
import { createSessionService } from '../../services/sessions';
import { digest, opaque, readAccess } from '../../services/sessionCredentials';
let db: TestDb, now: Date, id: string;
let resets: ReturnType<typeof createPasswordResetService>;
let sessions: ReturnType<typeof createSessionService>;
const email = 'ana@example.test',
  password = ' Clave123 ';
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  resets = createPasswordResetService(db.pool, () => now);
  sessions = createSessionService(db.pool, () => now);
  id = (
    await db.pool.query(
      'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',
      ['Ana', email, await bcrypt.hash(password, 4)]
    )
  ).rows[0].id;
});
afterAll(async () => {
  await db.drop();
});
it('emite 256 bits, guarda solo digest y caduca en una hora', async () => {
  const a = (await resets.issue(' ANA@example.test '))!;
  expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(a.email).toBe(email);
  expect(a.expiresAt.getTime() - now.getTime()).toBe(3600000);
  const rows = (await db.pool.query('SELECT * FROM auth_reset_digests')).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    digest: digest(a.token),
    user_id: id,
    created_at: now,
    expires_at: a.expiresAt,
    used_at: null,
    invalidated_at: null,
  });
  expect(JSON.stringify(rows).includes(a.token)).toBe(false);
  expect(await resets.issue('ausente@example.test')).toBeUndefined();
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_reset_digests')).rows[0].n).toBe(1);
});
it('otra emisión invalida hermanos; validar repetidamente no consume ni cierra sesiones', async () => {
  const login = await sessions.login(email, password);
  const a = (await resets.issue(email))!,
    b = (await resets.issue(email))!;
  expect(a.token === b.token).toBe(false);
  expect(await resets.validate(a.token)).toBe(false);
  expect(await resets.validate(b.token)).toBe(true);
  expect(await resets.validate(b.token)).toBe(true);
  expect(
    (
      await db.pool.query('SELECT used_at FROM auth_reset_digests WHERE digest=$1', [
        digest(b.token),
      ])
    ).rows[0].used_at
  ).toBeNull();
  await expect(sessions.authorize(readAccess(login.token, now))).resolves.toMatchObject({ id });
});
it('vence exactamente a los 3600000 ms con reloj inyectado', async () => {
  const a = (await resets.issue(email))!;
  now = new Date(a.expiresAt.getTime() - 1);
  expect(await resets.validate(a.token)).toBe(true);
  now = a.expiresAt;
  expect(await resets.validate(a.token)).toBe(false);
  await expect(resets.confirm(a.token, 'Nueva123')).rejects.toMatchObject({
    code: 'RESET_INVALID',
  });
});
it('confirma contraseña literal, versión, sesiones y hermanos conjuntamente', async () => {
  const a = await sessions.login(email, password),
    b = await sessions.login(email, password);
  const reset = (await resets.issue(email))!,
    sibling = opaque();
  await db.pool.query(
    'INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)',
    [digest(sibling), id, now, reset.expiresAt]
  );
  await resets.confirm(reset.token, ' Nueva123 ');
  const u = (await db.pool.query('SELECT password,auth_version FROM users WHERE id=$1', [id]))
    .rows[0];
  expect(u.auth_version).toBe(2);
  expect(await bcrypt.compare(' Nueva123 ', u.password)).toBe(true);
  expect(await bcrypt.compare('Nueva123', u.password)).toBe(false);
  for (const grant of [a, b]) {
    await expect(sessions.authorize(readAccess(grant.token, now))).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(sessions.rotate(grant.refresh)).rejects.toMatchObject({ statusCode: 401 });
  }
  expect(await resets.validate(sibling)).toBe(false);
  await expect(resets.confirm(reset.token, 'Otra123')).rejects.toMatchObject({
    code: 'RESET_INVALID',
  });
  const rows = (await db.pool.query('SELECT * FROM auth_reset_digests ORDER BY digest')).rows;
  expect(rows).toHaveLength(2);
  expect(rows.every(r => r.invalidated_at.getTime() === now.getTime())).toBe(true);
  expect(rows.find(r => r.digest === digest(reset.token)).used_at).toEqual(now);
  await expect(sessions.login(email, ' Nueva123 ')).resolves.toBeDefined();
});
it('acceso, media y refresh no sirven como reset aunque compartan usuario', async () => {
  const a = await sessions.login(email, password);
  for (const token of [a.token, a.media, a.refresh, '', 'a'.repeat(80)]) {
    expect(await resets.validate(token)).toBe(false);
    await expect(resets.confirm(token, 'Nueva123')).rejects.toMatchObject({
      code: 'RESET_INVALID',
    });
  }
});
it('la contraseña de siempre no vale como nueva y el enlace sigue sirviendo', async () => {
  const session = await sessions.login(email, password);
  const reset = (await resets.issue(email))!;
  await expect(resets.confirm(reset.token, password)).rejects.toMatchObject({
    code: 'PASSWORD_UNCHANGED',
  });
  expect(await resets.validate(reset.token)).toBe(true);
  await expect(sessions.authorize(readAccess(session.token, now))).resolves.toMatchObject({ id });
  // Con un enlace que no sirve no se dice nada de la contraseña.
  await expect(resets.confirm(opaque(), password)).rejects.toMatchObject({ code: 'RESET_INVALID' });
  await resets.confirm(reset.token, 'Nueva123');
  await expect(resets.confirm(reset.token, 'Nueva123')).rejects.toMatchObject({
    code: 'RESET_INVALID',
  });
});
