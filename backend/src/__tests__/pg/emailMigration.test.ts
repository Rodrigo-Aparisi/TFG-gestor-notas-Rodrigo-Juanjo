import fs from 'fs';
import {
  createEmptyDb,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
it('014 marca vencidos como enviados, omite los sin dueño y prepara los futuros', async () => {
  const db = await createEmptyDb(),
    dir = migrationsUntil('013');
  const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
  try {
    await runMigrations({ ...options, migrationsDir: dir });
    await withClient(db.connection, async c => {
      const user = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Migra','migra@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO reminders(title,user_id,date_time,has_time,send_email) VALUES
      ('Pasado',$1,(now() AT TIME ZONE 'Europe/Madrid') - interval '1 day',true,true),
      ('Futuro',$1,(now() AT TIME ZONE 'Europe/Madrid') + interval '2 days',true,true),
      ('Sin dueño',NULL,(now() AT TIME ZONE 'Europe/Madrid') + interval '2 days',false,true)`,
        [user]
      );
    });
    await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
    await withClient(db.connection, async c => {
      const rows = (
        await c.query(
          'SELECT r.title,j.sent_at,j.next_attempt_at FROM email_jobs j JOIN reminders r ON r.id=j.reminder_id ORDER BY r.title'
        )
      ).rows;
      expect(rows).toHaveLength(2);
      expect(rows[0].title).toBe('Futuro');
      expect(rows[0].sent_at).toBeNull();
      expect(rows[1].title).toBe('Pasado');
      expect(rows[1].sent_at).not.toBeNull();
      expect(rows[1].next_attempt_at).toBeNull();
    });
  } finally {
    await db.drop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
