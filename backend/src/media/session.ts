import { codedError } from '../middleware/errorHandler';
import { RequestHandler, Response } from 'express';
import { Pool } from 'pg';
import { pool } from '../database';
import { fromApp } from '../middleware/csrf';
import { MediaClaims, readAccess, readMedia, sessionClock } from '../services/sessionCredentials';
export function mediaHeaders(res: Response): void {
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Accept-Ranges': 'none',
  });
  res.removeHeader('ETag');
  res.removeHeader('Last-Modified');
}
export function mediaFailure(res: Response, status: number, code: string): void {
  res
    .status(status)
    .type('application/json')
    .end(JSON.stringify(codedError(code)));
}
/** La sesión de esa cookie sigue abierta, aunque la cookie haya caducado. */
export async function mediaSessionOpen(
  db: Pool,
  claims: Pick<MediaClaims, 'id' | 'sid' | 'ver'>,
  now: Date,
  appOnly = false
): Promise<boolean> {
  const r = await db.query(
    `SELECT u.id FROM auth_sessions s JOIN users u ON u.id=s.user_id
    WHERE s.id=$1 AND s.user_id=$2 AND s.auth_version=$3 AND u.auth_version=$3
    AND s.revoked_at IS NULL AND s.expires_at>$4 AND (s.app OR NOT $5::boolean)`,
    [claims.sid, claims.id, claims.ver, now, appOnly]
  );
  return r.rowCount !== 0;
}
/**
 * La app de iPhone no tiene cookies: pide las imágenes con el token de su sesión. Solo desde su origen,
 * solo para leer y solo con una sesión abierta por ella. Lo demás sigue por la cookie.
 */
export function checkAppMediaSession(
  db: Pool = pool,
  clock: () => Date = () => sessionClock.now()
): RequestHandler {
  const byCookie = checkMediaSession(db, clock);
  return async (req, res, next) => {
    const bearer = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!bearer || !fromApp(req) || !['GET', 'HEAD'].includes(req.method)) {
      return byCookie(req, res, next);
    }
    mediaHeaders(res);
    const now = clock();
    let claims;
    try {
      claims = readAccess(bearer, now);
    } catch {
      mediaFailure(res, 401, 'MEDIA_RENEW');
      return;
    }
    try {
      if (!(await mediaSessionOpen(db, claims, now, true))) {
        mediaFailure(res, 401, 'MEDIA_CLOSED');
        return;
      }
      res.locals.media = claims;
      next();
    } catch {
      mediaFailure(res, 503, 'MEDIA_UNAVAILABLE');
    }
  };
}
export function checkMediaSession(
  db: Pool = pool,
  clock: () => Date = () => sessionClock.now()
): RequestHandler {
  return async (req, res, next) => {
    mediaHeaders(res);
    if (!req.cookies?.media_token) {
      mediaFailure(res, 401, 'MEDIA_RENEW');
      return;
    }
    let claims;
    try {
      claims = readMedia(req.cookies.media_token);
    } catch {
      mediaFailure(res, 401, 'MEDIA_CLOSED');
      return;
    }
    try {
      const now = clock();
      if (!(await mediaSessionOpen(db, claims, now))) {
        mediaFailure(res, 401, 'MEDIA_CLOSED');
        return;
      }
      if (claims.exp * 1000 <= now.getTime()) {
        mediaFailure(res, 401, 'MEDIA_RENEW');
        return;
      }
      res.locals.media = claims;
      next();
    } catch {
      mediaFailure(res, 503, 'MEDIA_UNAVAILABLE');
    }
  };
}
