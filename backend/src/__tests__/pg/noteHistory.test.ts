import request from 'supertest';
import { PoolClient } from 'pg';
import { pruneVersions } from '../../services/noteHistory';
import { createOwnedGroup } from '../helpers/ownedGroup';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
beforeAll(async () => {
  f = await openSharingFixture();
});
beforeEach(async () => {
  s = await seedSharing(f);
});
afterAll(async () => {
  if (f) {
    await f.close();
  }
});

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
const call = (role: string, method: Method, url: string, body?: object) => {
  const req = request(f.app)[method](url).set(s.headers[role]);
  return body ? req.send(body) : req;
};
const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
/** Envejece la última versión para que el siguiente guardado no se junte con ella. */
const age = (minutes = 11) =>
  sql(
    `UPDATE note_versions SET started_at=started_at-$1::interval,saved_at=saved_at-$1::interval`,
    [`${minutes} minutes`]
  );
const history = async (role: string, root: string) => {
  const r = await call(role, 'get', root + '/history');
  expect(r.status).toBe(200);
  return r.body as {
    version: number;
    versions: { id: string; origin: string; author: string | null; restoredFrom: string | null }[];
  };
};

/** Un grupo de Owner con Reader (miembro) y Editor (administrador), y una nota que creó Reader. */
async function groupNote() {
  const group = await createOwnedGroup(f.db.pool, s.ids.Owner);
  for (const [name, role] of [
    ['Editor', 'admin'],
    ['Reader', 'member'],
    ['Stranger', 'member'],
  ]) {
    await sql('INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,$3)', [
      group,
      s.ids[name],
      role,
    ]);
  }
  const created = await call('Reader', 'post', `/api/user-groups/${group}/notes`, {
    title: 'De grupo',
    content: 'Uno',
  });
  expect(created.status).toBe(201);
  return `/api/user-groups/${group}/notes/${created.body.note.id}`;
}

it('crear apunta la primera versión y los guardados seguidos se juntan', async () => {
  const created = await call('Owner', 'post', '/api/notes', { title: 'Nueva', content: 'a' });
  expect(created.status).toBe(201);
  const root = '/api/notes/' + created.body.note.id;
  await call('Owner', 'put', root, { content: 'ab', version: 1 });
  await call('Owner', 'put', root, { content: 'abc', version: 2 });
  let now = await history('Owner', root);
  expect(now).toMatchObject({ version: 3, versions: [{ origin: 'edit', author: 'Owner' }] });
  expect(now.versions).toHaveLength(1);
  await age();
  await call('Owner', 'put', root, { content: 'abcd', version: 3 });
  now = await history('Owner', root);
  expect(now.versions).toHaveLength(2);
  const detail = await call('Owner', 'get', `${root}/history/${now.versions[0].id}`);
  expect(detail.body).toMatchObject({
    version: { title: 'Nueva', content: 'abcd' },
    previous: { title: 'Nueva', content: 'abc' },
  });
  const first = await call('Owner', 'get', `${root}/history/${now.versions[1].id}`);
  expect(first.body.previous).toBeNull();
});

it('vaciar una nota recién escrita conserva el texto, y recuperarlo se puede deshacer', async () => {
  const text = 'Texto largo. '.repeat(20);
  await call('Owner', 'put', s.root, { content: text, version: 1 });
  await call('Owner', 'put', s.root, { content: '', version: 2 });
  const before = await history('Owner', s.root);
  expect(before.versions.map(v => v.origin)).toEqual(['edit', 'edit', 'start']);
  const lost = before.versions[1].id;

  const restored = await call('Owner', 'post', `${s.root}/history/${lost}/restore`, { version: 3 });
  expect(restored.status).toBe(200);
  expect(restored.body.note).toMatchObject({ content: text, version: 4 });
  expect(restored.body.replaced).toBe(before.versions[0].id);
  const after = await history('Owner', s.root);
  expect(after.versions[0]).toMatchObject({ origin: 'restore', author: 'Owner' });
  expect(after.versions[0].restoredFrom).not.toBeNull();
  expect(after.versions.slice(1)).toEqual(before.versions);

  const undone = await call(
    'Owner',
    'post',
    `${s.root}/history/${restored.body.replaced}/restore`,
    { version: 4 }
  );
  expect(undone.body.note).toMatchObject({ content: '', version: 5 });
  await call('Owner', 'put', s.root, { content: 'sigo', version: 5 });
  expect((await history('Owner', s.root)).versions[0].origin).toBe('edit');
});

