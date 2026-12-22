jest.mock('../email/jobs', () => ({ enqueuePasswordReset: jest.fn() }));
jest.mock('../email/worker', () => ({ wakeEmailWorker: jest.fn() }));
import express from 'express';
import request from 'supertest';
import passwordRoutes from '../routes/passwordRoutes';
import { passwordResets } from '../services/passwordReset';
import { getPasswordResetUrl } from '../utils/urlHelpers';
import { notFoundHandler, errorHandler } from '../middleware/errorHandler';
jest.mock('../services/passwordReset', () => ({
  passwordResets: { issue: jest.fn(), validate: jest.fn(), confirm: jest.fn() },
}));
jest.mock('../services/emailService', () => ({
  emailService: { sendPasswordResetEmail: jest.fn() },
}));
it('enlace y validación no llevan token en path ni query', async () => {
  const token = 'a'.repeat(43),
    link = new URL(getPasswordResetUrl(token));
  expect(link.pathname).toBe('/reset-password');
  expect(link.search).toBe('');
  expect(link.hash).toBe('#token=' + token);
  jest.mocked(passwordResets.validate).mockResolvedValue(true);
  const app = express();
  app.use(express.json(), passwordRoutes, notFoundHandler, errorHandler);
  expect((await request(app).post('/validate-token').send({ token })).body).toEqual({
    valid: true,
  });
  const old = await request(app).get('/validate-token/' + token);
  expect(old.status).toBe(404);
  expect(JSON.stringify(old.body).includes(token)).toBe(false);
});
