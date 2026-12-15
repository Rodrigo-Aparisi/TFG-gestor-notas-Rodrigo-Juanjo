import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import {
  createEmptyDb,
  applyHistorically,
  withClient,
  EmptyDb,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
let db: EmptyDb;
let pool: Pool;
const options = (d: EmptyDb) => ({
  connection: d.connection,
  migrationsDir: MIGRATIONS_DIR,
  manifestPath: MANIFEST_PATH,
});
beforeEach(async () => {
  db = await createEmptyDb();
  pool = new Pool({ ...db.connection, max: 4 });
});
afterEach(async () => {
  await pool.end();
  await db.drop();
});
const insert = (name: string, email: string) =>
  pool.query(
    'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id,username_key,email_key',
    [name, email, 'sintetica']
  );
it('rellena sin cambiar visibles, ids ni destinatarios históricos', async () => {
  await applyHistorically(db.connection);
  const a = (
    await pool.query(
      "INSERT INTO users(username,email,password) VALUES(' Ana ',' ANA@example.test ','x') RETURNING id"
    )
  ).rows[0].id;
  const b = (
    await pool.query(
      "INSERT INTO users(username,email,password) VALUES('Bea','bea@example.test','x') RETURNING id"
    )
  ).rows[0].id;
  const note = (
    await pool.query("INSERT INTO notes(title,user_id) VALUES('Sintética',$1) RETURNING id", [a])
  ).rows[0].id;
  await pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [
    note,
    a,
    b,
  ]);
  await runMigrations(options(db));
  expect(
    (
      await pool.query('SELECT id,username,email,username_key,email_key FROM users WHERE id=$1', [
        a,
      ])
    ).rows[0]
  ).toEqual({
    id: a,
    username: ' Ana ',
    email: ' ANA@example.test ',
    username_key: 'ana',
    email_key: 'ana@example.test',
  });
  expect((await pool.query('SELECT owner_id,shared_with_id FROM shared_notes')).rows).toEqual([
    { owner_id: a, shared_with_id: b },
  ]);
});
it('base vacía y antigua convergen en esquema y claves', async () => {
  const fresh = await createEmptyDb();
  try {
    await applyHistorically(db.connection);
    await pool.query(
      "INSERT INTO users(username,email,password) VALUES('Ana','ANA@example.test','x')"
    );
    await runMigrations(options(db));
    await runMigrations(options(fresh));
    await withClient(fresh.connection, c =>
      c.query("INSERT INTO users(username,email,password) VALUES('Ana','ANA@example.test','x')")
    );
    const oldManifest = await withClient(db.connection, readManifest);
    const newManifest = await withClient(fresh.connection, readManifest);
    expect(diffManifests(oldManifest, newManifest)).toEqual([]);
    const sql = 'SELECT username,email,username_key,email_key FROM users';
    expect((await withClient(fresh.connection, c => c.query(sql))).rows).toEqual(
      (await pool.query(sql)).rows
    );
  } finally {
    await fresh.drop();
  }
});
it('ledger repetible y SQL idempotente sin tocar baseline', async () => {
  await runMigrations(options(db));
  expect((await runMigrations(options(db))).applied).toEqual([]);
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, '004_identidad_normalizada.sql'), 'utf8');
  await withClient(db.connection, async client => {
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
  expect(
    (await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='004'"))
      .rows[0].n
  ).toBe(1);
});
it.each([
  [
    'nombre duplicado',
    [
      ['Ana', 'a@example.test'],
      [' ana ', 'b@example.test'],
    ],
  ],
  [
    'email duplicado',
    [
      ['Ana', 'A@example.test'],
      ['Bea', ' a@example.test '],
    ],
  ],
  ['nombre vacío', [[' ', 'a@example.test']]],
  ['email vacío', [['Ana', ' ']]],
  ['nombre incompatible', [['éva', 'a@example.test']]],
  ['email inválido', [['Ana', 'invalido']]],
])('bloquea %s sin rellenar parcialmente ni anotar 004', async (_label, rows) => {
  await applyHistorically(db.connection);
  for (const [name, email] of rows) {
    await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)', [
      name,
      email,
      'x',
    ]);
  }
  await expect(runMigrations(options(db))).rejects.toMatchObject({ code: '23514' });
  expect(
    (await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='004'"))
      .rows[0].n
  ).toBe(0);
  expect(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='users' AND column_name='username_key'"
      )
    ).rows[0].n
  ).toBe(0);
  expect((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(rows.length);
});
it('la base impide claves falsas y recalcula al editar', async () => {
  await runMigrations(options(db));
  const id = (await insert('Ana', 'ANA@example.test')).rows[0].id;
  await expect(
    pool.query("UPDATE users SET username_key='otra' WHERE id=$1", [id])
  ).rejects.toMatchObject({ code: '428C9' });
  await pool.query("UPDATE users SET username=' Bea ',email=' BEA@example.test ' WHERE id=$1", [
    id,
  ]);
  expect(
    (await pool.query('SELECT username_key,email_key FROM users WHERE id=$1', [id])).rows[0]
  ).toEqual({ username_key: 'bea', email_key: 'bea@example.test' });
  await expect(pool.query("UPDATE users SET username=' ' WHERE id=$1", [id])).rejects.toMatchObject(
    { code: '23514' }
  );
});
it.each(['username', 'email'])('dos altas concurrentes chocan por %s', async field => {
  await runMigrations(options(db));
  const args =
    field === 'username'
      ? [
          ['Ana', 'a@example.test'],
          [' ANA ', 'b@example.test'],
        ]
      : [
          ['Ana', 'a@example.test'],
          ['Bea', ' A@example.test '],
        ];
  const results = await Promise.allSettled(args.map(([name, email]) => insert(name, email)));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
  expect((results.find(r => r.status === 'rejected') as PromiseRejectedResult).reason.code).toBe(
    '23505'
  );
  expect((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(1);
});
it.each(['username', 'email'])('dos ediciones concurrentes chocan por %s', async field => {
  await runMigrations(options(db));
  const a = (await insert('Ana', 'a@example.test')).rows[0].id;
  const b = (await insert('Bea', 'b@example.test')).rows[0].id;
  const values =
    field === 'username' ? ['Nueva', ' NUEVA '] : ['nueva@example.test', ' NUEVA@example.test '];
  const results = await Promise.allSettled(
    [a, b].map((id, i) =>
      pool.query('UPDATE users SET ' + field + '=$1 WHERE id=$2', [values[i], id])
    )
  );
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect((results.find(r => r.status === 'rejected') as PromiseRejectedResult).reason.code).toBe(
    '23505'
  );
});
