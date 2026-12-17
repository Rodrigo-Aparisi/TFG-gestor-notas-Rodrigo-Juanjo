import { pool } from '../database';
import bcrypt from 'bcrypt';
import { deleteAccountSafely } from '../services/accountDeletion';
jest.mock('../database', () => ({ pool: { connect: jest.fn() } }));
jest.mock('bcrypt', () => ({ compare: jest.fn() }));
const client = { query: jest.fn(), release: jest.fn() };
beforeEach(() => {
  client.query.mockReset();
  client.release.mockClear();
  (pool.connect as jest.Mock).mockResolvedValue(client);
  (bcrypt.compare as jest.Mock).mockResolvedValue(true);
});
function arrange(blocked: boolean) {
  client.query.mockImplementation(async (sql: string) => {
    if (
      sql.startsWith('SELECT id,password FROM users') ||
      sql.startsWith('SELECT password, profile_image FROM users')
    ) {
      return { rows: [{ id: 'u', password: 'hash' }], rowCount: 1 };
    }
    if (sql.includes('AS blocked')) {
      return { rows: [{ blocked }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT id,name FROM user_groups')) {
      return { rows: blocked ? [{ id: 'g', name: 'Sintético' }] : [], rowCount: blocked ? 1 : 0 };
    }
    return { rows: [], rowCount: 0 };
  });
}
it('no borra al autor o propietario y revierte', async () => {
  arrange(true);
  await expect(deleteAccountSafely('u', 'Pass1234')).rejects.toMatchObject({
    statusCode: 409,
    code: 'OWNED_GROUPS_PENDING',
  });
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});
it('borra cuenta personal después de reautenticar y comprobar dependencias', async () => {
  arrange(false);
  await expect(deleteAccountSafely('u', 'Pass1234')).resolves.toBeNull();
  expect(client.query).toHaveBeenCalledWith('DELETE FROM users WHERE id=$1', ['u']);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});
it('contraseña incorrecta no alcanza el DELETE', async () => {
  arrange(false);
  (bcrypt.compare as jest.Mock).mockResolvedValue(false);
  await expect(deleteAccountSafely('u', 'mala')).rejects.toMatchObject({
    statusCode: 403,
    code: 'REAUTH_FAILED',
  });
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
});
it('fallo SQL revierte y libera', async () => {
  arrange(false);
  client.query.mockImplementation(async (sql: string) => {
    if (sql.startsWith('SELECT id,password FROM users')) {
      throw new Error('fallo sintético');
    }
    return { rows: [], rowCount: 0 };
  });
  await expect(deleteAccountSafely('u', 'Pass1234')).rejects.toThrow('fallo sintético');
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});
