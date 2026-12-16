import { SchemaManifest, diffManifests, isEmptyManifest } from '../migrator/manifest';

const empty: SchemaManifest = {
  extensions: {},
  tables: {},
  tableKinds: {},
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

  it('an unlogged or partitioned table differs from an ordinary one with the same columns', () => {
    expect(diffManifests(base, { ...base, tableKinds: { users: 'UNLOGGED' } })).toEqual([
      'distinto tabla users',
    ]);
  });

  describe('CHECK constraints reparsed by pg_restore', () => {
    const original =
      "CHECK (((role)::text = ANY ((ARRAY['owner'::character varying, 'admin'::character varying, 'member'::character varying])::text[])))";
    const restored =
      "CHECK (((role)::text = ANY (ARRAY[('owner'::character varying)::text, ('admin'::character varying)::text, ('member'::character varying)::text])))";
    const manifest = (def: string): SchemaManifest => ({
      ...base,
      constraints: { 'group_members.group_members_role_check': def },
    });
    const difference = ['distinto restricción group_members.group_members_role_check'];

    it.each([
      ['role', original, restored],
      [
        'frequency',
        "CHECK (((frequency)::text = ANY ((ARRAY['daily'::character varying, 'weekly'::character varying, 'monthly'::character varying, 'yearly'::character varying])::text[])))",
        "CHECK (((frequency)::text = ANY (ARRAY[('daily'::character varying)::text, ('weekly'::character varying)::text, ('monthly'::character varying)::text, ('yearly'::character varying)::text])))",
      ],
      [
        'commas and escaped quotes in literals',
        original.replace('owner', "owner, admin''s"),
        restored.replace('owner', "owner, admin''s"),
      ],
    ])('compares %s equally in both directions', (_name, before, after) => {
      expect(diffManifests(manifest(before), manifest(after))).toEqual([]);
      expect(diffManifests(manifest(after), manifest(before))).toEqual([]);
    });

    it.each([
      ['another value', restored.replace('owner', 'guest')],
      [
        'another order',
        restored.replace(/owner|admin/g, value => (value === 'owner' ? 'admin' : 'owner')),
      ],
      ['a missing value', restored.replace(", ('member'::character varying)::text", '')],
      [
        'an extra value',
        restored.replace("('member'", "('guest'::character varying)::text, ('member'"),
      ],
      ['an integer element', restored.replace("'owner'::character varying", "'1'::integer")],
      ['a bpchar element', restored.replace('::character varying', '::bpchar')],
      ['a text element', restored.replace('::character varying', '::text')],
      ['a nonliteral element', restored.replace("'owner'", 'role')],
      ['another array type', original.replace('::text[]', '::bpchar[]')],
      ['another element cast', restored.replace(')::text,', ')::bpchar,')],
      ['another operator', restored.replace(' = ANY ', ' <> ANY ')],
      ['another quantifier', restored.replace('ANY', 'ALL')],
      ['another column', restored.replace('(role)', '(frequency)')],
      ['an unvalidated constraint', `${restored} NOT VALID`],
    ])('still distinguishes %s in both directions', (_name, changed) => {
      for (const reference of [original, restored]) {
        expect(diffManifests(manifest(reference), manifest(changed))).toEqual(difference);
        expect(diffManifests(manifest(changed), manifest(reference))).toEqual(difference);
      }
    });

    it.each(['integer', 'bpchar'])('does not distribute casts from %s arrays', type => {
      const before = original.replace(/character varying/g, type);
      const after = restored.replace(/character varying/g, type);
      expect(diffManifests(manifest(before), manifest(after))).toEqual(difference);
      expect(diffManifests(manifest(after), manifest(before))).toEqual(difference);
    });

    it.each<[string, (sql: string) => string]>([
      ['a string', (sql: string) => `CHECK ((role = $value$${sql}$value$))`],
      ['a quoted identifier', (sql: string) => `CHECK (("${sql}" IS NULL))`],
      ['a comment', (sql: string) => `CHECK ((role IS NULL) /* ${sql} */)`],
    ])('preserves array-like text inside %s', (_name, wrap) => {
      expect(diffManifests(manifest(wrap(original)), manifest(wrap(restored)))).toEqual(difference);
      expect(diffManifests(manifest(wrap(restored)), manifest(wrap(original)))).toEqual(difference);
    });

    it('does not normalize other manifest sections', () => {
      expect(
        diffManifests(
          { ...base, views: { example: original } },
          { ...base, views: { example: restored } }
        )
      ).toEqual(['distinto vista example']);
    });
  });
});

describe('isEmptyManifest', () => {
  it('only extensions count as empty', () => {
    expect(isEmptyManifest({ ...empty, extensions: { plpgsql: 'pg_catalog' } })).toBe(true);
    expect(isEmptyManifest(base)).toBe(false);
  });
});
