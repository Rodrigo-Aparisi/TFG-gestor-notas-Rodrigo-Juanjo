import { createHash, createHmac, randomBytes, randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { CookieOptions, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
export const sessionClock = { now: (): Date => new Date() };
export interface SessionIdentity {
  id: string;
  user_id: string;
  auth_version: number;
  expires_at: Date;
}
export interface AccessClaims {
  id: string;
  sid: string;
  ver: number;
  purpose: 'access';
}
export const opaque = (): string => randomBytes(32).toString('base64url');
export const digest = (token: string): string => createHash('sha256').update(token).digest('hex');
/**
 * La llave que sigue a otra. Sale siempre igual de la anterior y del secreto del servidor: así, si la
 * respuesta se pierde por el camino, se puede volver a entregar la misma sin haberla guardado. Quien
 * solo lea la base de datos no puede calcularla, porque ahí está el digest y no la llave.
 */
export const successorOf = (raw: string, sessionId: string): string =>
  createHmac('sha256', process.env.JWT_SECRET!)
    .update(`olympus-refresh-successor-v1:${sessionId}:${raw}`)
    .digest('base64url');
export function mint(s: SessionIdentity, now: Date, purpose: 'access' | 'media'): string {
  const iat = Math.floor(now.getTime() / 1000);
  const exp = Math.min(
    iat + (purpose === 'access' ? 600 : 300),
    Math.floor(s.expires_at.getTime() / 1000)
  );
  return jwt.sign(
    { id: s.user_id, sid: s.id, ver: s.auth_version, purpose, iat, exp },
    process.env.JWT_SECRET!,
    {
      algorithm: 'HS256',
      issuer: 'olympus-scribe',
      audience: purpose === 'access' ? 'olympus-api' : 'olympus-media',
      jwtid: randomUUID(),
    }
  );
}
export function readAccess(token: string, now: Date = sessionClock.now()): AccessClaims {
  const p = jwt.verify(token, process.env.JWT_SECRET!, {
    algorithms: ['HS256'],
    issuer: 'olympus-scribe',
    audience: 'olympus-api',
    clockTimestamp: Math.floor(now.getTime() / 1000),
  });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    typeof p === 'string' ||
    p.purpose !== 'access' ||
    !uuid.test(p.id) ||
    !uuid.test(p.sid) ||
    !Number.isSafeInteger(p.ver) ||
    p.ver < 1 ||
    typeof p.exp !== 'number' ||
    typeof p.iat !== 'number' ||
    p.exp - p.iat > 600
  ) {
    throw new UnauthorizedError('Token inválido', 'INVALID_TOKEN');
  }
  return { id: p.id, sid: p.sid, ver: p.ver, purpose: 'access' };
}
const options = (path: string): CookieOptions => ({
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path,
});
export function setSessionCookies(
  res: Response,
  refresh: string,
  media: string,
  expires: Date,
  now: Date
): void {
  res.cookie('refresh_token', refresh, { ...options('/api/auth'), expires });
  res.cookie('media_token', media, {
    ...options('/api/media'),
    expires: new Date(Math.min(expires.getTime(), now.getTime() + 300000)),
  });
}
export function clearSessionCookies(res: Response): void {
  res.clearCookie('refresh_token', options('/api/auth'));
  res.clearCookie('media_token', options('/api/media'));
}

export interface MediaClaims {
  id: string;
  sid: string;
  ver: number;
  exp: number;
  purpose: 'media';
}
export function readMedia(token: string): MediaClaims {
  const p = jwt.verify(token, process.env.JWT_SECRET!, {
    algorithms: ['HS256'],
    issuer: 'olympus-scribe',
    audience: 'olympus-media',
    ignoreExpiration: true,
  });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    typeof p === 'string' ||
    p.purpose !== 'media' ||
    !uuid.test(p.id) ||
    !uuid.test(p.sid) ||
    !Number.isSafeInteger(p.ver) ||
    p.ver < 1 ||
    !Number.isSafeInteger(p.exp) ||
    !Number.isSafeInteger(p.iat) ||
    p.exp! <= p.iat! ||
    p.exp! - p.iat! > 300
  ) {
    throw new Error('MEDIA_CLOSED');
  }
  return { id: p.id, sid: p.sid, ver: p.ver, exp: p.exp!, purpose: 'media' };
}
