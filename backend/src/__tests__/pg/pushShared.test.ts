import request from 'supertest';
import { createPushJobs } from '../../push/jobs';
import { runPushJob } from '../../push/worker';
import { createOwnedGroup } from '../helpers/ownedGroup';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
beforeAll(async () => {
  f = await openSharingFixture();
});
afterAll(async () => {
  await f?.close();
});
beforeEach(async () => {
  s = await seedSharing(f);
  // Todos tienen un aparato y también quieren saber de los cambios.
  for (const [name, id] of Object.entries(s.ids)) {
    await sql('INSERT INTO push_settings(user_id,shared_changed) VALUES($1,true)', [id]);
    await sql(
      `INSERT INTO push_devices(user_id,kind,endpoint,p256dh,auth,name) VALUES($1,'web',$2,'p','a',$3)`,
      [id, 'https://fcm.googleapis.com/' + name, name]
    );
  }
});

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
type Method = 'post' | 'put' | 'delete';
const call = async (role: string, method: Method, url: string, body: object, status = 200) => {
  const response = await request(f.app)[method](url).set(s.headers[role]).send(body);
  expect(response.status).toBe(status);
  return response.body;
};
/** Manda lo que haya en la cola dentro de tantos minutos: "a quién: título / cuerpo". */
async function said(minutes = 0): Promise<string[]> {
  const out: string[] = [];
  const jobs = createPushJobs(f.db.pool, () => new Date(Date.now() + minutes * 60_000 + 1000));
  while (
    await runPushJob({
      jobs,
      enabled: () => true,
      send: async ({ endpoint }, payload) => {
        const { title, body } = JSON.parse(payload);
        out.push(`${endpoint.split('/').pop()}: ${title} / ${body}`);
        return 'sent';
      },
    })
  ) {
    // hasta vaciar la cola
  }
  return out.sort();
}
async function group(): Promise<string> {
  const id = await createOwnedGroup(f.db.pool, s.ids.Owner);
  for (const name of ['Reader', 'Editor']) {
    await sql("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'admin')", [
      id,
      s.ids[name],
    ]);
  }
  await sql("UPDATE user_groups SET name='Piso' WHERE id=$1", [id]);
  return `/api/user-groups/${id}/notes`;
}
const share = (canEdit = false) =>
  call('Owner', 'post', '/api/notes/share', {
    noteId: s.note,
    recipientUserId: s.ids.Stranger,
    canEdit,
  });

it('una nota nueva en el grupo avisa a los demás miembros, al momento y a nadie más', async () => {
  const notes = await group();
  await call('Reader', 'post', notes, { title: 'Compra', content: 'Pan' }, 201);
  expect(await said()).toEqual([
    'Editor: Reader ha añadido una nota a Piso / Compra',
    'Owner: Reader ha añadido una nota a Piso / Compra',
  ]);
  expect(await said(90)).toEqual([]);
});

it('compartir avisa a esa persona una sola vez, aunque cambien los permisos o se repita', async () => {
  await share();
  await share(true);
  expect(await said()).toEqual(['Stranger: Owner ha compartido una nota contigo / Sintética']);
  await sql('DELETE FROM shared_notes WHERE shared_with_id=$1', [s.ids.Stranger]);
  await share();
  expect(await said()).toEqual([]);
});

it('los cambios de una hora se juntan en un aviso, con el nombre si son de una persona', async () => {
  const notes = await group();
  const { note } = await call('Owner', 'post', notes, { title: 'Compra', content: 'a' }, 201);
  await said();
  await call('Reader', 'put', `${notes}/${note.id}`, { content: 'ab', version: 1 });
  await call('Reader', 'put', `${notes}/${note.id}`, { content: 'abc', version: 2 });
  expect(await said(59)).toEqual([]);
  expect(await said(61)).toEqual([
    'Editor: Reader ha cambiado una nota / Compra',
    'Owner: Reader ha cambiado una nota / Compra',
  ]);
  await call('Reader', 'put', `${notes}/${note.id}`, { content: 'abcd', version: 3 });
  await call('Editor', 'put', `${notes}/${note.id}`, { content: 'abcde', version: 4 });
  expect(await said(61)).toContain('Owner: Han cambiado una nota / Compra');
});

it('no dice nada de una nota que ya no se puede ver, ni a quien lo tiene apagado', async () => {
  await share();
  await sql('DELETE FROM shared_notes WHERE shared_with_id=$1', [s.ids.Stranger]);
  expect(await said()).toEqual([]);

  await sql('UPDATE push_settings SET shared_new=false WHERE user_id=$1', [s.ids.Editor]);
  await sql('DELETE FROM push_devices WHERE user_id=$1', [s.ids.Owner]);
  await call('Reader', 'post', await group(), { title: 'Compra', content: 'Pan' }, 201);
  expect(await sql('SELECT 1 FROM push_jobs WHERE sent_at IS NULL')).toEqual([]);
});

it('un guardado con conflicto no deja aviso', async () => {
  const notes = await group();
  const { note } = await call('Owner', 'post', notes, { title: 'Compra', content: 'a' }, 201);
  await said();
  await call('Reader', 'put', `${notes}/${note.id}`, { content: 'z', version: 9 }, 409);
  expect(await sql('SELECT 1 FROM push_jobs WHERE sent_at IS NULL')).toEqual([]);
});
