import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { digest } from '../../services/sessionCredentials';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
beforeAll(async () => {
  f = await openSharingFixture();
});
beforeEach(async () => {
  s = await seedSharing(f);
});
afterAll(() => f.close());

const DAY = '2026-12-24';
const web = (method: 'get' | 'post' | 'put' | 'delete', url: string, body?: object) => {
  const ask = request(f.app)
    [method]('/api' + url)
    .set(s.headers.Owner);
  return method === 'get' ? ask : ask.send(body ?? {});
};
const write = async (day: string, content = 'Pan', extra = {}) => {
  const id = randomUUID();
  const made = await web('post', '/notes', { id, title: day, content, diaryDay: day, ...extra });
  expect(made.status).toBe(201);
  return { id, note: made.body.note };
};
const trash = (id: string) => web('delete', `/notes/${id}`, {}).expect(200);
const dayOf = async (id: string) =>
  (await f.db.pool.query('SELECT diary_day::text AS day FROM notes WHERE id=$1', [id])).rows[0].day;
const diary = async () =>
  (
    await f.db.pool.query(
      `SELECT g.id,g.name,array_agg(i.note_id::text) AS notes FROM note_groups g
       LEFT JOIN note_group_items i ON i.group_id=g.id WHERE g.kind='diary' GROUP BY g.id`
    )
  ).rows;

it('la primera nota del día crea Diario y sale con su fecha, sin correrse de día', async () => {
  const first = await write(DAY);
  expect(first.note.diary_day).toBe(DAY);
  const second = await write('2026-12-25');
  const [folder, ...more] = await diary();
  expect(more).toEqual([]);
  expect(folder.name).toBe('Diario');
  expect(folder.notes.sort()).toEqual([first.id, second.id].sort());
  const list = await web('get', '/notes?paginate=false');
  expect(list.body.notes.find((n: { id: string }) => n.id === first.id).diary_day).toBe(DAY);
  await web('post', '/notes', { title: 'x', diaryDay: '2026-02-30' }).expect(400);
});

it('si ya tenía una carpeta Diario, usa esa con lo que hubiera dentro', async () => {
  const old = randomUUID();
  await web('post', '/notes', { id: old, title: 'De antes', content: 'x' }).expect(201);
  const made = await web('post', '/groups', { name: 'diario', noteIds: [old] });
  const id = (await f.db.pool.query('SELECT id FROM note_groups')).rows[0].id;
  expect(made.status).toBe(201);
  const today = await write(DAY);
  const folders = await diary();
  expect(folders).toHaveLength(1);
  expect(folders[0]).toMatchObject({ id, name: 'diario' });
  expect(folders[0].notes.sort()).toEqual([old, today.id].sort());
  expect(await dayOf(old)).toBeNull();
});

it('un segundo texto para el mismo día no se pierde: entra en Diario como nota normal', async () => {
  const [a, b] = await Promise.all([write(DAY, 'Uno'), write(DAY, 'Otro')]);
  expect([await dayOf(a.id), await dayOf(b.id)].filter(Boolean)).toEqual([DAY]);
  expect((await diary())[0].notes).toHaveLength(2);
});

it('al volver de la papelera recupera su día solo si sigue libre', async () => {
  const first = await write(DAY);
  await trash(first.id);
  await web('post', `/notes/trash/${first.id}/restore`, {}).expect(200);
  expect(await dayOf(first.id)).toBe(DAY);

  await trash(first.id);
  const second = await write(DAY, 'Otra');
  expect(second.note.diary_day).toBe(DAY);
  await web('post', `/notes/trash/${first.id}/restore`, {}).expect(200);
  expect([await dayOf(first.id), await dayOf(second.id)]).toEqual([null, DAY]);
});

