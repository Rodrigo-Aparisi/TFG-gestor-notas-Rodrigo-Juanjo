import bcrypt from 'bcrypt';
import request from 'supertest';
import type * as Service from '../../readKeys/service';
import { digest } from '../../services/sessionCredentials';
import { mediaFixture, MediaFixture } from '../helpers/mediaFixture';

const URL = '/api/account/read-keys';
const PASSWORD = 'Sintetica-1234';
let f: MediaFixture;
let keys: typeof Service;
beforeEach(async () => {
  f = await mediaFixture();
  // Después de la preparación, que es quien fija el reloj de los módulos.
  keys = await import('../../readKeys/service');
  await f.db.pool.query('UPDATE users SET password=$1', [await bcrypt.hash(PASSWORD, 4)]);
});
afterEach(() => f.close());

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
const folder = async (name: string, who = 'Owner'): Promise<number> =>
  (
    await sql('INSERT INTO note_groups(name,user_id) VALUES($1,$2) RETURNING id', [
      name,
      f.ids[who],
    ])
  )[0].id;
const body = { name: 'Claude Code', days: 90, allNotes: true, reminders: true, password: PASSWORD };
const create = (change: object = {}, who = 'Owner') =>
  request(f.app)
    .post(URL)
    .set(f.headers[who])
    .send({ ...body, ...change });
const list = async (who = 'Owner') =>
  (await request(f.app).get(URL).set(f.headers[who]).expect(200)).body.keys;

it('enseña la llave una vez y guarda solo su huella', async () => {
  const r = await create().expect(201);
  expect(r.headers['cache-control']).toBe('private, no-store');
  expect(r.body.token).toMatch(/^olk_[A-Za-z0-9_-]{43}$/);
  expect(r.body.key).toEqual({
    id: expect.any(String),
    name: 'Claude Code',
    purpose: 'asistente',
    allNotes: true,
    folders: [],
    reminders: true,
    autonomy: 'lee',
    createdAt: '2030-01-01T00:00:00.000Z',
    expiresAt: '2030-04-01T00:00:00.000Z',
    lastUsedAt: null,
    expired: false,
  });
  expect(await list()).toEqual([r.body.key]);
  expect(await list('Stranger')).toEqual([]);
  const [row] = await sql('SELECT * FROM read_keys');
  expect(row.digest).toBe(digest(r.body.token));
  expect(JSON.stringify(row)).not.toContain(r.body.token);
  expect(await keys.holderOf(r.body.token, 'asistente', f.db.pool)).toEqual({
    keyId: row.id,
    userId: f.ids.Owner,
    reminders: true,
    autonomy: 'lee',
  });
  expect(await keys.holderOf('olk_' + 'A'.repeat(43), 'asistente', f.db.pool)).toBeUndefined();
});

it('pide la contraseña y rechaza un alcance que no se entiende', async () => {
  const mine = await folder('Mía');
  const other = await folder('Ajena', 'Stranger');
  await create({ password: 'otra' }).expect(403);
  await create({ days: 3650 }).expect(400);
  await create({ name: '   ' }).expect(400);
  await create({ allNotes: false }).expect(400);
  await create({ folderIds: [mine] }).expect(400);
  const foreign = await create({ allNotes: false, folderIds: [mine, other] }).expect(400);
  expect(foreign.body.error.code).toBe('FOLDER_NOT_FOUND');
  expect(await list()).toEqual([]);
  const r = await create({ allNotes: false, folderIds: [mine] }).expect(201);
  expect(r.body.key.folders).toEqual([{ id: mine, name: 'Mía' }]);
});

it('la llave de Obsidian y la del asistente no abren la misma puerta', async () => {
  const obsidian = (await create({ purpose: 'obsidian', reminders: false }).expect(201)).body;
  expect(obsidian.key.purpose).toBe('obsidian');
  expect(await keys.holderOf(obsidian.token, 'asistente', f.db.pool)).toBeUndefined();
  expect(await keys.holderOf(obsidian.token, 'obsidian', f.db.pool)).toBeDefined();
  const { token } = (await create().expect(201)).body;
  expect(await keys.holderOf(token, 'obsidian', f.db.pool)).toBeUndefined();
  await create({ purpose: 'obsidian' }).expect(400);
  await create({ purpose: 'otra', reminders: false }).expect(400);
});

it('no deja pasar de diez ni pidiéndolas a la vez', async () => {
  const [{ id: sessionId, auth_version: authVersion }] = await sql(
    'SELECT * FROM auth_sessions WHERE user_id=$1',
    [f.ids.Owner]
  );
  const who = { id: f.ids.Owner, sessionId, authVersion };
  const choice = { ...body, purpose: 'asistente' as const, autonomy: 'lee' as const };
  const input = { ...choice, days: 90 as const, folderIds: [] };
  const all = await Promise.allSettled(
    Array.from({ length: 12 }, () => keys.createReadKey(who, input, f.db.pool))
  );
  expect(all.filter(r => r.status === 'fulfilled')).toHaveLength(10);
  expect((await create().expect(409)).body.error.code).toBe('READ_KEY_LIMIT');
});

it('borrarla la deja sin valor, y nadie borra la de otra cuenta', async () => {
  const { key, token } = (await create().expect(201)).body;
  await request(f.app).delete(`${URL}/${key.id}`).set(f.headers.Stranger).expect(404);
  expect(await keys.holderOf(token, 'asistente', f.db.pool)).toBeDefined();
  await request(f.app).delete(`${URL}/${key.id}`).set(f.headers.Owner).expect(204);
  expect(await keys.holderOf(token, 'asistente', f.db.pool)).toBeUndefined();
});

