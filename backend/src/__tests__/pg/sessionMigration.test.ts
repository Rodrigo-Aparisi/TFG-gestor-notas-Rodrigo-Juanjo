import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import {
  createEmptyDb,
  applyHistorically,
  migrationsWith,
  EmptyDb,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
let db: EmptyDb, pool: Pool, dir: string, user: string;
const options = () => ({
  connection: db.connection,
  migrationsDir: MIGRATIONS_DIR,
  manifestPath: MANIFEST_PATH,
});
beforeEach(async () => {
  db = await createEmptyDb();
  pool = new Pool(db.connection);
  await applyHistorically(db.connection);
  dir = migrationsWith({});
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.sql') && file.slice(0, 3) > '005') {
      fs.unlinkSync(path.join(dir, file));
    }
  }
  await runMigrations({ ...options(), migrationsDir: dir });
  user = (
    await pool.query(
      "INSERT INTO users(username,email,password) VALUES('Sesion','sesion@example.test','hash') RETURNING id"
    )
  ).rows[0].id;
  for (const table of ['refresh_tokens', 'revoked_tokens', 'password_reset_tokens']) {
    await pool.query(
      `INSERT INTO ${table}(user_id,token,expires_at) VALUES($1,'sintetico',NOW()+interval '1 day')`,
      [user]
    );
  }
});
afterEach(async () => {
  await pool.end();
  await db.drop();
  fs.rmSync(dir, { recursive: true, force: true });
});
it('adopta el histórico y anota 006 una sola vez', async () => {
  await runMigrations(options());
  await runMigrations(options());
  expect(
    (await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='006'")).rows[0]
      .n
  ).toBe(1);
  expect((await pool.query('SELECT auth_version FROM users')).rows).toEqual([{ auth_version: 1 }]);
  expect((await pool.query('SELECT * FROM auth_reset_digests')).rows).toEqual([]);
});
it('invalida todos los secretos heredados sin crear sesiones', async () => {
  await runMigrations(options());
  for (const table of ['refresh_tokens', 'revoked_tokens', 'password_reset_tokens']) {
    expect(
      (await pool.query('SELECT to_regclass($1) IS NULL AS retired', [table])).rows[0].retired
    ).toBe(true);
  }
  expect((await pool.query('SELECT count(*)::int n FROM auth_sessions')).rows[0].n).toBe(0);
});
it('un fallo antes de confirmar conserva datos y no anota 006', async () => {
  await expect(
    runMigrations({
      ...options(),
      beforeCommit: async (_step, client) => {
        const found = await client.query("SELECT to_regclass('auth_sessions') t");
        if (found.rows[0].t) {
          throw new Error('corte_sintetico');
        }
      },
    })
  ).rejects.toThrow();
  expect((await pool.query("SELECT to_regclass('auth_sessions') t")).rows[0].t).toBeNull();
  expect(
    (await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='006'")).rows[0]
      .n
  ).toBe(0);
  expect((await pool.query('SELECT count(*)::int n FROM refresh_tokens')).rows[0].n).toBe(1);
  await runMigrations(options());
});
it('usa timestamptz y rechaza digest que no sea SHA-256 hexadecimal', async () => {
  await runMigrations(options());
  const columns = await pool.query(
    "SELECT data_type FROM information_schema.columns WHERE table_name LIKE 'auth_%' AND column_name IN ('created_at','expires_at','consumed_at','revoked_at','used_at','invalidated_at')"
  );
  expect(columns.rows.length).toBeGreaterThan(7);
  expect(columns.rows.every(r => r.data_type === 'timestamp with time zone')).toBe(true);
  await expect(
    pool.query(
      "INSERT INTO auth_reset_digests(digest,user_id,expires_at) VALUES('secreto',$1,NOW())",
      [user]
    )
  ).rejects.toMatchObject({ code: '23514' });
});
it('instala 006 también en una base vacía', async () => {
  const empty = await createEmptyDb();
  try {
    await runMigrations({ ...options(), connection: empty.connection });
    const p = new Pool(empty.connection);
    try {
      expect(
        (await p.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(
          r => r.version
        )
      ).toEqual([
        '000',
        '001',
        '002',
        '003',
        '004',
        '005',
        '006',
        '007',
        '008',
        '009',
        '010',
        '011',
      ]);
    } finally {
      await p.end();
    }
  } finally {
    await empty.drop();
  }
});
it('dos runners serializan 006 sin duplicar el ledger', async () => {
  await Promise.all([runMigrations(options()), runMigrations(options())]);
  expect(
    (await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='006'")).rows[0]
      .n
  ).toBe(1);
});
