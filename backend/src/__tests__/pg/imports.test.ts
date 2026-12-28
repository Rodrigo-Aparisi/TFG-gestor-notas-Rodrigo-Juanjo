import { randomUUID } from 'crypto';
import request from 'supertest';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';
import { storageEnv } from '../helpers/storageFixture';
import { synthetic } from '../helpers/syntheticImages';

let f: ReadKeyFixture;
let png: Buffer;
let previous: NodeJS.ProcessEnv;
beforeAll(async () => {
  png = await synthetic('png');
});
beforeEach(async () => {
  previous = { ...process.env };
  Object.assign(process.env, storageEnv);
  f = await readKeyFixture();
});
afterEach(async () => {
  await f.close();
  process.env = previous;
});

type Who = keyof ReadKeyFixture['headers'];
const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
const code = (r: request.Response) => [r.status, r.body.error?.code];
const post = (path: string, body: object = {}, who: Who = 'Owner') =>
  request(f.app)
    .post('/api/imports' + path)
    .set(f.headers[who])
    .send(body);
const file = { source: 'keep', folder: 'Google Keep, 25 dic', fingerprint: 'a1' };
const open = async (body: object = file, who: Who = 'Owner') =>
  (await post('', body, who).expect(200)).body.import as { id: string; folderId: number };
const entry = (key: string, extra: object = {}) => ({
  key,
  title: 'Nota ' + key,
  content: 'Texto de ' + key,
  pinned: false,
  created: '2019-03-04T10:00:00.000Z',
  updated: '2020-05-06T11:30:00.000Z',
  ...extra,
});
const some = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => entry(String(from + i + 1)));
const send = (id: string, notes: object[], who: Who = 'Owner') =>
  post(`/${id}/notes`, { notes }, who);
const states = (r: request.Response) => r.body.notes.map((n: { state: string }) => n.state);
const idsOf = (r: request.Response): string[] => r.body.notes.map((n: { id: string }) => n.id);
const mine = (who: Who = 'Owner') =>
  sql('SELECT * FROM notes WHERE user_id=$1 ORDER BY title', [f.ids[who]]);
const count = async (table: string) =>
  Number((await sql(`SELECT count(*) AS n FROM ${table}`))[0].n);
const image = (id: string, note: string, place = 0, body: Buffer = png, who: Who = 'Owner') =>
  request(f.app)
    .put(`/api/imports/${id}/notes/${note}/images/${place}`)
    .set(f.headers[who])
    .set('Content-Type', 'image/png')
    .send(body);

it('entra todo en una carpeta nueva, con sus fechas y su historial, y sin avisar a nadie', async () => {
  const before = (await mine()).length;
  const pushes = await count('push_jobs');
  const mails = await count('email_jobs');
  const { id, folderId } = await open();
  const got = await send(id, [entry('1', { pinned: true }), entry('2')]).expect(200);
  expect(states(got)).toEqual(['new', 'new']);
  expect(await mine()).toHaveLength(before + 2);
  const [one] = await sql(
    `SELECT n.*,(n.created_at AT TIME ZONE current_setting('TimeZone')) AS made,
      (n.updated_at AT TIME ZONE current_setting('TimeZone')) AS changed,
      (SELECT group_id FROM note_group_items WHERE note_id=n.id) AS folder FROM notes n WHERE id=$1`,
    [idsOf(got)[0]]
  );
  expect(one).toMatchObject({ title: 'Nota 1', is_pinned: true, folder: folderId, version: 1 });
  expect(one.made.toISOString()).toBe('2019-03-04T10:00:00.000Z');
  expect(one.changed.toISOString()).toBe('2020-05-06T11:30:00.000Z');
  expect(await sql('SELECT 1 FROM note_versions WHERE note_id=$1', [one.id])).toHaveLength(1);
  expect([await count('push_jobs'), await count('email_jobs')]).toEqual([pushes, mails]);
});

