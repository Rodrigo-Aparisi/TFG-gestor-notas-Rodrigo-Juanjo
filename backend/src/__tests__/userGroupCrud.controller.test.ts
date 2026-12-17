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
/**
 * UserGroupCrudController Tests
 *
 * createUserGroup: un nombre vacío tras BEGIN debe hacer ROLLBACK antes de liberar el
 * cliente (L-07: si no, el cliente vuelve al pool "idle in transaction").
 */

import { Request, Response, NextFunction } from 'express';
import { UserGroupCrudController } from '../controllers/usergroup/UserGroupCrudController';
import { pool } from '../database';

jest.mock('../database', () => ({
  pool: {
    query: jest.fn(),
    connect: jest.fn(),
  },
}));

const mockConnect = pool.connect as jest.Mock;

describe('UserGroupCrudController.createUserGroup', () => {
  it.each(['', '   '])(
    'rolls back before releasing the client when the name is blank (%p)',
    async name => {
      // El ROLLBACK queda pendiente hasta finishRollback(): release debe esperar a que termine.
      let finishRollback: () => void = () => undefined;
      const client = {
        query: jest.fn((sql: string) =>
          sql === 'ROLLBACK'
            ? new Promise(resolve => {
                finishRollback = () => resolve({ rows: [] });
              })
            : Promise.resolve({ rows: [] })
        ),
        release: jest.fn(),
      };
      mockConnect.mockResolvedValueOnce(client);
      const next = jest.fn();
      const req = {
        body: { name, description: 'Grupo de prueba' },
        user: { id: 'owner-user-id', email: 'owner@example.com' },
      } as unknown as Request;
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;

      const done = new UserGroupCrudController().createUserGroup(req, res, next as NextFunction);
      await new Promise(resolve => setImmediate(resolve));

      expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'ROLLBACK']);
      expect(client.release).not.toHaveBeenCalled();

      finishRollback();
      await done;

      expect(client.release).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    }
  );
});