it('caduca, y sigue en la lista como caducada', async () => {
  const { token } = (await create({ days: 30 }).expect(201)).body;
  await sql(
    "UPDATE read_keys SET created_at=created_at-interval '30 days',expires_at='2030-01-01T00:00:00Z'"
  );
  expect(await keys.holderOf(token, 'asistente', f.db.pool)).toBeUndefined();
  expect((await list())[0].expired).toBe(true);
});

it('cerrar la sesión no toca las llaves; cambiar la contraseña las borra', async () => {
  const { token } = (await create().expect(201)).body;
  await create({}, 'Stranger').expect(201);
  await sql('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1', [f.ids.Stranger]);
  expect(await sql('SELECT 1 FROM read_keys WHERE user_id=$1', [f.ids.Stranger])).toHaveLength(1);
  await request(f.app)
    .put('/api/account/update')
    .set(f.headers.Owner)
    .send({ currentPassword: PASSWORD, newPassword: 'Otra-sintetica-99' })
    .expect(200);
  expect(await keys.holderOf(token, 'asistente', f.db.pool)).toBeUndefined();
  expect(await sql('SELECT 1 FROM read_keys')).toHaveLength(1);
});

it('apunta el último uso como mucho una vez por minuto', async () => {
  const { key } = (await create().expect(201)).body;
  await keys.noteUse(key.id, f.db.pool);
  expect((await list())[0].lastUsedAt).toBe('2030-01-01T00:00:00.000Z');
  await sql("UPDATE read_keys SET last_used_at='2029-12-31T23:59:30Z'");
  await keys.noteUse(key.id, f.db.pool);
  expect((await list())[0].lastUsedAt).toBe('2029-12-31T23:59:30.000Z');
  await sql("UPDATE read_keys SET last_used_at='2029-12-31T23:58:00Z'");
  await keys.noteUse(key.id, f.db.pool);
  expect((await list())[0].lastUsedAt).toBe('2030-01-01T00:00:00.000Z');
});

it('apuntar el uso no espera a quien tiene la llave bloqueada', async () => {
  const { key } = (await create().expect(201)).body;
  const other = await f.db.pool.connect();
  try {
    await other.query('BEGIN');
    await other.query('SELECT 1 FROM read_keys WHERE id=$1 FOR UPDATE', [key.id]);
    const impatient = await f.db.pool.connect();
    try {
      await impatient.query("SET lock_timeout='200ms'");
      await keys.noteUse(key.id, impatient as unknown as typeof f.db.pool);
      await impatient.query('RESET lock_timeout');
    } finally {
      impatient.release();
    }
  } finally {
    await other.query('ROLLBACK');
    other.release();
  }
  expect((await list())[0].lastUsedAt).toBeNull();
});

it('borrar la cuenta borra sus llaves', async () => {
  const mine = await folder('Mía');
  await create({ allNotes: false, folderIds: [mine] }, 'Owner').expect(201);
  await sql('DELETE FROM note_groups WHERE id=$1', [mine]);
  expect((await list())[0]).toMatchObject({ allNotes: false, folders: [] });
  await create({}, 'Stranger').expect(201);
  await sql('DELETE FROM users WHERE id=$1', [f.ids.Stranger]);
  expect(await sql('SELECT 1 FROM read_keys')).toHaveLength(1);
});

const change = (id: string, sent: object, who = 'Owner') =>
  request(f.app).patch(`${URL}/${id}`).set(f.headers[who]).send(sent);

it('se crea con su nivel; bajarlo vale al momento y subirlo pide la contraseña', async () => {
  const { key, token } = (await create({ autonomy: 'apunta' }).expect(201)).body;
  expect(key.autonomy).toBe('apunta');
  const level = async () => (await keys.holderOf(token, 'asistente', f.db.pool))?.autonomy;
  expect(await level()).toBe('apunta');

  expect((await change(key.id, { autonomy: 'propone' }).expect(200)).body.key.autonomy).toBe(
    'propone'
  );
  expect((await change(key.id, { autonomy: 'escribe' }).expect(400)).body.error.code).toBe(
    'PASSWORD_REQUIRED'
  );
  await change(key.id, { autonomy: 'escribe', password: 'otra' }).expect(403);
  expect(await level()).toBe('propone');
  await change(key.id, { autonomy: 'escribe', password: PASSWORD }).expect(200);
  expect(await level()).toBe('escribe');
  expect((await list())[0].autonomy).toBe('escribe');
});

it('nadie cambia el nivel de otra cuenta, ni el de la llave de Obsidian', async () => {
  const { key } = (await create({ autonomy: 'propone' }).expect(201)).body;
  await change(key.id, { autonomy: 'lee' }, 'Stranger').expect(404);
  await change(key.id, { autonomy: 'todo' }).expect(400);
  await create({ purpose: 'obsidian', reminders: false, autonomy: 'escribe' }).expect(400);
  const obsidian = (await create({ purpose: 'obsidian', reminders: false }).expect(201)).body.key;
  await change(obsidian.id, { autonomy: 'escribe', password: PASSWORD }).expect(404);
  expect((await list()).map((k: { autonomy: string }) => k.autonomy).sort()).toEqual([
    'lee',
    'propone',
  ]);
});
