import {
  createEmptyDb,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';

it('017 da a cada nota su primera versión sin tocar las notas, y admite el código anterior', async () => {
  const db = await createEmptyDb();
  const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
  try {
    await runMigrations({ ...options, migrationsDir: migrationsUntil('016') });
    const before = await withClient(db.connection, async c => {
      const user = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO notes(title,content,user_id,updated_at,is_deleted,deleted_at) VALUES
          ('Una','Texto',$1,'2030-01-02 10:00',false,NULL),('Sin texto',NULL,$1,'2030-01-03 10:00',true,'2030-01-03 10:00')`,
        [user]
      );
      const group = (
        await c.query(
          `WITH g AS (INSERT INTO user_groups(name,owner_id) VALUES('G',$1) RETURNING id),
            m AS (INSERT INTO group_members(group_id,user_id,role) SELECT id,$1,'owner' FROM g)
          SELECT id FROM g`,
          [user]
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO group_notes(title,content,user_id,group_id,updated_at)
          VALUES('De grupo','Común',$1,$2,'2030-01-04 10:00')`,
        [user, group]
      );
      return {
        notes: (await c.query('SELECT * FROM notes ORDER BY title')).rows,
        groupNotes: (await c.query('SELECT * FROM group_notes')).rows,
      };
    });
    await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
    await withClient(db.connection, async c => {
      expect((await c.query('SELECT * FROM notes ORDER BY title')).rows).toEqual(before.notes);
      expect((await c.query('SELECT * FROM group_notes')).rows).toEqual(
        before.groupNotes.map(n => ({ ...n, version: 1 }))
      );
      const versions = await c.query(
        `SELECT v.title,v.content,v.origin,v.author_id,
          v.saved_at=coalesce(n.updated_at,g.updated_at) AS same_date
        FROM note_versions v LEFT JOIN notes n ON n.id=v.note_id
        LEFT JOIN group_notes g ON g.id=v.group_note_id ORDER BY v.title`
      );
      const start = { origin: 'start', author_id: null, same_date: true };
      expect(versions.rows).toEqual([
        { title: 'De grupo', content: 'Común', ...start },
        { title: 'Sin texto', content: '', ...start },
        { title: 'Una', content: 'Texto', ...start },
      ]);
      // El código anterior no conoce ni la columna ni la tabla.
      await c.query("UPDATE group_notes SET content='Otro'");
      await c.query('DELETE FROM notes');
      expect((await c.query('SELECT 1 FROM note_versions')).rowCount).toBe(1);
    });
  } finally {
    await db.drop();
  }
});
