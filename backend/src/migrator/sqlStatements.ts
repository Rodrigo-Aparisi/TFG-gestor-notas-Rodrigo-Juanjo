/**
 * Lectura léxica mínima de SQL de PostgreSQL, suficiente para partir un fichero en sentencias
 * de primer nivel (spec A 3.1): comentarios `--` (hasta LF o CR, como en PostgreSQL) y `/* *\/`
 * (anidables), cadenas '...' y E'...' (también las continuadas en otra línea, que son una sola),
 * identificadores "..." y cuerpos entre `$$` o `$etiqueta$`.
 * El análisis de transacciones y la forma normal del manifiesto usan esta misma lectura.
 */
type TokenKind = 'comment' | 'quoted' | 'semicolon' | 'space' | 'word';

interface Token {
  kind: TokenKind;
  text: string;
}

const IDENT_CHAR = /[A-Za-z0-9_$\u0080-\uffff]/;
// El espacio de PostgreSQL 16 (`space` de scan.l). No es \s de JavaScript: el espacio duro y
// otros caracteres no ASCII forman parte de los nombres, y \v no es espacio.
const SPACE = /[ \t\n\r\f]/;
const DOLLAR_TAG = /^\$([A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/;

function endOfBlockComment(sql: string, from: number): number {
  let depth = 1;
  let i = from + 2;
  while (i < sql.length && depth > 0) {
    if (sql.startsWith('/*', i)) {
      depth++;
      i += 2;
    } else if (sql.startsWith('*/', i)) {
      depth--;
      i += 2;
    } else {
      i++;
    }
  }
  return i;
}

/**
 * Dónde sigue una cadena '...' cuya comilla de cierre está justo antes de `from`, o -1 si no
 * sigue. Como en PostgreSQL (`quotecontinue` de scan.l): sigue si hasta la comilla siguiente
 * solo hay espacios, tabuladores, saltos de página y comentarios `--`, con al menos un LF o CR.
 * Un comentario `/* *\/` o un hueco sin salto de línea la terminan (en PostgreSQL 16, \v no es
 * espacio).
 */
function continuation(sql: string, from: number): number {
  let i = from;
  let newline = false;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '\n' || c === '\r') {
      newline = true;
      i++;
    } else if (c === ' ' || c === '\t' || c === '\f') {
      i++;
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') {
        i++;
      }
    } else {
      return newline && c === "'" ? i + 1 : -1;
    }
  }
  return -1;
}

function endOfQuoted(sql: string, from: number, quote: string, backslash: boolean): number {
  let i = from + 1;
  while (i < sql.length) {
    if (backslash && sql[i] === '\\') {
      i += 2;
    } else if (sql[i] === quote && sql[i + 1] === quote) {
      i += 2;
    } else if (sql[i] === quote) {
      // La parte con que sigue una cadena continuada se lee con sus mismas reglas: tras E'...',
      // \' sigue siendo un escape (PostgreSQL vuelve al estado de la cadena que continúa).
      const next = quote === "'" ? continuation(sql, i + 1) : -1;
      if (next === -1) {
        return i + 1;
      }
      i = next;
    } else {
      i++;
    }
  }
  return i;
}

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const prev = sql[i - 1];
    let end: number;
    let kind: TokenKind;
    if (c === '-' && sql[i + 1] === '-') {
      // Como en PostgreSQL: el comentario acaba en el primer LF o CR, que ya es espacio.
      end = i + 2;
      while (end < sql.length && sql[end] !== '\n' && sql[end] !== '\r') {
        end++;
      }
      kind = 'comment';
    } else if (c === '/' && sql[i + 1] === '*') {
      end = endOfBlockComment(sql, i);
      kind = 'comment';
    } else if (c === "'") {
      // E'...' admite \' como escape; en las demás cadenas solo '' escapa la comilla. Una cadena
      // continuada en otra línea es un solo token, con las reglas de su primera parte.
      const escape = (prev === 'E' || prev === 'e') && !IDENT_CHAR.test(sql[i - 2] ?? '');
      end = endOfQuoted(sql, i, "'", escape);
      kind = 'quoted';
    } else if (c === '"') {
      end = endOfQuoted(sql, i, '"', false);
      kind = 'quoted';
    } else if (c === '$' && !IDENT_CHAR.test(prev ?? '') && DOLLAR_TAG.test(sql.slice(i))) {
      const tag = DOLLAR_TAG.exec(sql.slice(i))![0];
      const close = sql.indexOf(tag, i + tag.length);
      end = close === -1 ? sql.length : close + tag.length;
      kind = 'quoted';
    } else if (c === ';') {
      end = i + 1;
      kind = 'semicolon';
    } else if (SPACE.test(c)) {
      end = i + 1;
      while (end < sql.length && SPACE.test(sql[end])) {
        end++;
      }
      kind = 'space';
    } else {
      end = i + 1;
      kind = 'word';
    }
    const last = tokens[tokens.length - 1];
    if (kind === 'word' && last?.kind === 'word') {
      last.text += sql.slice(i, end);
    } else {
      tokens.push({ kind, text: sql.slice(i, end) });
    }
    i = end;
  }
  return tokens;
}

