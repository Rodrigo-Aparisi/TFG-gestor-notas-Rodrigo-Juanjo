import { authenticatedLimits } from './rateLimiter';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthUser } from '../models/types';
import { AppError } from '../errors/AppError';
import { readAccess } from '../services/sessionCredentials';
import { sessions } from '../services/sessions';
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
export const authenticateToken = async (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) {
    return res
      .status(401)
      .json({
        success: false,
        error: { message: 'Es necesario iniciar sesión', code: 'AUTH_REQUIRED' },
      });
  }
  try {
    req.user = await sessions.authorize(readAccess(token));
    authenticatedLimits(req, res, next);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res
        .status(401)
        .json({
          success: false,
          error: { message: 'La sesión ha caducado', code: 'TOKEN_EXPIRED' },
          code: 'TOKEN_EXPIRED',
        });
    }
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        success: false,
        error: {
          code: error.code || 'AUTH_ERROR',
          message:
            error.code === 'AUTH_UNAVAILABLE'
              ? 'Servicio temporalmente no disponible'
              : 'Sesión no válida',
        },
        code: error.code,
      });
    }
    return res
      .status(403)
      .json({
        success: false,
        error: { message: 'Sesión no válida', code: 'INVALID_TOKEN' },
        code: 'INVALID_TOKEN',
      });
  }
};
