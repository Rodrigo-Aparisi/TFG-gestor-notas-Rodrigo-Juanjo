import request from 'supertest';
import express, { Request, Response } from 'express';
import { errorHandler, notFoundHandler } from '../middleware/errorHandler';
import {
  validateSafePath,
  safeDeleteFile,
  isSafeFilename,
  extractSafeRelativePath,
} from '../utils/pathHelpers';
import { logger } from '../config/logger';
import contact from '../routes/contact';
import { emailService } from '../services/emailService';
import fs from 'fs';
jest.mock('../config/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: { sendContactEmail: jest.fn() } }));
jest.mock('../middleware/rateLimiter', () => ({
  contactLimiter: (_req: Request, _res: Response, next: () => void) => next(),
}));
const marker = 'CREDENCIAL_SINTETICA_B';
it('error desconocido y 404 no divulgan URL, stack ni mensaje', () => {
  const req = {
    method: 'GET',
    originalUrl: '/password/validate-token/' + marker,
    ip: marker,
  } as Request;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  const next = jest.fn();
  errorHandler(new Error(marker), req, res as unknown as Response, next);
  notFoundHandler(req, res as unknown as Response, next);
  errorHandler(next.mock.calls[0][0], req, res as unknown as Response, jest.fn());
  const output = JSON.stringify([
    res.json.mock.calls,
    (logger.error as jest.Mock).mock.calls,
    (logger.warn as jest.Mock).mock.calls,
  ]);
  expect(output).not.toContain(marker);
  expect(res.status.mock.calls).toEqual([[500], [404]]);
  expect(logger.error).toHaveBeenCalledWith('Fallo de petición', { statusCode: 500 });
});
it('un fallo SMTP de contacto tampoco se devuelve al cliente', async () => {
  (emailService.sendContactEmail as jest.Mock).mockRejectedValueOnce(new Error(marker));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const app = express();
    app.use(express.json());
    app.use('/contact', contact);
    const response = await request(app)
      .post('/contact')
      .send({ name: 'Ana', email: 'a@example.test', message: 'Hola' });
    expect(response.status).toBe(500);
    expect(JSON.stringify([response.body, spy.mock.calls])).not.toContain(marker);
  } finally {
    spy.mockRestore();
  }
});
it('los rechazos de paths y los fallos de unlink conservan categoría sin path ni error', async () => {
  const unlink = jest
    .spyOn(fs.promises, 'unlink')
    .mockRejectedValueOnce(Object.assign(new Error(marker), { detail: marker }));
  try {
    expect(validateSafePath('../' + marker, '/uploads')).toBeNull();
    expect(isSafeFilename('../' + marker)).toBe(false);
    expect(extractSafeRelativePath('/uploads/../' + marker)).toBeNull();
    expect(await safeDeleteFile(marker + '.png', '/uploads')).toBe(false);
    expect(logger.error).toHaveBeenCalledWith('Error deleting file');
    expect(
      JSON.stringify([
        (logger.warn as jest.Mock).mock.calls,
        (logger.error as jest.Mock).mock.calls,
      ])
    ).not.toContain(marker);
  } finally {
    unlink.mockRestore();
  }
});
