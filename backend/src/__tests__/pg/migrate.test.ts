/**
 * Ejecutor de migraciones contra Postgres real (spec A 3.1). Cada test usa su propia base.
 */
import fs from 'fs';
import path from 'path';
import { ClientConfig } from 'pg';
import { MIGRATION_LOCK_KEY, RunOptions, runMigrations } from '../../migrator/runner';
import { SchemaManifest, diffManifests, readManifest } from '../../migrator/manifest';
import * as sqlStatements from '../../migrator/sqlStatements';
import {
  EmptyDb,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
  applyHistorically,
  createEmptyDb,
  migrationsWith as copyMigrations,
  withClient,
} from '../helpers/testDb';

const ADD_TAGS = 'CREATE TABLE tags (id serial PRIMARY KEY, name text NOT NULL);\n';
const BASELINE = ['000', '001', '002', '003'];
const expected: SchemaManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

/** Versiones anotadas, o null si no hay registro. */
const ledger = (connection: ClientConfig) =>
  withClient(connection, async c => {
    const exists = await c.query("SELECT to_regclass('public.schema_migrations') AS t");
    if (exists.rows[0].t === null) {
      return null;
    }
    const { rows } = await c.query('SELECT version FROM schema_migrations ORDER BY version');
    return rows.map(r => r.version as string);
  });

const manifestOf = (connection: ClientConfig) => withClient(connection, readManifest);
const tablesOf = async (connection: ClientConfig) =>
  Object.keys((await manifestOf(connection)).tables);

