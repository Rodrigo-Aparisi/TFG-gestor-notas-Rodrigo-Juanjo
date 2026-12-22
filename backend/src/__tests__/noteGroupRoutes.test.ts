import { Request, Response } from 'express';
import { pool } from '../database';
import { NoteGroupController } from '../controllers/note/NoteGroupController';
import router from '../routes/noteGroupRoutes';

jest.mock('../database', () => ({ pool: { connect: jest.fn(), query: jest.fn() } }));

it.each(['createGroup', 'reorderGroups'] as const)(
  '%s entrega el fallo de conexión a Express',
  async method => {
    const error = new Error('base no disponible');
    jest.mocked(pool.connect).mockRejectedValueOnce(error as never);
    const next = jest.fn();
    await expect(
      new NoteGroupController()[method]({ body: {} } as Request, {} as Response, next)
    ).resolves.toBeUndefined();
    expect(next).toHaveBeenCalledWith(error);
  }
);

it('todas las rutas capturan promesas rechazadas', () => {
  for (const layer of router.stack) {
    if (layer.route) {
      const handler = layer.route.stack[layer.route.stack.length - 1].handle;
      expect(handler.constructor.name).not.toBe('AsyncFunction');
    }
  }
});
