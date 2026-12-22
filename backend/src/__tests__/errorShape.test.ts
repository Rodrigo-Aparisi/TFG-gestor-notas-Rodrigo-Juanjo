import { Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { errorHandler } from '../middleware/errorHandler';
import { ForbiddenError } from '../errors';
import { validate } from '../middleware/validate';
import { validateRegister } from '../middleware/validation';
import { requireXRequestedWith } from '../middleware/csrf';
import { authenticateToken } from '../middleware/auth';
import { mediaFailure } from '../media/session';
import { createLimiters } from '../middleware/rateLimiter';

jest.mock('../database', () => ({ pool: { connect: jest.fn(), query: jest.fn() } }));
jest.mock('../config/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

function response() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    type: jest.fn().mockReturnThis(),
    end: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    locals: {},
  };
}

it.each([
  [
    Object.assign(new SyntaxError('contenido privado'), { type: 'entity.parse.failed' }),
    400,
    'INVALID_JSON',
  ],
  [
    Object.assign(new Error('contenido privado'), { type: 'entity.too.large' }),
    413,
    'PAYLOAD_TOO_LARGE',
  ],
  [new ForbiddenError('Origen no permitido', 'ORIGIN_DENIED'), 403, 'ORIGIN_DENIED'],
  [new multer.MulterError('LIMIT_FILE_SIZE'), 413, 'UPLOAD_TOO_LARGE'],
  [new multer.MulterError('LIMIT_UNEXPECTED_FILE'), 400, 'UPLOAD_INVALID'],
] as const)('normaliza %s sin exponer el cuerpo', (error, status, code) => {
  const res = response();
  errorHandler(error, {} as Request, res as unknown as Response, jest.fn());
  expect(res.status).toHaveBeenCalledWith(status);
  expect(res.json).toHaveBeenCalledWith(
    expect.objectContaining({ error: { message: expect.any(String), code } })
  );
  expect(JSON.stringify(res.json.mock.calls)).not.toContain('contenido privado');
});

it.each(['registro', 'validación', 'csrf', 'origen', 'auth', 'límite', 'medios'])(
  'estructura uniforme: %s',
  async kind => {
    const res = response(),
      next = jest.fn();
    const req = { body: {}, headers: {}, method: 'POST', ip: '127.0.0.1' } as Request;
    const out = res as unknown as Response;
    if (kind === 'registro') {
      validateRegister(req, out, next);
    }
    if (kind === 'validación') {
      await validate(z.object({ name: z.string() }))(req, out, next);
    }
    if (kind === 'csrf') {
      requireXRequestedWith(req, out, next);
    }
    if (kind === 'origen') {
      req.headers['x-requested-with'] = 'XMLHttpRequest';
      requireXRequestedWith(req, out, next);
    }
    if (kind === 'auth') {
      await authenticateToken(req, out, next);
    }
    if (kind === 'límite') {
      const limiter = createLimiters({ ...process.env, RATE_LIMIT_IP_MAX: '1' }).handlers.ipLimiter;
      limiter(req, out, next);
      limiter(req, out, next);
    }
    if (kind === 'medios') {
      mediaFailure(out, 401, 'MEDIA_RENEW');
    }
    const body =
      kind === 'medios' ? JSON.parse(res.end.mock.calls[0][0]) : res.json.mock.calls[0][0];
    expect(body.error).toEqual({ message: expect.any(String), code: expect.any(String) });
    const legacy: Record<string, string> = {
      csrf: 'CSRF_HEADER_MISSING',
      origen: 'CSRF_ORIGIN_DENIED',
      límite: 'RATE_LIMITED',
      medios: 'MEDIA_RENEW',
    };
    if (legacy[kind]) {
      expect(body.code).toBe(legacy[kind]);
    }
  }
);

it('adjuntos conserva el código de raíz y añade mensaje y código en error', async () => {
  const router = (await import('../routes/attachments')).default;
  const layer = router.stack.find(
    item => item.route?.path === '/user-groups/:groupId/notes/:noteId/attachments'
  );
  const handlers = layer!.route!.stack;
  const res = response();
  const result = new Promise<Record<string, unknown>>(resolve => {
    res.json.mockImplementation(body => {
      resolve(body);
      return res;
    });
    handlers[handlers.length - 1].handle(
      {
        path: '/user-groups/invalido/notes/invalido/attachments',
        params: { groupId: 'invalido', noteId: 'invalido' },
        body: {},
        user: { id: 'u' },
      } as unknown as Request,
      res as unknown as Response,
      jest.fn()
    );
  });
  expect(await result).toEqual({
    code: 'ATTACHMENT_INVALID',
    error: { code: 'ATTACHMENT_INVALID', message: expect.any(String) },
  });
  expect(res.status).toHaveBeenCalledWith(400);
});