const fixtureDirs: string[] = [];
function migrationsWith(extra: Record<string, string>): string {
  const dir = copyMigrations({});
  fixtureDirs.push(dir);
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.sql') && file.slice(0, 3) > '003') {
      fs.unlinkSync(path.join(dir, file));
    }
  }
  for (const [file, sql] of Object.entries(extra)) {
    fs.writeFileSync(path.join(dir, file), sql);
  }
  return dir;
}
const runnerBaselineDir = migrationsWith({});
afterAll(() => {
  for (const dir of fixtureDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const options = (db: EmptyDb, extra: Partial<RunOptions> = {}): RunOptions => ({
  connection: db.connection,
  migrationsDir: runnerBaselineDir,
  manifestPath: MANIFEST_PATH,
  ...extra,
});

let dbs: EmptyDb[] = [];
async function newDb(): Promise<EmptyDb> {
  const db = await createEmptyDb();
  dbs.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(dbs.map(db => db.drop()));
  dbs = [];
});

/** El error con el que se rechaza `promise` (falla el test si no se rechaza). */
const rejection = (promise: Promise<unknown>): Promise<Error> =>
  promise.then(
    () => new Error('no se rechazó'),
    (e: Error) => e
  );

/** 000 con unas columnas de `table` movidas justo detrás de `id`, como las tiene producción. */
function withColumnsFirst(sql: string, table: string, columns: string[]): string {
  const start = sql.indexOf(`CREATE TABLE ${table} (`);
  const end = sql.indexOf(');', start);
  const lines = sql.slice(start, end).split('\n');
  const moved = lines.filter(l => columns.some(c => l.trimStart().startsWith(`${c} `)));
  const rest = lines.filter(l => !moved.includes(l));
  rest.splice(2, 0, ...moved);
  return sql.slice(0, start) + rest.join('\n') + sql.slice(end);
}

describe('empty database', () => {
  it('applies 000, records 000 to 003 and leaves the schema of the manifest', async () => {
    const db = await newDb();
    await expect(runMigrations(options(db))).resolves.toEqual({ mode: 'fresh', applied: [] });
    expect(await ledger(db.connection)).toEqual(BASELINE);
    expect(diffManifests(expected, await manifestOf(db.connection))).toEqual([]);
    const statuses = await withClient(db.connection, c =>
      c.query('SELECT count(*)::int AS n FROM reminder_status')
    );
    expect(statuses.rows[0].n).toBe(3);
  });

  it('an interrupted first transaction leaves nothing, and the repetition succeeds', async () => {
    const db = await newDb();
    const cut = runMigrations(
      options(db, {
        beforeCommit: async (_step, client) => {
          const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
          await withClient(db.connection, c =>
            c.query('SELECT pg_terminate_backend($1)', [rows[0].pid])
          );
        },
      })
    );
    await expect(cut).rejects.toThrow();
    expect(await ledger(db.connection)).toBeNull();
    expect(await tablesOf(db.connection)).toEqual([]);
    await runMigrations(options(db));
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });
});

describe('adoption of an existing database without ledger', () => {
  it('adopts a complete schema (000 to 003 run by hand) without running anything', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    await withClient(db.connection, c =>
      c.query(
        "INSERT INTO users (username, email, password) VALUES ('ana', 'ana@example.test', 'x')"
      )
    );
    await expect(runMigrations(options(db))).resolves.toEqual({ mode: 'adopted', applied: [] });
    expect(await ledger(db.connection)).toEqual(BASELINE);
    const users = await withClient(db.connection, c =>
      c.query('SELECT count(*)::int AS n FROM users')
    );
    expect(users.rows[0].n).toBe(1);
  });

  it('adopts 000 to 003 with CHECK constraints in the form produced by pg_restore', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    // pg_restore reparte el cast del array entre sus elementos al volver a analizar el CHECK.
    await withClient(db.connection, c =>
      c.query(`
        ALTER TABLE group_members
          DROP CONSTRAINT group_members_role_check,
          ADD CONSTRAINT group_members_role_check
          CHECK (((role)::text = ANY (ARRAY[('owner'::character varying)::text,
            ('admin'::character varying)::text, ('member'::character varying)::text])));
        ALTER TABLE reminder_recurrence
          DROP CONSTRAINT reminder_recurrence_frequency_check,
          ADD CONSTRAINT reminder_recurrence_frequency_check
          CHECK (((frequency)::text = ANY (ARRAY[('daily'::character varying)::text,
            ('weekly'::character varying)::text, ('monthly'::character varying)::text,
            ('yearly'::character varying)::text])));
      `)
    );
    const restored = await manifestOf(db.connection);
    expect(restored.constraints['group_members.group_members_role_check']).not.toBe(
      expected.constraints['group_members.group_members_role_check']
    );
    expect(
      restored.constraints['reminder_recurrence.reminder_recurrence_frequency_check']
    ).not.toBe(expected.constraints['reminder_recurrence.reminder_recurrence_frequency_check']);
    expect(diffManifests(expected, restored)).toEqual([]);
    expect(diffManifests(restored, expected)).toEqual([]);
    await expect(runMigrations(options(db))).resolves.toEqual({ mode: 'adopted', applied: [] });
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });

  it('ignores the order of the columns (production has them earlier in notes and note_groups)', async () => {
    const db = await newDb();
    const baseline = fs.readFileSync(path.join(MIGRATIONS_DIR, '000_baseline.sql'), 'utf8');
    const reordered = withColumnsFirst(
      withColumnsFirst(baseline, 'notes', ['created_at', 'updated_at']),
      'note_groups',
      ['created_at']
    );
    await withClient(db.connection, c => c.query(reordered));
    const positions = await withClient(db.connection, c =>
      c.query(
        `SELECT attrelid::regclass || '.' || attname || ' ' || attnum AS p FROM pg_attribute
         WHERE attrelid IN ('notes'::regclass, 'note_groups'::regclass)
           AND attname IN ('created_at', 'updated_at') ORDER BY 1`
      )
    );
    expect(positions.rows.map(r => r.p)).toEqual([
      'note_groups.created_at 2',
      'note_groups.updated_at 7',
      'notes.created_at 2',
      'notes.updated_at 3',
    ]);
    await expect(runMigrations(options(db))).resolves.toMatchObject({ mode: 'adopted' });
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });

  it('an interrupted adoption leaves no ledger, and the repetition succeeds', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    const cut = runMigrations(
      options(db, {
        beforeCommit: async () => {
          throw new Error('corte simulado');
        },
      })
    );
    await expect(cut).rejects.toThrow('corte simulado');
    expect(await ledger(db.connection)).toBeNull();
    await expect(runMigrations(options(db))).resolves.toMatchObject({ mode: 'adopted' });
  });

  it('refuses an incomplete schema, lists the differences by name and records nothing', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    await withClient(db.connection, c =>
      c.query('DROP INDEX idx_notes_trash; ALTER TABLE users DROP COLUMN profile_image')
    );
    const error = await rejection(runMigrations(options(db)));
    expect(error.message).toContain('El esquema no coincide con 000 a 003');
    expect(error.message).toContain('falta índice idx_notes_trash');
    expect(error.message).toContain('falta columna users.profile_image');
    expect(await ledger(db.connection)).toBeNull();
  });

  it.each([
    [
      'a disabled trigger',
      'ALTER TABLE notes DISABLE TRIGGER update_notes_updated_at',
      ['distinto disparador notes.update_notes_updated_at'],
    ],
    [
      'disabled internal foreign-key triggers',
      'ALTER TABLE note_groups DISABLE TRIGGER ALL',
      [
        'distinto restricción note_groups.note_groups_user_id_fkey',
        'distinto disparador note_groups.update_note_groups_updated_at',
      ],
    ],
    [
      'an extra table without columns',
      'CREATE TABLE sin_columnas ()',
      ['sobra tabla sin_columnas'],
    ],
    [
      // Para PostgreSQL, el espacio duro es parte del nombre: el disparador ya no toca updated_at.
      'a trigger function with a no-break space where 000 has a space',
      'CREATE OR REPLACE FUNCTION update_updated_at_column() RETURNS TRIGGER AS $$\n' +
        'BEGIN\n    NEW.updated_at = CURRENT_TIMESTAMP;\n    RETURN NEW;\nEND;\n' +
        '$$ LANGUAGE plpgsql',
      ['distinto función update_updated_at_column()'],
    ],
    [
      'a materialized view in place of a view with the same query',
      "DO $$ DECLARE q text := rtrim(rtrim(pg_get_viewdef('v_reminders'::regclass, true)), ';');\n" +
        'BEGIN DROP VIEW v_reminders;\n' +
        "EXECUTE 'CREATE MATERIALIZED VIEW v_reminders AS ' || q; END $$",
      ['distinto vista v_reminders'],
    ],
    [
      'an identity column where 000 has a plain key',
      'ALTER TABLE reminder_status ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY',
      ['distinto columna reminder_status.id'],
    ],
  ])('refuses %s by name and records nothing', async (_label, change, differences) => {
    const db = await newDb();
    await applyHistorically(db.connection);
    await withClient(db.connection, c => c.query(change));
    const error = await rejection(runMigrations(options(db)));
    expect(error.message).toContain('El esquema no coincide con 000 a 003');
    for (const difference of differences) {
      expect(error.message).toContain(difference);
    }
    expect(await ledger(db.connection)).toBeNull();
  });

  it('a public.users table alone is not enough', async () => {
    const db = await newDb();
    await withClient(db.connection, c => c.query('CREATE TABLE users (id uuid PRIMARY KEY)'));
    await expect(runMigrations(options(db))).rejects.toThrow('El esquema no coincide');
    expect(await ledger(db.connection)).toBeNull();
  });
});

