import express from 'express';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { getUploadsDir } from '../config/uploads';
import { getGroupNoteImageUrl } from '../utils/urlHelpers';
import { pool } from '../database';
import notes from '../routes/noteRoutes';
import groups from '../routes/noteGroupRoutes';
import account from '../routes/accountRoutes';
import userGroups from '../routes/userGroupsRoutes';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'a@example.test' };
    next();
  },
}));
jest.mock('../middleware/upload', () => ({
  ...jest.requireActual('../middleware/upload'),
  upload: {
    single: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
      next(),
  },
  profileImageUpload: {
    single: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
      next(),
  },
  handleMulterError: (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next(),
}));
const id = '550e8400-e29b-41d4-a716-446655440000';
const app = express();
app.use(express.json());
app.use('/notes', notes);
app.use('/groups', groups);
app.use('/account', account);
app.use('/user-groups', userGroups);
app.use(errorHandler);
beforeEach(() => {
  (pool.query as jest.Mock).mockReset().mockResolvedValue({ rows: [{ role: 'member' }] });
  (pool.connect as jest.Mock).mockReset().mockResolvedValue({
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: jest.fn(),
  });
});
it.each([
  ['put', `/notes/shared-notes/${id}`, { title: 'x', images: [] }],
  ['post', '/notes/share', { noteId: id, recipientUserId: id, canEdit: 'false' }],
  ['put', '/account/settings', { notifications_enabled: 'false' }],
  ['post', '/groups/add-note', { groupId: id, noteId: id }],
  ['put', '/groups/reorder', { groupIds: ['1', '1'] }],
  ['put', `/user-groups/${id}/notes/${id}`, { user_id: id }],
  ['put', `/user-groups/${id}/members/${id}/role`, { role: 'owner' }],
] as const)('rechaza %s %s antes de una escritura', async (method, path, body) => {
  const result = await request(app)[method](path).send(body);
  expect(result.status).toBe(400);
  expect(
    (pool.query as jest.Mock).mock.calls.some(([sql]) => /INSERT|UPDATE|DELETE/.test(sql))
  ).toBe(false);
  expect(pool.connect).not.toHaveBeenCalled();
});
it('rechaza parámetros y query repetida antes de SQL', async () => {
  expect((await request(app).put('/notes/id-invalido').send({ title: 'x' })).status).toBe(400);
  expect((await request(app).get('/notes?page=1&page=2')).status).toBe(400);
  expect(pool.query).not.toHaveBeenCalled();
});
it('false llega a la inserción de ajustes', async () => {
  (pool.query as jest.Mock)
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ notifications_enabled: false }] });
  const result = await request(app).put('/account/settings').send({ notifications_enabled: false });
  expect(result.status).toBe(200);
  expect((pool.query as jest.Mock).mock.calls[1][1]).toEqual([id, 'dark', false, 'es']);
});
it('la imagen guardada por el contrato sigue llegando a unlink al borrar la nota', async () => {
  const image = getGroupNoteImageUrl('persistida.png');
  const noteId = '550e8400-e29b-41d4-a716-446655440001';
  let storedImages: string[] = [image];
  const unlink = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
  (pool.query as jest.Mock).mockImplementation(async (sql: string, values: unknown[] = []) => {
    if (sql.includes('FROM group_members')) {
      return { rows: [{ role: 'member', is_member: true }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO group_notes')) {
      storedImages = values[4] as string[];
      return { rows: [{ id: noteId, user_id: id, group_id: id, images: storedImages }] };
    }
    if (sql.includes('SELECT username')) {
      return { rows: [{ username: 'Ana' }] };
    }
    if (sql.includes('SELECT images')) {
      return { rows: [{ images: storedImages }] };
    }
    if (sql.includes('SELECT user_id')) {
      return { rows: [{ user_id: id }] };
    }
    return { rows: [], rowCount: 1 };
  });
  try {
    const created = await request(app)
      .post(`/user-groups/${id}/notes`)
      .send({ title: 'Imagen', images: [image] });
    expect(created.status).toBe(400);
    expect(storedImages).toEqual([image]);
    expect((await request(app).delete(`/user-groups/${id}/notes/${noteId}`)).status).toBe(200);
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(unlink).toHaveBeenCalledWith(
      path.join(getUploadsDir(), 'group-note-images', 'persistida.png')
    );
  } finally {
    unlink.mockRestore();
  }
});
it.each([
  ['page=0', 50, 0],
  ['limit=0', 50, 0],
  ['limit=101', 100, 0],
  ['page=1000001', 50, 49999950],
  ['page=0&limit=0', 50, 0],
  ['page=1000001&limit=500', 100, 99999900],
  ['page=-2&limit=-5', 1, 0],
] as const)('recorta la paginación PB-20: %s', async (query, limit, offset) => {
  (pool.query as jest.Mock)
    .mockReset()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ count: '0' }] })
    .mockResolvedValueOnce({ rows: [] });
  expect((await request(app).get('/notes?' + query)).status).toBe(200);
  expect(pool.query).toHaveBeenCalledTimes(3);
  expect(pool.query).toHaveBeenNthCalledWith(3, expect.stringContaining('LIMIT $2 OFFSET $3'), [
    id,
    limit,
    offset,
  ]);
});
it.each([
  'page=abc',
  'limit=abc',
  'page=1.5',
  'limit=1.5',
  'page=',
  'limit=',
  'page=5abc',
  'limit=5abc',
  'page=%205',
  'limit=%205',
  'limit=1&limit=2',
  'unknown=1',
  'paginate=yes',
  'paginate=true&paginate=false',
])('rechaza query mal formada antes de SQL: %s', async query => {
  expect((await request(app).get('/notes?' + query)).status).toBe(400);
  expect(pool.query).not.toHaveBeenCalled();
});
it('rechaza la URL histórica de otro origen antes de escribir', async () => {
  const response = await request(app)
    .put(`/user-groups/${id}/notes/${id}`)
    .send({ images: ['https://origen-antiguo.test/uploads/group-note-images/foto.png'] });
  expect(response.status).toBe(400);
  expect(
    (pool.query as jest.Mock).mock.calls.some(([sql]) => /INSERT|UPDATE|DELETE/.test(sql))
  ).toBe(false);
});
