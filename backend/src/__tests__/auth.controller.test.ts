import { sessions } from '../services/sessions';
import { UnauthorizedError } from '../errors/AppError';
jest.mock('../services/sessions', () => ({
  sessions: { login: jest.fn(), rotate: jest.fn(), logout: jest.fn() },
}));
const grantForTest = () => ({
  token: 'acceso',
  refresh: 'renovacion',
  media: 'medios',
  sessionId: 's',
  expiresAt: new Date('2026-12-23T12:00:00Z'),
  issuedAt: new Date('2026-12-16T12:00:00Z'),
  user: {
    id: 'u',
    username: 'Ana',
    email: 'ana@example.test',
    profile_image: null,
    created_at: new Date(),
  },
  settings: { theme: 'dark', notifications_enabled: true, language: 'es' },
});
/**
 * Auth Controller Tests
 *
 * Tests for user authentication: register, login, refresh, logout
 */

import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { register, login, refreshAccessToken, logout } from '../controllers/auth.controller';
import { createTestUser, createRegisterRequest } from './testUtils';

// Mock the database
jest.mock('../database', () => ({
  pool: {
    query: jest.fn(),
  },
}));

// Mock logger
jest.mock('../config/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
  log: {
    auth: jest.fn(),
    security: jest.fn(),
    request: jest.fn(),
    success: jest.fn(),
    failure: jest.fn(),
  },
}));

// Import mocked pool
import { pool } from '../database';
const mockPool = pool as jest.Mocked<typeof pool>;