describe('manifest of function bodies', () => {
  interface Body {
    comment: string;
    text: string;
    ident: string;
    dollar: string;
  }
  const createF = (b: Body) =>
    'CREATE FUNCTION f() RETURNS text AS $f$\n' +
    'BEGIN\n' +
    `  -- ${b.comment}\n` +
    `  PERFORM "${b.ident}"; /* ${b.comment} */\n` +
    `  RETURN '${b.text}' || $q$${b.dollar}$q$;\n` +
    'END;\n' +
    '$f$ LANGUAGE plpgsql';
  const manifestWith = async (b: Body) => {
    const db = await newDb();
    await withClient(db.connection, c => c.query(createF(b)));
    return manifestOf(db.connection);
  };
  const base: Body = { comment: 'uno', text: 'a -- uno', ident: 'b--uno', dollar: ' /* uno */ ' };

  it('ignores comments but not -- or /* inside strings, quoted identifiers or dollar quotes', async () => {
    const reference = await manifestWith(base);
    expect(diffManifests(reference, await manifestWith({ ...base, comment: 'dos' }))).toEqual([]);
    for (const change of [{ text: 'a -- dos' }, { ident: 'b--dos' }, { dollar: ' /* dos */ ' }]) {
      expect(diffManifests(reference, await manifestWith({ ...base, ...change }))).toEqual([
        'distinto función f()',
      ]);
    }
  });
});

