import { Request, Response, NextFunction } from 'express';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/**
 * De dónde dice venir la app de iPhone (Capacitor): su web va dentro del teléfono, no en un servidor. Solo
 * vale este texto exacto, y solo si está puesto en ALLOWED_ORIGINS.
 */
export const IOS_APP_ORIGIN = 'capacitor://localhost';
export function csrfOrigins(): string[] {
  const raw =
    process.env.ALLOWED_ORIGINS ||
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    'http://localhost:3000';
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      if (s === IOS_APP_ORIGIN) {
        return s;
      }
      const u = new URL(s);
      if (!['http:', 'https:'].includes(u.protocol) || u.origin !== s) {
        throw new Error('origen_invalido');
      }
      return s;
    });
}
export function requireXRequestedWith(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }
  if (req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    res.status(403).json({
      error: {
        message: 'CSRF: cabecera X-Requested-With requerida',
        code: 'CSRF_HEADER_MISSING',
      },
      code: 'CSRF_HEADER_MISSING',
    });
    return;
  }
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !csrfOrigins().includes(origin)) {
    res.status(403).json({
      error: { message: 'Origen no permitido', code: 'CSRF_ORIGIN_DENIED' },
      code: 'CSRF_ORIGIN_DENIED',
    });
    return;
  }
  next();
}