const significant = (t: Token) => t.kind === 'word' || t.kind === 'quoted';

/** Los tokens de cada sentencia de primer nivel, sin las vacías (solo espacios y comentarios). */
function statementTokens(sql: string): Token[][] {
  const statements: Token[][] = [[]];
  for (const token of tokenize(sql)) {
    if (token.kind === 'semicolon') {
      statements.push([]);
    } else {
      statements[statements.length - 1].push(token);
    }
  }
  return statements.filter(tokens => tokens.some(significant));
}

/** Sentencias de primer nivel, sin las vacías (solo espacios y comentarios). */
export function splitStatements(sql: string): string[] {
  return statementTokens(sql).map(tokens => tokens.map(t => t.text).join(''));
}

/** El texto de una sentencia desde su primera palabra (sin espacios ni comentarios delante). */
export function stripLeadingComments(statement: string): string {
  const tokens = tokenize(statement);
  const first = tokens.findIndex(significant);
  return first === -1
    ? ''
    : tokens
        .slice(first)
        .map(t => t.text)
        .join('');
}

/**
 * Forma normal para comparar cuerpos de funciones: sin comentarios y con cada tramo de espacios
 * y comentarios fuera de cadenas reducido a un espacio. Las cadenas y los identificadores entre
 * comillas no cambian; una cadena continuada tampoco, con lo que haya entre sus partes (así, dos
 * cuerpos que solo difieren en un comentario entre esas partes dan formas distintas: una
 * diferencia de más, nunca una igualdad de más).
 */
export function normalizeSql(sql: string): string {
  const parts: string[] = [];
  for (const token of tokenize(sql)) {
    if (token.kind !== 'comment' && token.kind !== 'space') {
      parts.push(token.text);
    } else if (parts.length > 0 && parts[parts.length - 1] !== ' ') {
      parts.push(' ');
    }
  }
  return parts.join('').trim();
}

const TRANSACTION_CONTROL = new Set([
  'BEGIN',
  'START',
  'COMMIT',
  'END',
  'ROLLBACK',
  'ABORT',
  'SAVEPOINT',
  'RELEASE',
]);

/**
 * Sentencias de primer nivel que controlan la transacción (spec A 3.1): BEGIN, START, COMMIT,
 * END, ROLLBACK, ABORT, SAVEPOINT, RELEASE y PREPARE TRANSACTION, con o sin WORK/TRANSACTION.
 * Las palabras salen de los tokens, así que un comentario las separa igual que un espacio
 * (`COMMIT/*x*\/;`). Los BEGIN de los cuerpos PL/pgSQL quedan dentro de sus `$$` y no cuentan.
 * Devuelve la primera línea de cada una.
 */
export function findTransactionControl(sql: string): string[] {
  const found: string[] = [];
  for (const tokens of statementTokens(sql)) {
    const start = tokens.findIndex(significant);
    const words = tokens
      .filter(significant)
      .slice(0, 2)
      .map(t => (t.kind === 'word' ? t.text.toUpperCase() : ''));
    if (
      TRANSACTION_CONTROL.has(words[0]) ||
      (words[0] === 'PREPARE' && words[1] === 'TRANSACTION')
    ) {
      const text = tokens
        .slice(start)
        .map(t => t.text)
        .join('');
      found.push(text.split(/\r\n|\r|\n/)[0].trim());
    }
  }
  return found;
}
