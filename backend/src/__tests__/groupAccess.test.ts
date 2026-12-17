import express from 'express';
import request from 'supertest';
import userGroups from '../routes/userGroupsRoutes';
import personalGroups from '../routes/noteGroupRoutes';
import { pool } from '../database';
import { upload, deleteImage } from '../middleware/upload';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: '550e8400-e29b-41d4-a716-446655440002', email: 'a@example.test' };
    next();
  },
}));
jest.mock('../middleware/upload', () => {
  const parser = jest.fn((req, _res, next) => {
    req.file = { filename: 'prueba.png', path: '/archivo-sintetico' };
    next();
  });
  return {
    upload: { single: () => parser },
    handleMulterError: (_req: unknown, _res: unknown, next: () => void) => next(),
    deleteImage: jest.fn().mockResolvedValue(undefined),
  };
});
const group = '550e8400-e29b-41d4-a716-446655440001';
const actor = '550e8400-e29b-41d4-a716-446655440002';
const noteId = '550e8400-e29b-41d4-a716-446655440003';
const image = 'http://localhost:5000/uploads/group-note-images/prueba.png';
const note = {
  id: noteId,
  user_id: actor,
  group_id: group,
  title: 'Nota',
  images: [image],
  is_pinned: true,
};
const parser = upload.single('image') as jest.Mock;
const query = pool.query as jest.Mock;
let member = false;
const app = express();
app.use(express.json());
app.use('/api/user-groups', userGroups);
app.use('/api/groups', personalGroups);
app.use(errorHandler);
beforeEach(() => {
  member = false;
  parser.mockClear();
  (deleteImage as jest.Mock).mockClear();
  query.mockReset().mockImplementation(async (sql: string) => {
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql) || sql.startsWith('SET LOCAL')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM attachment_scopes')) {
      return {
        rows: [{ id: '550e8400-e29b-41d4-a716-446655440004', kind: 'group', group_id: group }],
        rowCount: 1,
      };
    }
    if (sql.includes('INSERT INTO attachment_scopes')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM attachment_budget')) {
      return { rows: [{ singleton: true }], rowCount: 1 };
    }
    if (sql.includes('FROM user_groups')) {
      return { rows: [{ id: group }], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM group_note_attachments')) {
      return { rows: [], rowCount: 0 };
    }

    if (sql.includes('JOIN group_members')) {
      return { rows: member ? [note] : [], rowCount: member ? 1 : 0 };
    }
    if (sql.includes('FROM group_members')) {
      return {
        rows: member ? [{ role: 'member', is_member: true }] : [],
        rowCount: member ? 1 : 0,
      };
    }
    if (sql.includes('SELECT username')) {
      return { rows: [{ username: 'Autor' }] };
    }
    return { rows: [note], rowCount: 1 };
  });
  (pool.connect as jest.Mock).mockReset().mockResolvedValue({
    query: jest.fn((sql: string, args?: unknown[]) => query(sql, args)),
    release: jest.fn(),
  });
});
it.each(['put', 'delete', 'patch'] as const)('autor expulsado recibe 403 en %s', async method => {
  const suffix = method === 'patch' ? '/pin' : '';
  const response = await request(app)
    [method](`/api/user-groups/${group}/notes/${noteId}${suffix}`)
    .send(method === 'put' ? { title: 'Editada' } : {});
  expect(response.status).toBe(403);
  expect(query.mock.calls.some(([sql]) => /UPDATE|DELETE/.test(sql))).toBe(false);
  expect(deleteImage).not.toHaveBeenCalled();
});

it.each(['put', 'delete', 'patch'] as const)(
  'miembro actual llega al controlador %s',
  async method => {
    member = true;
    const suffix = method === 'patch' ? '/pin' : '';
    expect(
      (
        await request(app)
          [method](`/api/user-groups/${group}/notes/${noteId}${suffix}`)
          .send(method === 'put' ? { title: 'Editada' } : {})
      ).status
    ).toBe(200);
    expect(query.mock.calls.some(([sql]) => /UPDATE|DELETE/.test(sql))).toBe(true);
    if (method === 'delete') {
      expect(pool.connect).toHaveBeenCalledTimes(1);
      expect(deleteImage).not.toHaveBeenCalled();
    }
  }
);

it('alias de borrado por índice no existe para ningún actor', async () => {
  const route = `/api/groups/notes/${noteId}/images/0`;
  expect((await request(app).delete(route)).status).toBe(404);
  member = true;
  expect((await request(app).delete(route)).status).toBe(404);
  expect(deleteImage).not.toHaveBeenCalled();
});

it.each(['/api/groups/notes/upload-image', '/api/user-groups/notes/upload-image'])(
  'no existe subida sin contexto %s',
  async path => {
    member = true;
    expect((await request(app).post(path).send({})).status).toBe(404);
    expect(parser).not.toHaveBeenCalled();
  }
);
