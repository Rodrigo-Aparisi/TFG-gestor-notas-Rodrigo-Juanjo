import { postflightKeys, postflightMetrics, storedReferences } from './postflightMetrics';
import { legacyMetricTables, retiredObject } from './legacyPreflightMetrics';
import { getUploadsDir } from '../config/uploads';
import { readLegacyRefs, scanInventory, managedStoragePaths } from '../attachments/inventory';
import {
  attachmentMetricKeys,
  attachmentMetrics,
  postKeys,
  registryMetrics,
} from '../attachments/metrics';
import { Budget, readBudget } from '../attachments/budget';
import {
  Decision,
  decisionsArgument,
  readDecisions,
  persistedDecisions,
  mergeDecisions,
  selectDecisions,
} from '../attachments/decisions';
import fs from 'fs';
import path from 'path';
import { Client, ClientBase } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { loadMigrations, MigrationFile } from '../migrator/runner';
import { readManifest, SchemaManifest } from '../migrator/manifest';
import {
  metricSql,
  resetMetricTables,
  invitationMetricTables,
  referenceCategories,
  classifyReference,
  emailPattern,
} from './preflightMetrics';

type Value =
  | number
  | 'no_medido'
  | 'no_aplicable_tabla_ausente'
  | 'no_aplicable_retirado'
  | 'no_aplicable_modo_previo';
