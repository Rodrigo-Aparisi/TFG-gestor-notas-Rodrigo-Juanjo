import { MigrationError, describeMigrationFailure } from '../migrator/runner';

const withCode = (message: string, code: unknown) => Object.assign(new Error(message), { code });

describe('describeMigrationFailure', () => {
  it('keeps the text of a MigrationError, which the runner builds from files and versions', () => {
    const text = '004_x.sql cambió después de aplicarse (checksum distinto)';
    expect(describeMigrationFailure(new MigrationError(text))).toBe(text);
  });

  it.each<[string, unknown, string]>([
    [
      'a pg error with a data value in its message',
      withCode('invalid input syntax for type integer: "secreto"', '22P02'),
      'Error (other, código 22P02)',
    ],
    [
      'an authentication failure',
      withCode('password authentication failed for user "secreto"', '28P01'),
      'Error (authentication, código 28P01)',
    ],
    [
      'a refused connection',
      withCode('connect ECONNREFUSED 10.0.0.5:5432', 'ECONNREFUSED'),
      'Error (connection_refused, código ECONNREFUSED)',
    ],
    [
      'a missing file',
      withCode("ENOENT: no such file or directory, open '/secreto'", 'ENOENT'),
      'Error (other, código ENOENT)',
    ],
    [
      'an error without a code',
      new SyntaxError('Unexpected token s in "secreto"'),
      'Error (other)',
    ],
    ['a code that is not an identifier', withCode('x', 'a "secreto"'), 'Error (other)'],
    ['something thrown that is not an Error', 'secreto', 'Error (other)'],
  ])('reduces %s to its category and code', (_label, error, expected) => {
    expect(describeMigrationFailure(error)).toBe(expected);
  });
});