it('repetir entera no duplica nada, ni lo cambiado ni lo que está en la papelera', async () => {
  const first = await open();
  const ids = idsOf(await send(first.id, some(3)));
  await sql("UPDATE notes SET content='Mío' WHERE id=$1", [ids[0]]);
  await sql('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [ids[1]]);
  const again = await open();
  expect(again).toEqual(first);
  const same = await send(again.id, some(3)).expect(200);
  expect(states(same)).toEqual(['mine', 'mine', 'mine']);
  expect(idsOf(same)).toEqual(ids);
  // Otro archivo de la misma cuenta, con una nota más: solo entra esa.
  const later = await open({ ...file, fingerprint: 'b2' });
  expect(later.id).not.toBe(first.id);
  const more = await send(later.id, some(4)).expect(200);
  expect(states(more)).toEqual(['exists', 'exists', 'exists', 'new']);
  const names = await sql('SELECT name FROM note_groups WHERE id=ANY($1) ORDER BY id', [
    [first.folderId, later.folderId],
  ]);
  expect(names.map(n => n.name)).toEqual(['Google Keep, 25 dic', 'Google Keep, 25 dic (2)']);
  expect((await sql('SELECT content FROM notes WHERE id=$1', [ids[0]]))[0].content).toBe('Mío');
});

it('dos envíos a la vez del mismo lote, y dos aperturas a la vez, dejan una sola copia', async () => {
  const before = (await mine()).length;
  const [a, b] = await Promise.all([open(), open()]);
  expect(a).toEqual(b);
  const sent = await Promise.all([send(a.id, some(20)), send(a.id, some(20))]);
  expect(sent.map(r => r.status)).toEqual([200, 200]);
  expect(idsOf(sent[0])).toEqual(idsOf(sent[1]));
  expect(sent.map(r => states(r)[0]).sort()).toEqual(['mine', 'new']);
  expect(await mine()).toHaveLength(before + 20);
});

it('un lote con una nota mala no deja nada a medias', async () => {
  const before = (await mine()).length;
  const { id } = await open();
  const bad = [
    entry('2', { content: 'x'.repeat(50_001) }),
    entry('2', { content: 'a\0b' }),
    entry('2', { title: '', content: ' ' }),
    entry('2', { created: 'ayer' }),
    entry('1'),
  ];
  for (const note of bad) {
    expect((await send(id, [entry('1'), note])).status).toBe(400);
  }
  expect((await send(id, some(51))).status).toBe(400);
  expect(await mine()).toHaveLength(before);
  await send(id, [entry('1', { content: 'x'.repeat(50_000) })]).expect(200);
});

it('una fecha del futuro o del revés se corrige', async () => {
  const { id } = await open();
  const got = await send(id, [
    entry('1', { created: '2999-01-01T00:00:00.000Z', updated: '2001-01-01T00:00:00.000Z' }),
  ]).expect(200);
  const [n] = await sql(
    'SELECT created_at<=now() AS a,updated_at>=created_at AS b FROM notes WHERE id=$1',
    [idsOf(got)[0]]
  );
  expect(n).toEqual({ a: true, b: true });
});

it('las imágenes entran una vez, siguen tras un corte y la quitada no vuelve', async () => {
  const { id } = await open();
  const [note] = idsOf(await send(id, [entry('1', { title: '', content: '', withImages: true })]));
  const placed = async () =>
    (await sql('SELECT 1 FROM note_attachments WHERE note_id=$1', [note])).length;
  expect((await image(id, note).expect(200)).body.state).toBe('attached');
  // Corte: se repite el lote y sus imágenes. La primera ya está y la segunda entra.
  expect(states(await send(id, [entry('1', { withImages: true })]))).toEqual(['mine']);
  expect((await image(id, note, 0, Buffer.from('nada')).expect(200)).body.state).toBe('attached');
  expect((await image(id, note, 1).expect(200)).body.state).toBe('attached');
  expect(await placed()).toBe(2);
  await sql('DELETE FROM note_attachments WHERE note_id=$1', [note]);
  expect((await image(id, note).expect(200)).body.state).toBe('removed');
  expect(await placed()).toBe(0);
  expect((await image(id, note, 2, Buffer.from('<svg onload=alert(1)>'))).status).toBe(400);
  expect((await image(id, note, 10)).status).toBe(400);
});

it('una imagen que no llegó entera entra al repetirla, y si luego se quita no vuelve', async () => {
  const { id } = await open();
  const [note] = idsOf(await send(id, some(1)));
  for (let i = 0; i < 4; i++) {
    expect((await image(id, note, 0, png.subarray(0, 20))).status).toBe(400);
  }
  expect((await image(id, note).expect(200)).body.state).toBe('attached');
  expect((await image(id, note).expect(200)).body.state).toBe('attached');
  expect(await sql('SELECT 1 FROM note_attachments WHERE note_id=$1', [note])).toHaveLength(1);
  await sql('DELETE FROM note_attachments WHERE note_id=$1', [note]);
  expect((await image(id, note).expect(200)).body.state).toBe('removed');
});

it('otra cuenta ni ve, ni toca, ni deduce nada', async () => {
  const { id, folderId } = await open();
  const [note] = idsOf(await send(id, some(1)));
  const none = randomUUID();
  const asStranger = async (at: string) => [
    code(await send(at, some(1), 'Stranger')),
    code(await post(`/${at}/undo`, {}, 'Stranger')),
    code(await image(at, note, 0, png, 'Stranger')),
  ];
  const foreign = await asStranger(id);
  expect(foreign).toEqual(await asStranger(none));
  expect(foreign.map(([status]) => status)).toEqual([404, 404, 404]);
  const own = await open(file, 'Stranger');
  expect(own.id).not.toBe(id);
  expect(own.folderId).not.toBe(folderId);
  const got = await send(own.id, some(1), 'Stranger').expect(200);
  expect(states(got)).toEqual(['new']);
  expect(idsOf(got)[0]).not.toBe(note);
  expect((await image(own.id, note, 0, png, 'Stranger')).status).toBe(404);
  const list = (who: Who) => request(f.app).get('/api/imports').set(f.headers[who]).expect(200);
  expect((await list('Stranger')).body.imports.map((i: { id: string }) => i.id)).toEqual([own.id]);
  expect((await list('Owner')).body.imports).toEqual([
    expect.objectContaining({ id, source: 'keep', folder: 'Google Keep, 25 dic', notes: 1 }),
  ]);
  await request(f.app).get('/api/imports').expect(401);
});

it('si otra cuenta ocupa de antemano el id que tocaba, la nota entra igual y repetir no duplica', async () => {
  const { id } = await open();
  const [note] = idsOf(await send(id, some(1)));
  await sql('DELETE FROM notes WHERE id=$1', [note]);
  await sql("INSERT INTO notes(id,title,user_id) VALUES($1,'Ajena',$2)", [note, f.ids.Stranger]);
  const got = await send(id, some(1)).expect(200);
  expect(states(got)).toEqual(['new']);
  expect(idsOf(got)[0]).not.toBe(note);
  const again = await send(id, some(1)).expect(200);
  expect([states(again), idsOf(again)]).toEqual([['mine'], idsOf(got)]);
});

it('deshacer manda a la papelera lo que nadie tocó y dice cuántas deja', async () => {
  const { id, folderId } = await open();
  const ids = idsOf(await send(id, some(9)));
  await image(id, ids[8]).expect(200);
  const other = await f.addFolder('Otra carpeta');
  const [text, pin, share, reminder, moved, , trashed, gone] = ids;
  await request(f.app)
    .put('/api/notes/' + text)
    .set(f.headers.Owner)
    .send({ content: 'Cambiada', version: 1 })
    .expect(200);
  await sql('UPDATE notes SET is_pinned=true WHERE id=$1', [pin]);
  await sql('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [
    share,
    f.ids.Owner,
    f.ids.Stranger,
  ]);
  await sql(
    "INSERT INTO reminders(title,date_time,user_id,note_id) VALUES('Aviso',now()+interval '1 day',$1,$2)",
    [f.ids.Owner, reminder]
  );
  await sql('DELETE FROM note_group_items WHERE note_id=$1', [moved]);
  await sql('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [other, moved]);
  await sql('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [trashed]);
  await sql('DELETE FROM notes WHERE id=$1', [gone]);
  const done = await post(`/${id}/undo`).expect(200);
  expect(done.body).toEqual({ trashed: 2, kept: 5 });
  const live = await sql('SELECT id FROM notes WHERE id=ANY($1) AND is_deleted IS NOT TRUE', [ids]);
  expect(live.map(n => n.id).sort()).toEqual([text, pin, share, reminder, moved].sort());
  expect((await post(`/${id}/undo`).expect(200)).body).toEqual({ trashed: 0, kept: 5 });
  expect(await sql('SELECT 1 FROM note_groups WHERE id=$1', [folderId])).toHaveLength(1);
  // Volver a traer el mismo archivo abre otra importación y no resucita ni duplica nada.
  const next = await open();
  expect(next.id).not.toBe(id);
  expect(new Set(states(await send(next.id, some(7)).expect(200)))).toEqual(new Set(['exists']));
});

it('deshacer deja la nota que se compartió, aunque luego se dejara de compartir', async () => {
  const { id } = await open();
  const [shared] = idsOf(await send(id, some(2)));
  const url = `/api/notes/${shared}/permissions`;
  const who = { recipientUserId: f.ids.Stranger, canEdit: false, includeImages: false };
  await request(f.app).post(url).set(f.headers.Owner).send(who).expect(200);
  await request(f.app).delete(`${url}/${f.ids.Stranger}`).set(f.headers.Owner).expect(204);
  expect(await sql('SELECT 1 FROM shared_notes WHERE note_id=$1', [shared])).toHaveLength(0);
  expect((await post(`/${id}/undo`).expect(200)).body).toEqual({ trashed: 1, kept: 1 });
  const [note] = await sql('SELECT is_deleted FROM notes WHERE id=$1', [shared]);
  expect(note.is_deleted).toBe(false);
});

it('deshacer mientras se importa: lo que llega después no entra', async () => {
  const { id } = await open();
  await send(id, some(5)).expect(200);
  const [late, undone] = await Promise.all([send(id, some(5, 5)), post(`/${id}/undo`)]);
  expect(undone.status).toBe(200);
  expect([200, 409]).toContain(late.status);
  expect(undone.body.trashed).toBe(late.status === 200 ? 10 : 5);
  expect(code(await send(id, some(5, 10)))).toEqual([409, 'IMPORT_UNDONE']);
  const live = await sql(
    'SELECT 1 FROM notes n JOIN import_notes i ON i.note_id=n.id WHERE n.is_deleted IS NOT TRUE'
  );
  expect(live).toHaveLength(0);
});
