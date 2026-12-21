import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { Client } from 'pg';
import {
  createTestDb,
  createEmptyDb,
  migrationsWith,
  TestDb,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
} from '../helpers/testDb';
import { loadMigrations, runMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport, runPreflight } from '../../scripts/preflightB';
import { runBackfill } from '../../attachments/backfill';
import { synthetic } from '../helpers/syntheticImages';
import sharp from 'sharp';
import { Decision, objectDecisionId } from '../../attachments/decisions';
import { scanInventory } from '../../attachments/inventory';
let db: TestDb, root: string;
const budget = { maxBytes: 1000000000, reserveBytes: 0, backupSameDevice: false, backupDbBytes: 0 };
const inspect = (decisions: Decision[] = [], configured: typeof budget | null = budget) =>
  inspectPreflight(
    new Client(db.connection),
    JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')),
    loadMigrations(MIGRATIONS_DIR),
    [],
    { root, budget: configured, decisions }
  );
beforeEach(async () => {
  db = await createTestDb();
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'b10-report-'));
  await fsp.mkdir(path.join(root, 'note-images'));
});
afterEach(async () => {
  await db.drop();
  await fsp.rm(root, { recursive: true, force: true });
  jest.restoreAllMocks();
});
it('cuenta duplicados, ausentes y huérfanos sin emitir señuelos ni cambiar BD o disco', async () => {
  const bytes = await synthetic('png');
  await fsp.writeFile(path.join(root, 'note-images', 'SEÑUELO.png'), bytes);
  await fsp.writeFile(path.join(root, 'note-images', 'orphan.png'), bytes);
  const user = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','SEÑUELO') RETURNING id"
    )
  ).rows[0].id;
  await db.pool.query(
    "INSERT INTO notes(user_id,title,images) VALUES($1,'SEÑUELO',ARRAY['/note-images/orphan.png','/note-images/orphan.png','/note-images/missing.png'])",
    [user]
  );
  const before = (await db.pool.query('SELECT * FROM notes')).rows;
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    local_presentes: 2,
    local_ausentes: 1,
    repeticiones_mismo_elemento: 1,
    archivos_sin_referencia: 1,
    archivos_duplicados: 1,
  });
  expect((await db.pool.query('SELECT * FROM notes')).rows).toEqual(before);
  expect(await fsp.readFile(path.join(root, 'note-images', 'SEÑUELO.png'))).toEqual(bytes);
  const out = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await runPreflight(async () => r)).toBe(2);
  for (const secret of ['SEÑUELO', root, user, 'ana@example.test', 'orphan.png']) {
    expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(secret);
  }
});
it('cuenta estados y asociaciones sin marcar publicable un original', async () => {
  await fsp.writeFile(path.join(root, 'note-images', 'a.png'), await synthetic('png'));
  const user = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id"
    )
  ).rows[0].id;
  await db.pool.query(
    "INSERT INTO notes(user_id,title,images) VALUES($1,'sintética',ARRAY['/note-images/a.png'])",
    [user]
  );
  await runBackfill(db.pool, root, [], budget, () => new Date(1000));
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    adjuntos_pending: 1,
    adjuntos_active: 0,
    adjuntos_publicables_sin_recodificar: 0,
    adjuntos_asociaciones_personales: 1,
    adjuntos_diferencias_cuota: 0,
  });
  expect(r.metricas).toMatchObject({
    adjuntos_reservas_vigentes: 0,
    adjuntos_reservas_vencidas: 0,
    adjuntos_trabajos_pendientes: 0,
    adjuntos_trabajos_arrendados: 0,
    adjuntos_trabajos_reintentables: 0,
    adjuntos_trabajos_terminados: 0,
    adjuntos_trabajos_sin_avance: 0,
  });
  expect(encodeReport(r)).not.toContain(user);
  const previous = await createEmptyDb();
  const migrationsDir = migrationsWith({});
  try {
    await fsp.unlink(path.join(migrationsDir, '008_reservas_y_borrado_adjuntos.sql'));
    await fsp.unlink(path.join(migrationsDir, '009_propiedad_grupos.sql'));
    await fsp.unlink(path.join(migrationsDir, '010_invitaciones_grupos.sql'));
    await fsp.unlink(path.join(migrationsDir, '011_retirada_tokens_heredados.sql'));
    await runMigrations({
      connection: previous.connection,
      migrationsDir,
      manifestPath: MANIFEST_PATH,
    });
    const before008 = await inspectPreflight(
      new Client(previous.connection),
      JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')),
      loadMigrations(MIGRATIONS_DIR),
      [],
      { root, budget }
    );
    for (const key of [
      'adjuntos_reservas_vigentes',
      'adjuntos_reservas_vencidas',
      'adjuntos_trabajos_pendientes',
      'adjuntos_trabajos_arrendados',
      'adjuntos_trabajos_reintentables',
      'adjuntos_trabajos_terminados',
      'adjuntos_trabajos_sin_avance',
    ]) {
      expect(before008.metricas[key]).toBe('no_aplicable_tabla_ausente');
    }
  } finally {
    await previous.drop();
    await fsp.rm(migrationsDir, { recursive: true, force: true });
  }
});
it('fallo de disco y entradas inseguras bloquean con salida cerrada', async () => {
  await fsp.symlink('/SEÑUELO', path.join(root, 'note-images', 'escape.png'));
  let r = await inspect();
  expect(r.metricas.enlaces_simbolicos).toBe(1);
  expect(r.resultado).toBe('bloqueado_datos');
  await fsp.rm(root, { recursive: true, force: true });
  r = await inspect();
  expect(r.metricas.errores_disco).toBe(1);
  expect(r.resultado).toBe('incompleto');
  expect(encodeReport(r)).not.toContain('SEÑUELO');
});
it('una imagen sana de más de 24 MP bloquea por datos y no por decodificador', async () => {
  const buffer = await sharp({
    create: { width: 5000, height: 5000, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer();
  await fsp.writeFile(path.join(root, 'note-images', 'large.png'), buffer);
  const r = await inspect();
  expect(r.resultado).toBe('bloqueado_datos');
  expect(r.metricas).toMatchObject({
    objetos_png: 1,
    objetos_mayores_24mp: 1,
    objetos_limite_recursos: 0,
    errores_decodificador: 0,
  });
});
it('sin presupuesto el inventario completo queda bloqueado por capacidad', async () => {
  const r = await inspect([], null);
  expect(r.resultado).toBe('bloqueado_capacidad');
  expect(r.metricas).toMatchObject({
    presupuesto_configurado: 0,
    presupuesto_bytes: 'no_medido',
    bytes_margen_operativo: 'no_medido',
    bytes_copia_mismo_dispositivo: 'no_medido',
    capacidad_insuficiente: 'no_medido',
  });
  expect(r.metricas.capacidad_bytes_libres).toBeGreaterThan(0);
});
it.each(['referencia', 'objeto'] as const)(
  'cuenta cuarentena decidida por %s sin ocultar bytes ni publicar',
  async tipo => {
    let id: string;
    if (tipo === 'referencia') {
      const user = (
        await db.pool.query(
          "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id"
        )
      ).rows[0].id;
      const note = (
        await db.pool.query(
          "INSERT INTO notes(user_id,title,images) VALUES($1,'sintética',ARRAY['/note-images/missing.png']) RETURNING id",
          [user]
        )
      ).rows[0].id;
      id = 'notas:' + note + ':0';
    } else {
      await fsp.writeFile(path.join(root, 'note-images', 'SEÑUELO.png'), 'corrupto');
      id = objectDecisionId((await scanInventory(root, [], [])).objects[0]);
    }
    expect((await inspect()).resultado).toBe('bloqueado_datos');
    const decisions: Decision[] = [{ tipo, id, accion: 'cuarentena' }];
    const preview = await inspect(decisions);
    expect(preview.resultado).toBe('apto');
    expect(preview.metricas.cuarentena_decidida_objetos).toBe(1);
    expect(preview.metricas.adjuntos_decisiones_aplicadas).toBe(0);
    const bytes = preview.metricas.bytes_originales_necesarios;
    await runBackfill(
      db.pool,
      root,
      [],
      budget,
      () => new Date(1000),
      async () => {},
      decisions
    );
    const r = await inspect();
    expect(r.resultado).toBe('apto');
    expect(r.metricas).toMatchObject({
      cuarentena_decidida_objetos: 1,
      adjuntos_decisiones_aplicadas: 1,
      adjuntos_active: 0,
      bytes_originales_necesarios: bytes,
    });
    expect(encodeReport(r)).not.toContain(id);
    expect(encodeReport(r)).not.toContain('SEÑUELO.png');
  }
);
it('una decisión parcial u otro objeto sin decidir siguen bloqueando', async () => {
  await fsp.writeFile(path.join(root, 'note-images', 'a.png'), 'corrupto');
  const user = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id"
    )
  ).rows[0].id;
  const notes = (
    await db.pool.query(
      "INSERT INTO notes(user_id,title,images) VALUES($1,'una',ARRAY['/note-images/a.png']),($1,'dos',ARRAY['/note-images/a.png']) RETURNING id",
      [user]
    )
  ).rows;
  const decisions: Decision[] = notes.map(n => ({
    tipo: 'referencia',
    id: 'notas:' + n.id + ':0',
    accion: 'cuarentena',
  }));
  const partial = await inspect(decisions.slice(0, 1));
  expect(partial.resultado).toBe('bloqueado_datos');
  expect(partial.metricas.decisiones_parciales).toBe(1);
  expect((await inspect(decisions)).resultado).toBe('apto');
  await fsp.writeFile(path.join(root, 'note-images', 'undecided.png'), 'corrupto');
  const unresolved = await inspect(decisions);
  expect(unresolved.resultado).toBe('bloqueado_datos');
  expect(unresolved.metricas.cuarentena_decidida_objetos).toBe(1);
  expect(unresolved.metricas.adjuntos_anomalias_sin_decidir).toBeGreaterThan(0);
});
