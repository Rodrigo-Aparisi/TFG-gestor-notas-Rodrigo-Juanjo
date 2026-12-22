import fs from 'fs';
import {
  createEmptyDb,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';

it.each(['notes', 'group_notes'])(
  '015 conserva la fecha al fijar o marcar y la cambia al editar %s',
  async table => {
    const db = await createEmptyDb();
    const dir = migrationsUntil('014');
    const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
    let id: string;
    let original: Date;
    try {
      await runMigrations({ ...options, migrationsDir: dir });
      await withClient(db.connection, async c => {
        const userId =
          table === 'notes'
            ? (
                await c.query(
                  "INSERT INTO users(username,email,password) VALUES('Fechas','fechas@example.test','x') RETURNING id"
                )
              ).rows[0].id
            : undefined;
        const row = (
          await c.query(
            table === 'notes'
              ? `INSERT INTO notes(title,content,updated_at,user_id)
                 VALUES('Título','Texto','2020-01-01',$1) RETURNING id,updated_at`
              : `INSERT INTO group_notes(title,content,updated_at)
                 VALUES('Título','Texto','2020-01-01') RETURNING id,updated_at`,
            table === 'notes' ? [userId] : []
          )
        ).rows[0];
        id = row.id;
        original = row.updated_at;
      });
      await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
      await withClient(db.connection, async c => {
        const pin = await c.query(
          `UPDATE ${table} SET is_pinned=true,updated_at=now() WHERE id=$1 RETURNING updated_at`,
          [id]
        );
        expect(pin.rows[0].updated_at).toEqual(original);
        if (table === 'notes') {
          const mark = await c.query(
            'UPDATE notes SET is_marked=true WHERE id=$1 RETURNING updated_at',
            [id]
          );
          expect(mark.rows[0].updated_at).toEqual(original);
        }
        const unchanged = await c.query(
          `UPDATE ${table} SET content=content,updated_at=now() WHERE id=$1 RETURNING updated_at`,
          [id]
        );
        expect(unchanged.rows[0].updated_at).toEqual(original);
        const edited = await c.query(
          `UPDATE ${table} SET content='Texto editado' WHERE id=$1 RETURNING updated_at`,
          [id]
        );
        expect(edited.rows[0].updated_at.getTime()).toBeGreaterThan(original.getTime());
      });
    } finally {
      await db.drop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
