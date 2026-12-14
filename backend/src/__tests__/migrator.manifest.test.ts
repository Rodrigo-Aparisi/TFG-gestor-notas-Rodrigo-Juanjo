import { SchemaManifest, diffManifests, isEmptyManifest } from '../migrator/manifest';

const empty: SchemaManifest = {
  extensions: {},
  tables: {},
  constraints: {},
  indexes: {},
  views: {},
  functions: {},
  triggers: {},
};

const base: SchemaManifest = {
  ...empty,
  extensions: { plpgsql: 'pg_catalog' },
  tables: { users: { id: 'uuid NOT NULL', email: 'character varying(255) NOT NULL' } },
  indexes: { idx_users_email: 'CREATE INDEX idx_users_email ON public.users USING btree (email)' },
};

describe('diffManifests', () => {
  it('finds no difference between equal schemas, whatever the column order', () => {
    const reordered: SchemaManifest = {
      ...base,
      tables: { users: { email: 'character varying(255) NOT NULL', id: 'uuid NOT NULL' } },
    };
    expect(diffManifests(base, reordered)).toEqual([]);
  });

  it('names what is missing, extra or different, without data', () => {
    const actual: SchemaManifest = {
      ...base,
      tables: { users: { id: 'uuid' }, extra: { id: 'integer' } },
      indexes: {},
    };
    expect(diffManifests(base, actual)).toEqual([
      'sobra tabla extra',
      'distinto columna users.id',
      'falta columna users.email',
      'falta índice idx_users_email',
    ]);
  });
});

describe('isEmptyManifest', () => {
  it('only extensions count as empty', () => {
    expect(isEmptyManifest({ ...empty, extensions: { plpgsql: 'pg_catalog' } })).toBe(true);
    expect(isEmptyManifest(base)).toBe(false);
  });
});
