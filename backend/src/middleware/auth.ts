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
    return res.status(401).json({ success: false, error: 'Access denied - No token' });
  }
  try {
    req.user = await sessions.authorize(readAccess(token));
    authenticatedLimits(req, res, next);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res
        .status(401)
        .json({ success: false, error: 'Token expired', code: 'TOKEN_EXPIRED' });
    }
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        success: false,
        error:
          error.code === 'AUTH_UNAVAILABLE'
            ? 'Servicio temporalmente no disponible'
            : 'Sesión no válida',
        code: error.code,
      });
    }
    return res.status(403).json({ success: false, error: 'Invalid token', code: 'INVALID_TOKEN' });
  }
};
