/**
 * /api/health con la base simulada (K-21): 200 si responde, 503 `degraded` si no.
 */
import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import { logger } from '../config/logger';
import healthRoutes from '../routes/healthRoutes';

jest.mock('../database', () => ({ pool: { connect: jest.fn() } }));
jest.mock('../config/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

const connect = pool.connect as jest.Mock;
const client = { query: jest.fn(), release: jest.fn() };
const app = express();
app.use('/api/health', healthRoutes);

describe('GET /api/health', () => {
  it('answers 200 ok when SELECT 1 works', async () => {
    connect.mockResolvedValue(client);
    client.query.mockResolvedValue({ rows: [] });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(client.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('answers 503 degraded and logs the reason when the database fails', async () => {
    connect.mockRejectedValue(
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })
    );
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(logger.warn).toHaveBeenCalledWith('[HEALTH] La base de datos no responde', {
      reason: 'connection_refused',
    });
  });

  it('answers 503 when the database does not answer in time, and discards that connection', async () => {
    client.release.mockClear();
    connect.mockResolvedValue(client);
    client.query.mockReturnValue(new Promise(() => undefined));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(client.release).toHaveBeenCalledWith(true);
  });
});
