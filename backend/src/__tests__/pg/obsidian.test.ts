import { randomUUID } from 'crypto';
import request from 'supertest';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';
import { syntheticPng } from '../helpers/mediaFixture';

let f: ReadKeyFixture;
beforeEach(async () => {
  f = await readKeyFixture();
});
afterEach(() => f.close());

type Method = 'get' | 'post' | 'put' | 'patch';
const call = (token: string, method: Method, path: string, body?: object) => {
  const ask = request(f.app)
    [method]('/api/obsidian' + path)
    .set('Authorization', 'Bearer ' + token);
  return body ? ask.send(body) : ask;
};
const obsidian = (folders?: number[], who = 'Owner') =>
  f.addKey({ purpose: 'obsidian', folders, who });
const list = async (token: string) => (await call(token, 'get', '/notes').expect(200)).body;
const revOf = async (token: string, id: string): Promise<string> =>
  (await list(token)).notes.find((n: { id: string }) => n.id === id).rev;
const row = async (id: string) =>
  (await f.db.pool.query('SELECT * FROM notes WHERE id=$1', [id])).rows[0];
const foldersOf = async (id: string) =>
  (
    await f.db.pool.query(
      'SELECT group_id FROM note_group_items WHERE note_id=$1 ORDER BY group_id',
      [id]
    )
  ).rows.map(r => r.group_id);

it('solo abre una llave de Obsidian: ni la de un asistente, ni la sesión, ni una borrada', async () => {
  const assistant = await f.addKey();
  const key = await obsidian();
  await call(key.token, 'get', '/notes').expect(200);
  await f.db.pool.query('DELETE FROM read_keys WHERE id=$1', [key.keyId]);
  for (const token of [assistant.token, key.token, 'olk_nada']) {
    const refused = await call(token, 'get', '/notes').expect(401);
    expect(refused.body.error.code).toBe('READ_KEY_INVALID');
  }
  await request(f.app).get('/api/obsidian/notes').set('Cookie', f.cookies.Owner).expect(401);
  // Sin llave no se lee ni el cuerpo: uno roto da el mismo error.
  await request(f.app)
    .post('/api/obsidian/folders')
    .set('Content-Type', 'application/json')
    .send('{"roto')
    .expect(401);
});

