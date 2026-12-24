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
afterAll(() => f.close());

const api = (
  method: 'get' | 'put' | 'delete',
  id = '',
  body?: object,
  who: keyof typeof s.headers = 'Owner'
) => {
  const ask = request(f.app)
    [method](`/api/templates${id && `/${id}`}`)
    .set(s.headers[who]);
  return method === 'get' ? ask : ask.send(body ?? {});
};
const trip = {
  name: 'Viaje',
  title: 'Viaje a {{?Destino}}',
  content: '- [ ] Billetes',
  folderId: null as number | null,
  reminder: { days: 1, time: '09:00' },
  repeat: { every: 'weekly', day: 4, time: '17:00' },
};
const diary = { ...trip, name: 'Diario', title: '', reminder: null, repeat: null, isDiary: true };
const list = async () => (await api('get').expect(200)).body.templates;
const code = (r: request.Response) => [r.status, r.body.error?.code];
const since = async (id: string) =>
  (await f.db.pool.query('SELECT repeat_since AS at FROM note_templates WHERE id=$1', [id])).rows[0]
    .at;

it('guarda una plantilla entera y no deja pisar un cambio hecho en otro sitio', async () => {
  const id = randomUUID();
  const made = await api('put', id, trip).expect(200);
  expect(made.body.template).toEqual({ id, ...trip, isDiary: false, version: 1 });
  const edited = await api('put', id, { ...trip, name: 'Escapada', version: 1 }).expect(200);
  expect(edited.body.template).toMatchObject({ name: 'Escapada', version: 2 });
  expect(code(await api('put', id, { ...trip, version: 1 }))).toEqual([409, 'TEMPLATE_CHANGED']);
  expect(code(await api('put', id, trip))).toEqual([409, 'TEMPLATE_CHANGED']);
  expect(await list()).toEqual([edited.body.template]);
  await api('delete', id).expect(200);
  expect(code(await api('put', id, { ...trip, version: 2 }))).toEqual([404, 'TEMPLATE_GONE']);
  expect(await list()).toEqual([]);
});

it('cada cuenta ve y cambia solo las suyas', async () => {
  const id = randomUUID();
  await api('put', id, trip).expect(200);
  const other = (Object.keys(s.headers) as (keyof typeof s.headers)[]).find(k => k !== 'Owner')!;
  expect((await api('get', '', undefined, other)).body.templates).toEqual([]);
  expect((await api('put', id, { ...trip, version: 1 }, other)).status).toBe(404);
  expect((await api('put', id, trip, other)).status).toBe(409);
  await api('delete', id, {}, other).expect(200);
  expect(await list()).toHaveLength(1);
});

it('la del día es una sola, va la primera y no se puede quitar', async () => {
  await api('put', randomUUID(), trip).expect(200);
  const ids = [randomUUID(), randomUUID()];
  const both = await Promise.all(ids.map(id => api('put', id, diary)));
  expect(both.map(r => r.status).sort()).toEqual([200, 409]);
  const [first, ...rest] = await list();
  expect(first).toMatchObject({ isDiary: true, name: 'Diario' });
  expect(rest).toHaveLength(1);
  expect(code(await api('delete', first.id))).toEqual([409, 'DIARY_TEMPLATE']);
  await api('put', randomUUID(), { ...diary, repeat: trip.repeat }).expect(400);
});

it('la carpeta tiene que ser suya, no puede ser Diario y, si se borra, queda sin carpeta', async () => {
  const folder = async (user: string, kind: string | null) =>
    (
      await f.db.pool.query(
        'INSERT INTO note_groups(name,user_id,kind) VALUES($1,$2,$3) RETURNING id',
        [kind ? 'Diario' : 'Casa', user, kind]
      )
    ).rows[0].id as number;
  const { rows } = await f.db.pool.query('SELECT id FROM users');
  await api('put', randomUUID(), trip).expect(200);
  const owner = (await f.db.pool.query('SELECT user_id FROM note_templates')).rows[0].user_id;
  const stranger = rows.find(r => r.id !== owner).id;
  const id = randomUUID();
  const inFolder = async (folderId: number) => api('put', id, { ...trip, folderId });
  expect(code(await inFolder(await folder(stranger, null)))).toEqual([404, 'FOLDER_NOT_FOUND']);
  expect(code(await inFolder(await folder(owner, 'diary')))).toEqual([409, 'DIARY_FOLDER']);
  await api('put', id, { ...trip, folderId: 2 ** 40 }).expect(400);
  const mine = await folder(owner, null);
  expect((await inFolder(mine)).body.template.folderId).toBe(mine);
  await f.db.pool.query('DELETE FROM note_groups WHERE id=$1', [mine]);
  expect((await list()).find((t: { id: string }) => t.id === id).folderId).toBeNull();
});

it('cambiar el texto no reinicia la repetición; cambiar cuándo toca, sí', async () => {
  const id = randomUUID();
  await api('put', id, trip).expect(200);
  await f.db.pool.query("UPDATE note_templates SET repeat_since='2026-01-01'");
  const before = await since(id);
  await api('put', id, { ...trip, content: 'Otro', version: 1 }).expect(200);
  expect(await since(id)).toEqual(before);
  await api('put', id, { ...trip, repeat: { ...trip.repeat, day: 5 }, version: 2 }).expect(200);
  expect(await since(id)).not.toEqual(before);
  await api('put', id, { ...trip, repeat: null, version: 3 }).expect(200);
  expect(await since(id)).toBeNull();
});

it.each([
  ['un nombre vacío', { name: '  ' }],
  ['una hora imposible', { reminder: { days: 0, time: '24:00' } }],
  ['un día de la semana imposible', { repeat: { every: 'weekly', day: 8, time: '09:00' } }],
  ['una diaria con día', { repeat: { every: 'daily', day: 1, time: '09:00' } }],
])('no acepta %s', async (_what, change) => {
  await api('put', randomUUID(), { ...trip, ...change }).expect(400);
});