export function emptyReport(mode: 'previo' | 'posterior' = 'previo') {
  const metricas: Record<string, Value> = {};
  for (const key of [...Object.keys(metricSql), ...attachmentMetricKeys, ...postKeys]) {
    metricas[key] = 'no_medido';
  }
  for (const key of postflightKeys) {
    metricas[key] = mode === 'previo' ? 'no_aplicable_modo_previo' : 'no_medido';
  }
  return { version: 1, modo: mode, resultado: 'incompleto', metricas };
}
type Report = ReturnType<typeof emptyReport>;
export function encodeReport(report: Report): string {
  const template = emptyReport(report.modo);
  if (
    Object.keys(report).sort().join() !== 'metricas,modo,resultado,version' ||
    report.version !== 1 ||
    !['previo', 'posterior'].includes(report.modo) ||
    !['apto', 'bloqueado_datos', 'bloqueado_capacidad', 'incompleto'].includes(report.resultado) ||
    Object.keys(report.metricas).join() !== Object.keys(template.metricas).join()
  ) {
    throw new Error('informe_invalido');
  }
  for (const [key, value] of Object.entries(report.metricas)) {
    const absent =
      Object.prototype.hasOwnProperty.call(resetMetricTables, key) ||
      Object.prototype.hasOwnProperty.call(invitationMetricTables, key) ||
      postKeys.includes(key as (typeof postKeys)[number]);
    const valid =
      value === 'no_medido' ||
      (absent && value === 'no_aplicable_tabla_ausente') ||
      (key in legacyMetricTables && value === 'no_aplicable_retirado') ||
      (report.modo === 'previo' &&
        postflightKeys.includes(key) &&
        value === 'no_aplicable_modo_previo') ||
      (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
    if (!valid) {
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
  origins: string[],
  attachments?: {
    root: string;
    budget: Budget | null;
    timeoutMs?: number;
    clock?: () => number;
    decisions?: Decision[];
  },
  mode: 'previo' | 'posterior' = 'previo'
): Promise<Report> {
  const report = emptyReport(mode);
  let failed = false;
  const now = attachments?.clock ?? Date.now;
  const timeout = attachments?.timeoutMs ?? 30000;
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 3600000) {
    throw new Error('limite_invalido');
  }
  const deadline = now() + timeout;
  client.on('error', () => {
    failed = true;
  });
  const timer = setTimeout(() => {
    failed = true;
    void client.end().catch(() => undefined);
  }, timeout);
  const q = async (sql: string, values: unknown[] = []) => {
    if (failed || now() >= deadline) {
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
    const hasLedger = Boolean(
      (await q("SELECT to_regclass('public.schema_migrations') AS t")).rows[0]?.t
    );
    const retired =
      hasLedger && (await q("SELECT 1 FROM schema_migrations WHERE version='011'")).rowCount === 1;
    if (mode === 'posterior') {
      if (!attachments) {
        throw new Error('disco_requerido');
      }
      Object.assign(
        report.metricas,
        await postflightMetrics({ query: q } as unknown as ClientBase, attachments.decisions || [])
      );
      if (report.metricas.post_tablas_ausentes !== 0 || !retired) {
        throw new Error('esquema_posterior_incompleto');
      }
    }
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
        if (retired && retiredObject(key, expected[section][key])) {
          continue;
        }
        // La 016 quita este índice porque su restricción UNIQUE ya crea otro sobre la misma columna.
        if (
          key === 'idx_reminder_recurrence_reminder_id' &&
          'reminder_recurrence_reminder_id_key' in actual.indexes
        ) {
          continue;
        }
        if (!(key in actual[section])) {
          absent++;
        }
      }
    }
    for (const [table, columns] of Object.entries(expected.tables)) {
      if (
        retired &&
        ['refresh_tokens', 'revoked_tokens', 'password_reset_tokens'].includes(table)
      ) {
        continue;
      }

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
      if (retired && key in legacyMetricTables) {
        report.metricas[key] = 'no_aplicable_retirado';
        continue;
      }

      const resetTable = resetMetricTables[key] ?? invitationMetricTables[key];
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
    if (attachments) {
      let keepalive: ReturnType<typeof setInterval> | undefined;
      let phase: 'db' | 'disk' = 'db';
      try {
        const references =
          mode === 'posterior'
            ? await storedReferences({ query: q } as unknown as ClientBase)
            : await readLegacyRefs({ query: q } as unknown as ClientBase);

        const decisions = mergeDecisions(
          await persistedDecisions({ query: q } as unknown as ClientBase),
          attachments.decisions || []
        );
        keepalive = setInterval(() => {
          void q('SELECT 1').catch(() => {
            failed = true;
          });
        }, 1000);
        phase = 'disk';
        const inventory = await scanInventory(
          attachments.root,
          references,
          origins,
          () => failed || now() >= deadline,
          await managedStoragePaths({ query: q } as unknown as ClientBase)
        );
        const selection = selectDecisions(inventory, decisions);
        Object.assign(
          report.metricas,
          attachmentMetrics(
            inventory,
            attachments.budget,
            Number(report.metricas.usuarios),
            Number(report.metricas.grupos),
            selection
          )
        );
        report.metricas.errores_decodificador = inventory.objects.filter(
          o => !selection.approved.has(o.physicalId) && o.inspection?.category === 'limite_recursos'
        ).length;
        phase = 'db';
        Object.assign(
          report.metricas,
          await registryMetrics(
            { query: q } as unknown as ClientBase,
            attachments.root,
            selection.approved,
            () => {
              if (failed || now() >= deadline) {
                throw new Error('limite');
              }
            },
            new Date(now())
          )
        );
      } catch {
        if (phase === 'db') {
          report.metricas.errores_bd = 1;
        } else {
          report.metricas.errores_disco = 1;
        }
      } finally {
        if (keepalive) {
          clearInterval(keepalive);
        }
      }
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
  if (attachments) {
    const m = report.metricas;
    const positive = (keys: string[]) =>
      keys.some(k => typeof m[k] === 'number' && Number(m[k]) > 0);
    const dataBlock = [
      'checksums_inesperados',
      'objetos_ausentes',
      'nombres_minusculas_clases',
      'nombres_recortados_clases',
      'nombres_vacios',
      'nombres_invalidos',
      'correos_clases',
      'correos_vacios',
      'correos_invalidos',
      'concesiones_can_edit_nulo',
      'concesiones_include_images_nulo',
      'notas_estado_nulo',
      'activas_con_fecha',
      'papelera_sin_fecha',
      'grupos_rol_propietario_incorrecto',
      'grupos_cero_owner',
      'grupos_varios_owner',
      'grupos_owner_ajeno',
      ...Object.keys(metricSql).filter(k =>
        /invalido|distinto|duplicados|ambiguos|sin_membresia|sin_propietario|varios_propietarios/.test(
          k
        )
      ),
      'adjuntos_anomalias_sin_decidir',
      'decisiones_parciales',
      'adjuntos_asociaciones_invalidas',
      'adjuntos_activos_ausentes',
      'adjuntos_publicables_sin_recodificar',
      'adjuntos_diferencias_cuota',
      'adjuntos_historicos_pendientes',
      ...(mode === 'posterior'
        ? [
            'post_tablas_ausentes',
            'post_decisiones_no_aplicadas',
            'post_cuarentenas_inconsistentes',
            'adjuntos_filas_almacenamiento_antiguo',
            'adjuntos_reservas_vencidas',
            'adjuntos_trabajos_sin_avance',
          ]
        : []),
    ];
    const budgetKeys = new Set([
      'presupuesto_bytes',
      'bytes_margen_operativo',
      'bytes_copia_mismo_dispositivo',
      'capacidad_insuficiente',
    ]);
    const incomplete =
      positive([
        'errores_bd',
        'errores_disco',
        'errores_decodificador',
        'lecturas_fallidas_sin_decidir',
      ]) ||
      Object.entries(m).some(
        ([key, value]) =>
          value === 'no_medido' && !(m.presupuesto_configurado === 0 && budgetKeys.has(key))
      ) ||
      (mode === 'posterior' &&
        Object.entries(m).some(
          ([key, value]) =>
            value === 'no_aplicable_tabla_ausente' ||
            (value === 'no_aplicable_retirado' && !(key in legacyMetricTables))
        ));
    report.resultado = incomplete
      ? 'incompleto'
      : positive(dataBlock)
        ? 'bloqueado_datos'
        : m.presupuesto_configurado !== 1 || positive(['capacidad_insuficiente'])
          ? 'bloqueado_capacidad'
          : 'apto';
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
  if (report.resultado === 'apto') {
    return 0;
  }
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
    let budget: Budget | null = null;
    try {
      budget = readBudget(process.env);
    } catch {
      budget = null;
    }
    const decisions = await readDecisions(decisionsArgument(process.argv.slice(2)));
    return inspectPreflight(
      new Client({
        ...config,
        connectionTimeoutMillis: 2000,
        statement_timeout: 3000,
        query_timeout: 4000,
      }),
      JSON.parse(fs.readFileSync(path.join(dir, 'baseline-manifest.json'), 'utf8')),
      loadMigrations(dir),
      origins,
      {
        root: getUploadsDir(),
        budget,
        decisions,
        timeoutMs: process.env.B_PREFLIGHT_SCAN_TIMEOUT_MS
          ? Number(process.env.B_PREFLIGHT_SCAN_TIMEOUT_MS)
          : 30000,
      }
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
