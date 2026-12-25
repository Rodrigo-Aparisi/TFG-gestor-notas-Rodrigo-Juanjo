/**
 * Arnés de Postgres real para los tests (spec A 3.6, K-33): cada fichero de test crea su propia
 * base en el servidor de las variables DB_* (con permiso CREATEDB), la deja al día con el
 * ejecutor de migraciones y la borra al terminar. Lo usan los tests de `src/__tests__/pg/`, que
 * corren con `npm run test:pg`; `npm run test:ci` no necesita base.
 */
import crypto from 'crypto';
import { once } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client, ClientConfig, Pool, PoolClient } from 'pg';
import { buildClientConfig } from '../../config/dbConfig';
import { runMigrations } from '../../migrator/runner';

export const MIGRATIONS_DIR = path.join(__dirname, '..', '..', '..', 'migrations');
export const MANIFEST_PATH = path.join(MIGRATIONS_DIR, 'baseline-manifest.json');
const BASELINE_FILES = [
  '000_baseline.sql',
  '001_add_token_tables.sql',
  '002_note_groups_fk_index.sql',
  '003_db_constraints.sql',
];

export interface EmptyDb {
  name: string;
  connection: ClientConfig;
  drop(): Promise<void>;
}

export interface TestDb extends EmptyDb {
  pool: Pool;
}

export async function withClient<T>(
  connection: ClientConfig,
  work: (client: Client) => Promise<T>
): Promise<T> {
  const client = new Client(connection);
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Base vacía, sin migraciones, con nombre único; `drop` la borra aunque tenga conexiones. */
export async function createEmptyDb(): Promise<EmptyDb> {
  const admin = buildClientConfig();
  const name = `t_${crypto.randomBytes(6).toString('hex')}`;
  await withClient(admin, client => client.query(`CREATE DATABASE ${name}`));
  return {
    name,
    connection: { ...admin, database: name },
    drop: async () => {
      await withClient(admin, client =>
        client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
      );
    },
  };
}

/** Base al día con el ejecutor, como una instalación nueva, y un pool para el test. */
export async function createTestDb(): Promise<TestDb> {
  const db = await createEmptyDb();
  try {
    await runMigrations({
      connection: db.connection,
      migrationsDir: MIGRATIONS_DIR,
      manifestPath: MANIFEST_PATH,
    });
  } catch (error) {
    // Sin el manejador de limpieza todavía en manos del test: la base se borra aquí.
    await db.drop();
    throw error;
  }
  const pool = new Pool({ ...db.connection, max: 5 });
  // `pool.end()` no espera a que sus clientes se desconecten, y borrar la base con uno dentro lo
  // corta con un error que nadie recoge. `remove` llega cuando el cliente se ha ido de verdad.
  const inside = new Set<PoolClient>();
  pool.on('connect', client => inside.add(client));
  pool.on('remove', client => inside.delete(client));
  return {
    ...db,
    pool,
    drop: async () => {
      await pool.end();
      while (inside.size > 0) {
        await once(pool, 'remove');
      }
      await db.drop();
    },
  };
}

/** Copia de las migraciones de backend/migrations en un directorio temporal, más `extra`. */
export function migrationsWith(extra: Record<string, string>, until = '999'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrations-'));
  for (const file of fs.readdirSync(MIGRATIONS_DIR)) {
    if (file.endsWith('.sql') && file.slice(0, 3) <= until) {
      fs.copyFileSync(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
    }
  }
  for (const [file, sql] of Object.entries(extra)) {
    fs.writeFileSync(path.join(dir, file), sql);
  }
  return dir;
}

/** 000 a 003 ejecutadas tal cual y sin registro: como llegó producción a su esquema. */
export async function applyHistorically(connection: ClientConfig): Promise<void> {
  await withClient(connection, async client => {
    for (const file of BASELINE_FILES) {
      await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
    }
  });
}

/** Copia un corte histórico sin depender de las migraciones posteriores. */
export function migrationsUntil(version: string): string {
  return migrationsWith({}, version);
}
