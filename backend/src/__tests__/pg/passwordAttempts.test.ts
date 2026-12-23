import request from 'supertest';
import { ownershipFixture, ownershipPassword as password } from '../helpers/ownershipFixture';
import { storageEnv } from '../helpers/storageFixture';

let f: Awaited<ReturnType<typeof ownershipFixture>>, previous: NodeJS.ProcessEnv;
beforeEach(async () => {
  previous = { ...process.env };
  Object.assign(process.env, storageEnv, { RATE_LIMIT_LOGIN_MAX: '6' });
  f = await ownershipFixture();
});
afterEach(async () => {
  await f.close();
  process.env = previous;
});

const send = (method: 'post' | 'put' | 'delete', url: string, body: object, who = 'Owner') =>
  request(f.app)[method](url).set(f.headers[who]).send(body);

it('todo lo que vuelve a pedir la contraseña gasta los mismos intentos', async () => {
  const key = { name: 'Llave', days: 90, allNotes: true, reminders: false };
  const asking = (word: string) => [
    () => send('post', '/api/account/deletion-preview', { password: word }),
    () => send('put', '/api/account/update', { username: 'Otra', currentPassword: word }),
    () => send('post', '/api/account/read-keys', { ...key, password: word }),
    () =>
      send('post', f.base + '/transfer-ownership', { newOwnerId: f.ids.Reader, password: word }),
    () => send('post', f.base + '/leave', { successorId: f.ids.Reader, password: word }),
    () => send('delete', f.base, { password: word, confirmAllContent: true }),
  ];
  const failed: number[] = [];
  for (const ask of asking('Equivocada-1')) {
    failed.push((await ask()).status);
  }
  expect(failed).toEqual([403, 401, 403, 403, 403, 403]);
  for (const ask of asking(password)) {
    const r = await ask();
    expect([r.status, r.body.error.code]).toEqual([429, 'RATE_LIMITED']);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
  }
  // Ni a otra cuenta ni al resto de la API le afecta.
  await send('post', '/api/account/deletion-preview', { password }, 'Reader').expect(200);
  await request(f.app).get('/api/account/profile').set(f.headers.Owner).expect(200);
});
