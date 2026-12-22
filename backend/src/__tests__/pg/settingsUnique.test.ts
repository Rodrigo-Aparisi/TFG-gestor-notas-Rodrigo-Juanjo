import fs from 'fs';
import request from 'supertest';
import {
  createEmptyDb,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { openSharingFixture, seedSharing } from '../helpers/sharingFixture';
it('012 conserva la más reciente y desempata por id mayor', async () => {
  const db = await createEmptyDb(),
    dir = migrationsUntil('011');
  try {
    const options = { connection: db.connection, manifestPath: MANIFEST_PATH };
    await runMigrations({ ...options, migrationsDir: dir });
    const user = await withClient(db.connection, async c => {
      const id = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Ajustes','ajustes@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO settings(id,user_id,theme,updated_at) VALUES
      ('00000000-0000-4000-8000-000000000001',$1,'dark','2026-01-02'),
      ('00000000-0000-4000-8000-000000000002',$1,'light','2026-01-02'),
      ('00000000-0000-4000-8000-000000000003',$1,'dark','2026-01-01')`,
        [id]
      );
      return id;
    });
    await runMigrations({ ...options, migrationsDir: MIGRATIONS_DIR });
    await withClient(db.connection, async c => {
      expect(
        (await c.query('SELECT id,theme FROM settings WHERE user_id=$1', [user])).rows
      ).toEqual([{ id: '00000000-0000-4000-8000-000000000002', theme: 'light' }]);
      await expect(
        c.query('INSERT INTO settings(user_id) VALUES($1)', [user])
      ).rejects.toMatchObject({ code: '23505' });
    });
  } finally {
    await db.drop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
it('guardados concurrentes y creación de preferencias dejan una sola fila sin perder campos', async () => {
  const f = await openSharingFixture();
  try {
    const s = await seedSharing(f);
    const results = await Promise.all([
      request(f.app).put('/api/account/settings').set(s.headers.Owner).send({ theme: 'light' }),
      request(f.app).put('/api/account/settings').set(s.headers.Owner).send({ language: 'en' }),
      request(f.app).get('/api/account/settings').set(s.headers.Owner),
    ]);
    expect(results.map(r => r.status)).toEqual([200, 200, 200]);
    const rows = (
      await f.db.pool.query('SELECT theme,language FROM settings WHERE user_id=$1', [s.ids.Owner])
    ).rows;
    expect(rows).toEqual([{ theme: 'light', language: 'en' }]);
  } finally {
    await f.close();
  }
});
