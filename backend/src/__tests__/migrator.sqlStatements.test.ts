import fs from 'fs';
import path from 'path';
import {
  findTransactionControl,
  normalizeSql,
  splitStatements,
  stripLeadingComments,
} from '../migrator/sqlStatements';

const migration = (file: string) =>
  fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', file), 'utf8');

describe('splitStatements', () => {
  it('splits only at top-level semicolons', () => {
    const sql = [
      "INSERT INTO t VALUES ('a;b', E'c\\';d');",
      '-- comentario; con punto y coma',
      'SELECT "x;y" FROM t; /* otro; */ SELECT 1;',
      'CREATE FUNCTION f() RETURNS void AS $body$ BEGIN PERFORM 1; END; $body$ LANGUAGE plpgsql;',
      'DO $$ BEGIN RAISE NOTICE $q$;$q$; END $$;',
    ].join('\n');
    const statements = splitStatements(sql);
    expect(statements.map(s => stripLeadingComments(s).split(/\s+/)[0])).toEqual([
      'INSERT',
      'SELECT',
      'SELECT',
      'CREATE',
      'DO',
    ]);
  });

  it('does not take $1 or a$b$c for dollar quotes', () => {
    expect(splitStatements('SELECT $1; SELECT a$b$c FROM t;')).toHaveLength(2);
  });
});

describe('findTransactionControl rejects', () => {
  it.each([
    ['BEGIN', 'BEGIN;'],
    ['BEGIN TRANSACTION in lower case', 'begin transaction;'],
    ['START TRANSACTION', 'START TRANSACTION ISOLATION LEVEL SERIALIZABLE;'],
    ['COMMIT', 'COMMIT;'],
    ['COMMIT WORK', 'COMMIT WORK;'],
    ['END', 'END;'],
    ['ROLLBACK', 'ROLLBACK;'],
    ['ABORT', 'ABORT;'],
    ['SAVEPOINT', 'SAVEPOINT s1;'],
    ['RELEASE SAVEPOINT', 'RELEASE SAVEPOINT s1;'],
    ['PREPARE TRANSACTION', "PREPARE TRANSACTION 'x';"],
    ['COMMIT on the line of another statement', 'CREATE TABLE t (id int); COMMIT;'],
    ['COMMIT after a line comment', '-- cierra la transacción\nCOMMIT;'],
    ['COMMIT after a block comment, without semicolon', '/* cierra */ COMMIT'],
    ['COMMIT followed by a block comment', 'COMMIT/*x*/;'],
    ['COMMIT followed by a line comment', 'COMMIT--x\n;'],
    ['PREPARE and TRANSACTION separated by a comment', "PREPARE/*x*/TRANSACTION 'x';"],
    ['COMMIT after a line comment that ends in CR', 'SELECT 1; -- fin\rCOMMIT;'],
    [
      'COMMIT after an E string continued on the next line',
      "CREATE TABLE t (id int);\nSELECT E'hello'\n'\\'world'; COMMIT;",
    ],
    [
      'COMMIT after an E string continued after a line comment',
      "SELECT E'hello' -- sigue\n'\\'world'; COMMIT;",
    ],
    [
      'COMMIT after a standard string continued, where \\ is a plain character',
      "SELECT 'a'\n'\\'; COMMIT;",
    ],
    [
      'COMMIT after an E string that a block comment does not continue',
      "SELECT E'a' /* sigue */\n'\\'; COMMIT; --'",
    ],
    [
      'COMMIT after an E string that spaces without a newline do not continue',
      "SELECT E'a' '\\'; COMMIT; --'",
    ],
  ])('%s', (_label, sql) => {
    expect(findTransactionControl(sql)).toHaveLength(1);
  });

  it('returns the first line of each statement it rejects', () => {
    expect(findTransactionControl('SELECT 1;\nCOMMIT WORK;\nROLLBACK\n  -- fin\n;')).toEqual([
      'COMMIT WORK',
      'ROLLBACK',
    ]);
  });
});