describe('manifest of tables and columns', () => {
  const manifestWith = async (sql: string) => {
    const db = await newDb();
    await withClient(db.connection, c => c.query(sql));
    return manifestOf(db.connection);
  };
  const ordinary = 'CREATE TABLE t (id integer NOT NULL, n integer DEFAULT 1, name text)';

  // Cada caso tiene el mismo tipo, NOT NULL y DEFAULT que su gemelo ordinario.
  it.each([
    [
      'an unlogged table',
      'CREATE UNLOGGED TABLE t (id integer NOT NULL, n integer DEFAULT 1, name text)',
      'distinto tabla t',
    ],
    [
      'a partitioned table',
      'CREATE TABLE t (id integer NOT NULL, n integer DEFAULT 1, name text) PARTITION BY RANGE (id)',
      'distinto tabla t',
    ],
    [
      'a column with another collation',
      'CREATE TABLE t (id integer NOT NULL, n integer DEFAULT 1, name text COLLATE "C")',
      'distinto columna t.name',
    ],
    [
      'an identity column',
      'CREATE TABLE t (id integer GENERATED BY DEFAULT AS IDENTITY, n integer DEFAULT 1, name text)',
      'distinto columna t.id',
    ],
    [
      'a generated column',
      'CREATE TABLE t (id integer NOT NULL, n integer GENERATED ALWAYS AS (1) STORED, name text)',
      'distinto columna t.n',
    ],
  ])('tells %s from its ordinary twin', async (_label, variant, difference) => {
    const reference = await manifestWith(ordinary);
    expect(diffManifests(reference, await manifestWith(variant))).toEqual([difference]);
  });
});

