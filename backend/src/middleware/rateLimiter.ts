import { createHmac, randomBytes } from 'crypto';
import { Request, RequestHandler, Response } from 'express';
import { validateRateLimitEnv } from '../config/env';
type Cell = { count: number; until: number };
export class LimitError extends Error {
  readonly code = 'RATE_LIMITED';
}
export function createLimiters(
  source: NodeJS.ProcessEnv = process.env,
  now: () => number = Date.now
) {
  const c = validateRateLimitEnv(source),
    salt = randomBytes(32),
    running = new Set<string>();
  const digest = (v: string) => createHmac('sha256', salt).update(v).digest('hex');
  const ip = (req: Request) => digest(req.ip || req.socket.remoteAddress || 'unknown');
  const actor = (req: Request) => digest(req.user?.id || req.ip || 'anonymous');
  const account = (req: Request) =>
    digest(typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'invalid');
  const deny = (res: Response, seconds: number) => {
    res
      .set('Retry-After', String(Math.max(1, seconds)))
      .status(429)
      .json({
        code: 'RATE_LIMITED',
        error: { message: 'Demasiadas solicitudes. Inténtalo más tarde.', code: 'RATE_LIMITED' },
      });
  };
  const bucket = (
    max: number,
    ms: number,
    key: (req: Request, res: Response) => string,
    failures = false
  ): RequestHandler => {
    const cells = new Map<string, Cell>();
    return (req, res, next) => {
      const at = now();
      for (const [k, v] of cells) {
        if (v.until <= at) {
          cells.delete(k);
        }
      }
      const k = key(req, res);
      let cell = cells.get(k);
      if (!cell) {
        if (cells.size >= 100000) {
          deny(res, 1);
          return;
        }
        cell = { count: 0, until: at + ms };
        cells.set(k, cell);
      }
      if (cell.count >= max) {
        deny(res, Math.ceil((cell.until - at) / 1000));
        return;
      }
      cell.count++;
      if (failures) {
        const held = cell;
        let settled = false;
        const finish = () => {
          if (settled) {
            return;
          }
          settled = true;
          // Un aborto se conserva como intento; un resultado distinto de 401 no es fallo de clave.
          if (res.writableFinished && res.statusCode !== 401) {
            held.count = Math.max(0, held.count - 1);
          }
        };
        res.once('finish', finish);
        res.once('close', finish);
      }
      next();
    };
  };
  const chain =
    (...all: RequestHandler[]): RequestHandler =>
    (req, res, next) => {
      let i = 0;
      const step = () => {
        const fn = all[i++];
        if (fn) {
          fn(req, res, step);
        } else {
          next();
        }
      };
      step();
    };
  const handlers = {
    ipLimiter: bucket(c.RATE_LIMIT_IP_MAX, c.RATE_LIMIT_MINUTE_MS, ip),
    generalApiLimiter: bucket(c.RATE_LIMIT_GENERAL_MAX, c.RATE_LIMIT_MINUTE_MS, actor),
    strictApiLimiter: bucket(c.RATE_LIMIT_STRICT_MAX, c.RATE_LIMIT_MINUTE_MS, actor),
    uploadsLimiter: bucket(c.RATE_LIMIT_UPLOADS_MAX, c.RATE_LIMIT_MINUTE_MS, (_req, res) =>
      digest(String(res.locals.media?.id || 'anonymous'))
    ),
    exportLimiter: bucket(10, c.RATE_LIMIT_HOUR_MS, (req, res) =>
      digest(`${req.path}:${res.locals.media?.id || 'anonymous'}`)
    ),
    mcpLimiter: bucket(60, c.RATE_LIMIT_MINUTE_MS, (_req, res) =>
      digest(String(res.locals.readKey?.keyId || 'anonymous'))
    ),
    // La primera copia baja y sube cientos de notas e imágenes, de una en una.
    obsidianLimiter: bucket(600, c.RATE_LIMIT_MINUTE_MS, (_req, res) =>
      digest(String(res.locals.readKey?.keyId || 'anonymous'))
    ),
    // Miles de notas e imágenes seguidas: no gastan el límite con el que la persona usa la web.
    importLimiter: bucket(600, c.RATE_LIMIT_MINUTE_MS, actor),
    attachmentLimiter: bucket(c.RATE_LIMIT_ATTACHMENT_MAX, c.RATE_LIMIT_UPLOAD_MS, actor),
    loginLimiter: chain(
      bucket(c.RATE_LIMIT_LOGIN_IP_MAX, c.RATE_LIMIT_LOGIN_MS, ip, true),
      bucket(c.RATE_LIMIT_LOGIN_MAX, c.RATE_LIMIT_LOGIN_MS, account, true)
    ),
    // Pedir el reto y entrar cuentan los dos: aquí no hay cuenta por la que contar.
    passkeyLimiter: bucket(c.RATE_LIMIT_LOGIN_IP_MAX, c.RATE_LIMIT_LOGIN_MS, ip),
    secondStepLimiter: bucket(c.RATE_LIMIT_LOGIN_IP_MAX, c.RATE_LIMIT_LOGIN_MS, ip, true),
    registerLimiter: bucket(c.RATE_LIMIT_REGISTER_MAX, c.RATE_LIMIT_HOUR_MS, ip),
    contactLimiter: bucket(c.RATE_LIMIT_CONTACT_MAX, c.RATE_LIMIT_HOUR_MS, ip),
    passwordResetLimiter: chain(
      bucket(c.RATE_LIMIT_RESET_IP_MAX, c.RATE_LIMIT_RESET_MS, ip),
      bucket(c.RATE_LIMIT_PASSWORD_RESET_MAX, c.RATE_LIMIT_RESET_MS, account)
    ),
    passwordResetValidateLimiter: bucket(
      c.RATE_LIMIT_PASSWORD_VALIDATE_MAX,
      c.RATE_LIMIT_LOGIN_MS,
      ip
    ),
    passwordResetConfirmLimiter: bucket(
      c.RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX,
      c.RATE_LIMIT_LOGIN_MS,
      ip
    ),
  };
  return {
    handlers,
    async decode<T>(user: string, work: () => Promise<T>): Promise<T> {
      const key = digest(user);
      if (running.has(key)) {
        throw new LimitError();
      }
      running.add(key);
      try {
        return await work();
      } finally {
        running.delete(key);
      }
    },
  };
}
export type Limiters = ReturnType<typeof createLimiters>;
const fallback = createLimiters();
export const limitsFor = (res: Response): Limiters => res.locals.rateLimits || fallback;
const use =
  (name: keyof Limiters['handlers']): RequestHandler =>
  (req, res, next) =>
    limitsFor(res).handlers[name](req, res, next);
