import { lockPrincipals, lockAccountGroups } from '../services/groupLocks';
jest.mock('../services/groupLocks', () => ({
  lockPrincipals: jest.fn(),
  lockAccountGroups: jest.fn(),
}));
beforeEach(() => {
  (lockPrincipals as jest.Mock).mockResolvedValue({
    users: [{ id: 'u', password: 'hash' }],
    groups: [],
  });
  (lockAccountGroups as jest.Mock).mockResolvedValue({
    users: [{ id: 'u', password: 'hash' }],
    groups: [],
  });
});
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
    if (sql.startsWith('SELECT password, profile_image FROM users')) {
      return { rows: [{ password: 'hash', profile_image: '/uploads/profile-images/a.png' }] };
    }
    if (sql.includes('AS blocked')) {
      return { rows: [{ blocked }] };
    }
    if (sql.startsWith('SELECT id FROM notes')) {
      return { rows: [] };
    }
    return { rows: [], rowCount: 1 };
  });
}
it('no borra al autor o propietario y revierte', async () => {
  arrange(true);
  await expect(deleteAccountSafely('u', 'Pass1234')).rejects.toMatchObject({
    statusCode: 409,
    code: 'COLLABORATION_DELETE_BLOCKED',
  });
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});
it('borra cuenta personal después de reautenticar y comprobar dependencias', async () => {
  arrange(false);
  await expect(deleteAccountSafely('u', 'Pass1234')).resolves.toBeNull();
  expect(client.query).toHaveBeenCalledWith('DELETE FROM users WHERE id = $1', ['u']);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});
it('contraseña incorrecta no alcanza el DELETE', async () => {
  arrange(false);
  (bcrypt.compare as jest.Mock).mockResolvedValue(false);
  await expect(deleteAccountSafely('u', 'mala')).rejects.toMatchObject({ statusCode: 401 });
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
});
it('fallo SQL revierte y libera', async () => {
  arrange(false);
  client.query.mockImplementation(async (sql: string) => {
    if (sql.startsWith('SELECT password, profile_image FROM users')) {
      throw new Error('fallo sintético');
    }
    return { rows: [] };
  });
  await expect(deleteAccountSafely('u', 'Pass1234')).rejects.toThrow('fallo sintético');
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});
