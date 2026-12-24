import {
  createEmptyDb,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';

const seed = `
  WITH u AS (
    INSERT INTO users(username,email,password) VALUES('Serie','serie@example.test','x') RETURNING id
  )
  INSERT INTO reminders(title,user_id,date_time,has_time,send_email)
  SELECT 'Antiguo',id,'2030-01-31 10:00',true,true FROM u RETURNING id,user_id`;

describe('016 recordatorios que se repiten', () => {
  it('conserva los recordatorios y admite lo que escribe el código anterior', async () => {
    const db = await createEmptyDb();
    const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
    try {
      await runMigrations({ ...options, migrationsDir: migrationsUntil('015') });
      const before = await withClient(db.connection, async c => {
        const { id } = (await c.query(seed)).rows[0];
        return (await c.query('SELECT * FROM reminders WHERE id=$1', [id])).rows[0];
      });
      await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
      await withClient(db.connection, async c => {
        const after = (await c.query('SELECT * FROM reminders WHERE id=$1', [before.id])).rows[0];
        expect(after).toEqual({
          ...before,
          series_id: null,
          notice_before: null,
          folder_id: null,
          note_id: null,
          steps: [],
          send_push: false,
          snoozed_until: null,
        });
        await c.query(
          "INSERT INTO reminders(title,description,date_time,user_id,status_id,has_time,send_email) VALUES('Nuevo','','2030-02-01',$1,1,false,false)",
          [before.user_id]
        );
        await c.query('DELETE FROM reminders WHERE id=$1', [before.id]);
      });
    } finally {
      await db.drop();
    }
  });

  it('se detiene si la tabla de repetición no está vacía', async () => {
    const db = await createEmptyDb();
    const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
    try {
      await runMigrations({ ...options, migrationsDir: migrationsUntil('015') });
      await withClient(db.connection, async c => {
        const { id } = (await c.query(seed)).rows[0];
        await c.query("INSERT INTO reminder_recurrence(reminder_id,frequency) VALUES($1,'daily')", [
          id,
        ]);
      });
      await expect(runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR })).rejects.toThrow(
        /reminder_recurrence tiene filas/
      );
    } finally {
      await db.drop();
    }
  });

  it('borrar la vez viva borra la regla, y borrar la cuenta lo borra todo', async () => {
    const db = await createEmptyDb();
    const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
    try {
      await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
      await withClient(db.connection, async c => {
        const { id, user_id: userId } = (await c.query(seed)).rows[0];
        const rule = async (reminderId: string) => {
          const series = (
            await c.query(
              "INSERT INTO reminder_recurrence(reminder_id,frequency,anchor_day) VALUES($1,'daily',31) RETURNING id",
              [reminderId]
            )
          ).rows[0].id;
          await c.query('UPDATE reminders SET series_id=$1 WHERE user_id=$2', [series, userId]);
        };
        await rule(id);
        await expect(rule(id)).rejects.toThrow(/reminder_recurrence_reminder_id_key/);
        const loose = (
          await c.query(
            "INSERT INTO reminders(title,user_id,date_time,series_id) SELECT 'Atrasada',$1,'2029-01-01',id FROM reminder_recurrence RETURNING id",
            [userId]
          )
        ).rows[0].id;
        await c.query('DELETE FROM reminders WHERE id=$1', [id]);
        expect((await c.query('SELECT id,series_id FROM reminders')).rows).toEqual([
          { id: loose, series_id: null },
        ]);
        expect((await c.query('SELECT 1 FROM reminder_recurrence')).rowCount).toBe(0);
        await rule(loose);
        await c.query('DELETE FROM users WHERE id=$1', [userId]);
        expect((await c.query('SELECT 1 FROM reminders')).rowCount).toBe(0);
        expect((await c.query('SELECT 1 FROM reminder_recurrence')).rowCount).toBe(0);
      });
    } finally {
      await db.drop();
    }
  });
});
