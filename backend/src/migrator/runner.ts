import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client, ClientConfig } from 'pg';
import { classifyDbFailure } from '../utils/dbHealth';
import { findTransactionControl } from './sqlStatements';
import {
  LEDGER_TABLE,
  SchemaManifest,
  diffManifests,
  isEmptyManifest,
  readManifest,
} from './manifest';

/** Clave del cerrojo consultivo: la misma para cualquier ejecutor de esta app. */
export const MIGRATION_LOCK_KEY = 727_274_001;

/** 000 a 003: el esquema base y las tres migraciones históricas ya incluidas en él. */
export const BASELINE_LAST = '003';

const FILE_PATTERN = /^(\d{3})_([a-z0-9_]+)\.sql$/;

export interface MigrationFile {
  version: string;
  name: string;
  file: string;
  sql: string;
  checksum: string;
}

export interface RunOptions {
  connection: ClientConfig;
  migrationsDir: string;
  manifestPath: string;
  log?: (line: string) => void;
  /** Solo para los tests: se llama justo antes del COMMIT de cada transacción. */
  beforeCommit?: (step: string, client: Client) => Promise<void>;
}

export interface RunResult {
  mode: 'fresh' | 'adopted' | 'existing';
  applied: string[];
}

export class MigrationError extends Error {}

/**
 * Lo que el ejecutor deja ver de un error (spec B 3.7). El texto de MigrationError lo compone él
 * con nombres de fichero, versiones y objetos del esquema. De cualquier otro error (pg, ficheros)
 * solo salen la categoría y el código: su mensaje puede llevar valores de datos o de conexión.
 */
export function describeMigrationFailure(error: unknown): string {
  if (error instanceof MigrationError) {
    return error.message;
  }
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  const suffix =
    typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code) ? `, código ${code}` : '';
  return `Error (${classifyDbFailure(error)}${suffix})`;
}

/**
 * Si la conexión se corta, la consulta en curso, o la siguiente, falla y ese error es el que
 * sale. pg además emite el corte como evento `error`, también con el cliente ocioso; sin
 * manejador, Node lo imprimiría entero, mensaje y detalle incluidos.
 */
export function reportConnectionLoss(client: Client, log: (line: string) => void): void {
  client.on('error', error => log(`Conexión perdida: ${describeMigrationFailure(error)}`));
}

export function loadMigrations(dir: string): MigrationFile[] {
  const files = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .sort();
  const seen = new Set<string>();
  return files.map(file => {
    const m = FILE_PATTERN.exec(file);
    if (!m) {
      throw new MigrationError(`Nombre de migración no válido: ${file} (NNN_nombre.sql)`);
    }
    if (seen.has(m[1])) {
      throw new MigrationError(`Versión repetida: ${m[1]}`);
    }
    seen.add(m[1]);
    const raw = fs.readFileSync(path.join(dir, file));
    return {
      version: m[1],
      name: m[2],
      file,
      sql: raw.toString('utf8'),
      checksum: crypto.createHash('sha256').update(raw).digest('hex'),
    };
  });
}

/**
 * Comprueba, antes de tocar nada, que los ficheros que se van a ejecutar no traen control de
 * transacción propio (spec A 3.1). 001 a 003 nunca se ejecutan: los cubre 000.
 */
function assertNoTransactionControl(files: MigrationFile[]): void {
  for (const f of files) {
    const found = findTransactionControl(f.sql);
    if (found.length > 0) {
      throw new MigrationError(
        `${f.file} trae control de transacción propio (${found.join(', ')}); ` +
          'el ejecutor envuelve cada fichero en su transacción'
      );
    }
  }
}

async function ledgerExists(client: Client): Promise<boolean> {
  const { rows } = await client.query(`SELECT to_regclass('public.${LEDGER_TABLE}') AS t`);
  return rows[0].t !== null;
}

