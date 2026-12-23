import { RequestHandler } from 'express';
import { pool } from '../database';
import { ForbiddenError } from '../errors/AppError';
export const requireGroupMember: RequestHandler = async (req, _res, next) => {
  try {
    const result = await pool.query(
      'SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2',
      [req.params.id, req.user!.id]
    );
    if (!result.rows.length) {
      throw new ForbiddenError('No tienes acceso a este grupo');
    }
    next();
  } catch (error) {
    next(error);
  }
};
