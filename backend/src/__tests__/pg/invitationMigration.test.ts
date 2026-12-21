import fs from 'fs';
import path from 'path';
import {
  createTestDb,
  createEmptyDb,
  migrationsWith,
  withClient,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { createOwnedGroup, ownedGroupSql } from '../helpers/ownedGroup';
import { runMigrations } from '../../migrator/runner';
let db: Awaited<ReturnType<typeof createTestDb>>, owner: string, recipient: string, group: string;
beforeEach(async () => {
  db = await createTestDb();
  const r = await db.pool.query(
    "INSERT INTO users(username,email,password) VALUES('Invita','i@example.test','x'),('Recibe','r@example.test','x') RETURNING id"
  );
  [owner, recipient] = r.rows.map(v => v.id);
  group = await createOwnedGroup(db.pool, owner);
});
afterEach(async () => {
  await db.drop();
});
const insert = () =>
  db.pool.query(
    'INSERT INTO group_invitations(group_id,inviter_id,recipient_id) VALUES($1,$2,$3) RETURNING *',
    [group, owner, recipient]
  );
it('010 migra membresías activas sin reclasificarlas y se registra una sola vez', async () => {
  const old = await createEmptyDb(),
    dir = migrationsWith({});
  try {
    fs.unlinkSync(path.join(dir, '010_invitaciones_grupos.sql'));
    fs.unlinkSync(path.join(dir, '011_retirada_tokens_heredados.sql'));
    await runMigrations({
      connection: old.connection,
      migrationsDir: dir,
      manifestPath: MANIFEST_PATH,
    });
    const before = await withClient(old.connection, async c => {
      const users = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Antes','antes@example.test','x'),('Activo','activo@example.test','x') RETURNING id"
        )
      ).rows;
      const g = (await c.query(ownedGroupSql, ['Grupo previo', users[0].id])).rows[0].id;
      await c.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'admin')", [
        g,
        users[1].id,
      ]);
      return (await c.query('SELECT * FROM group_members ORDER BY id')).rows;
    });
    const options = {
      connection: old.connection,
      migrationsDir: MIGRATIONS_DIR,
      manifestPath: MANIFEST_PATH,
    };
    await runMigrations(options);
    await runMigrations(options);
    await withClient(old.connection, async c => {
      expect(
        (await c.query("SELECT count(*)::int n FROM schema_migrations WHERE version='010'")).rows[0]
          .n
      ).toBe(1);
      expect((await c.query('SELECT * FROM group_invitations')).rows).toEqual([]);
      expect((await c.query('SELECT * FROM group_members ORDER BY id')).rows).toEqual(before);
    });
  } finally {
    await old.drop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
it('caduca exactamente a las 168 horas', async () => {
  const {
    rows: [i],
  } = await insert();
  expect(i.expires_at.getTime() - i.created_at.getTime()).toBe(604800000);
});
it('solo hay una pendiente por pareja, con historial permitido', async () => {
  await insert();
  await expect(insert()).rejects.toMatchObject({ code: '23505' });
  await db.pool.query("UPDATE group_invitations SET state='rechazada',answered_at=now()");
  await insert();
  expect((await db.pool.query('SELECT * FROM group_invitations')).rowCount).toBe(2);
});
it('rechaza estados y fechas inválidos', async () => {
  await insert();
  await expect(db.pool.query("UPDATE group_invitations SET state='owner'")).rejects.toMatchObject({
    code: '23514',
  });
  await expect(
    db.pool.query("UPDATE group_invitations SET expires_at=created_at+interval '8 days'")
  ).rejects.toMatchObject({ code: '23514' });
});
it('las FKs impiden bajas sin limpieza explícita', async () => {
  await insert();
  await expect(db.pool.query('DELETE FROM users WHERE id=$1', [recipient])).rejects.toMatchObject({
    code: '23503',
  });
  await expect(db.pool.query('DELETE FROM user_groups WHERE id=$1', [group])).rejects.toMatchObject(
    { code: '23503' }
  );
});
it('no conserva nombres ni emails ni roles elegibles', async () => {
  const r = await db.pool.query(
    "SELECT column_name FROM information_schema.columns WHERE table_name='group_invitations' ORDER BY ordinal_position"
  );
  expect(r.rows.map(v => v.column_name)).toEqual([
    'id',
    'group_id',
    'inviter_id',
    'recipient_id',
    'created_at',
    'expires_at',
    'answered_at',
    'state',
  ]);
});
