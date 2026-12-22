import { deleteAccountSafely, OwnedGroupsError } from '../services/accountDeletion';
jest.mock('../services/accountDeletion', () => ({
  ...jest.requireActual('../services/accountDeletion'),
  deleteAccountSafely: jest.fn(),
}));
import { lockPrincipals, lockAccountGroups } from '../services/groupLocks';
jest.mock('../services/groupLocks', () => ({
  lockPrincipals: jest.fn(),
  lockAccountGroups: jest.fn(),
}));
beforeEach(() => {
  (lockPrincipals as jest.Mock).mockResolvedValue({
    users: [{ id: 'u', password: 'hash' }],
    groups: [],
  });
  (lockAccountGroups as jest.Mock).mockResolvedValue({
    users: [{ id: 'u', password: 'hash' }],
    groups: [],
  });
});
/**
 * Account Controller Tests
 *
 * Tests for user account management: getProfile, getUserSettings,
 * updateUserSettings, deleteAccount.
 */

import { Request, Response, NextFunction } from 'express';
import { safeDeleteFile } from '../utils/pathHelpers';
import { accountController } from '../controllers/accountController';
import { NotFoundError, ForbiddenError, BadRequestError } from '../errors/AppError';

// Mock bcrypt
jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('$2b$10$mockhash'),
  compare: jest.fn(),
}));

// Mock the database
jest.mock('../database', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
}));

jest.mock('../utils/pathHelpers', () => ({
  safeDeleteFile: jest.fn().mockResolvedValue(true),
  extractSafeRelativePath: jest.fn((p: string) => p),
}));

jest.mock('../utils/urlHelpers', () => ({
  getBaseServerUrl: jest.fn(() => 'http://localhost:3001'),
  getProfileImageUrl: jest.fn((url: string | null) => url),
}));

jest.mock('../config/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  log: { auth: jest.fn(), security: jest.fn(), db: jest.fn(), failure: jest.fn() },
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

// Import mocked pool
import { pool } from '../database';
const mockPool = pool as jest.Mocked<typeof pool>;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function authReq(
  body: Record<string, unknown> = {},
  user: { id: string; email: string } = { id: 'u-1', email: 'u@test.com' }
): Partial<Request> {
  return { body, user } as Partial<Request>;
}

function mockRes(): Partial<Response> {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    clearCookie: jest.fn().mockReturnThis(),
  };
}

function mockNext(): jest.Mock {
  return jest.fn();
}

// ─── getProfile ───────────────────────────────────────────────────────────────

describe('accountController.getProfile', () => {
  it('returns 200 with user data when the query finds the user', async () => {
    const req = authReq();
    const res = mockRes();
    const next = mockNext();

    (mockPool.query as jest.Mock).mockResolvedValueOnce({
      rows: [
        {
          id: 'u-1',
          username: 'testuser',
          email: 'u@test.com',
          profile_image: null,
          created_at: new Date().toISOString(),
        },
      ],
      rowCount: 1,
    });

    await accountController.getProfile(req as Request, res as Response, next);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ id: 'u-1', username: 'testuser' }),
      })
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next with a 404 NotFoundError when the query returns no rows', async () => {
    const req = authReq();
    const res = mockRes();
    const next = mockNext();

    (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [], rowCount: 0 });

    await accountController.getProfile(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledWith(expect.any(NotFoundError));
    expect((next.mock.calls[0][0] as NotFoundError).statusCode).toBe(404);
    expect(res.json).not.toHaveBeenCalled();
  });
});

// ─── getUserSettings ──────────────────────────────────────────────────────────

describe('accountController.getUserSettings', () => {
  it('returns 200 with existing settings when found in the database', async () => {
    const req = authReq();
    const res = mockRes();
    const next = mockNext();

    const existingSettings = {
      user_id: 'u-1',
      theme: 'light',
      notifications_enabled: false,
      language: 'en',
    };

    (mockPool.query as jest.Mock).mockResolvedValueOnce({
      rows: [existingSettings],
      rowCount: 1,
    });

    await accountController.getUserSettings(req as Request, res as Response, next);

    expect(res.json).toHaveBeenCalledWith(existingSettings);
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 200 with default settings when none are stored in the database', async () => {
    const req = authReq();
    const res = mockRes();
    const next = mockNext();

    const defaultSettings = {
      user_id: 'u-1',
      theme: 'dark',
      notifications_enabled: true,
      language: 'es',
    };

    // First query: no settings found
    (mockPool.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      // Second query: INSERT returns defaults
      .mockResolvedValueOnce({ rows: [defaultSettings], rowCount: 1 });

    await accountController.getUserSettings(req as Request, res as Response, next);

    expect(res.json).toHaveBeenCalledWith(defaultSettings);
    expect(next).not.toHaveBeenCalled();
  });
});

// ─── updateUserSettings ───────────────────────────────────────────────────────

describe('accountController.updateUserSettings', () => {
  it('returns 200 with updated settings after a successful update', async () => {
    const req = authReq({ theme: 'light', notifications_enabled: true, language: 'en' });
    const res = mockRes();
    const next = mockNext();

    const updatedSettings = {
      user_id: 'u-1',
      theme: 'light',
      notifications_enabled: true,
      language: 'en',
    };

    // First query: existing settings found
    (mockPool.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ user_id: 'u-1' }], rowCount: 1 })
      // Second query: UPDATE returns the updated row
      .mockResolvedValueOnce({ rows: [updatedSettings], rowCount: 1 });

    await accountController.updateUserSettings(req as Request, res as Response, next);

    expect(res.json).toHaveBeenCalledWith(updatedSettings);
    expect(next).not.toHaveBeenCalled();
  });
});

