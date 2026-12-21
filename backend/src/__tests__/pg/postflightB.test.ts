import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { Client } from 'pg';
import { createTestDb, TestDb, MANIFEST_PATH, MIGRATIONS_DIR } from '../helpers/testDb';
import { loadMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport } from '../../scripts/preflightB';
import { postKeys } from '../../attachments/metrics';
import { postflightKeys, requiredPostTables } from '../../scripts/postflightMetrics';
import { runBackfill } from '../../attachments/backfill';
import { scanInventory } from '../../attachments/inventory';
import { Decision, objectDecisionId } from '../../attachments/decisions';
import { finalizeLegacy } from '../../scripts/finalizeB';
let db: TestDb, root: string;
const budget = { maxBytes: 1000000000, reserveBytes: 0, backupSameDevice: false, backupDbBytes: 0 };
const inspect = (decisions: Decision[] = []) =>
  inspectPreflight(
    new Client(db.connection),
    JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')),
    loadMigrations(MIGRATIONS_DIR),
    [],
    { root, budget, decisions },
    'posterior'
  );
beforeEach(async () => {
  db = await createTestDb();
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'b15-post-'));
  await fsp.mkdir(path.join(root, 'note-images'));
});
afterEach(async () => {
  await db.drop();
  await fsp.rm(root, { recursive: true, force: true });
});
it('posterior mide todas las postKeys y es apto en una instalación vacía completa', async () => {
  const r = await inspect();
  expect(r.modo).toBe('posterior');
  expect(r.resultado).toBe('apto');
  for (const k of [...postKeys, ...postflightKeys]) {
    expect(typeof r.metricas[k]).toBe('number');
  }
  for (const state of ['pendiente', 'aceptada', 'rechazada', 'revocada', 'vencida']) {
    expect(r.metricas['invitaciones_' + state]).toBe(0);
  }
  expect(r.metricas.reset_digests_vigentes).toBe(0);
  expect(r.metricas.reset_vigentes).toBe('no_aplicable_retirado');
});
it('ninguna tabla requerida ausente se acepta como no aplicable', async () => {
  for (const table of requiredPostTables) {
    await db.pool.query('ALTER TABLE ' + table + ' RENAME TO b15_missing');
    try {
      const r = await inspect();
      expect(r.resultado).toBe('incompleto');
      expect(r.metricas.post_tablas_ausentes).toBe(1);
    } finally {
      await db.pool.query('ALTER TABLE b15_missing RENAME TO ' + table);
    }
  }
});
it('cuarentena proyectada no basta y la aplicada exige razón, estado y ausencia de asociaciones', async () => {
  await fsp.writeFile(path.join(root, 'note-images', 'SENUELO.png'), 'corrupto');
  const d: Decision[] = [
    {
      tipo: 'objeto',
      id: objectDecisionId((await scanInventory(root, [], [])).objects[0]),
      accion: 'cuarentena',
    },
  ];
  const before = await inspect(d);
  expect(before.resultado).not.toBe('apto');
  expect(before.metricas.post_decisiones_no_aplicadas).toBe(1);
  await runBackfill(
    db.pool,
    root,
    [],
    budget,
    () => new Date(),
    async () => {},
    d
  );
  const good = await inspect(d);
  expect(good.resultado).toBe('apto');
  expect(good.metricas.post_cuarentenas_inconsistentes).toBe(0);
  await db.pool.query("UPDATE attachment_inventory SET reason='datos_no_admitidos'");
  const bad = await inspect(d);
  expect(bad.resultado).toBe('bloqueado_datos');
  expect(bad.metricas.post_cuarentenas_inconsistentes).toBe(1);
  expect(encodeReport(bad)).not.toMatch(/SENUELO|\.png|(?<![_a-z])corrupto/);
  expect(encodeReport(bad)).not.toContain(d[0].id);
});
it('finalizar exige reconciliación, invalida credenciales y vacía solo referencias históricas resueltas', async () => {
  const u = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Cuenta','cuenta@example.test','x') RETURNING id"
    )
  ).rows[0].id;
  const n = (
    await db.pool.query(
      "INSERT INTO notes(user_id,title,images) VALUES($1,'SENUELO',ARRAY['/note-images/missing.png']) RETURNING id",
      [u]
    )
  ).rows[0].id;
  await expect(finalizeLegacy(db.pool)).rejects.toThrow();
  const d: Decision[] = [{ tipo: 'referencia', id: 'notas:' + n + ':0', accion: 'cuarentena' }];
  await runBackfill(
    db.pool,
    root,
    [],
    budget,
    () => new Date(),
    async () => {},
    d
  );
  expect((await inspect(d)).resultado).toBe('bloqueado_datos');
  await finalizeLegacy(db.pool);
  const r = await inspect(d);
  expect(r.resultado).toBe('apto');
  expect(r.metricas.adjuntos_filas_almacenamiento_antiguo).toBe(0);
  expect((await db.pool.query('SELECT images FROM notes')).rows[0].images).toEqual([]);
  expect((await db.pool.query('SELECT auth_version FROM users')).rows[0].auth_version).toBe(2);
  expect(
    (await db.pool.query('SELECT count(*)::int n FROM attachment_legacy_refs')).rows[0].n
  ).toBe(1);
  expect(encodeReport(r)).not.toContain(n);
  expect(encodeReport(r)).not.toContain(u);
});
