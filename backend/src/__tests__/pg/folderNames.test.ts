import request from 'supertest';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

let f: SharingFixture;
let headers: Record<string, Record<string, string>>;
beforeAll(async () => {
  f = await openSharingFixture();
});
beforeEach(async () => {
  ({ headers } = await seedSharing(f));
});
afterAll(async () => {
  await f.close();
});
const create = (name: string, who = 'Owner') =>
  request(f.app)
    .post('/api/groups')
    .set(headers[who])
    .send({ name })
    .then(r => r);
const rename = (id: string, name: string, color = '#112233') =>
  request(f.app)
    .put('/api/groups/' + id)
    .set(headers.Owner)
    .send({ name, color })
    .then(r => r);

it('no crea dos carpetas con el mismo nombre, sin mirar mayúsculas', async () => {
  expect((await create('Año nuevo')).status).toBe(201);
  const again = await create('  AÑO NUEVO ');
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe('FOLDER_NAME_TAKEN');
  expect((await create('Año nuevo', 'Reader')).status).toBe(201);
});

it('al cambiar una carpeta puede conservar su nombre, no coger el de otra', async () => {
  await create('Casa');
  const { id } = (await create('Trabajo')).body.group;
  expect((await rename(id, 'casa')).body.error?.code).toBe('FOLDER_NAME_TAKEN');
  const same = await rename(id, 'TRABAJO', '#445566');
  expect(same.status).toBe(200);
  expect(same.body.group).toMatchObject({ name: 'TRABAJO', color: '#445566' });
});

it('dos peticiones a la vez con el mismo nombre crean una sola', async () => {
  const statuses = (await Promise.all([create('Viaje'), create('viaje'), create('VIAJE')]))
    .map(r => r.status)
    .sort();
  expect(statuses).toEqual([201, 409, 409]);
});
