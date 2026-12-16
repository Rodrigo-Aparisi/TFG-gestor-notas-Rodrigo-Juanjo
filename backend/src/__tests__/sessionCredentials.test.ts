import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import {
  mint,
  readAccess,
  digest,
  opaque,
  setSessionCookies,
  clearSessionCookies,
} from '../services/sessionCredentials';
import { Response } from 'express';
const now = new Date('2026-12-16T12:00:00Z');
const session = {
  id: randomUUID(),
  user_id: randomUUID(),
  auth_version: 3,
  expires_at: new Date(now.getTime() + 604800000),
};
it('limita acceso a diez minutos y medios a cinco', () => {
  const a = mint(session, now, 'access'),
    m = mint(session, now, 'media');
  expect(readAccess(a, now)).toMatchObject({
    id: session.user_id,
    sid: session.id,
    ver: 3,
    purpose: 'access',
  });
  const access = jwt.decode(a) as jwt.JwtPayload,
    media = jwt.decode(m) as jwt.JwtPayload;
  expect(access.exp! - access.iat!).toBe(600);
  expect(media.exp! - media.iat!).toBe(300);
  expect(access.jti).not.toBe((jwt.decode(mint(session, now, 'access')) as jwt.JwtPayload).jti);
});
it.each(['issuer', 'audience', 'algorithm', 'purpose', 'legacy'] as const)(
  'rechaza contrato %s',
  field => {
    const claims: Record<string, unknown> = {
      id: session.user_id,
      sid: session.id,
      ver: 3,
      purpose: 'access',
      iat: now.getTime() / 1000,
      exp: now.getTime() / 1000 + 600,
    };
    if (field === 'purpose') {
      claims.purpose = 'media';
    }
    if (field === 'legacy') {
      delete claims.sid;
      delete claims.ver;
      delete claims.purpose;
    }
    const token = jwt.sign(claims, process.env.JWT_SECRET!, {
      issuer: field === 'issuer' ? 'otro' : 'olympus-scribe',
      audience: field === 'audience' ? 'otro' : 'olympus-api',
      algorithm: field === 'algorithm' ? 'HS384' : 'HS256',
    });
    expect(() => readAccess(token, now)).toThrow();
  }
);
it('rechaza media como acceso y acceso vencido', () => {
  expect(() => readAccess(mint(session, now, 'media'), now)).toThrow();
  expect(() =>
    readAccess(mint(session, now, 'access'), new Date(now.getTime() + 600000))
  ).toThrow();
});
it('no prolonga la fecha absoluta ni acepta exp ausente', () => {
  const end = new Date(session.expires_at.getTime() - 2000);
  expect((jwt.decode(mint(session, end, 'access')) as jwt.JwtPayload).exp).toBe(
    session.expires_at.getTime() / 1000
  );
  const token = jwt.sign(
    { id: session.user_id, sid: session.id, ver: 3, purpose: 'access' },
    process.env.JWT_SECRET!,
    { issuer: 'olympus-scribe', audience: 'olympus-api' }
  );
  expect(() => readAccess(token, now)).toThrow();
});
it('genera 256 bits y solo un digest de 64 hexadecimales', () => {
  const a = opaque(),
    b = opaque();
  expect(Buffer.from(a, 'base64url')).toHaveLength(32);
  expect(a).not.toBe(b);
  expect(digest(a)).toMatch(/^[a-f0-9]{64}$/);
  expect(digest(a)).not.toContain(a);
});
it('emite y borra ambas cookies con atributos y rutas exactas', () => {
  const res = { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as Response;
  setSessionCookies(res, 'opaco', 'media', session.expires_at, now);
  expect(res.cookie).toHaveBeenNthCalledWith(1, 'refresh_token', 'opaco', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/auth',
    expires: session.expires_at,
  });
  expect(res.cookie).toHaveBeenNthCalledWith(2, 'media_token', 'media', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/media',
    expires: new Date(now.getTime() + 300000),
  });
  clearSessionCookies(res);
  expect(res.clearCookie).toHaveBeenCalledWith('refresh_token', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/auth',
  });
  expect(res.clearCookie).toHaveBeenCalledWith('media_token', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/media',
  });
});
