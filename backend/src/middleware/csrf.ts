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
/** Para las rutas que solo usa la app de iPhone, sea cual sea el método. */
export function requireAppOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!fromApp(req)) {
    originDenied(res);
    return;
  }
  next();
}
export const fromApp = (req: Request): boolean =>
  req.headers.origin === IOS_APP_ORIGIN && csrfOrigins().includes(IOS_APP_ORIGIN);
function originDenied(res: Response): void {
  res.status(403).json({
    error: { message: 'Origen no permitido', code: 'CSRF_ORIGIN_DENIED' },
    code: 'CSRF_ORIGIN_DENIED',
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
    originDenied(res);
    return;
  }
  next();
}
