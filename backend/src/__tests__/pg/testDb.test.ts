import { Client } from 'pg';
import { createTestDb } from '../helpers/testDb';

afterEach(() => {
  jest.restoreAllMocks();
});

// `pool.end()` se resuelve antes de que sus clientes se hayan desconectado. Si la base se borra
// entonces, Postgres corta al que queda y ese error tumba la prueba que ya había terminado bien.
it('borra la base cuando sus clientes ya se han ido, aunque tarden', async () => {
  const db = await createTestDb();
  await Promise.all([db.pool.query('SELECT 1'), db.pool.query('SELECT 1')]);
  const cut = jest.fn();
  db.pool.on('error', cut);
  const end = Client.prototype.end;
  jest.spyOn(Client.prototype, 'end').mockImplementation(function (this: Client, done) {
    setTimeout(() => end.call(this, done), 200);
  });

  await db.drop();
  await new Promise(resolve => setTimeout(resolve, 300));

  expect(cut).not.toHaveBeenCalled();
});