it('la lista trae solo lo propio, con sus carpetas y lo que está en la papelera', async () => {
  const trashed = await f.addNote('Tirada', { deleted: true });
  await f.addNote('Ajena', { who: 'Stranger' });
  const named = await f.addNote('', { content: '# Compra: pan/leche\nmás' });
  const images = await f.addFolder('Imágenes', [named]);
  const work = await f.addFolder('Trabajo', [named, trashed]);
  const { token } = await obsidian();
  const all = await list(token);
  expect(all).toMatchObject({ scope: 'all', account: f.ids.Owner });
  expect(all.notes.map((n: { id: string }) => n.id).sort()).toEqual([f.note, named].sort());
  expect(all.trash).toEqual([trashed]);
  const seen = all.notes.find((n: { id: string }) => n.id === named);
  expect(seen.folderIds).toEqual([images, work]);
  expect(seen.file).not.toMatch(/[/:#]/);
  // «Imágenes» es la carpeta de las imágenes: la de notas se llama de otra manera.
  expect(all.folders[0]).toMatchObject({ id: images, name: 'Imágenes' });
  expect(all.folders[0].file).not.toBe('Imágenes');

  const narrow = await list((await obsidian([work])).token);
  expect(narrow).toMatchObject({ scope: 'folders', trash: [trashed] });
  expect(narrow.folders.map((g: { id: number }) => g.id)).toEqual([work]);
  expect(narrow.notes).toEqual([expect.objectContaining({ id: named, folderIds: [work] })]);
});

it('si nada ha cambiado contesta 304, y el rev cambia con texto, color, carpeta e imágenes', async () => {
  const { token } = await obsidian();
  const folder = await f.addFolder('Trabajo');
  const first = await call(token, 'get', '/notes').expect(200);
  await call(token, 'get', '/notes')
    .set('If-None-Match', first.headers.etag)
    .set('Cache-Control', 'no-cache')
    .expect(304);
  const seen = new Set([await revOf(token, f.note)]);
  for (const [sql, values] of [
    ["UPDATE notes SET color='#112233' WHERE id=$1", [f.note]],
    ['INSERT INTO note_group_items(note_id,group_id) VALUES($1,$2)', [f.note, folder]],
    ['DELETE FROM note_attachments WHERE note_id=$1', [f.note]],
  ] as [string, unknown[]][]) {
    await f.db.pool.query(sql, values);
    seen.add(await revOf(token, f.note));
  }
  const rev = await revOf(token, f.note);
  await call(token, 'patch', '/notes/' + f.note, { rev, content: 'Otro' }).expect(200);
  seen.add(await revOf(token, f.note));
  expect(seen.size).toBe(5);
});

it('lee textos e imágenes solo de lo que ve la llave', async () => {
  const inside = await f.addNote('Dentro', { content: 'a\r\nb  ' });
  const work = await f.addFolder('Trabajo', [inside]);
  const all = await obsidian();
  const narrow = await obsidian([work]);
  const ids = [f.note, inside];
  const read = await call(all.token, 'post', '/notes/read', { ids }).expect(200);
  const full = read.body.notes.find((n: { id: string }) => n.id === f.note);
  expect(full.images).toEqual([{ id: f.noteImage.id, format: 'png' }]);
  expect(full.rev).toBe(await revOf(all.token, f.note));
  const few = await call(narrow.token, 'post', '/notes/read', { ids }).expect(200);
  expect(few.body.notes).toEqual([
    expect.objectContaining({ id: inside, title: 'Dentro', content: 'a\r\nb  ', images: [] }),
  ]);
  const image = await call(all.token, 'get', '/images/' + f.noteImage.id).expect(200);
  expect(image.headers['content-type']).toBe('image/png');
  expect(image.body).toEqual(syntheticPng);
  await call(narrow.token, 'get', '/images/' + f.noteImage.id).expect(404);
  await call(all.token, 'get', '/images/' + f.pending.id).expect(404);
});

it('crear dos veces con el mismo id deja una nota, con su historial', async () => {
  const { token } = await obsidian();
  const folderId = await f.addFolder('Trabajo');
  const id = randomUUID();
  const note = { title: 'Nueva', content: 'Texto\n', folderId };
  const first = await call(token, 'put', '/notes/' + id, note).expect(200);
  const again = await call(token, 'put', '/notes/' + id, note).expect(200);
  expect(again.body).toEqual(first.body);
  expect(first.body.rev).toBe(await revOf(token, id));
  expect(await row(id)).toMatchObject({ content: 'Texto\n', user_id: f.ids.Owner });
  expect(await foldersOf(id)).toEqual([folderId]);
  await call(token, 'put', '/notes/' + id, { ...note, content: 'Otro' }).expect(409);
  // El id de una nota ajena da el mismo error y no dice nada de ella.
  const foreign = await f.addNote('Nueva', { content: 'Texto\n', who: 'Stranger' });
  const taken = await call(token, 'put', '/notes/' + foreign, note).expect(409);
  expect(taken.body.error).toEqual({ message: 'Ese id ya está usado', code: 'NOTE_ID_TAKEN' });
  const stranger = await f.addFolder('Ajena', [], 'Stranger');
  const lost = randomUUID();
  await call(token, 'put', '/notes/' + lost, { ...note, folderId: stranger }).expect(404);
  expect(await row(lost)).toBeUndefined();
});

it('una nota de 50.000 caracteres cabe entera; vacía, o con el carácter nulo, no entra', async () => {
  const { token } = await obsidian();
  const put = (content: string, title = '') =>
    call(token, 'put', '/notes/' + randomUUID(), { title, content, folderId: null });
  await put('€'.repeat(50000)).expect(200);
  await put('a'.repeat(50001)).expect(400);
  await put(' \n', ' ').expect(400);
  await put('a\0b').expect(400);
});

it('cambiar exige el rev que se leyó, y texto y carpeta van juntos', async () => {
  const note = await f.addNote('Una', { content: 'Antes' });
  const from = await f.addFolder('Trabajo', [note]);
  const other = await f.addFolder('Otra', [note]);
  const to = await f.addFolder('Casa');
  const { token } = await obsidian();
  const rev = await revOf(token, note);
  const path = '/notes/' + note;
  await call(token, 'patch', path, { rev, content: 'X', move: { from, to: 999999 } }).expect(404);
  expect((await row(note)).content).toBe('Antes');
  const done = await call(token, 'patch', path, { rev, content: 'X', move: { from, to } });
  expect(done.status).toBe(200);
  expect(done.body.rev).toBe(await revOf(token, note));
  expect((await row(note)).content).toBe('X');
  expect(await foldersOf(note)).toEqual([other, to]);
  const old = await call(token, 'patch', path, { rev, content: 'Y' }).expect(409);
  expect(old.body.error.code).toBe('NOTE_CHANGED');
  expect((await row(note)).content).toBe('X');
  const foreign = await f.addNote('Ajena', { who: 'Stranger' });
  await call(token, 'patch', '/notes/' + foreign, { rev, title: 'Mía' }).expect(404);
});

it('dos cambios a la vez con el mismo rev: entra uno', async () => {
  const note = await f.addNote('Una');
  const [a, b] = [await obsidian(), await obsidian()];
  const rev = await revOf(a.token, note);
  const both = await Promise.all(
    [a, b].map((k, i) => call(k.token, 'patch', '/notes/' + note, { rev, content: 'De ' + i }))
  );
  expect(both.map(r => r.status).sort()).toEqual([200, 409]);
});

it('una llave de carpetas no saca una nota de su alcance ni crea fuera de él', async () => {
  const note = await f.addNote('Una');
  const work = await f.addFolder('Trabajo', [note]);
  const home = await f.addFolder('Casa');
  const { token } = await obsidian([work]);
  const rev = await revOf(token, note);
  const path = '/notes/' + note;
  await call(token, 'patch', path, { rev, move: { from: work, to: null } }).expect(403);
  await call(token, 'patch', path, { rev, move: { from: work, to: home } }).expect(404);
  expect(await foldersOf(note)).toEqual([work]);
  const lost = randomUUID();
  await call(token, 'put', '/notes/' + lost, { title: 'a', content: '', folderId: null }).expect(
    403
  );
  expect(await row(lost)).toBeUndefined();
  await call(token, 'post', '/folders', { name: 'Nueva' }).expect(403);
  await call(token, 'patch', '/notes/' + f.note, { rev, title: 'x' }).expect(404);
  await call(token, 'post', `/notes/${f.note}/trash`, { rev }).expect(404);
});

it('a la papelera va con su rev, nunca una compartida, y nunca se borra del todo', async () => {
  const note = await f.addNote('Una');
  const { token } = await obsidian();
  await call(token, 'post', `/notes/${note}/trash`, { rev: '0'.repeat(32) }).expect(409);
  expect((await row(note)).is_deleted).toBe(false);
  const rev = await revOf(token, note);
  await call(token, 'post', `/notes/${note}/trash`, { rev }).expect(204);
  expect((await list(token)).trash).toEqual([note]);
  await call(token, 'post', `/notes/${note}/trash`, { rev }).expect(404);
  expect((await row(note)).is_deleted).toBe(true);
  const shared = await call(token, 'post', `/notes/${f.note}/trash`, {
    rev: await revOf(token, f.note),
  }).expect(409);
  expect(shared.body.error.code).toBe('NOTE_SHARED');
  expect((await row(f.note)).is_deleted).toBe(false);
});

it('crear una carpeta que ya existe devuelve la misma', async () => {
  const { token } = await obsidian();
  const first = await call(token, 'post', '/folders', { name: ' Viajes ' }).expect(200);
  const again = await call(token, 'post', '/folders', { name: 'viajes' }).expect(200);
  expect(again.body).toEqual(first.body);
  expect((await list(token)).folders).toEqual([
    { id: first.body.id, name: 'Viajes', file: 'Viajes' },
  ]);
});
