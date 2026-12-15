import { RequestHandler } from 'express';
import { pool } from '../database';
import { ForbiddenError, NotFoundError } from '../errors/AppError';
export const preventOwnerExit: RequestHandler = async (req, _res, next) => {
  try {
    const group = await pool.query('SELECT owner_id FROM user_groups WHERE id = $1', [
      req.params.id,
    ]);
    if (!group.rows.length) {
      throw new NotFoundError('Grupo no encontrado');
    }
    if ((req.params.userId ?? req.user!.id) === group.rows[0].owner_id) {
      throw new ForbiddenError('Transfiere la propiedad o elimina el grupo antes de salir');
    }
    next();
  } catch (error) {
    next(error);
  }
};