it('si vuelven a la vez dos del mismo día, solo una se lo queda', async () => {
  const first = await write(DAY);
  await trash(first.id);
  const second = await write(DAY, 'Otra');
  await trash(second.id);
  const { mutateOwnedNotes } = await import('../../utils/noteLifecycle');
  await mutateOwnedNotes(s.ids.Owner, [first.id, second.id], 'restore', false);
  expect([await dayOf(first.id), await dayOf(second.id)].filter(Boolean)).toEqual([DAY]);
});

it('Diario no se borra ni cambia de nombre, pero sí de color', async () => {
  await write(DAY);
  const [{ id }] = await diary();
  const gone = await web('delete', `/groups/${id}`);
  expect([gone.status, gone.body.error.code]).toEqual([409, 'DIARY_FOLDER']);
  const renamed = await web('put', `/groups/${id}`, { name: 'Vida', color: '#112233' });
  expect([renamed.status, renamed.body.error.code]).toEqual([409, 'DIARY_FOLDER']);
  await web('put', `/groups/${id}`, { name: 'Diario', color: '#112233' }).expect(200);
});

it('la nota nace con su recordatorio aunque su hora ya haya pasado, y repetir el alta no lo dobla', async () => {
  const id = randomUUID();
  const body = {
    id,
    title: 'Viaje a Oporto',
    content: '- [ ] Billetes',
    reminder: { title: 'Viaje a Oporto', dateTime: '2026-01-02T17:00:00.000Z', hasTime: true },
  };
  await web('post', '/notes', body).expect(201);
  expect((await web('post', '/notes', body)).body.existed).toBe(true);
  const saved = await f.db.pool.query(
    'SELECT title,date_time::text AS at,has_time FROM reminders WHERE note_id=$1',
    [id]
  );
  expect(saved.rows).toEqual([
    { title: 'Viaje a Oporto', at: '2026-01-02 18:00:00', has_time: true },
  ]);

  // Un recordatorio que no vale no deja la nota a medias.
  const half = randomUUID();
  const bad = {
    ...body,
    id: half,
    reminder: { ...body.reminder, hasTime: false, noticeBefore: 15 },
  };
  await web('post', '/notes', bad).expect(400);
  expect((await f.db.pool.query('SELECT 1 FROM notes WHERE id=$1', [half])).rowCount).toBe(0);
});

it('en Obsidian, una nota de Diario llamada como la fecha es la de ese día, y deja de serlo al salir', async () => {
  await write('2026-12-20');
  const [{ id: folderId }] = await diary();
  const token = 'olk_' + 'a'.repeat(43);
  await f.db.pool.query(
    `INSERT INTO read_keys(user_id,name,digest,all_notes,reminders,created_at,expires_at,purpose)
     VALUES($1,'Prueba',$2,true,false,now(),now()+interval '1 day','obsidian')`,
    [s.ids.Owner, digest(token)]
  );
  const vault = (method: 'put' | 'patch', path: string, body: object) =>
    request(f.app)
      [method]('/api/obsidian' + path)
      .set('Authorization', 'Bearer ' + token)
      .send(body);
  const id = randomUUID();
  const made = await vault('put', `/notes/${id}`, { title: DAY, content: 'Pan', folderId });
  expect(made.status).toBeLessThan(300);
  expect(await dayOf(id)).toBe(DAY);

  const renamed = await vault('patch', `/notes/${id}`, { rev: made.body.rev, title: 'Oporto' });
  expect(renamed.status).toBe(200);
  expect(await dayOf(id)).toBeNull();
});

it('la 024 se puede repetir y deja solo sus reglas en los avisos', async () => {
  await f.db.pool.query(
    readFileSync(join(__dirname, '../../../migrations/024_plantillas_y_diario.sql'), 'utf8')
  );
  const { rows } = await f.db.pool.query(
    `SELECT conname FROM pg_constraint
     WHERE conrelid='push_jobs'::regclass AND pg_get_constraintdef(oid) LIKE '%day IS NOT NULL%'`
  );
  expect(rows).toEqual([{ conname: 'push_jobs_check1' }]);
});
