import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import notes from '../routes/noteRoutes';
import groups from '../routes/userGroupsRoutes';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.headers.authorization) {
      return res.sendStatus(401);
    }
    req.user = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'actor@example.test' };
    next();
  },
}));
const id = '550e8400-e29b-41d4-a716-446655440001';
const app = express();
app.use('/notes', notes);
app.use('/groups', groups);
app.use(errorHandler);
const q = pool.query as jest.Mock;
beforeEach(() => q.mockReset());
it.each([
  '/notes/users?query=%25',
  '/notes/users?query=ana&query=bea',
  '/notes/users?query=ab',
  '/groups/' + id + '/search-users?q=%25',
  '/groups/' + id + '/search-users?q=ana&q=bea',
  '/groups/' + id + '/search-users?q=ab',
])('rechaza query inválida antes de SQL: %s', async url => {
  expect((await request(app).get(url).set('Authorization', 'doble')).status).toBe(400);
  expect(q).not.toHaveBeenCalled();
});
it.each(['/notes/users?query=ana', '/groups/' + id + '/search-users?q=ana'])(
  'requiere autenticación: %s',
  async url => {
    expect((await request(app).get(url)).status).toBe(401);
    expect(q).not.toHaveBeenCalled();
  }
);
it('nota usa igualdad literal y proyecta solo id y nombre', async () => {
  q.mockResolvedValueOnce({
    rows: [{ id, username: 'A_B', email: 'SEÑUELO', profile_image: 'SEÑUELO' }],
  });
  const r = await request(app)
    .get('/notes/users')
    .query({ query: ' A_B ' })
    .set('Authorization', 'doble');
  expect(r.body).toEqual({ users: [{ id, username: 'A_B' }] });
  expect(q.mock.calls[0][0]).toContain('username_key = lower(btrim($1))');
  expect(q.mock.calls[0][0]).not.toMatch(/ILIKE|LIKE/);
  expect(q.mock.calls[0][1]).toEqual(['A_B']);
});
it('grupo filtra membresía en SQL y no proyecta perfil', async () => {
  q.mockResolvedValueOnce({ rows: [{ role: 'member' }] })
    .mockResolvedValueOnce({ rows: [{ is_member: true }] })
    .mockResolvedValueOnce({
      rows: [{ id, username: 'Ana', profile_image: 'SEÑUELO', email: 'SEÑUELO' }],
    });
  const r = await request(app)
    .get('/groups/' + id + '/search-users?q=ana')
    .set('Authorization', 'doble');
  expect(r.body).toEqual({ users: [{ id, username: 'Ana' }] });
  expect(q.mock.calls[2][0]).toContain('NOT EXISTS');
  expect(q.mock.calls[2][0]).toContain('username_key = lower(btrim($1))');
  expect(q.mock.calls[2][1]).toEqual(['ana', id]);
});
it('un ajeno no busca destinatarios del grupo', async () => {
  q.mockResolvedValueOnce({ rows: [] });
  expect(
    (
      await request(app)
        .get('/groups/' + id + '/search-users?q=ana')
        .set('Authorization', 'doble')
    ).status
  ).toBe(403);
  expect(q).toHaveBeenCalledTimes(1);
});