it('recuperar con una versión vieja avisa y no cambia nada', async () => {
  await call('Owner', 'put', s.root, { content: 'Otra cosa', version: 1 });
  const { versions } = await history('Owner', s.root);
  const url = `${s.root}/history/${versions[1].id}/restore`;
  const r = await call('Owner', 'post', url, { version: 1 });
  expect(r.status).toBe(409);
  expect(r.body).toMatchObject({
    error: { code: 'NOTE_CONFLICT' },
    note: { content: 'Otra cosa', version: 2 },
  });
  expect(await history('Owner', s.root)).toEqual({ version: 2, versions });
  expect((await call('Owner', 'post', url, {})).status).toBe(400);
});

it('la edición de quien la recibe compartida queda a su nombre; solo el dueño ve el historial', async () => {
  await call('Owner', 'put', s.root, { content: 'Del dueño', version: 1 });
  const shared = '/api/notes/shared-notes/' + s.note;
  expect((await call('Editor', 'put', shared, { content: 'Mía', version: 2 })).status).toBe(200);
  const { versions } = await history('Owner', s.root);
  expect(versions.map(v => v.author)).toEqual(['Editor', 'Owner', null]);
  for (const role of ['Editor', 'Reader', 'Stranger', 'Revoked']) {
    const id = versions[1].id;
    expect((await call(role, 'get', s.root + '/history')).status).toBe(404);
    expect((await call(role, 'get', `${s.root}/history/${id}`)).status).toBe(404);
    const restore = await call(role, 'post', `${s.root}/history/${id}/restore`, { version: 3 });
    expect(restore.status).toBe(404);
  }
});

it('una versión de otra nota no se lee ni se recupera', async () => {
  const other = await call('Stranger', 'post', '/api/notes', {
    title: 'Ajena',
    content: 'secreto',
  });
  const root = '/api/notes/' + other.body.note.id;
  const foreign = (await history('Stranger', root)).versions[0].id;
  const url = `${s.root}/history/${foreign}`;
  expect((await call('Owner', 'get', url)).status).toBe(404);
  expect((await call('Owner', 'post', url + '/restore', { version: 1 })).status).toBe(404);
  expect((await call('Owner', 'get', `${s.root}/history/abc`)).status).toBe(400);
});

it('en la papelera no hay historial; al restaurarla vuelve y al borrarla se va', async () => {
  await call('Owner', 'put', s.root, { content: 'Antes de tirarla', version: 1 });
  await sql('UPDATE notes SET is_deleted=true,deleted_at=now() WHERE id=$1', [s.note]);
  expect((await call('Owner', 'get', s.root + '/history')).status).toBe(404);
  await sql('UPDATE notes SET is_deleted=false,deleted_at=NULL WHERE id=$1', [s.note]);
  expect((await history('Owner', s.root)).versions).toHaveLength(2);
  await sql('DELETE FROM notes WHERE id=$1', [s.note]);
  expect(await sql('SELECT 1 FROM note_versions WHERE note_id=$1', [s.note])).toEqual([]);
});

it('un cambio hecho sin apuntarlo queda recogido antes del siguiente', async () => {
  await call('Owner', 'put', s.root, { content: 'Con historial', version: 1 });
  await sql("UPDATE notes SET content='Del código anterior',version=version+1 WHERE id=$1", [
    s.note,
  ]);
  await call('Owner', 'put', s.root, { content: 'De vuelta', version: 3 });
  const rows = await sql('SELECT origin,content FROM note_versions WHERE note_id=$1 ORDER BY id', [
    s.note,
  ]);
  expect(rows).toEqual([
    { origin: 'start', content: 'Texto' },
    { origin: 'edit', content: 'Con historial' },
    { origin: 'start', content: 'Del código anterior' },
    { origin: 'edit', content: 'De vuelta' },
  ]);
});

