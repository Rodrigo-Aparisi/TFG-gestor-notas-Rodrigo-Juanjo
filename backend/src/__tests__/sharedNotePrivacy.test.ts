import { Request, Response } from 'express';
import { NoteSharingController } from '../controllers/note/NoteSharingController';
import { pool } from '../database';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
const query = pool.query as jest.Mock;
const controller = new NoteSharingController();
const row = {
  id: 'n',
  version: 3,
  title: 'Título',
  content: 'Texto',
  color: '#ffffff',
  images: ['/uploads/note-images/privada.png'],
  user_id: 'secreto',
  deleted_at: 'privado',
  shared_by: 'Autor',
  created_at: 'fecha',
  can_edit: true,
  include_images: false,
};
const response = () => ({ json: jest.fn(), status: jest.fn().mockReturnThis() });
beforeEach(() => query.mockReset().mockResolvedValue({ rows: [row] }));
it.each([false, null, true])('proyecta lista y edición, include_images=%s', async include => {
  const data = { ...row, include_images: include };
  query.mockResolvedValue({ rows: [data] });
  const list = response();
  const edit = response();
  const next = jest.fn();
  const req = { user: { id: 'lector' }, params: { id: 'n' }, body: { title: 'Título' } };
  await controller.getSharedNotes(req as unknown as Request, list as unknown as Response, next);
  await controller.updateSharedNote(req as unknown as Request, edit as unknown as Response, next);
  expect(next).not.toHaveBeenCalled();
  const expected = {
    id: 'n',
    version: 3,
    title: 'Título',
    content: 'Texto',
    color: '#ffffff',
    images: include === true ? row.images : [],
    shared_by: 'Autor',
    can_edit: true,
    include_images: include === true,
    created_at: 'fecha',
  };
  expect(list.json).toHaveBeenCalledWith({ sharedNotes: [expected] });
  expect(edit.json).toHaveBeenCalledWith({ success: true, note: expected });
});
it.each(['images', 'user_id', 'is_deleted', 'color'])('rechaza %s antes de SQL', async field => {
  const res = response();
  const next = jest.fn();
  await controller.updateSharedNote(
    {
      user: { id: 'lector' },
      params: { id: 'n' },
      body: { title: 'x', [field]: 'x' },
    } as unknown as Request,
    res as unknown as Response,
    next
  );
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  expect(query).not.toHaveBeenCalled();
});

jest.mock('../utils/db', () => ({
  withTransaction: (work: (client: unknown) => unknown) =>
    work(jest.requireMock('../database').pool),
}));
jest.mock('../utils/noteLocks', () => ({
  lockNote: async () => {},
  lockAccounts: async () => {},
}));
