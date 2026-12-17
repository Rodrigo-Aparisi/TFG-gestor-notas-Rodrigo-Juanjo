import fs from 'fs';
import path from 'path';
import { Client, ClientBase } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { loadMigrations, MigrationFile } from '../migrator/runner';
import { readManifest, SchemaManifest } from '../migrator/manifest';
import {
  metricSql,
  resetMetricTables,
  deferredMetrics,
  referenceCategories,
  classifyReference,
  emailPattern,
} from './preflightMetrics';

type Value = number | 'no_medido' | 'pendiente_incremento_10' | 'no_aplicable_tabla_ausente';
export function emptyReport() {
  const metricas: Record<string, Value> = {};
  for (const key of Object.keys(metricSql)) {
    metricas[key] = 'no_medido';
  }
  for (const key of deferredMetrics) {
    metricas[key] = 'pendiente_incremento_10';
  }
  return { version: 1, modo: 'previo', resultado: 'incompleto', metricas };
}
type Report = ReturnType<typeof emptyReport>;
export function encodeReport(report: Report): string {
  const template = emptyReport();
  if (
    Object.keys(report).sort().join() !== 'metricas,modo,resultado,version' ||
    report.version !== 1 ||
    report.modo !== 'previo' ||
    report.resultado !== 'incompleto' ||
    Object.keys(report.metricas).join() !== Object.keys(template.metricas).join()
  ) {
    throw new Error('informe_invalido');
  }
  for (const [key, value] of Object.entries(report.metricas)) {
    if (deferredMetrics.includes(key)) {
      if (value !== 'pendiente_incremento_10') {
        throw new Error('informe_invalido');
      }
    } else if (
      value !== 'no_medido' &&
      !(
        Object.prototype.hasOwnProperty.call(resetMetricTables, key) &&
        value === 'no_aplicable_tabla_ausente'
      ) &&
      !(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
    ) {
      throw new Error('informe_invalido');
    }
  }
  return JSON.stringify(report);
}
function integer(value: unknown): number {
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) {
    throw new Error('contador_invalido');
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new Error('contador_invalido');
  }
  return n;
}
export async function inspectPreflight(
  client: Client,
  expected: SchemaManifest,
  files: MigrationFile[],
  origins: string[]
): Promise<Report> {
  const report = emptyReport();
  let failed = false;
  const deadline = Date.now() + 30000;
  client.on('error', () => {
    failed = true;
  });
  const timer = setTimeout(() => {
    failed = true;
    void client.end().catch(() => undefined);
  }, 30000);
  const q = async (sql: string, values: unknown[] = []) => {
    if (failed || Date.now() >= deadline) {
      throw new Error('limite');
    }
    return client.query(sql, values);
  };
  try {
    await client.connect();
    await q('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await q("SET LOCAL statement_timeout = '3s'");
    await q("SET LOCAL lock_timeout = '1s'");
    await q("SET LOCAL idle_in_transaction_session_timeout = '5s'");
    await q("SET LOCAL work_mem = '4MB'");
    await q('SET LOCAL search_path = public, pg_catalog');
    if ((await q('SHOW transaction_read_only')).rows[0]?.transaction_read_only !== 'on') {
      throw new Error('lectura_no_confirmada');
    }
    report.metricas.errores_bd = 0;
    report.metricas.errores_disco = 0;
    report.metricas.errores_decodificador = 0;
    const actual = await readManifest({ query: q } as unknown as ClientBase);
    let absent = 0;
    for (const section of [
      'extensions',
      'constraints',
      'indexes',
      'views',
      'functions',
      'triggers',
    ] as const) {
      for (const key of Object.keys(expected[section])) {
        if (!(key in actual[section])) {
          absent++;
        }
      }
    }
    for (const [table, columns] of Object.entries(expected.tables)) {
      if (!(table in actual.tables)) {
        absent++;
      }
      for (const column of Object.keys(columns)) {
        if (!(column in (actual.tables[table] || {}))) {
          absent++;
        }
      }
    }
    report.metricas.objetos_ausentes = absent;
    report.metricas.migraciones = 0;
    report.metricas.checksums_inesperados = 0;
    if ((await q("SELECT to_regclass('public.schema_migrations') AS t")).rows[0]?.t) {
      const ledger = await q('SELECT version, checksum FROM schema_migrations LIMIT 1001');
      if (ledger.rows.length > 1000) {
        throw new Error('limite');
      }
      report.metricas.migraciones = ledger.rows.length;
      report.metricas.checksums_inesperados = ledger.rows.filter(
        row => files.find(file => file.version === row.version)?.checksum !== row.checksum
      ).length;
    }
    for (const [key, sql] of Object.entries(metricSql)) {
      const resetTable = resetMetricTables[key];
      if (resetTable && !actual.tables[resetTable]) {
        report.metricas[key] = 'no_aplicable_tabla_ausente';
        continue;
      }
      if (sql) {
        report.metricas[key] = integer(
          (await q(sql, key === 'correos_invalidos' ? [emailPattern] : [])).rows[0]?.n
        );
      }
    }
    let references = 0;
    for (const [source, table, array] of [
      ['notas', 'notes', 'images'],
      ['grupos', 'group_notes', 'images'],
      [
        'perfiles',
        'users',
        'CASE WHEN profile_image IS NULL THEN ARRAY[]::text[] ELSE ARRAY[profile_image] END',
      ],
    ]) {
      for (const category of referenceCategories) {
        report.metricas[source + '_' + category] = 0;
      }
      await q(
        'DECLARE refs NO SCROLL CURSOR FOR SELECT left(r,501) AS ref FROM ' +
          table +
          ', unnest(' +
          array +
          ") r WHERE r IS NOT NULL AND btrim(r)<>''"
      );
      for (;;) {
        const { rows } = await q('FETCH FORWARD 500 FROM refs');
        if (!rows.length) {
          break;
        }
        references += rows.length;
        if (references > 100000) {
          throw new Error('limite');
        }
        for (const row of rows) {
          if (typeof row.ref !== 'string' || row.ref.length > 500) {
            throw new Error('limite');
          }
          const key =
            source +
            '_' +
            classifyReference(row.ref, origins, source as 'notas' | 'grupos' | 'perfiles');
          report.metricas[key] = (report.metricas[key] as number) + 1;
        }
      }
      await q('CLOSE refs');
    }
    if (failed) {
      throw new Error('conexion');
    }
  } catch {
    report.metricas.errores_bd = 1;
  } finally {
    await client.query('ROLLBACK').catch(() => {
      report.metricas.errores_bd = 1;
    });
    await client.end().catch(() => {
      report.metricas.errores_bd = 1;
    });
    clearTimeout(timer);
  }
  return report;
}
export async function runPreflight(work: () => Promise<Report>): Promise<number> {
  let report: Report;
  try {
    report = await work();
  } catch {
    report = emptyReport();
    report.metricas.errores_disco = 1;
  }
  const aggregateLine = encodeReport(report);
  process.stdout.write(aggregateLine + '\n');
  console.error('preflight_incompleto');
  return 2;
}
if (require.main === module) {
  void runPreflight(async () => {
    const dir = path.resolve(__dirname, '../../migrations');
    const config = buildClientConfig();
    const origins = [process.env.API_URL, process.env.APP_URL, process.env.APP_URL_2]
      .filter((value): value is string => Boolean(value))
      .map(value => {
        const url = new URL(value);
        if (!['http:', 'https:'].includes(url.protocol)) {
          throw new Error('configuracion');
        }
        return url.origin;
      });
    if (!origins.length) {
      throw new Error('configuracion');
    }
    return inspectPreflight(
      new Client({
        ...config,
        connectionTimeoutMillis: 2000,
        statement_timeout: 3000,
        query_timeout: 4000,
      }),
      JSON.parse(fs.readFileSync(path.join(dir, 'baseline-manifest.json'), 'utf8')),
      loadMigrations(dir),
      origins
    );
  }).then(
    code => {
      process.exitCode = code;
    },
    () => {
      console.error('preflight_incompleto');
      process.exitCode = 2;
    }
  );
}
