import fs from 'fs';
import path from 'path';
import { Client, ClientConfig } from 'pg';
import {
  createEmptyDb,
  applyHistorically,
  withClient,
  migrationsUntil,
  MIGRATIONS_DIR,
  MANIFEST_PATH,
} from '../helpers/testDb';
import { runMigrations, loadMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
import { inspectPreflight, encodeReport } from '../../scripts/preflightB';
const options = (connection: ClientConfig, dir = MIGRATIONS_DIR) => ({
  connection,
  migrationsDir: dir,
  manifestPath: MANIFEST_PATH,
});
it('011 converge desde vacío e histórico, repite el ledger y retira solo almacenamiento de tokens', async () => {
  const a = await createEmptyDb(),
    b = await createEmptyDb();
  try {
    await applyHistorically(b.connection);
    for (const db of [a, b]) {
      await runMigrations(options(db.connection));
      await runMigrations(options(db.connection));
      await withClient(db.connection, async c => {
        expect(
          (await c.query("SELECT count(*)::int n FROM schema_migrations WHERE version='011'"))
            .rows[0].n
        ).toBe(1);
        for (const t of ['refresh_tokens', 'revoked_tokens', 'password_reset_tokens']) {
          expect((await c.query('SELECT to_regclass($1) t', [t])).rows[0].t).toBeNull();
        }
        expect(
          (await c.query("SELECT to_regprocedure('cleanup_expired_tokens()') t")).rows[0].t
        ).toBeNull();
        expect(
          (
            await c.query(
              "SELECT count(*)::int n FROM information_schema.columns WHERE (table_name,column_name) IN (('notes','images'),('group_notes','images'),('users','profile_image'))"
            )
          ).rows[0].n
        ).toBe(3);
      });
    }
    expect(
      diffManifests(
        await withClient(a.connection, readManifest),
        await withClient(b.connection, readManifest)
      )
    ).toEqual([]);
  } finally {
    await a.drop();
    await b.drop();
  }
});
it('011 aborta si reaparecieron tokens y rechaza checksum alterado', async () => {
  const db = await createEmptyDb(),
    dir = migrationsUntil('010');
  try {
    await runMigrations(options(db.connection, dir));
    await withClient(db.connection, async c => {
      const u = (
        await c.query(
          "INSERT INTO users(username,email,password) VALUES('Antes','antes@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      await c.query(
        "INSERT INTO refresh_tokens(user_id,token,expires_at) VALUES($1,'sintetico',now()+interval '1 hour')",
        [u]
      );
    });
    await expect(runMigrations(options(db.connection))).rejects.toThrow();
    await withClient(db.connection, async c => {
      expect(
        (await c.query("SELECT count(*)::int n FROM schema_migrations WHERE version='011'")).rows[0]
          .n
      ).toBe(0);
      await c.query('DELETE FROM refresh_tokens');
    });
    await runMigrations(options(db.connection));
    fs.copyFileSync(
      path.join(MIGRATIONS_DIR, '011_retirada_tokens_heredados.sql'),
      path.join(dir, '011_retirada_tokens_heredados.sql')
    );
    fs.appendFileSync(
      path.join(dir, '011_retirada_tokens_heredados.sql'),
      '\n-- checksum diferente\n'
    );
    await expect(runMigrations(options(db.connection, dir))).rejects.toThrow();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await db.drop();
  }
});
it('el código final conserva inventario previo y distingue retirada de tabla ausente', async () => {
  const db = await createEmptyDb();
  try {
    await applyHistorically(db.connection);
    const inspect = () =>
      inspectPreflight(
        new Client(db.connection),
        JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')),
        loadMigrations(MIGRATIONS_DIR),
        []
      );
    expect((await inspect()).metricas.reset_vigentes).toBe(0);
    await runMigrations(options(db.connection));
    const r = await inspect();
    expect(r.metricas.reset_vigentes).toBe('no_aplicable_retirado');
    expect(r.metricas.refresh_vigentes).toBe('no_aplicable_retirado');
    expect(r.metricas.objetos_ausentes).toBe(0);
    expect(r.metricas.errores_bd).toBe(0);
    expect(encodeReport(r)).not.toMatch(/sintetico|example\.test/);
    // El índice que quita la 016 solo se da por bueno mientras exista el único que lo sustituye.
    await withClient(db.connection, c =>
      c.query('ALTER TABLE reminder_recurrence DROP CONSTRAINT reminder_recurrence_reminder_id_key')
    );
    expect((await inspect()).metricas.objetos_ausentes).toBe(1);
  } finally {
    await db.drop();
  }
});
