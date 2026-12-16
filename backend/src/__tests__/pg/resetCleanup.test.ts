import { createTestDb, TestDb } from '../helpers/testDb';
import { cleanupResets } from '../../services/sessionCleanup';
import { createPasswordResetService } from '../../services/passwordReset';
import { digest } from '../../services/sessionCredentials';
let db: TestDb, now: Date, id: string;
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  id = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Limpieza','limpieza@example.test','hash') RETURNING id"
    )
  ).rows[0].id;
});
afterAll(async () => {
  await db.drop();
});
async function expired(n: number) {
  await db.pool.query(
    "INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) SELECT lpad(to_hex(n),64,'0'),$1,$2::timestamptz-interval '1 hour',$2 FROM generate_series(1,$3::int) n",
    [id, now, n]
  );
}
const count = async () =>
  (await db.pool.query('SELECT count(*)::int n FROM auth_reset_digests')).rows[0].n;
it('retiene activos, usados e invalidados mientras no venza su hora original', async () => {
  const svc = createPasswordResetService(db.pool, () => now);
  const used = (await svc.issue('limpieza@example.test'))!;
  await svc.confirm(used.token, 'Nueva123');
  const invalidated = (await svc.issue('limpieza@example.test'))!;
  const active = (await svc.issue('limpieza@example.test'))!;
  now = new Date(active.expiresAt.getTime() - 1);
  expect(await cleanupResets(db.pool, () => now)).toBe(0);
  expect(await count()).toBe(3);
  expect(
    (
      await db.pool.query('SELECT used_at FROM auth_reset_digests WHERE digest=$1', [
        digest(used.token),
      ])
    ).rows[0].used_at
  ).not.toBeNull();
  expect(await svc.validate(used.token)).toBe(false);
  expect(await svc.validate(invalidated.token)).toBe(false);
  expect(await svc.validate(active.token)).toBe(true);
});
it('repite lotes llenos con cap y permite continuar en otra ejecución', async () => {
  await expired(5);
  expect(await cleanupResets(db.pool, () => now, 2, 2)).toBe(4);
  expect(await count()).toBe(1);
  expect(await cleanupResets(db.pool, () => now, 2, 2)).toBe(1);
  expect(await cleanupResets(db.pool, () => now, 2, 2)).toBe(0);
});
it('el límite de producción borra como máximo veinte lotes de cien', async () => {
  await expired(2001);
  expect(await cleanupResets(db.pool, () => now)).toBe(2000);
  expect(await count()).toBe(1);
});
it('un fallo del segundo borrado revierte el lote entero', async () => {
  await expired(2);
  await db.pool.query(
    "CREATE FUNCTION fail_reset_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.digest=lpad('2',64,'0') THEN RAISE EXCEPTION 'sintetico'; END IF; RETURN OLD; END $$; CREATE TRIGGER fail_reset_cleanup BEFORE DELETE ON auth_reset_digests FOR EACH ROW EXECUTE FUNCTION fail_reset_cleanup()"
  );
  try {
    await expect(cleanupResets(db.pool, () => now)).rejects.toThrow();
  } finally {
    await db.pool.query(
      'DROP TRIGGER fail_reset_cleanup ON auth_reset_digests; DROP FUNCTION fail_reset_cleanup()'
    );
  }
  expect(await count()).toBe(2);
});
it('al vencer elimina el digest usado sin volver a habilitar el secreto', async () => {
  const svc = createPasswordResetService(db.pool, () => now);
  const a = (await svc.issue('limpieza@example.test'))!;
  await svc.confirm(a.token, 'Nueva123');
  now = a.expiresAt;
  expect(await cleanupResets(db.pool, () => now)).toBe(1);
  expect(await svc.validate(a.token)).toBe(false);
  await expect(svc.confirm(a.token, 'Otra123')).rejects.toMatchObject({ code: 'RESET_INVALID' });
});
it('rechaza parámetros que anulan el cap o el tamaño permitido', async () => {
  await expired(1);
  for (const [limit, cap] of [
    [0, 1],
    [101, 1],
    [1, 0],
    [1, 21],
    [1.5, 1],
    [1, NaN],
  ]) {
    await expect(cleanupResets(db.pool, () => now, limit, cap)).rejects.toThrow('lote_invalido');
  }
  expect(await count()).toBe(1);
});
