import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client } from 'pg';
import {
  createTestDb,
  createEmptyDb,
  applyHistorically,
  withClient,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations, loadMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport } from '../../scripts/preflightB';
import { createOwnedGroup } from '../helpers/ownedGroup';
let db: Awaited<ReturnType<typeof createTestDb>>;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(async () => {
  await db.drop();
});
async function seed() {
  const rows = (
    await db.pool.query(`INSERT INTO users(username,email,password)
    VALUES('Uno','uno@example.test','x'),('Dos','dos@example.test','x') RETURNING id`)
  ).rows;
  const [a, b] = rows.map(r => r.id as string);
  return { a, b, g: await createOwnedGroup(db.pool, a) };
}
it('009 se registra una sola vez y conserva las FKs restrictivas de adjuntos', async () => {
  await runMigrations({
    connection: db.connection,
    migrationsDir: MIGRATIONS_DIR,
    manifestPath: MANIFEST_PATH,
  });
  expect(
    (await db.pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='009'"))
      .rows[0].n
  ).toBe(1);
  expect(
    (
      await db.pool.query(`SELECT count(*)::int n FROM pg_constraint WHERE contype='f'
    AND conrelid IN ('note_attachments'::regclass,'group_note_attachments'::regclass,
    'profile_attachments'::regclass,'attachment_reservations'::regclass,'file_deletion_jobs'::regclass)
    AND confdeltype<>'r'`)
    ).rows[0].n
  ).toBe(0);
});
it('owner no se borra en cascada', async () => {
  const { a, g } = await seed();
  await expect(db.pool.query('DELETE FROM users WHERE id=$1', [a])).rejects.toMatchObject({
    code: '23503',
  });
  expect((await db.pool.query('SELECT id FROM user_groups WHERE id=$1', [g])).rowCount).toBe(1);
});
it('segundo owner falla en el índice parcial', async () => {
  const { b, g } = await seed();
  await expect(
    db.pool.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'owner')", [g, b])
  ).rejects.toMatchObject({ code: '23505' });
});
it('cero owner falla al confirmar, no al degradar dentro de una transferencia', async () => {
  const { b, g } = await seed(),
    c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("UPDATE group_members SET role='admin' WHERE group_id=$1", [g]);
    await expect(c.query('COMMIT')).rejects.toMatchObject({
      code: '23514',
      message: 'propiedad_grupo_incoherente',
    });
    await c.query('ROLLBACK');
    await c.query('BEGIN');
    await c.query('UPDATE user_groups SET owner_id=$1 WHERE id=$2', [b, g]);
    await expect(c.query('COMMIT')).rejects.toMatchObject({
      code: '23514',
      message: 'propiedad_grupo_incoherente',
    });
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
it('transferencia diferida admite antiguo owner admin y nuevo owner coincidente', async () => {
  const { a, b, g } = await seed(),
    c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("UPDATE group_members SET role='admin' WHERE group_id=$1", [g]);
    await c.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'owner')", [g, b]);
    await c.query('UPDATE user_groups SET owner_id=$1 WHERE id=$2', [b, g]);
    await c.query('COMMIT');
    expect(
      (await c.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [g, a]))
        .rows[0].role
    ).toBe('admin');
  } finally {
    c.release();
  }
});
it('borrar autor conserva nota y vista sin identidad anterior', async () => {
  const { b, g } = await seed();
  await db.pool.query("INSERT INTO group_notes(group_id,user_id,title) VALUES($1,$2,'Texto')", [
    g,
    b,
  ]);
  await db.pool.query('DELETE FROM users WHERE id=$1', [b]);
  const rows = (await db.pool.query('SELECT * FROM v_group_notes')).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ user_id: null, created_by_username: 'Cuenta eliminada' });
  expect(JSON.stringify(rows)).not.toContain('dos@example.test');
});
it.each(['sin_dueño', 'owner_incoherente'])(
  '009 rechaza %s y preflight solo cuenta',
  async mode => {
    const old = await createEmptyDb(),
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'b13-preflight-'));
    try {
      await applyHistorically(old.connection);
      await withClient(old.connection, async c => {
        const u = (
          await c.query(
            "INSERT INTO users(username,email,password) VALUES('Senuelo','senuelo@example.test','x') RETURNING id"
          )
        ).rows[0].id;
        const g = (
          await c.query(
            "INSERT INTO user_groups(name,owner_id) VALUES('SEÑUELO',$1) RETURNING id",
            [mode === 'sin_dueño' ? null : u]
          )
        ).rows[0].id;
        if (mode === 'owner_incoherente') {
          await c.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'member')", [
            g,
            u,
          ]);
        }
      });
      const report = await inspectPreflight(
        new Client(old.connection),
        JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')),
        loadMigrations(MIGRATIONS_DIR),
        [],
        {
          root,
          budget: {
            maxBytes: 1000000000,
            reserveBytes: 0,
            backupSameDevice: false,
            backupDbBytes: 0,
          },
        }
      );
      expect(
        report.metricas[
          mode === 'sin_dueño' ? 'grupos_propietario_invalido' : 'grupos_rol_propietario_incorrecto'
        ]
      ).toBe(1);
      expect(report.resultado).toBe('bloqueado_datos');
      expect(encodeReport(report)).not.toMatch(/SEÑUELO|senuelo@example|[0-9a-f]{8}-[0-9a-f-]{27}/);
      await expect(
        runMigrations({
          connection: old.connection,
          migrationsDir: MIGRATIONS_DIR,
          manifestPath: MANIFEST_PATH,
        })
      ).rejects.toMatchObject({ code: '23514', message: 'propiedad_grupo_incoherente' });
      await withClient(old.connection, async c => {
        expect(
          (await c.query("SELECT count(*)::int n FROM schema_migrations WHERE version='009'"))
            .rows[0].n
        ).toBe(0);
        expect((await c.query('SELECT name FROM user_groups')).rows[0].name).toBe('SEÑUELO');
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      await old.drop();
    }
  }
);
