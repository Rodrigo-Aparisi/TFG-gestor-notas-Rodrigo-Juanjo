import { randomUUID } from 'crypto';
import { sessions } from '../services/sessions';
import { mint } from '../services/sessionCredentials';
import { UnauthorizedError, ServiceUnavailableError } from '../errors/AppError';
/**
 * Auth Middleware Tests — authenticateToken
 *
 * Casos cubiertos:
 * - Token ausente → 401
 * - Token válido → next() + req.user poblado
 * - JWT de propósito media usado como acceso → 403
 * - Token expirado → 401 + code TOKEN_EXPIRED
 * - Token malformado → 403 + code INVALID_TOKEN
 * - Token firmado con secreto incorrecto → 403
 * - Sesión revocada → 401
 * - Error de BD al comprobar sesión → 503 (fail-closed)
 */

import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { authenticateToken } from '../middleware/auth';

jest.mock('../database', () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock('../services/sessions', () => ({ sessions: { authorize: jest.fn() } }));
const userUuid = '550e8400-e29b-41d4-a716-446655440000';
const makeAccessToken = (_payload: Record<string, unknown> = {}, expiresIn = 600): string => {
  const now = new Date();
  return mint(
    {
      id: randomUUID(),
      user_id: userUuid,
      auth_version: 1,
      expires_at: new Date(now.getTime() + expiresIn * 1000),
    },
    now,
    'access'
  );
};
const makeExpiredToken = (): string => {
  const past = new Date(Date.now() - 7200000);
  return mint(
    {
      id: randomUUID(),
      user_id: userUuid,
      auth_version: 1,
      expires_at: new Date(past.getTime() + 600000),
    },
    past,
    'access'
  );
};

const mockReq = (overrides: Partial<Request> = {}): Partial<Request> => ({
  headers: {},
  body: {},
  originalUrl: '/api/notes',
  ...overrides,
});

const mockRes = (): Partial<Response> => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
  locals: {},
});

describe('authenticateToken middleware', () => {
  let mockNext: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(sessions.authorize).mockReset().mockResolvedValue({
      id: 'user-xyz',
      email: 'user@test.com',
      sessionId: 's',
      authVersion: 1,
    });
    mockNext = jest.fn();
  });

  describe('token ausente', () => {
    it('devuelve 401 cuando no hay header Authorization', async () => {
      const req = mockReq({ headers: {} }) as Request;
      const res = mockRes() as Response;

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ message: expect.any(String), code: expect.any(String) }),
        })
      );
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('token válido', () => {
    it('llama a next() y establece req.user', async () => {
      const token = makeAccessToken({ id: 'user-xyz' });
      const req = mockReq({ headers: { authorization: `Bearer ${token}` } }) as Request;
      const res = mockRes() as Response;

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(mockNext).toHaveBeenCalledWith();
      expect((req as Request & { user?: { id: string } }).user?.id).toBe('user-xyz');
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('refresh token usado como access token', () => {
    it('devuelve 403 para propósito media', async () => {
      const now = new Date();
      const refreshToken = mint(
        {
          id: randomUUID(),
          user_id: userUuid,
          auth_version: 1,
          expires_at: new Date(now.getTime() + 604800000),
        },
        now,
        'media'
      );
      const req = mockReq({ headers: { authorization: `Bearer ${refreshToken}` } }) as Request;
      const res = mockRes() as Response;

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('token expirado', () => {
    it('devuelve 401 con code TOKEN_EXPIRED', async () => {
      const expiredToken = makeExpiredToken();
      const req = mockReq({ headers: { authorization: `Bearer ${expiredToken}` } }) as Request;
      const res = mockRes() as Response;

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'TOKEN_EXPIRED' }));
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('token malformado o con secreto incorrecto', () => {
    it('devuelve 403 con code INVALID_TOKEN para token garbage', async () => {
      const req = mockReq({ headers: { authorization: 'Bearer this.is.garbage' } }) as Request;
      const res = mockRes() as Response;

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'INVALID_TOKEN' }));
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('devuelve 403 para token firmado con secreto distinto', async () => {
      const badToken = jwt.sign({ id: 'user-xyz', email: 'user@test.com' }, 'wrong-secret', {
        expiresIn: 3600,
      });
      const req = mockReq({ headers: { authorization: `Bearer ${badToken}` } }) as Request;
      const res = mockRes() as Response;

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('token en blacklist', () => {
    it('devuelve 401 cuando la sesión está revocada', async () => {
      const token = makeAccessToken({ id: 'user-xyz' });
      const req = mockReq({ headers: { authorization: `Bearer ${token}` } }) as Request;
      const res = mockRes() as Response;

      jest
        .mocked(sessions.authorize)
        .mockRejectedValueOnce(new UnauthorizedError('Sesión revocada', 'SESSION_REVOKED'));

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SESSION_REVOKED' }));
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('error de BD al comprobar blacklist', () => {
    it('devuelve 503 (fail-closed)', async () => {
      const token = makeAccessToken({ id: 'user-xyz' });
      const req = mockReq({ headers: { authorization: `Bearer ${token}` } }) as Request;
      const res = mockRes() as Response;

      jest
        .mocked(sessions.authorize)
        .mockRejectedValueOnce(
          new ServiceUnavailableError('Servicio temporalmente no disponible', 'AUTH_UNAVAILABLE')
        );

      await authenticateToken(req, res, mockNext as unknown as NextFunction);

      expect(res.status).toHaveBeenCalledWith(503);
      expect(mockNext).not.toHaveBeenCalled();
    });
  });
});
