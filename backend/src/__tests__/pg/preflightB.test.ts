import path from 'path';
import fs from 'fs';
import { Client } from 'pg';
import {
  createEmptyDb,
  migrationsWith,
  applyHistorically,
  withClient,
  EmptyDb,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
} from '../helpers/testDb';
import { loadMigrations, runMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport, runPreflight } from '../../scripts/preflightB';

let db: EmptyDb;
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
beforeEach(async () => {
  db = await createEmptyDb();
  await applyHistorically(db.connection);
});
afterEach(async () => {
  await db.drop();
  jest.restoreAllMocks();
});
const inspect = () =>
  inspectPreflight(
    new Client({ ...db.connection, statement_timeout: 3000, query_timeout: 4000 }),
    manifest,
    loadMigrations(MIGRATIONS_DIR),
    ['https://app.example.test']
  );

it('cuenta colisiones, vacíos, política y señuelos sin modificar filas', async () => {
  await withClient(db.connection, c =>
    c.query(
      "INSERT INTO users(username,email,password) VALUES ('Ana','A@example.test','SEÑUELO'), ('ana','a@example.test','SEÑUELO'), (' ana ',' a@example.test ','SEÑUELO'), (' ',' ','SEÑUELO'), ('éva','invalido','SEÑUELO')"
    )
  );
  const before = await withClient(db.connection, c => c.query('SELECT * FROM users ORDER BY id'));
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    usuarios: 5,
    nombres_minusculas_clases: 1,
    nombres_minusculas_cuentas: 2,
    nombres_recortados_clases: 1,
    nombres_recortados_cuentas: 3,
    nombres_vacios: 1,
    nombres_espacios: 2,
    nombres_invalidos: 2,
    correos_clases: 1,
    correos_cuentas: 3,
    correos_vacios: 1,
    correos_espacios: 2,
    correos_invalidos: 2,
    migraciones: 0,
  });
  const after = await withClient(db.connection, c => c.query('SELECT * FROM users ORDER BY id'));
  expect(after.rows).toEqual(before.rows);
  const out = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await runPreflight(async () => r)).toBe(2);
  for (const secret of ['SEÑUELO', 'example.test', 'éva']) {
    expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(secret);
  }
});

it('cuenta anomalías de relaciones sin seleccionar contenido ni tokens', async () => {
  await withClient(db.connection, async c => {
    const { rows } = await c.query(
      "INSERT INTO users(username,email,password) VALUES ('uno','uno@example.test','x'),('dos','dos@example.test','x') RETURNING id"
    );
    const a = rows[0].id,
      b = rows[1].id;
    const note = await c.query(
      "INSERT INTO notes(title,content,user_id,is_deleted) VALUES ('SEÑUELO','SEÑUELO',$1,true) RETURNING id",
      [a]
    );
    await c.query(
      'INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES ($1,$2,$2,null,null)',
      [note.rows[0].id, b]
    );
    await c.query(
      "INSERT INTO password_reset_tokens(user_id,token,expires_at,used) VALUES (null,'SEÑUELO',now(),null)"
    );
  });
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    concesiones_papelera: 1,
    concesiones_propietario_distinto: 1,
    concesiones_propias: 1,
    concesiones_can_edit_nulo: 1,
    concesiones_include_images_nulo: 1,
    papelera_sin_fecha: 1,
    reset_ambiguos: 1,
    reset_usuario_invalido: 1,
  });
  expect(encodeReport(r)).not.toContain('SEÑUELO');
});

it('clasifica referencias sin abrir archivos y mantiene categorías cero', async () => {
  await withClient(db.connection, c =>
    c.query("INSERT INTO notes(title,images) VALUES ('SEÑUELO', $1::text[])", [
      [
        null,
        '',
        '/note-images/a.png',
        'https://app.example.test/uploads/note-images/a.png',
        'https://externo.example.test/a.png',
        'file:///SEÑUELO',
        '/uploads/../SEÑUELO',
        'SEÑUELO',
      ],
    ])
  );
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    notas_referencias: 8,
    notas_arrays_elementos_nulos: 1,
    notas_referencias_vacias: 1,
    notas_relativa_admitida: 1,
    notas_absoluta_admitida: 1,
    notas_absoluta_no_admitida: 1,
    notas_esquema_no_http: 1,
    notas_path_inseguro: 1,
    notas_formato_no_reconocido: 1,
    grupos_referencias: 0,
    perfiles_referencias: 0,
    archivos_regulares_personales: 'no_medido',
  });
  expect(encodeReport(r)).not.toContain('SEÑUELO');
});

