import request from 'supertest';
import { performance } from 'perf_hooks';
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
const edit = (role: string, body: Record<string, unknown>) =>
  request(f.app)
    .put(role === 'Owner' ? s.root : '/api/notes/shared-notes/' + s.note)
    .set(s.headers[role])
    .send(body);
const stored = async () =>
  (await f.db.pool.query('SELECT * FROM notes WHERE id=$1', [s.note])).rows[0];
it.each(['Owner', 'Editor'])(
  '%s compara y sube la versión; el choque no modifica nada',
  async role => {
    const first = await edit(role, { title: 'Primera', version: 1 });
    expect(first.status).toBe(200);
    expect(first.body.note.version).toBe(2);
    const before = await stored();
    const conflict = await edit(role, { content: 'Perdida', version: 1 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('NOTE_CONFLICT');
    expect(conflict.body.note).toMatchObject({ title: 'Primera', content: 'Texto', version: 2 });
    expect(await stored()).toEqual(before);
    if (role === 'Editor') {
      expect(conflict.body.note.images).toEqual([]);
      expect(conflict.body.note.attachments).toEqual([]);
      expect(conflict.body.note).not.toHaveProperty('user_id');
      expect(JSON.stringify(conflict.body)).not.toContain('privada.png');
    }
  }
);
it('guardar lo mismo, fijar y marcar conservan versión; cliente antiguo puede escribir', async () => {
  expect(
    (await edit('Owner', { title: 'Sintética', content: 'Texto', version: 1 })).body.note.version
  ).toBe(1);
  for (const action of ['pin', 'mark']) {
    expect(
      (
        await request(f.app)
          .patch(s.root + '/' + action)
          .set(s.headers.Owner)
          .send({})
      ).status
    ).toBe(200);
  }
  expect((await stored()).version).toBe(1);
  expect((await edit('Editor', { content: 'Antigua pestaña' })).body.note.version).toBe(2);
});
it('dueño y colaborador concurrentes: exactamente un guardado y un choque', async () => {
  const results = await Promise.all(
    ['Owner', 'Editor'].map(role => edit(role, { title: role, version: 1 }))
  );
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await stored()).version).toBe(2);
});
it.each(['Reader', 'Stranger', 'Revoked'])(
  'sin permiso %s no recibe nota ni conflicto',
  async role => {
    await edit('Owner', { title: 'Secreta', version: 1 });
    const r = await edit(role, { title: 'No', version: 1 });
    expect(r.status).toBe(403);
    expect(r.body).not.toHaveProperty('note');
    const owned = await request(f.app)
      .put(s.root)
      .set(s.headers[role])
      .send({ title: 'No', version: 1 });
    expect(owned.status).toBe(404);
    expect(owned.body).not.toHaveProperty('note');
  }
);
it('la lista compartida devuelve versión', async () => {
  const r = await request(f.app).get('/api/notes/shared-notes').set(s.headers.Editor);
  expect(r.body.sharedNotes[0].version).toBe(1);
});
it('paginate=false devuelve 1000 notas y registra el tiempo del build', async () => {
  await f.db.pool.query(
    "INSERT INTO notes(title,user_id) SELECT 'Sintética ' || n,$1 FROM generate_series(1,999) n",
    [s.ids.Owner]
  );
  const start = performance.now();
  const r = await request(f.app).get('/api/notes?paginate=false').set(s.headers.Owner);
  const elapsed = performance.now() - start;
  expect(r.status).toBe(200);
  expect(r.body.notes).toHaveLength(1000);
  process.stdout.write(`1000 notas: ${elapsed.toFixed(1)} ms\n`);
});
