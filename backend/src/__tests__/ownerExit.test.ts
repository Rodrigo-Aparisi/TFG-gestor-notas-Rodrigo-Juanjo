import express from 'express';
import request from 'supertest';
import userGroups from '../routes/userGroupsRoutes';
import { pool } from '../database';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: req.headers['x-test-user'] as string, email: 'u@example.test' };
    next();
  },
}));
jest.mock('../middleware/upload', () => ({
  upload: { single: () => (_req: unknown, _res: unknown, next: () => void) => next() },
  handleMulterError: (_req: unknown, _res: unknown, next: () => void) => next(),
  deleteImage: jest.fn(),
}));
const owner = '550e8400-e29b-41d4-a716-446655440001';
const member = '550e8400-e29b-41d4-a716-446655440002';
const group = '550e8400-e29b-41d4-a716-446655440003';
const query = pool.query as jest.Mock;
const app = express();
app.use(express.json(), userGroups, errorHandler);
beforeEach(() => {
  query.mockReset().mockImplementation(async (sql: string, values: unknown[] = []) => {
    if (sql.startsWith('SELECT id,password FROM users')) {
      return { rows: (values[0] as string[]).map(id => ({ id, password: 'hash' })), rowCount: 1 };
    }
    if (sql.includes('FROM user_groups')) {
      return { rows: [{ id: group, owner_id: owner }], rowCount: 1 };
    }
    if (sql.includes('SELECT role')) {
      return { rows: [{ role: values[1] === owner ? 'owner' : 'member' }], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });
  (pool.connect as jest.Mock).mockResolvedValue({ query, release: jest.fn() });
});
it.each(['delete', 'post'] as const)('propietario no sale por %s', async method => {
  const path = method === 'delete' ? `/${group}/members/${owner}` : `/${group}/leave`;
  expect((await request(app)[method](path).set('x-test-user', owner).send({})).status).toBe(
    method === 'post' ? 409 : 403
  );
  expect(query.mock.calls.some(([sql]) => sql.includes('DELETE'))).toBe(false);
});
it.each(['delete', 'post'] as const)('miembro sale por %s', async method => {
  const path = method === 'delete' ? `/${group}/members/${member}` : `/${group}/leave`;
  expect((await request(app)[method](path).set('x-test-user', member).send({})).status).toBe(200);
  expect(query.mock.calls.some(([sql]) => sql.includes('DELETE'))).toBe(true);
});