export const loginLimiter = use('loginLimiter'),
  passkeyLimiter = use('passkeyLimiter'),
  secondStepLimiter = use('secondStepLimiter'),
  registerLimiter = use('registerLimiter'),
  passwordResetLimiter = use('passwordResetLimiter'),
  passwordResetValidateLimiter = use('passwordResetValidateLimiter'),
  passwordResetConfirmLimiter = use('passwordResetConfirmLimiter'),
  generalApiLimiter = use('generalApiLimiter'),
  strictApiLimiter = use('strictApiLimiter'),
  contactLimiter = use('contactLimiter'),
  uploadsLimiter = use('uploadsLimiter'),
  exportLimiter = use('exportLimiter'),
  mcpLimiter = use('mcpLimiter'),
  obsidianLimiter = use('obsidianLimiter'),
  importLimiter = use('importLimiter'),
  attachmentLimiter = use('attachmentLimiter'),
  ipLimiter = use('ipLimiter');
export const authenticatedLimits: RequestHandler = (req, res, next) => {
  if (res.locals.apiCounted) {
    next();
    return;
  }
  res.locals.apiCounted = true;
  const route = req.originalUrl.split('?')[0].toLowerCase().replace(/\/+$/, '');
  if (/^\/api\/imports(?:\/|$)/.test(route)) {
    importLimiter(req, res, next);
    return;
  }
  const operation = /\/upload-(?:profile-)?image$/.test(route)
    ? attachmentLimiter
    : /\/(?:users|search-users)$/.test(route)
      ? strictApiLimiter
      : undefined;
  generalApiLimiter(req, res, () => (operation ? operation(req, res, next) : next()));
};
export default {
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
  passwordResetConfirmLimiter,
  generalApiLimiter,
  strictApiLimiter,
  contactLimiter,
  uploadsLimiter,
};
