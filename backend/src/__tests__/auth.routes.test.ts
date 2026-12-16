import { sessions } from '../services/sessions';
jest.mock('../services/sessions', () => ({ sessions: { logout: jest.fn() } }));
/**
 * Auth Routes Tests: POST /api/auth/logout
 *
 * El logout revoca la sesión con la cookie del refresh token, sin exigir access token: al
 * recargar la página el frontend aún no lo tiene (lo repone el refresh de arranque) y el
 * usuario debe poder cerrar sesión igualmente. La defensa CSRF (X-Requested-With) es global
 * en index.ts y no cambia.
 */

import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import authRoutes from '../routes/auth';
import { pool } from '../database';

jest.mock('../database', () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock('../config/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  log: {
    auth: jest.fn(),
    security: jest.fn(),
    request: jest.fn(),
    success: jest.fn(),
    failure: jest.fn(),
  },
}));

const mockQuery = pool.query as jest.Mock;

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/auth', authRoutes);

describe('POST /api/auth/logout', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    jest.mocked(sessions.logout).mockReset().mockResolvedValue(undefined);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
  });

  it('revokes the session from the refresh cookie alone, without an access token', async () => {
    const res = await request(app)
      .post('/api/auth/logout')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', 'refresh_token=refresh-123');

    expect(res.status).toBe(200);
    expect(sessions.logout).toHaveBeenCalledWith('refresh-123', undefined);
    const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(setCookie.some(c => /^refresh_token=;/.test(c) && /Path=\/api\/auth/.test(c))).toBe(
      true
    );
  });

  it('answers 200 and touches no table without a cookie or a token', async () => {
    const res = await request(app)
      .post('/api/auth/logout')
      .set('X-Requested-With', 'XMLHttpRequest');

    expect(res.status).toBe(200);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(sessions.logout).toHaveBeenCalledWith(undefined, undefined);
  });
});
