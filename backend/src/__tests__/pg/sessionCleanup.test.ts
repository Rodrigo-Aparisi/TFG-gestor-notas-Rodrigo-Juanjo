import bcrypt from 'bcrypt';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createSessionService } from '../../services/sessions';
import { cleanupSessions } from '../../services/sessionCleanup';
let db: TestDb, now: Date, svc: ReturnType<typeof createSessionService>;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  svc = createSessionService(db.pool, () => now);
  await db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)', [
    'Limpieza',
    'limpieza@example.test',
    await bcrypt.hash('Clave123', 4),
  ]);
});
afterAll(async () => {
  await db.drop();
});
const login = () => svc.login('limpieza@example.test', 'Clave123');
it('retiene digests consumidos y revocados antes del límite absoluto', async () => {
  const a = await login();
  await svc.rotate(a.refresh);
  await svc.logout(a.refresh);
  expect(await cleanupSessions(db.pool, () => now)).toBe(0);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(
    2
  );
});
it('el lote respeta el máximo y una repetición termina sin huérfanos', async () => {
  const a = await login();
  await svc.rotate(a.refresh);
  await login();
  now = a.expiresAt;
  expect(await cleanupSessions(db.pool, () => now, 1, 1)).toBe(1);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_sessions')).rows[0].n).toBe(1);
  expect(await cleanupSessions(db.pool, () => now, 1, 1)).toBe(1);
  expect(await cleanupSessions(db.pool, () => now, 1, 1)).toBe(0);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(
    0
  );
});
it('un fallo del borrado revierte el lote y conserva la familia', async () => {
  const a = await login();
  now = a.expiresAt;
  await db.pool.query(
    "CREATE FUNCTION fail_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sintetico'; END $$; CREATE TRIGGER fail_cleanup BEFORE DELETE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION fail_cleanup()"
  );
  try {
    await expect(cleanupSessions(db.pool, () => now)).rejects.toThrow();
  } finally {
    await db.pool.query('DROP TRIGGER fail_cleanup ON auth_sessions; DROP FUNCTION fail_cleanup()');
  }
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(
    1
  );
});
it('procesa un segundo lote completo en la misma ejecución', async () => {
  const a = await login();
  await svc.rotate(a.refresh);
  await login();
  now = a.expiresAt;
  expect(await cleanupSessions(db.pool, () => now, 1)).toBe(2);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_sessions')).rows[0].n).toBe(0);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(
    0
  );
});
