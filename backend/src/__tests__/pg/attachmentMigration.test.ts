import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import {
  createEmptyDb,
  applyHistorically,
  migrationsWith,
  withClient,
  EmptyDb,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
let db: EmptyDb, pool: Pool, dir: string;
const options = () => ({
  connection: db.connection,
  migrationsDir: MIGRATIONS_DIR,
  manifestPath: MANIFEST_PATH,
});
beforeEach(async () => {
  db = await createEmptyDb();
  pool = new Pool(db.connection);
  dir = migrationsWith({});
});
afterEach(async () => {
  await pool.end();
  await db.drop();
  fs.rmSync(dir, { recursive: true, force: true });
});
it('007 converge desde vacío e histórico, con el mismo manifiesto', async () => {
  await runMigrations(options());
  const fresh = await withClient(db.connection, readManifest);
  const old = await createEmptyDb();
  const p = new Pool(old.connection);
  try {
    await applyHistorically(old.connection);
    await runMigrations({ ...options(), connection: old.connection });
    expect(diffManifests(fresh, await withClient(old.connection, readManifest))).toEqual([]);
    expect((await p.query("SELECT to_regclass('attachments') t")).rows[0].t).toBe('attachments');
  } finally {
    await p.end();
    await old.drop();
  }
});
it('dos runners y repetición anotan 007 una vez', async () => {
  await Promise.all([runMigrations(options()), runMigrations(options())]);
  await runMigrations(options());
  expect(
    (await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='007'")).rows[0]
      .n
  ).toBe(1);
});
it('rollback de 007 no deja tablas ni ledger parcial', async () => {
  await expect(
    runMigrations({
      ...options(),
      beforeCommit: async (_step, c) => {
        if ((await c.query("SELECT to_regclass('attachments') t")).rows[0].t) {
          throw new Error('corte_sintetico');
        }
      },
    })
  ).rejects.toThrow();
  expect((await pool.query("SELECT to_regclass('attachments') t")).rows[0].t).toBeNull();
  expect(
    (await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='007'")).rows[0]
      .n
  ).toBe(0);
  await runMigrations(options());
});
it('checksum alterado bloquea el runner', async () => {
  await runMigrations(options());
  fs.appendFileSync(path.join(dir, '007_registro_adjuntos.sql'), '\nSELECT 1;\n');
  await expect(runMigrations({ ...options(), migrationsDir: dir })).rejects.toThrow();
});
it('las claves y los estados no permiten resucitar ni publicar originales', async () => {
  await runMigrations(options());
  const {
    rows: [a],
  } = await pool.query(
    "INSERT INTO attachments(state,created_at,updated_at) VALUES('quarantine',$1,$1) RETURNING id,object_key",
    [new Date(0)]
  );
  await expect(
    pool.query("UPDATE attachments SET state='active' WHERE id=$1", [a.id])
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    pool.query('UPDATE attachments SET object_key=gen_random_uuid() WHERE id=$1', [a.id])
  ).rejects.toMatchObject({ code: '23514' });
  await pool.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [a.id]);
  await pool.query("UPDATE attachments SET state='deleted' WHERE id=$1", [a.id]);
  await expect(
    pool.query("UPDATE attachments SET state='pending' WHERE id=$1", [a.id])
  ).rejects.toMatchObject({ code: '23514' });
  await expect(pool.query('DELETE FROM attachments WHERE id=$1', [a.id])).rejects.toMatchObject({
    code: '23514',
  });
  expect((await pool.query('SELECT max_bytes,reserve_bytes FROM attachment_budget')).rows).toEqual([
    { max_bytes: null, reserve_bytes: null },
  ]);
});