describe('Auth Controller', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockReq = {
      body: {},
      cookies: {},
      headers: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      cookie: jest.fn().mockReturnThis(),
      clearCookie: jest.fn().mockReturnThis(),
    };
    mockNext = jest.fn();

    // Clear all mocks
    jest.clearAllMocks();
    jest.mocked(sessions.login).mockReset().mockResolvedValue(grantForTest());
    jest.mocked(sessions.rotate).mockReset().mockResolvedValue(grantForTest());
    jest.mocked(sessions.logout).mockReset().mockResolvedValue(undefined);
    mockRes.setHeader = jest.fn().mockReturnThis();
  });

  describe('register', () => {
    it('should register a new user successfully', async () => {
      const registerData = createRegisterRequest();
      mockReq.body = registerData;

      const mockUser = createTestUser({
        username: registerData.username,
        email: registerData.email,
      });

      // Mock the INSERT query
      (mockPool.query as jest.Mock).mockResolvedValueOnce({
        rows: [mockUser],
        rowCount: 1,
      });

      await register(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          message: 'Usuario creado exitosamente',
          user: expect.objectContaining({
            username: registerData.username,
            email: registerData.email,
          }),
        })
      );
    });

    it('should return error when user already exists', async () => {
      const registerData = createRegisterRequest();
      mockReq.body = registerData;

      // Mock duplicate key error
      const duplicateError = new Error('duplicate key') as Error & { code: string };
      duplicateError.code = '23505';
      (mockPool.query as jest.Mock).mockRejectedValueOnce(duplicateError);

      await register(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'El usuario o correo ya existe',
          statusCode: 409,
        })
      );
    });

    it('should return error when fields are missing', async () => {
      mockReq.body = { email: 'test@example.com' }; // Missing username and password

      await register(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Todos los campos son requeridos',
          statusCode: 400,
        })
      );
    });
  });

  describe('login', () => {
    it('should login user successfully', async () => {
      mockReq.body = { email: 'ana@example.test', password: 'Clave123' };
      await login(mockReq as Request, mockRes as Response, mockNext);
      expect(sessions.login).toHaveBeenCalledWith('ana@example.test', 'Clave123');
      expect(mockRes.cookie).toHaveBeenCalledWith(
        'refresh_token',
        'renovacion',
        expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'strict' })
      );
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          token: 'acceso',
          user: expect.objectContaining({ email: 'ana@example.test' }),
        })
      );
    });
    it('should issue different refresh tokens for two logins in the same second', async () => {
      const a = grantForTest(),
        b = { ...grantForTest(), refresh: 'otra', token: 'otro' };
      jest.mocked(sessions.login).mockResolvedValueOnce(a).mockResolvedValueOnce(b);
      mockReq.body = { email: 'ana@example.test', password: 'Clave123' };
      await login(mockReq as Request, mockRes as Response, mockNext);
      await login(mockReq as Request, mockRes as Response, mockNext);
      expect(mockRes.cookie).toHaveBeenCalledWith('refresh_token', a.refresh, expect.any(Object));
      expect(mockRes.cookie).toHaveBeenCalledWith('refresh_token', b.refresh, expect.any(Object));
      expect(mockNext).not.toHaveBeenCalled();
    });
    it('should return error when user not found', async () => {
      const error = new UnauthorizedError('Credenciales no válidas', 'INVALID_CREDENTIALS');
      jest.mocked(sessions.login).mockRejectedValueOnce(error);
      mockReq.body = { email: 'ausente@example.test', password: 'Clave123' };
      await login(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalledWith(error);
    });
    it('should return error when password is incorrect', async () => {
      const error = new UnauthorizedError('Credenciales no válidas', 'INVALID_CREDENTIALS');
      jest.mocked(sessions.login).mockRejectedValueOnce(error);
      mockReq.body = { email: 'ana@example.test', password: 'otra' };
      await login(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalledWith(error);
    });
    it('should return error when fields are missing', async () => {
      mockReq.body = { email: 'ana@example.test' };
      await login(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
      expect(sessions.login).not.toHaveBeenCalled();
    });
  });
  describe('refreshAccessToken', () => {
    it('should refresh token successfully', async () => {
      mockReq.cookies = { refresh_token: 'opaco' };
      await refreshAccessToken(mockReq as Request, mockRes as Response, mockNext);
      expect(sessions.rotate).toHaveBeenCalledWith('opaco');
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'acceso', success: true })
      );
    });
    it('should return error when refresh token is missing', async () => {
      await refreshAccessToken(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 401, code: 'MISSING_REFRESH_TOKEN' })
      );
    });
    it('should return error when refresh token is invalid', async () => {
      const error = new UnauthorizedError('Sesión no válida');
      jest.mocked(sessions.rotate).mockRejectedValueOnce(error);
      mockReq.cookies = { refresh_token: 'invalido' };
      await refreshAccessToken(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalledWith(error);
      expect(mockRes.cookie).not.toHaveBeenCalled();
    });
    it('should return error when refresh token not in database', async () => {
      const error = new UnauthorizedError('Sesión no válida');
      jest.mocked(sessions.rotate).mockRejectedValueOnce(error);
      mockReq.cookies = { refresh_token: 'ausente' };
      await refreshAccessToken(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalledWith(error);
      expect(mockRes.cookie).not.toHaveBeenCalled();
    });
  });
  describe('logout', () => {
    it('should logout successfully with both tokens', async () => {
      mockReq.cookies = { refresh_token: 'opaco' };
      mockReq.headers = { authorization: 'Bearer acceso' };
      await logout(mockReq as Request, mockRes as Response, mockNext);
      expect(sessions.logout).toHaveBeenCalledWith('opaco', 'acceso');
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
    it('revokes the refresh token from the cookie and clears the cookie', async () => {
      mockReq.cookies = { refresh_token: 'opaco' };
      await logout(mockReq as Request, mockRes as Response, mockNext);
      expect(sessions.logout).toHaveBeenCalledWith('opaco', undefined);
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        'refresh_token',
        expect.objectContaining({ path: '/api/auth' })
      );
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        'media_token',
        expect.objectContaining({ path: '/api/media' })
      );
    });
    it('should logout successfully without refresh token', async () => {
      mockReq.headers = { authorization: 'Bearer acceso' };
      await logout(mockReq as Request, mockRes as Response, mockNext);
      expect(sessions.logout).toHaveBeenCalledWith(undefined, 'acceso');
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
    it('should logout successfully without any tokens', async () => {
      await logout(mockReq as Request, mockRes as Response, mockNext);
      expect(sessions.logout).toHaveBeenCalledWith(undefined, undefined);
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
  });
});
