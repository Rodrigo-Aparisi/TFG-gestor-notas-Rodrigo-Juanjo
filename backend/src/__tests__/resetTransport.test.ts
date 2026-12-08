import express from 'express';
import request from 'supertest';
import passwordRoutes from '../routes/passwordRoutes';
import { pool } from '../database';
import { getPasswordResetUrl } from '../utils/urlHelpers';
import { notFoundHandler, errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../services/emailService', () => ({
  emailService: { sendPasswordResetEmail: jest.fn() },
}));
it('enlace y validación no llevan token en path ni query', async () => {
  const token = 'a'.repeat(80);
  const link = new URL(getPasswordResetUrl(token));
  expect(link.pathname).toBe('/reset-password');
  expect(link.search).toBe('');
  expect(link.hash).toBe('#token=' + token);
  (pool.query as jest.Mock).mockResolvedValue({ rows: [{ id: 'reset' }] });
  const app = express();
  app.use(express.json(), passwordRoutes, notFoundHandler, errorHandler);
  expect((await request(app).post('/validate-token').send({ token })).body).toEqual({
    valid: true,
  });
  const old = await request(app).get('/validate-token/' + token);
  expect(old.status).toBe(404);
  expect(JSON.stringify(old.body)).not.toContain(token);
});