describe('notas de grupo', () => {
  it('avisa del choque y una pestaña antigua sin versión puede seguir guardando', async () => {
    const root = await groupNote();
    const first = await call('Reader', 'put', root, { content: 'Dos', version: 1 });
    expect(first.body.note).toMatchObject({ content: 'Dos', version: 2 });
    const conflict = await call('Editor', 'put', root, { content: 'Tres', version: 1 });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({
      error: { code: 'NOTE_CONFLICT' },
      note: { content: 'Dos', version: 2, can_edit: true },
    });
    expect((await call('Editor', 'put', root, { content: 'Antigua' })).body.note.version).toBe(3);
    expect((await call('Editor', 'put', root, { version: 3 })).status).toBe(400);
  });

  it('fijarla o cambiar su color no crea versiones', async () => {
    const root = await groupNote();
    const pinned = await call('Reader', 'patch', root + '/pin', {});
    expect(pinned.body.note).toMatchObject({ is_pinned: true, version: 1 });
    const colored = await call('Reader', 'put', root, { color: '#ffffff', version: 1 });
    expect(colored.body.note).toMatchObject({ color: '#ffffff', version: 1, is_pinned: true });
    expect((await history('Reader', root)).versions).toHaveLength(1);
  });

  it('lo ve y recupera quien puede editarla, y nadie más', async () => {
    const root = await groupNote();
    await call('Editor', 'put', root, { content: 'Dos', version: 1 });
    const { versions } = await history('Reader', root);
    expect(versions.map(v => v.author)).toEqual(['Editor', 'Reader']);
    expect(await history('Owner', root)).toEqual({ version: 2, versions });
    const url = `${root}/history/${versions[1].id}`;
    // Stranger es miembro, pero no puede editarla. Revoked no está en el grupo.
    for (const [role, status] of [
      ['Stranger', 404],
      ['Revoked', 403],
    ] as const) {
      expect((await call(role, 'get', root + '/history')).status).toBe(status);
      expect((await call(role, 'get', url)).status).toBe(status);
      expect((await call(role, 'post', url + '/restore', { version: 2 })).status).toBe(status);
    }
    const restored = await call('Reader', 'post', url + '/restore', { version: 2 });
    expect(restored.body.note).toMatchObject({ content: 'Uno', version: 3, can_edit: true });
  });
});

it('si se elimina la cuenta de quien editó, su versión se queda sin nombre', async () => {
  await call('Editor', 'put', '/api/notes/shared-notes/' + s.note, { content: 'Mía', version: 1 });
  await sql('DELETE FROM users WHERE id=$1', [s.ids.Editor]);
  const { versions } = await history('Owner', s.root);
  expect(versions.map(v => v.author)).toEqual(['Cuenta eliminada', null]);
});

it('guardar y compartir esperan a la cuenta antes de ocupar la nota', async () => {
  const waiting = async (pid: number) => {
    const end = Date.now() + 2500;
    while (Date.now() < end) {
      const blocked = await sql(
        'SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))',
        [pid]
      );
      if (blocked.length) {
        return;
      }
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    throw new Error('bloqueo_no_observado');
  };
  const actions = [
    () => call('Owner', 'put', s.root, { content: 'Mientras tanto' }),
    () => call('Editor', 'put', '/api/notes/shared-notes/' + s.note, { content: 'Compartida' }),
    () =>
      call('Owner', 'post', '/api/notes/share', {
        noteId: s.note,
        recipientUserId: s.ids.Stranger,
        canEdit: false,
        includeImages: false,
      }),
  ];
  for (const [i, action] of actions.entries()) {
    const c = await f.db.pool.connect();
    try {
      await c.query('BEGIN');
      const { pid } = (await c.query('SELECT pg_backend_pid() pid')).rows[0];
      const account = i === 1 ? s.ids.Editor : s.ids.Owner;
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [account]);
      const pending = action().then(r => r.status);
      await waiting(pid);
      await c.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE NOWAIT', [s.note]);
      await c.query('COMMIT');
      expect(await pending).toBe(200);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  }
});

it('pasados 30 días queda la última de cada día de Madrid, la actual y las copias previas', async () => {
  await sql('DELETE FROM note_versions');
  const add = (content: string, at: string, origin = 'edit') =>
    sql(
      `INSERT INTO note_versions(note_id,title,content,origin,started_at,saved_at)
      VALUES($1,'t',$2,$3,$4,$4)`,
      [s.note, content, origin, at]
    );
  await add('mañana', '2030-01-10T09:00:00Z');
  await add('copia', '2030-01-10T10:00:00Z', 'before_format');
  await add('noche', '2030-01-10T22:30:00Z');
  // En Madrid ya es el día 11.
  await add('madrugada', '2030-01-10T23:30:00Z');
  await add('reciente 1', '2030-03-01T09:00:00Z');
  await add('reciente 2', '2030-03-01T10:00:00Z');
  const removed = await pruneVersions(
    f.db.pool as unknown as PoolClient,
    new Date('2030-03-10T03:00:00Z')
  );
  expect(removed).toBe(1);
  expect((await sql('SELECT content FROM note_versions ORDER BY id')).map(r => r.content)).toEqual([
    'copia',
    'noche',
    'madrugada',
    'reciente 1',
    'reciente 2',
  ]);
});