const CREATE_LEDGER = `CREATE TABLE ${LEDGER_TABLE} (
  version text PRIMARY KEY,
  name text NOT NULL,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

async function record(client: Client, f: MigrationFile): Promise<void> {
  await client.query(`INSERT INTO ${LEDGER_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`, [
    f.version,
    f.name,
    f.checksum,
  ]);
}

/**
 * Segunda defensa (spec A 3.1): un valor fijado con SET LOCAL al empezar la transacción tiene
 * que seguir ahí al terminar; si no, algo cerró la transacción por el camino.
 */
async function setMarker(client: Client): Promise<string> {
  const token = crypto.randomBytes(8).toString('hex');
  await client.query(`SET LOCAL olympus.migration_marker = '${token}'`);
  return token;
}

async function assertMarker(client: Client, token: string, step: string): Promise<void> {
  const { rows } = await client.query(
    "SELECT current_setting('olympus.migration_marker', true) AS marker"
  );
  if (rows[0].marker !== token) {
    throw new MigrationError(
      `${step} cerró la transacción por su cuenta; no se anota y se detiene ` +
        '(lo que ejecutó hasta ahí puede haber quedado hecho)'
    );
  }
}

/** Lo que hace una transacción del ejecutor: un fichero (o nada, al adoptar) y sus anotaciones. */
interface Step {
  sql?: string;
  createLedger?: boolean;
  record: MigrationFile[];
}

/**
 * Una transacción: ejecuta el fichero, mira el marcador y solo entonces crea el registro y anota.
 * El orden importa: si el fichero cerró la transacción, lo que viniera después se confirmaría
 * por su cuenta y el ROLLBACK ya no lo quitaría.
 */
async function inTransaction(
  client: Client,
  name: string,
  options: RunOptions,
  step: Step
): Promise<void> {
  await client.query('BEGIN');
  try {
    // El análisis lee las cadenas como con standard_conforming_strings en on (\ no escapa en
    // '...'). Un fichero anterior, la base o el rol pueden dejarlo en off, y entonces PostgreSQL
    // leería otras sentencias que las analizadas. Una consulta se lee entera antes de ejecutarse,
    // así que un SET dentro del fichero no cambia cómo se lee ese mismo fichero.
    await client.query('SET LOCAL standard_conforming_strings = on');
    const token = await setMarker(client);
    if (step.sql !== undefined) {
      await client.query(step.sql);
    }
    await assertMarker(client, token, name);
    if (step.createLedger) {
      await client.query(CREATE_LEDGER);
    }
    for (const f of step.record) {
      await record(client, f);
    }
    await options.beforeCommit?.(name, client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export async function runMigrations(options: RunOptions): Promise<RunResult> {
  const log = options.log ?? (() => undefined);
  const files = loadMigrations(options.migrationsDir);
  const baseline = files.filter(f => f.version <= BASELINE_LAST);
  if (baseline.map(f => f.version).join() !== '000,001,002,003') {
    throw new MigrationError('Faltan ficheros del esquema base (000 a 003)');
  }
  const later = files.filter(f => f.version > BASELINE_LAST);

  const client = new Client(options.connection);
  reportConnectionLoss(client, log);
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    let mode: RunResult['mode'] = 'existing';

    if (!(await ledgerExists(client))) {
      const current = await readManifest(client);
      if (isEmptyManifest(current)) {
        assertNoTransactionControl([baseline[0], ...later]);
        await inTransaction(client, baseline[0].file, options, {
          sql: baseline[0].sql,
          createLedger: true,
          record: baseline,
        });
        log(`Base vacía: aplicado ${baseline[0].file}; 000 a ${BASELINE_LAST} anotadas`);
        mode = 'fresh';
      } else {
        const expected: SchemaManifest = JSON.parse(fs.readFileSync(options.manifestPath, 'utf8'));
        const differences = diffManifests(expected, current);
        if (differences.length > 0) {
          throw new MigrationError(
            'El esquema no coincide con 000 a 003; no se adopta ni se anota nada:\n  ' +
              differences.join('\n  ')
          );
        }
        await inTransaction(client, 'adopción', options, { createLedger: true, record: baseline });
        log(`Esquema existente adoptado: 000 a ${BASELINE_LAST} anotadas como base`);
        mode = 'adopted';
      }
    }

    const { rows } = await client.query(`SELECT version, checksum FROM ${LEDGER_TABLE}`);
    const applied = new Map<string, string>(rows.map(r => [r.version, r.checksum]));
    for (const f of files) {
      const checksum = applied.get(f.version);
      if (checksum !== undefined && checksum !== f.checksum) {
        throw new MigrationError(`${f.file} cambió después de aplicarse (checksum distinto)`);
      }
    }
    for (const version of applied.keys()) {
      if (!files.some(f => f.version === version)) {
        throw new MigrationError(`La versión ${version} está anotada y su fichero no existe`);
      }
    }
    const pending = files.filter(f => !applied.has(f.version));
    if (pending.some(f => f.version <= BASELINE_LAST)) {
      throw new MigrationError('El registro no tiene todas las versiones de 000 a 003');
    }
    const lastApplied = [...applied.keys()].sort().pop() ?? '';
    if (pending.some(f => f.version < lastApplied)) {
      throw new MigrationError(`Hay migraciones pendientes anteriores a ${lastApplied}`);
    }
    assertNoTransactionControl(pending);

    for (const f of pending) {
      await inTransaction(client, f.file, options, { sql: f.sql, record: [f] });
      log(`Aplicada ${f.file}`);
    }
    return { mode, applied: pending.map(f => f.version) };
  } finally {
    await client
      .query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
      .catch(() => undefined);
    await client.end();
  }
}
