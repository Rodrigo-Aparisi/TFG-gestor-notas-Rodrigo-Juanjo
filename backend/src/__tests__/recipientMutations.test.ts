import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import notes from '../routes/noteRoutes';
import groups from '../routes/userGroupsRoutes';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'actor@example.test' };
    next();
  },
}));
const id = '550e8400-e29b-41d4-a716-446655440001';
const app = express();
app.use(express.json());
app.use('/notes', notes);
app.use('/groups', groups);
app.use(errorHandler);
const endpoints = [
  ['post', '/notes/share', { noteId: id }],
  ['put', '/notes/' + id + '/share-permissions', { canEdit: true }],
  ['post', '/groups/' + id + '/members', {}],
  ['post', '/groups/' + id + '/invite', {}],
] as const;
beforeEach(() => {
  (pool.query as jest.Mock).mockReset();
  (pool.connect as jest.Mock).mockReset();
});
it.each(
  endpoints.flatMap(
    ([method, url, base]) =>
      [
        [method, url, { ...base, username: 'Ana' }],
        [method, url, { ...base, email: 'ana@example.test' }],
        [method, url, { ...base, recipientUserId: id, username: 'Ana' }],
        [method, url, { ...base, recipientUserId: 'id_invalido' }],
      ] as const
  )
)('rechaza contrato antiguo o ambiguo %#', async (method, url, body) => {
  const retired = url.endsWith('/invite');
  if (retired) {
    (pool.query as jest.Mock).mockResolvedValue({ rows: [{ is_member: true }], rowCount: 1 });
  }
  const result = await request(app)[method](url).send(body);
  expect(result.status).toBe(retired ? 404 : 400);
  if (!retired) {
    expect(pool.query).not.toHaveBeenCalled();
  }
  expect(pool.connect).not.toHaveBeenCalled();
});
