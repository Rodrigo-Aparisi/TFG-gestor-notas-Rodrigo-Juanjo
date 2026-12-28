import request from 'supertest';
import { runMigrations } from '../../migrator/runner';
import { createOwnedGroup } from '../helpers/ownedGroup';
import { ownershipFixture, ownershipPassword as password } from '../helpers/ownershipFixture';
import { createEmptyDb, MANIFEST_PATH, migrationsUntil, withClient } from '../helpers/testDb';

describe('ámbitos sin imágenes al borrar a su dueño', () => {
  let f: Awaited<ReturnType<typeof ownershipFixture>>;
  beforeEach(async () => {
    f = await ownershipFixture();
  });
  afterEach(async () => {
    await f.close();
  });
  const scope = async (kind: 'personal' | 'group', owner: string): Promise<string> =>
    (
      await f.db.pool.query(
        `INSERT INTO attachment_scopes(kind,${kind === 'personal' ? 'user_id' : 'group_id'})
          VALUES($1,$2) RETURNING id`,
        [kind, owner]
      )
    ).rows[0].id;
  const left = async (ids: string[]) =>
    (
      await f.db.pool.query('SELECT id FROM attachment_scopes WHERE id=ANY($1::uuid[])', [ids])
    ).rows.map(r => r.id);

  it('la baja de la cuenta se lleva el suyo y deja los de otras cuentas', async () => {
    const own = await scope('personal', f.ids.Reader);
    const other = await scope('personal', f.ids.Editor);
    const r = await request(f.app)
      .delete('/api/account/delete')
      .set(f.headers.Reader)
      .send({ password });
    expect(r.status).toBe(200);
    expect(await left([own, other])).toEqual([other]);
  });

  it('el borrado del grupo se lleva el suyo y deja los de otros grupos', async () => {
    const [group, another] = [
      await createOwnedGroup(f.db.pool, f.ids.Owner, 'Sin imágenes'),
      await createOwnedGroup(f.db.pool, f.ids.Owner, 'Otro'),
    ];
    const own = await scope('group', group);
    const other = await scope('group', another);
    const r = await request(f.app)
      .delete('/api/user-groups/' + group)
      .set(f.headers.Owner)
      .send({ password, confirmAllContent: true });
    expect(r.status).toBe(200);
    expect(await left([own, other])).toEqual([other]);
  });
});

it('025 quita solo los ámbitos sin dueño y sin registro de imágenes', async () => {
  const db = await createEmptyDb();
  const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
  try {
    await runMigrations({ ...options, migrationsDir: migrationsUntil('024') });
    const kept = await withClient(db.connection, async c => {
      const user = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      await c.query("INSERT INTO attachment_scopes(kind) VALUES('personal'),('group')");
      const owned = (
        await c.query(
          "INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",
          [user]
        )
      ).rows[0].id;
      const recorded = (
        await c.query("INSERT INTO attachment_scopes(kind) VALUES('personal') RETURNING id")
      ).rows[0].id;
      await c.query(
        `INSERT INTO attachments(scope_id,state,created_at,updated_at)
          VALUES($1,'deleted',now(),now())`,
        [recorded]
      );
      return [owned, recorded].sort();
    });
    await runMigrations({ ...options, migrationsDir: migrationsUntil('025') });
    await withClient(db.connection, async c => {
      const rows = (await c.query('SELECT id FROM attachment_scopes')).rows;
      expect(rows.map(r => r.id).sort()).toEqual(kept);
      expect((await c.query('SELECT count(*)::int n FROM attachments')).rows[0].n).toBe(1);
    });
  } finally {
    await db.drop();
  }
});

it('025 espera a una imagen que se está guardando y conserva su ámbito', async () => {
  const db = await createEmptyDb();
  const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
  try {
    await runMigrations({ ...options, migrationsDir: migrationsUntil('024') });
    await withClient(db.connection, async c => {
      const { id } = (
        await c.query("INSERT INTO attachment_scopes(kind) VALUES('personal') RETURNING id")
      ).rows[0];
      await c.query('BEGIN');
      await c.query('SELECT singleton FROM attachment_budget WHERE singleton FOR UPDATE');
      await c.query(
        `INSERT INTO attachments(scope_id,state,created_at,updated_at)
          VALUES($1,'deleted',now(),now())`,
        [id]
      );
      const migrated = runMigrations({ ...options, migrationsDir: migrationsUntil('025') }).then(
        () => 'bien',
        String
      );
      await withClient(db.connection, async watcher => {
        for (let i = 0; i < 100; i += 1) {
          const { n } = (
            await watcher.query(
              "SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'"
            )
          ).rows[0];
          if (n) {
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error('no_se_observo_el_bloqueo');
      });
      await c.query('COMMIT');
      expect(await migrated).toBe('bien');
      expect((await c.query('SELECT id FROM attachment_scopes')).rows).toEqual([{ id }]);
    });
  } finally {
    await db.drop();
  }
});
