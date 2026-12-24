import { randomUUID } from 'crypto';
import request from 'supertest';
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
const send = (role: string, method: 'post' | 'put' | 'patch' | 'delete', url: string, body = {}) =>
  request(f.app)[method](url).set(s.headers[role]).send(body);
const place = (role: string, id: string, body: object) =>
  send(role, 'patch', `/api/notes/${id}/inbox`, body);
const row = async (id: string) =>
  (
    await f.db.pool.query(
      `SELECT inbox,version,updated_at,
         (SELECT count(*)::int FROM note_versions WHERE note_id=notes.id) AS versions
       FROM notes WHERE id=$1`,
      [id]
    )
  ).rows[0];

it('una captura nace en la bandeja, aparece en la lista con su marca y repetir el alta no la devuelve', async () => {
  const id = randomUUID();
  const capture = { id, content: 'Tren a las 9', inbox: true };
  expect((await send('Owner', 'post', '/api/notes', capture)).body.note.inbox).toBe(true);
  const list = await request(f.app).get('/api/notes').set(s.headers.Owner);
  const inbox = Object.fromEntries(
    list.body.notes.map((n: { id: string; inbox: boolean }) => [n.id, n.inbox])
  );
  expect(inbox).toMatchObject({ [id]: true, [s.note]: false });

  await place('Owner', id, { inbox: false });
  const again = await send('Owner', 'post', '/api/notes', capture);
  expect(again.body).toMatchObject({ existed: true, note: { inbox: false } });
});

it('sacarla de la bandeja y repetirlo no toca la versión, el historial ni la fecha', async () => {
  const id = randomUUID();
  await send('Owner', 'post', '/api/notes', { id, content: 'Leche', inbox: true });
  const before = await row(id);
  for (let i = 0; i < 2; i++) {
    const r = await place('Owner', id, { inbox: false });
    expect(r.status).toBe(200);
    expect(r.body.note).toMatchObject({ id, inbox: false });
  }
  expect(await row(id)).toEqual({ ...before, inbox: false });
});

it('editarla, tirarla y recuperarla la deja en la bandeja', async () => {
  const id = randomUUID();
  await send('Owner', 'post', '/api/notes', { id, content: 'Pan', inbox: true });
  await send('Owner', 'put', '/api/notes/' + id, { content: 'Pan y leche', version: 1 });
  expect((await send('Owner', 'delete', '/api/notes/' + id)).status).toBe(200);
  expect((await send('Owner', 'post', `/api/notes/trash/${id}/restore`)).status).toBe(200);
  expect(await row(id)).toMatchObject({ inbox: true });
});

it('solo la ordena su dueño y solo con un sí o un no', async () => {
  for (const role of ['Reader', 'Editor', 'Stranger']) {
    expect((await place(role, s.note, { inbox: true })).status).toBe(404);
  }
  expect((await place('Owner', s.note, {})).status).toBe(400);
  expect((await place('Owner', s.note, { inbox: 'true' })).status).toBe(400);
  expect(await row(s.note)).toMatchObject({ inbox: false });
});
