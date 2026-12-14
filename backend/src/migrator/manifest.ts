import { ClientBase } from 'pg';
import { normalizeSql } from './sqlStatements';

/**
 * Manifiesto del esquema `public`: lo que la adopción compara (spec A 3.1). Cada sección es un
 * objeto nombre -> definición, ordenado por nombre; las columnas van por nombre, así que el
 * orden de las columnas no cuenta. Quedan fuera los objetos de las extensiones y el registro
 * `schema_migrations`.
 */
export interface SchemaManifest {
  extensions: Record<string, string>;
  tables: Record<string, Record<string, string>>;
  constraints: Record<string, string>;
  indexes: Record<string, string>;
  views: Record<string, string>;
  functions: Record<string, string>;
  triggers: Record<string, string>;
}

export const LEDGER_TABLE = 'schema_migrations';

const sortedObject = <T>(entries: [string, T][]): Record<string, T> =>
  Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

export async function readManifest(client: ClientBase): Promise<SchemaManifest> {
  const q = async (sql: string) => (await client.query(sql)).rows as Record<string, string>[];
  const notExtension = (oid: string, catalog: string) =>
    `NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = ${oid}
       AND d.classid = '${catalog}'::regclass AND d.deptype = 'e')`;

  const extensions = await q(`
    SELECT e.extname AS name, n.nspname AS def
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace`);

  // Las tablas, aparte de sus columnas: una tabla sin columnas también cuenta.
  const tableRows = await q(`
    SELECT c.relname AS tbl
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('r', 'p') AND c.relname <> '${LEDGER_TABLE}'
      AND ${notExtension('c.oid', 'pg_class')}`);

  const columns = await q(`
    SELECT c.relname AS tbl, a.attname AS col,
           format_type(a.atttypid, a.atttypmod)
             || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END
             || COALESCE(' DEFAULT ' || pg_get_expr(ad.adbin, ad.adrelid), '') AS def
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
    WHERE c.relkind IN ('r', 'p') AND c.relname <> '${LEDGER_TABLE}'
      AND ${notExtension('c.oid', 'pg_class')}`);

  // Una clave ajena funciona con disparadores internos; si alguno está desactivado (DISABLE
  // TRIGGER ALL), la restricción ya no se cumple y su definición lo dice.
  const constraints = await q(`
    SELECT c.relname || '.' || con.conname AS name,
           pg_get_constraintdef(con.oid)
             || CASE WHEN EXISTS (SELECT 1 FROM pg_trigger t
                                  WHERE t.tgconstraint = con.oid AND t.tgenabled <> 'O')
                     THEN ' (con disparadores internos no activos)' ELSE '' END AS def
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relname <> '${LEDGER_TABLE}'`);

  const indexes = await q(`
    SELECT i.relname AS name, pg_get_indexdef(i.oid) AS def
    FROM pg_index x
    JOIN pg_class i ON i.oid = x.indexrelid
    JOIN pg_class t ON t.oid = x.indrelid
    JOIN pg_namespace n ON n.oid = i.relnamespace AND n.nspname = 'public'
    WHERE t.relname <> '${LEDGER_TABLE}'`);

  // Una vista materializada con la misma consulta tiene la misma definición: la marca la distingue.
  const views = await q(`
    SELECT c.relname AS name,
           CASE WHEN c.relkind = 'm' THEN 'MATERIALIZED ' ELSE '' END
             || pg_get_viewdef(c.oid, true) AS def
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('v', 'm')`);

  // El cuerpo de una función se guarda como se escribió, comentarios incluidos, y 001 vuelve a
  // crear cleanup_expired_tokens con comentarios: se compara en forma normal (sin comentarios ni
  // espacios de más), así que 000 sola y 000 más 001 dan lo mismo.
  const functionRows = await q(`
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
           replace(pg_get_functiondef(p.oid), p.prosrc, '') AS header, p.prosrc AS body
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
    WHERE ${notExtension('p.oid', 'pg_proc')}`);
  const functions = functionRows.map(r => ({
    name: r.name,
    def: `${normalizeSql(r.header)} ${normalizeSql(r.body)}`,
  }));

  // pg_get_triggerdef no dice si el disparador está activo: tgenabled 'O' es el normal.
  const triggers = await q(`
    SELECT c.relname || '.' || t.tgname AS name,
           pg_get_triggerdef(t.oid)
             || CASE WHEN t.tgenabled = 'O' THEN '' ELSE ' (tgenabled ' || t.tgenabled::text || ')' END AS def
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE NOT t.tgisinternal`);

  const tables = new Map<string, [string, string][]>(tableRows.map(r => [r.tbl, []]));
  for (const { tbl, col, def } of columns) {
    tables.set(tbl, [...(tables.get(tbl) ?? []), [col, def]]);
  }

  const pairs = (rows: Record<string, string>[]) =>
    sortedObject(rows.map(r => [r.name, r.def] as [string, string]));

  return {
    extensions: pairs(extensions),
    tables: sortedObject([...tables].map(([t, cols]) => [t, sortedObject(cols)])),
    constraints: pairs(constraints),
    indexes: pairs(indexes),
    views: pairs(views),
    functions: pairs(functions),
    triggers: pairs(triggers),
  };
}

/** Un esquema vacío: ninguna tabla, vista, función ni disparador propios en `public`. */
export function isEmptyManifest(m: SchemaManifest): boolean {
  return [m.tables, m.constraints, m.indexes, m.views, m.functions, m.triggers].every(
    section => Object.keys(section).length === 0
  );
}

/**
 * Diferencias por nombre de objeto, sin datos: `falta` (en el esperado y no en la base),
 * `sobra` (al revés) y `distinto` (mismo nombre, otra definición). Las columnas van como
 * `tabla.columna`, solo de las tablas que están en los dos.
 */
export function diffManifests(expected: SchemaManifest, actual: SchemaManifest): string[] {
  const out: string[] = [];
  const compare = (label: string, e: Record<string, string>, a: Record<string, string>) => {
    for (const name of Object.keys(e)) {
      if (!(name in a)) out.push(`falta ${label} ${name}`);
      else if (e[name] !== a[name]) out.push(`distinto ${label} ${name}`);
    }
    for (const name of Object.keys(a)) {
      if (!(name in e)) out.push(`sobra ${label} ${name}`);
    }
  };
  const tableNames = (tables: SchemaManifest['tables']) =>
    Object.fromEntries(Object.keys(tables).map(t => [t, '']));
  const columns = (tables: SchemaManifest['tables'], other: SchemaManifest['tables']) =>
    Object.fromEntries(
      Object.entries(tables)
        .filter(([t]) => t in other)
        .flatMap(([t, cols]) => Object.entries(cols).map(([c, def]) => [`${t}.${c}`, def]))
    );
  compare('extensión', expected.extensions, actual.extensions);
  compare('tabla', tableNames(expected.tables), tableNames(actual.tables));
  compare(
    'columna',
    columns(expected.tables, actual.tables),
    columns(actual.tables, expected.tables)
  );
  compare('restricción', expected.constraints, actual.constraints);
  compare('índice', expected.indexes, actual.indexes);
  compare('vista', expected.views, actual.views);
  compare('función', expected.functions, actual.functions);
  compare('disparador', expected.triggers, actual.triggers);
  return out;
}

/** JSON estable: dos espacios y salto de línea final (lo que Prettier deja igual). */
export function serializeManifest(m: SchemaManifest): string {
  return `${JSON.stringify(m, null, 2)}\n`;
}
