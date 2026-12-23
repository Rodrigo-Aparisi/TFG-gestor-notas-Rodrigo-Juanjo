import { beforeAll, beforeEach, afterAll, it, expect } from '@jest/globals';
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
const trash = (body: object, who = 'Owner') =>
  request(f.app).post('/api/notes/trash').set(s.headers[who]).send(body);
const create = async (body: object) =>
  (await request(f.app).post('/api/notes').set(s.headers.Owner).send(body)).body.note.id as string;
const state = async (id: string) =>
  (await f.db.pool.query('SELECT is_deleted FROM notes WHERE id=$1', [id])).rows[0]?.is_deleted;
const shares = async () =>
  (await f.db.pool.query('SELECT 1 FROM shared_notes WHERE note_id=$1', [s.note])).rows.length;

it('una nota compartida pide confirmar y, sin confirmar, no se mueve ninguna', async () => {
  const mine = await create({ content: 'Solo mía' });
  const asked = await trash({ noteIds: [mine, s.note] });
  expect(asked.status).toBe(409);
  expect(asked.body.error.code).toBe('NOTE_SHARED');
  expect([await state(mine), await state(s.note), await shares()]).toEqual([false, false, 2]);

  expect((await trash({ noteIds: [mine, s.note], confirmShared: true })).status).toBe(200);
  expect([await state(mine), await state(s.note), await shares()]).toEqual([true, true, 0]);
});

it('repetir la petición no borra la nota para siempre', async () => {
  const mine = await create({ title: 'Repetida' });
  for (let i = 0; i < 2; i++) {
    expect((await trash({ noteIds: [mine] })).status).toBe(200);
  }
  expect(await state(mine)).toBe(true);
  const back = await request(f.app)
    .post('/api/notes/trash/' + mine + '/restore')
    .set(s.headers.Owner)
    .send({});
  expect([back.status, await state(mine)]).toEqual([200, false]);
});

it('no mueve notas de otra persona', async () => {
  expect((await trash({ noteIds: [s.note], confirmShared: true }, 'Editor')).status).toBe(404);
  expect(await state(s.note)).toBe(false);
});

it('se guarda una nota sin título y se le puede quitar el que tenía', async () => {
  const id = await create({ content: 'Leche y pan' });
  const put = (title: string) =>
    request(f.app)
      .put('/api/notes/' + id)
      .set(s.headers.Owner)
      .send({ title });
  expect((await put('Compra')).body.note.title).toBe('Compra');
  expect((await put('')).body.note).toMatchObject({ title: '', content: 'Leche y pan' });
});
