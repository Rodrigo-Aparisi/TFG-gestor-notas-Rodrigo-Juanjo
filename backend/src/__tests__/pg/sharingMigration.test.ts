import { beforeEach, afterEach, it, expect } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import {
  createEmptyDb,
  applyHistorically,
  withClient,
  migrationsWith,
  EmptyDb,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
let db: EmptyDb, pool: Pool, dir: string;
let owner: string, reader: string, note: string, group: number;
const options = (d: EmptyDb, migrationsDir = MIGRATIONS_DIR) => ({
  connection: d.connection,
  migrationsDir,
  manifestPath: MANIFEST_PATH,
});
beforeEach(async () => {
  db = await createEmptyDb();
  pool = new Pool(db.connection);
  await applyHistorically(db.connection);
  dir = migrationsWith({});
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith('.sql') && f.slice(0, 3) > '004') {
      fs.unlinkSync(path.join(dir, f));
    }
  }
  await runMigrations(options(db, dir));
  const users = await pool.query(`INSERT INTO users(username,email,password)
    VALUES ('Owner','owner@example.test','x'),('Reader','reader@example.test','x') RETURNING id`);
  [owner, reader] = users.rows.map(r => r.id);
  note = (
    await pool.query("INSERT INTO notes(title,user_id) VALUES('Sintética',$1) RETURNING id", [
      owner,
    ])
  ).rows[0].id;
  group = (
    await pool.query("INSERT INTO note_groups(name,user_id) VALUES('Personal',$1) RETURNING id", [
      owner,
    ])
  ).rows[0].id;
  await pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [
    note,
    owner,
    reader,
  ]);
  await pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [group, note]);
});
afterEach(async () => {
  await pool.end();
  await db.drop();
  fs.rmSync(dir, { recursive: true, force: true });
});
it('revoca solo papelera y conserva asociaciones comprobadas', async () => {
  await pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [note]);
  await runMigrations(options(db));
  expect((await pool.query('SELECT * FROM shared_notes')).rows).toEqual([]);
  expect((await pool.query('SELECT * FROM v_shared_notes')).rows).toEqual([]);
  expect((await pool.query('SELECT owner_id FROM note_group_items')).rows).toEqual([
    { owner_id: owner },
  ]);
  expect((await pool.query('SELECT user_id,is_deleted FROM notes')).rows).toEqual([
    { user_id: owner, is_deleted: true },
  ]);
});
it('base vacía y antigua convergen e incluyen 005', async () => {
  const fresh = await createEmptyDb();
  try {
    await runMigrations(options(db));
    await runMigrations(options(fresh));
    expect(
      diffManifests(
        await withClient(db.connection, readManifest),
        await withClient(fresh.connection, readManifest)
      )
    ).toEqual([]);
    expect(
      (await pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(
        r => r.version
      )
    ).toEqual(
      fs
        .readdirSync(MIGRATIONS_DIR)
        .filter(file => file.endsWith('.sql'))
        .sort()
        .map(file => file.slice(0, 3))
    );
  } finally {
    await fresh.drop();
  }
});
it('runner y SQL son repetibles y la vista oculta imágenes', async () => {
  await pool.query(
    "UPDATE notes SET images=ARRAY['/uploads/note-images/privada.png'] WHERE id=$1",
    [note]
  );
  await pool.query('UPDATE shared_notes SET include_images=false');
  await runMigrations(options(db));
  expect((await runMigrations(options(db))).applied).toEqual([]);
  await withClient(db.connection, async c => {
    await c.query('BEGIN');
    try {
      await c.query(
        fs.readFileSync(path.join(MIGRATIONS_DIR, '005_comparticion_privada.sql'), 'utf8')
      );
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    }
  });
  expect((await pool.query('SELECT images FROM v_shared_notes')).rows).toEqual([{ images: [] }]);
  expect(
    (await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='005'"))
      .rows[0].n
  ).toBe(1);
});
it.each([
  'UPDATE notes SET is_deleted=NULL',
  'UPDATE notes SET deleted_at=NOW()',
  'UPDATE notes SET is_deleted=true',
  'UPDATE notes SET user_id=NULL',
  'UPDATE shared_notes SET note_id=NULL',
  'UPDATE shared_notes SET owner_id=NULL',
  'UPDATE shared_notes SET shared_with_id=NULL',
  'UPDATE shared_notes SET owner_id=shared_with_id',
  'UPDATE shared_notes SET shared_with_id=owner_id',
  'UPDATE shared_notes SET can_edit=NULL',
  'UPDATE shared_notes SET include_images=NULL',
  'UPDATE note_groups SET user_id=NULL',
  'UPDATE note_groups SET user_id=(SELECT shared_with_id FROM shared_notes LIMIT 1)',
])('aborta antes de cambiar datos: %s', async sql => {
  await pool.query(sql);
  const before = (await pool.query('SELECT row_to_json(s) AS data FROM shared_notes s')).rows;
  await expect(runMigrations(options(db))).rejects.toMatchObject({
    code: '23514',
    message: 'comparticion_bloqueada',
  });
  expect(
    (await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='005'"))
      .rows[0].n
  ).toBe(0);
  expect((await pool.query('SELECT row_to_json(s) AS data FROM shared_notes s')).rows).toEqual(
    before
  );
  expect(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='note_group_items' AND column_name='owner_id'"
      )
    ).rows[0].n
  ).toBe(0);
});
it.each([
  ['UPDATE notes SET is_deleted=NULL', '23502'],
  ['UPDATE notes SET deleted_at=NOW()', '23514'],
  ['UPDATE shared_notes SET include_images=NULL', '23502'],
  ['UPDATE shared_notes SET can_edit=NULL', '23502'],
  ['UPDATE shared_notes SET shared_with_id=owner_id', '23514'],
  ['UPDATE shared_notes SET owner_id=shared_with_id', '23514'],
  ['UPDATE note_groups SET user_id=(SELECT shared_with_id FROM shared_notes LIMIT 1)', '23503'],
  ['UPDATE notes SET user_id=(SELECT shared_with_id FROM shared_notes LIMIT 1)', '23503'],
])('la base impide %s', async (sql, code) => {
  await runMigrations(options(db));
  await expect(pool.query(sql)).rejects.toMatchObject({ code });
});
it('las FKs impiden referencias ausentes y asociaciones ajenas nuevas', async () => {
  await runMigrations(options(db));
  const foreign = (
    await pool.query("INSERT INTO notes(title,user_id) VALUES('Ajena',$1) RETURNING id", [reader])
  ).rows[0].id;
  await expect(
    pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [group, foreign])
  ).rejects.toMatchObject({ code: '23503' });
  await expect(
    pool.query("UPDATE shared_notes SET shared_with_id='550e8400-e29b-41d4-a716-446655440099'")
  ).rejects.toMatchObject({ code: '23503' });
  await pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [note]);
  await expect(
    pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [
      note,
      owner,
      reader,
    ])
  ).rejects.toMatchObject({ code: '23514' });
});