// ─── deleteAccount ────────────────────────────────────────────────────────────

describe('accountController.deleteAccount', () => {
  beforeEach(() => {
    jest.mocked(deleteAccountSafely).mockReset();
  });

  it('devuelve los grupos propios y sus acciones sin cerrar la sesión', async () => {
    const error = new OwnedGroupsError([
      { id: 'g-1', name: 'Grupo', actions: ['transferir', 'eliminar'] },
    ]);
    jest.mocked(deleteAccountSafely).mockRejectedValueOnce(error);
    const res = mockRes();
    const next = mockNext();
    await accountController.deleteAccount(
      authReq({ password: 'CorrectPass1' }) as Request,
      res as Response,
      next
    );
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'OWNED_GROUPS_PENDING',
        message: 'Transfiere o elimina tus grupos antes de dar de baja la cuenta',
      },
      code: 'OWNED_GROUPS_PENDING',
      message: 'Transfiere o elimina tus grupos antes de dar de baja la cuenta',
      pendingGroups: [{ id: 'g-1', name: 'Grupo', actions: ['transferir', 'eliminar'] }],
    });
    expect(next).not.toHaveBeenCalled();
    expect(res.clearCookie).not.toHaveBeenCalled();
    expect(safeDeleteFile).not.toHaveBeenCalled();
  });

  it('borra el perfil en la misma raíz que Multer y el estático', async () => {
    jest.mocked(deleteAccountSafely).mockResolvedValueOnce(null);
    const next = mockNext();
    await accountController.deleteAccount(
      authReq({ password: 'CorrectPass1' }) as Request,
      mockRes() as Response,
      next
    );
    expect(next).not.toHaveBeenCalled();
    expect(safeDeleteFile).not.toHaveBeenCalled();
  });

  it('calls next with an error when password is missing from the body', async () => {
    const req = authReq({});
    const res = mockRes();
    const next = mockNext();
    jest
      .mocked(deleteAccountSafely)
      .mockRejectedValueOnce(new BadRequestError('La contraseña actual es obligatoria'));
    await accountController.deleteAccount(req as Request, res as Response, next);
    expect(deleteAccountSafely).toHaveBeenCalledWith('u-1', req.body.password);
    expect(next).toHaveBeenCalled();
    const calledError = (next as jest.Mock).mock.calls[0][0];
    expect(calledError).toBeInstanceOf(Error);
    expect(calledError.statusCode).toBe(400);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('calls next with a 401 UnauthorizedError when the password does not match', async () => {
    const req = authReq({ password: 'WrongPassword1' });
    const res = mockRes();
    const next = mockNext();
    jest
      .mocked(deleteAccountSafely)
      .mockRejectedValueOnce(new ForbiddenError('Contraseña incorrecta', 'REAUTH_FAILED'));
    await accountController.deleteAccount(req as Request, res as Response, next);
    expect(deleteAccountSafely).toHaveBeenCalledWith('u-1', req.body.password);
    expect(next).toHaveBeenCalledWith(expect.any(ForbiddenError));
    expect((next.mock.calls[0][0] as ForbiddenError).statusCode).toBe(403);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('returns 200 and deletes the account when the password is correct', async () => {
    const req = authReq({ password: 'CorrectPass1' });
    const res = mockRes();
    const next = mockNext();
    jest.mocked(deleteAccountSafely).mockResolvedValueOnce(null);
    await accountController.deleteAccount(req as Request, res as Response, next);
    expect(deleteAccountSafely).toHaveBeenCalledWith('u-1', req.body.password);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Cuenta eliminada correctamente' })
    );
    expect(next).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalled();
    expect(safeDeleteFile).not.toHaveBeenCalled();
  });
});