describe('later migrations', () => {
  it('a failure in the middle of a file leaves nothing of it', async () => {
    const db = await newDb();
    const dir = migrationsWith({
      '004_tags.sql': ADD_TAGS,
      '005_broken.sql': 'CREATE TABLE half (id int);\nINSERT INTO no_such_table VALUES (1);\n',
    });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
      'no_such_table'
    );
    expect(await ledger(db.connection)).toEqual([...BASELINE, '004']);
    const tables = await tablesOf(db.connection);
    expect(tables).toContain('tags');
    expect(tables).not.toContain('half');
  });

  it.each([
    ['COMMIT', 'COMMIT;', 'COMMIT'],
    ['COMMIT followed by a comment', 'COMMIT/*fin*/;', 'COMMIT/*fin*/'],
    ['COMMIT after a continued E string', "SELECT E'hello'\n'\\'world'; COMMIT;", 'COMMIT'],
    [
      'COMMIT after an E string continued after a line comment',
      "SELECT E'hello' -- sigue\n'\\'world'; COMMIT;",
      'COMMIT',
    ],
  ])(
    'refuses a file with its own transaction control (%s) before running anything',
    async (_label, closing, shown) => {
      const db = await newDb();
      await runMigrations(options(db));
      const dir = migrationsWith({
        '004_tags.sql': ADD_TAGS,
        '005_own_tx.sql': `CREATE TABLE x (id int); ${closing}\n`,
      });
      await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
        `005_own_tx.sql trae control de transacción propio (${shown})`
      );
      expect(await ledger(db.connection)).toEqual(BASELINE);
      expect(await tablesOf(db.connection)).not.toContain('tags');
      expect(await tablesOf(db.connection)).not.toContain('x');
    }
  );

  it('runs every file with standard_conforming_strings on, as the analysis reads it', async () => {
    // Con el valor en off que deja 004, PostgreSQL leería '\'' como una cadena con una comilla y
    // ejecutaría el COMMIT; con on, todo lo que sigue a SELECT es una sola cadena.
    const db = await newDb();
    const dir = migrationsWith({
      '004_off.sql': 'SET standard_conforming_strings = off;\n',
      '005_escape.sql': "CREATE TABLE escaped (id int); SELECT '\\''; COMMIT; --'\n",
    });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).resolves.toEqual({
      mode: 'fresh',
      applied: ['004', '005'],
    });
    expect(await ledger(db.connection)).toEqual([...BASELINE, '004', '005']);
  });

  it('stops when an applied migration changed (checksum)', async () => {
    const db = await newDb();
    const dir = migrationsWith({ '004_tags.sql': ADD_TAGS });
    await runMigrations(options(db, { migrationsDir: dir }));
    fs.writeFileSync(path.join(dir, '004_tags.sql'), `${ADD_TAGS}-- editada\n`);
    fs.writeFileSync(path.join(dir, '005_more.sql'), 'CREATE TABLE more (id int);\n');
    await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
      '004_tags.sql cambió después de aplicarse'
    );
    expect(await tablesOf(db.connection)).not.toContain('more');
  });

  it('a repetition without changes does nothing', async () => {
    const db = await newDb();
    const dir = migrationsWith({ '004_tags.sql': ADD_TAGS });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).resolves.toEqual({
      mode: 'fresh',
      applied: ['004'],
    });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).resolves.toEqual({
      mode: 'existing',
      applied: [],
    });
    expect(await ledger(db.connection)).toEqual([...BASELINE, '004']);
  });

  describe('a file that closes the transaction behind the analysis', () => {
    // Simula un cierre que el análisis no ve: con el análisis vacío, el COMMIT del fichero se
    // ejecuta. El marcador lo detecta antes de anotar la versión, así que no queda anotada.
    let analysis: jest.SpyInstance;
    beforeEach(() => {
      analysis = jest.spyOn(sqlStatements, 'findTransactionControl').mockReturnValue([]);
    });
    afterEach(() => analysis.mockRestore());

    it('a later migration: stops and does not record it', async () => {
      const db = await newDb();
      await runMigrations(options(db));
      const dir = migrationsWith({ '004_escape.sql': 'CREATE TABLE escaped (id int); COMMIT;\n' });
      await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
        '004_escape.sql cerró la transacción por su cuenta'
      );
      expect(await ledger(db.connection)).toEqual(BASELINE);
    });

    it('000 on an empty database: stops and creates no ledger', async () => {
      const db = await newDb();
      const baseline = fs.readFileSync(path.join(MIGRATIONS_DIR, '000_baseline.sql'), 'utf8');
      const dir = migrationsWith({ '000_baseline.sql': `${baseline}\nCOMMIT;\n` });
      await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
        '000_baseline.sql cerró la transacción por su cuenta'
      );
      expect(await ledger(db.connection)).toBeNull();
    });
  });
});

describe('concurrency and convergence', () => {
  it('two runners at once: the second waits for the lock and finds nothing to do', async () => {
    const db = await newDb();
    await withClient(db.connection, async holder => {
      await holder.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
      const first = runMigrations(options(db));
      const second = runMigrations(options(db));
      let waiting = 0;
      for (let i = 0; i < 50 && waiting < 2; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        const { rows } = await holder.query(
          "SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"
        );
        waiting = rows[0].n;
      }
      expect(waiting).toBe(2);
      await holder.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
      const results = await Promise.all([first, second]);
      expect(results.map(r => r.mode).sort()).toEqual(['existing', 'fresh']);
    });
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });

  it('000 to N on an empty database and adoption plus N end with the same schema', async () => {
    const dir = migrationsWith({ '004_tags.sql': ADD_TAGS });
    const fresh = await newDb();
    await runMigrations(options(fresh, { migrationsDir: dir }));
    const adopted = await newDb();
    await applyHistorically(adopted.connection);
    await runMigrations(options(adopted, { migrationsDir: dir }));
    expect(
      diffManifests(await manifestOf(fresh.connection), await manifestOf(adopted.connection))
    ).toEqual([]);
    expect(await ledger(adopted.connection)).toEqual([...BASELINE, '004']);
  });
});