describe('findTransactionControl accepts', () => {
  it.each([
    ['COMMIT inside a comment', '-- COMMIT;\n/* ROLLBACK; */\nSELECT 1;'],
    ['COMMIT inside a string', "INSERT INTO log VALUES ('COMMIT;');"],
    ['a quoted identifier', 'CREATE TABLE "commit" (id int);'],
    [
      'a function with BEGIN and END in its body',
      'CREATE FUNCTION f() RETURNS void AS $$ BEGIN DELETE FROM t; END; $$ LANGUAGE plpgsql;',
    ],
    ['a DO block', 'DO $do$ BEGIN IF true THEN PERFORM 1; END IF; END $do$;'],
    ['PREPARE of a query', 'PREPARE q AS SELECT 1;'],
    ['COMMIT inside a continued E string', "SELECT E'a'\n'\\'; COMMIT; --';"],
  ])('%s', (_name, sql) => {
    expect(findTransactionControl(sql)).toEqual([]);
  });

  it('000_baseline.sql and 001_add_token_tables.sql', () => {
    expect(findTransactionControl(migration('000_baseline.sql'))).toEqual([]);
    expect(findTransactionControl(migration('001_add_token_tables.sql'))).toEqual([]);
  });

  it('finds the BEGIN and COMMIT of 002 and 003, which are never run', () => {
    expect(findTransactionControl(migration('002_note_groups_fk_index.sql'))).toEqual([
      'BEGIN',
      'COMMIT',
    ]);
    expect(findTransactionControl(migration('003_db_constraints.sql'))).toEqual([
      'BEGIN',
      'COMMIT',
    ]);
  });
});

describe('normalizeSql', () => {
  it('drops comments and extra spaces but keeps strings', () => {
    expect(normalizeSql("BEGIN\n    -- borra\n    DELETE FROM t  WHERE a = 'x  y';\nEND;")).toBe(
      "BEGIN DELETE FROM t WHERE a = 'x  y'; END;"
    );
  });

  it('keeps -- and /* inside strings, quoted identifiers and dollar quotes of a function body', () => {
    const body = [
      '',
      'BEGIN',
      '  -- comentario de verdad',
      "  RAISE NOTICE 'a -- b /* c */';",
      '  PERFORM "col--x/*y*/"; /* otro comentario */',
      '  EXECUTE $q$SELECT 1 -- dentro $q$;',
      'END;',
      '',
    ].join('\n');
    expect(normalizeSql(body)).toBe(
      'BEGIN RAISE NOTICE \'a -- b /* c */\'; PERFORM "col--x/*y*/"; EXECUTE $q$SELECT 1 -- dentro $q$; END;'
    );
  });

  it('ends a line comment at CR, as PostgreSQL does, so what follows it counts', () => {
    const body = (n: number) => `BEGIN\n  -- nota\r  RETURN ${n};\nEND;`;
    expect(normalizeSql(body(1))).toBe('BEGIN RETURN 1; END;');
    expect(normalizeSql(body(1))).not.toBe(normalizeSql(body(2)));
  });

  it('takes as space only what PostgreSQL 16 does: a no-break space or \\v is part of a word', () => {
    const body = (gap: string) => `BEGIN NEW.updated_at${gap}= CURRENT_TIMESTAMP; END;`;
    expect(normalizeSql(body(' \t\n\r\f'))).toBe(normalizeSql(body(' ')));
    for (const gap of [' ', '\v', ' ', '﻿']) {
      expect(normalizeSql(body(gap))).not.toBe(normalizeSql(body(' ')));
    }
  });

  it('keeps a continued E string whole, comments in it included', () => {
    const body = (word: string) => `BEGIN RETURN E'a'\n'\\'--${word}\nz'; END;`;
    expect(normalizeSql(body('one'))).toBe(body('one'));
    expect(normalizeSql(body('one'))).not.toBe(normalizeSql(body('two')));
  });
});
