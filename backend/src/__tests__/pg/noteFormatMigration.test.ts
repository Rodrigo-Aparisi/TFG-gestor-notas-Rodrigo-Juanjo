import {
  createEmptyDb,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';

it('018 pasa las viñetas a Markdown con copia de antes, y no toca nada más', async () => {
  const db = await createEmptyDb();
  const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
  try {
    await runMigrations({ ...options, migrationsDir: migrationsUntil('017') });
    const before = await withClient(db.connection, async c => {
      const user = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      const group = (
        await c.query(
          `WITH g AS (INSERT INTO user_groups(name,owner_id) VALUES('G',$1) RETURNING id),
            m AS (INSERT INTO group_members(group_id,user_id,role) SELECT id,$1,'owner' FROM g)
          SELECT id FROM g`,
          [user]
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO notes(title,content,user_id,updated_at,version) VALUES
          ('Lista',$2,$1,'2030-01-02 10:00',4),('Sin lista',$3,$1,'2030-01-03 10:00',2),
          ('Vacía',NULL,$1,'2030-01-04 10:00',1)`,
        [user, 'Compra\n• pan\n  • integral\n•\tté • verde\n•', '- ya\na • b\n•pegado']
      );
      await c.query(
        `INSERT INTO group_notes(title,content,user_id,group_id,updated_at,version)
          VALUES('De grupo','• uno',$1,$2,'2030-01-05 10:00',3)`,
        [user, group]
      );
      return {
        notes: (await c.query('SELECT * FROM notes ORDER BY title')).rows,
        groupNotes: (await c.query('SELECT * FROM group_notes')).rows,
      };
    });
    await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
    await withClient(db.connection, async c => {
      const [list, ...others] = before.notes;
      const listed = 'Compra\n- pan\n  - integral\n-\tté • verde\n•';
      expect((await c.query('SELECT * FROM notes ORDER BY title')).rows).toEqual([
        { ...list, content: listed, version: 5 },
        ...others,
      ]);
      expect((await c.query('SELECT * FROM group_notes')).rows).toEqual([
        { ...before.groupNotes[0], content: '- uno', version: 4 },
      ]);
      const versions = await c.query(
        'SELECT title,content,origin FROM note_versions ORDER BY title,id'
      );
      expect(versions.rows).toEqual([
        { title: 'De grupo', content: '• uno', origin: 'before_format' },
        { title: 'De grupo', content: '- uno', origin: 'start' },
        { title: 'Lista', content: list.content, origin: 'before_format' },
        { title: 'Lista', content: listed, origin: 'start' },
      ]);
      // Los disparadores vuelven: escribir mueve otra vez la fecha.
      await c.query("UPDATE notes SET content='Otro' WHERE title='Lista'");
      const { rows } = await c.query("SELECT updated_at FROM notes WHERE title='Lista'");
      expect(rows[0].updated_at).not.toEqual(list.updated_at);
    });
  } finally {
    await db.drop();
  }
});
