import { randomUUID } from 'crypto';
import request from 'supertest';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

/** Lo que el teléfono necesita del servidor: repetir un alta sin duplicar y no perder un texto al elegir. */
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
const send = (role: string, method: 'post' | 'put', url: string, body: object) =>
  request(f.app)[method](url).set(s.headers[role]).send(body);
const create = (role: string, body: object) => send(role, 'post', '/api/notes', body);
const sql = async (text: string, values: unknown[]) => (await f.db.pool.query(text, values)).rows;
const versions = (id: string) =>
  sql('SELECT content FROM note_versions WHERE note_id=$1 ORDER BY id', [id]);

it('repetir un alta devuelve la nota como esté ahora y no cambia nada', async () => {
  const id = randomUUID();
  const first = await create('Owner', { id, title: 'Tren', content: 'Andén 3' });
  expect(first.status).toBe(201);
  expect(first.body.note.id).toBe(id);
  await send('Owner', 'put', '/api/notes/' + id, { content: 'Andén 5', version: 1 });
  const again = await create('Owner', { id, title: 'Tren', content: 'Andén 3' });
  expect(again.status).toBe(200);
  expect(again.body).toMatchObject({ existed: true, note: { id, content: 'Andén 5', version: 2 } });
  expect(await versions(id)).toHaveLength(1);
});

it('dos altas a la vez con el mismo id crean una sola nota', async () => {
  const id = randomUUID();
  const both = await Promise.all([1, 2].map(() => create('Owner', { id, content: 'Una' })));
  expect(both.map(r => r.status).sort()).toEqual([200, 201]);
  expect(await sql('SELECT id FROM notes WHERE id=$1', [id])).toHaveLength(1);
  expect(await versions(id)).toHaveLength(1);
});

it('el id de una nota ajena no la enseña ni la toca', async () => {
  const r = await create('Stranger', { id: s.note, content: 'Mía' });
  expect(r.status).toBe(409);
  expect(r.body.error.code).toBe('NOTE_ID_TAKEN');
  expect(r.body).not.toHaveProperty('note');
  const [note] = await sql('SELECT content,version FROM notes WHERE id=$1', [s.note]);
  expect(note).toEqual({ content: 'Texto', version: 1 });
});

it('al elegir entre dos textos, el que no se usa queda en el historial', async () => {
  const id = randomUUID();
  await create('Owner', { id, content: 'del ordenador' });
  const put = (content: string, version: number) =>
    send('Owner', 'put', '/api/notes/' + id, { content, version, separate: true });
  expect((await put('del teléfono', 1)).status).toBe(200);
  expect((await put('del ordenador', 2)).status).toBe(200);
  const all = ['del ordenador', 'del teléfono', 'del ordenador'];
  expect((await versions(id)).map(v => v.content)).toEqual(all);
});