it('un esquema incompleto entrega informe incompleto y error agregado', async () => {
  await withClient(db.connection, c =>
    c.query('ALTER TABLE users DROP COLUMN profile_image CASCADE')
  );
  const r = await inspect();
  expect(r.resultado).toBe('incompleto');
  expect(r.metricas.objetos_ausentes).toBeGreaterThan(0);
  expect(r.metricas.errores_bd).toBe(1);
});

it('antes de 006 cuenta todos los estados heredados y distingue la tabla de digests ausente', async () => {
  await withClient(db.connection, async c => {
    const id = (
      await c.query(
        "INSERT INTO users(username,email,password) VALUES('Reset','reset@example.test','SEÑUELO') RETURNING id"
      )
    ).rows[0].id;
    await c.query(
      'ALTER TABLE password_reset_tokens DROP CONSTRAINT password_reset_tokens_user_id_fkey'
    );
    await c.query(
      `INSERT INTO password_reset_tokens(user_id,token,expires_at,used) VALUES
      ($1,'SEÑUELO_vigente',now()+interval '1 hour',false),
      ($1,'SEÑUELO_vencido',now()-interval '1 hour',false),
      ($1,'SEÑUELO_usado',now()+interval '1 hour',true),
      (null,'SEÑUELO_ambiguo',now(),null),
      ('00000000-0000-4000-8000-000000000009','SEÑUELO_huerfano',now()+interval '1 hour',false)`,
      [id]
    );
  });
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    reset_vigentes: 2,
    reset_vencidos: 1,
    reset_usados: 1,
    reset_ambiguos: 1,
    reset_usuario_invalido: 2,
    errores_bd: 0,
  });
  expect(r.metricas.objetos_ausentes).toBeGreaterThan(0);
  for (const key of [
    'reset_digests_vigentes',
    'reset_digests_vencidos',
    'reset_digests_usados',
    'reset_digests_invalidados',
    'reset_digests_ambiguos',
    'reset_digests_usuario_invalido',
  ]) {
    expect(r.metricas[key]).toBe('no_aplicable_tabla_ausente');
  }
  expect(encodeReport(r)).not.toContain('SEÑUELO');
  expect(
    (
      await withClient(db.connection, c =>
        c.query('SELECT count(*)::int n FROM password_reset_tokens')
      )
    ).rows[0].n
  ).toBe(5);
});
it('después de 006 separa digests y legado y solo marca no aplicable la tabla ausente', async () => {
  const prior = migrationsWith({});
  try {
    fs.unlinkSync(path.join(prior, '011_retirada_tokens_heredados.sql'));
    await runMigrations({
      connection: db.connection,
      migrationsDir: prior,
      manifestPath: MANIFEST_PATH,
    });
  } finally {
    fs.rmSync(prior, { recursive: true, force: true });
  }

  await withClient(db.connection, async c => {
    const id = (
      await c.query(
        "INSERT INTO users(username,email,password) VALUES('Reset','reset@example.test','SEÑUELO') RETURNING id"
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at,used_at,invalidated_at) VALUES
      (repeat('1',64),$1,now(),now()+interval '1 hour',null,null),
      (repeat('2',64),$1,now()-interval '2 hours',now()-interval '1 hour',null,null),
      (repeat('3',64),$1,now(),now()+interval '1 hour',now(),now()),
      (repeat('4',64),$1,now(),now()+interval '1 hour',null,now())`,
      [id]
    );
  });
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    reset_vigentes: 0,
    reset_vencidos: 0,
    reset_usados: 0,
    reset_ambiguos: 0,
    reset_usuario_invalido: 0,
    reset_digests_vigentes: 1,
    reset_digests_vencidos: 1,
    reset_digests_usados: 1,
    reset_digests_invalidados: 2,
    reset_digests_ambiguos: 0,
    reset_digests_usuario_invalido: 0,
    errores_bd: 0,
  });
  expect(encodeReport(r)).not.toContain('SEÑUELO');
  expect(encodeReport(r)).not.toContain('1'.repeat(64));
  await withClient(db.connection, c => c.query('DROP TABLE password_reset_tokens'));
  const withoutLegacy = await inspect();
  for (const key of [
    'reset_vigentes',
    'reset_vencidos',
    'reset_usados',
    'reset_ambiguos',
    'reset_usuario_invalido',
  ]) {
    expect(withoutLegacy.metricas[key]).toBe('no_aplicable_tabla_ausente');
  }
  expect(withoutLegacy.metricas.reset_digests_vigentes).toBe(1);
  expect(withoutLegacy.metricas.errores_bd).toBe(0);
  expect(withoutLegacy.metricas.objetos_ausentes).toBeGreaterThan(0);
  expect(withoutLegacy.resultado).toBe('incompleto');
});
