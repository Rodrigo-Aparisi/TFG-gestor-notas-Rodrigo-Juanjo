import { postflightKeys } from '../scripts/postflightMetrics';
import { attachmentMetricKeys, postKeys } from '../attachments/metrics';
import { Client } from 'pg';
import { emptyReport, encodeReport, inspectPreflight, runPreflight } from '../scripts/preflightB';
import { metricSql } from '../scripts/preflightMetrics';

const decoy = 'SEÑUELO_persona@example.test_/privado/token_contenido';
const manifest = {
  extensions: {},
  tables: {},
  tableKinds: {},
  constraints: {},
  indexes: {},
  views: {},
  functions: {},
  triggers: {},
};
function fake(fail?: string) {
  let onError = () => {};
  const query = jest.fn(async (sql: string) => {
    if (sql === fail) {
      throw new Error(decoy);
    }
    if (sql === 'SHOW transaction_read_only') {
      return { rows: [{ transaction_read_only: 'on' }] };
    }
    if (sql.includes("to_regclass('public.schema_migrations')")) {
      return { rows: [{ t: null }] };
    }
    if (sql.startsWith('SELECT count(') || sql.startsWith('SELECT coalesce(sum')) {
      return { rows: [{ n: '0' }] };
    }
    if (sql.startsWith('FETCH')) {
      return { rows: [] };
    }
    return { rows: [] };
  });
  const client = {
    connect: jest.fn(async () => {}),
    end: jest.fn(async () => {}),
    query,
    on: jest.fn((_event: string, fn: () => void) => {
      onError = fn;
    }),
  };
  return { client: client as unknown as Client, query, lose: () => onError() };
}
afterEach(() => jest.restoreAllMocks());

it('el codificador solo emite las claves y categorías cerradas', () => {
  const report = emptyReport();
  expect(Object.keys(report.metricas)).toEqual([
    ...Object.keys(metricSql),
    ...attachmentMetricKeys,
    ...postKeys,
    ...postflightKeys,
  ]);
  for (const [key, value] of Object.entries(report.metricas)) {
    expect(value).toBe(postflightKeys.includes(key) ? 'no_aplicable_modo_previo' : 'no_medido');
  }
  expect(Object.values(emptyReport('posterior').metricas).every(v => v === 'no_medido')).toBe(true);

  expect(JSON.parse(encodeReport(report)).resultado).toBe('incompleto');
  expect(() => encodeReport({ ...report, intruso: decoy } as typeof report)).toThrow(
    'informe_invalido'
  );
  report.metricas.usuarios = decoy as never;
  expect(() => encodeReport(report)).toThrow('informe_invalido');
});

it('abre READ ONLY antes de leer y termina con ROLLBACK y cierre', async () => {
  const { client, query } = fake();
  const timer = jest.spyOn(global, 'setTimeout');
  const report = await inspectPreflight(client, manifest, [], []);
  expect(timer).toHaveBeenCalledWith(expect.any(Function), 30000);
  for (const setting of [
    "SET LOCAL statement_timeout = '3s'",
    "SET LOCAL lock_timeout = '1s'",
    "SET LOCAL idle_in_transaction_session_timeout = '5s'",
    "SET LOCAL work_mem = '4MB'",
  ]) {
    expect(query).toHaveBeenCalledWith(setting, []);
  }
  expect(query.mock.calls[0][0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  expect(query.mock.calls.findIndex(([s]) => s === 'SHOW transaction_read_only')).toBeLessThan(
    query.mock.calls.findIndex(([s]) => s.includes('pg_extension'))
  );
  expect(query.mock.calls[query.mock.calls.length - 1]?.[0]).toBe('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
  expect(report.resultado).toBe('incompleto');
  expect(report.metricas.usuarios).toBe(0);
  expect(report.metricas.errores_bd).toBe(0);
});

it.each([
  'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
  'SHOW transaction_read_only',
  metricSql.usuarios,
])('un fallo en %s no filtra señuelos por stdout ni stderr', async failure => {
  const { client } = fake(failure);
  const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const stderr = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await runPreflight(async () => inspectPreflight(client, manifest, [], []))).toBe(2);
  expect(stdout).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(stdout.mock.calls[0][0])).metricas.errores_bd).toBe(1);
  expect(stderr).toHaveBeenCalledWith('preflight_incompleto');
  expect(JSON.stringify([...stdout.mock.calls, ...stderr.mock.calls])).not.toContain(decoy);
});

it('rechaza una conexión que no confirme READ ONLY', async () => {
  const { client, query } = fake();
  query.mockImplementation(async () => ({ rows: [] }));
  const report = await inspectPreflight(client, manifest, [], []);
  expect(report.metricas.errores_bd).toBe(1);
  expect(report.metricas.usuarios).toBe('no_medido');
});

it('un fallo de configuración o de fichero tampoco sale crudo', async () => {
  const out = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  await runPreflight(async () => {
    throw new Error(decoy);
  });
  expect(JSON.parse(String(out.mock.calls[0][0])).metricas.errores_disco).toBe(1);
  expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(decoy);
});

it('un contador inválido o una referencia fuera de límite hacen fallar cerrado', async () => {
  const { client, query } = fake();
  const original = query.getMockImplementation()!;
  query.mockImplementation(async sql =>
    sql === metricSql.usuarios ? ({ rows: [{ n: decoy }] } as never) : original(sql)
  );
  const report = await inspectPreflight(client, manifest, [], []);
  expect(report.metricas.errores_bd).toBe(1);
  expect(encodeReport(report)).not.toContain(decoy);
  const bounded = fake();
  const regular = bounded.query.getMockImplementation()!;
  bounded.query.mockImplementation(async sql =>
    sql.startsWith('FETCH') ? ({ rows: [{ ref: decoy.repeat(30) }] } as never) : regular(sql)
  );
  const oversized = await inspectPreflight(bounded.client, manifest, [], []);
  expect(oversized.metricas.errores_bd).toBe(1);
  expect(encodeReport(oversized)).not.toContain(decoy);
});

it('solo las métricas de reset declaradas admiten tabla ausente', () => {
  const report = emptyReport();
  report.metricas.reset_vigentes = 'no_aplicable_tabla_ausente' as never;
  report.metricas.reset_digests_vigentes = 'no_aplicable_tabla_ausente' as never;
  expect(() => encodeReport(report)).not.toThrow();
  report.metricas.reset_vigentes = 'no_aplicable_antes_006' as never;
  expect(() => encodeReport(report)).toThrow('informe_invalido');
  report.metricas.reset_vigentes = 'no_aplicable_tabla_ausente' as never;
  report.metricas.usuarios = 'no_aplicable_tabla_ausente' as never;
  expect(() => encodeReport(report)).toThrow('informe_invalido');
});

it('admite solo recuentos o ausencia declarada en los cinco estados de invitación', () => {
  const r = emptyReport();
  for (const s of ['pendiente', 'aceptada', 'rechazada', 'revocada', 'vencida']) {
    expect(r.metricas['invitaciones_' + s]).toBe('no_medido');
    r.metricas['invitaciones_' + s] = 'no_aplicable_tabla_ausente';
  }
  expect(() => encodeReport(r)).not.toThrow();
  (r.metricas as Record<string, unknown>).invitaciones_pendiente = 'SEÑUELO_persona';
  expect(() => encodeReport(r)).toThrow('informe_invalido');
});
