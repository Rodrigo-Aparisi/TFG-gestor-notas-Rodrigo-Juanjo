import crypto from 'crypto';
import { Client, ClientConfig } from 'pg';
import { BASELINE_LAST, MigrationError, loadMigrations, reportConnectionLoss } from './runner';
import { SchemaManifest, diffManifests, readManifest } from './manifest';

/**
 * Manifiesto de 000 a 003 aplicadas en limpio, en una base temporal del mismo servidor (hace
 * falta permiso CREATEDB). Comprueba de paso que 001 a 003 no cambian el esquema de 000: es lo
 * que permite anotarlas sin ejecutarlas en una base vacía. `log` recibe solo la categoría de un
 * corte de conexión, como en el ejecutor.
 */
export async function buildBaselineManifest(
  connection: ClientConfig,
  migrationsDir: string,
  log: (line: string) => void
): Promise<SchemaManifest> {
  const files = loadMigrations(migrationsDir).filter(f => f.version <= BASELINE_LAST);
  const database = `olympus_manifest_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Client(connection);
  reportConnectionLoss(admin, log);
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${database}`);
    const client = new Client({ ...connection, database });
    reportConnectionLoss(client, log);
    await client.connect();
    try {
      await client.query(files[0].sql);
      const after000 = await readManifest(client);
      for (const f of files.slice(1)) {
        await client.query(f.sql);
      }
      const afterAll = await readManifest(client);
      const differences = diffManifests(after000, afterAll);
      if (differences.length > 0) {
        throw new MigrationError(
          `001 a ${BASELINE_LAST} cambian el esquema de 000:\n  ${differences.join('\n  ')}`
        );
      }
      return afterAll;
    } finally {
      await client.end();
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.end();
  }
}
