import express from 'express';
import request from 'supertest';
import { createLimiters } from '../middleware/rateLimiter';
import { validateRateLimitEnv } from '../config/env';
const config = {
  RATE_LIMIT_LOGIN_MAX: '2',
  RATE_LIMIT_LOGIN_IP_MAX: '3',
  RATE_LIMIT_PASSWORD_RESET_MAX: '2',
  RATE_LIMIT_RESET_IP_MAX: '3',
  RATE_LIMIT_PASSWORD_VALIDATE_MAX: '2',
  RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX: '2',
  RATE_LIMIT_GENERAL_MAX: '2',
  RATE_LIMIT_STRICT_MAX: '2',
  RATE_LIMIT_UPLOADS_MAX: '2',
  RATE_LIMIT_ATTACHMENT_MAX: '2',
  RATE_LIMIT_REGISTER_MAX: '2',
  RATE_LIMIT_CONTACT_MAX: '2',
  RATE_LIMIT_IP_MAX: '2',
};
function fixture(env: NodeJS.ProcessEnv = config) {
  let now = 0;
  const limits = createLimiters(env, () => now);
  const app = express();
  app.use(express.json(), (req, res, next) => {
    res.locals.media = { id: req.get('actor') || 'a' };
    req.user = { id: req.get('actor') || 'a' } as NonNullable<express.Request['user']>;
    next();
  });
  for (const [name, middleware] of Object.entries(limits.handlers)) {
    app.post('/' + name, middleware, (req, res) =>
      res.sendStatus(Number(req.get('result') || 200))
    );
  }
  return {
    app,
    limits,
    tick: (ms: number) => {
      now += ms;
    },
  };
}
it('todos los cubos aplican configuración en desarrollo y devuelven Retry-After', async () => {
  for (const name of [
    'generalApiLimiter',
    'strictApiLimiter',
    'uploadsLimiter',
    'attachmentLimiter',
    'registerLimiter',
    'contactLimiter',
    'passwordResetLimiter',
    'passwordResetValidateLimiter',
    'passwordResetConfirmLimiter',
    'ipLimiter',
    'loginLimiter',
  ]) {
    const f = fixture();
    const send = () =>
      request(f.app)
        .post('/' + name)
        .set('result', name === 'loginLimiter' ? '401' : '200')
        .send({ email: ' A@EXAMPLE.TEST ' });
    expect((await send()).status).not.toBe(429);
    expect((await send()).status).not.toBe(429);
    const r = await send();
    expect(r.status).toBe(429);
    expect(r.body.code).toBe('RATE_LIMITED');
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
  }
});
it('los éxitos no consumen fallos y normaliza la clave de cuenta', async () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) {
    expect((await request(f.app).post('/loginLimiter').send({ email: 'a@x.test' })).status).toBe(
      200
    );
  }
  for (const email of [' A@X.TEST ', 'a@x.test']) {
    expect(
      (await request(f.app).post('/loginLimiter').set('result', '401').send({ email })).status
    ).toBe(401);
  }
  expect((await request(f.app).post('/loginLimiter').send({ email: 'a@x.test' })).status).toBe(429);
});
it('la entrada con passkey cuenta por IP, aparte de la contraseña', async () => {
  const f = fixture();
  for (let i = 0; i < 3; i++) {
    expect((await request(f.app).post('/passkeyLimiter')).status).toBe(200);
  }
  expect((await request(f.app).post('/passkeyLimiter')).status).toBe(429);
  expect((await request(f.app).post('/loginLimiter').send({ email: 'a@x.test' })).status).toBe(200);
});
it('el reloj vence cada ventana sin dormir', async () => {
  const f = fixture({ ...config, RATE_LIMIT_MINUTE_MS: '1000' });
  for (let i = 0; i < 2; i++) {
    await request(f.app).post('/generalApiLimiter');
  }
  expect((await request(f.app).post('/generalApiLimiter')).status).toBe(429);
  f.tick(1000);
  expect((await request(f.app).post('/generalApiLimiter')).status).toBe(200);
});
it('medios, búsqueda, API y actores no comparten contador', async () => {
  const f = fixture();
  for (let i = 0; i < 2; i++) {
    await request(f.app).post('/uploadsLimiter');
  }
  expect((await request(f.app).post('/uploadsLimiter')).status).toBe(429);
  for (const name of ['generalApiLimiter', 'strictApiLimiter']) {
    expect((await request(f.app).post('/' + name)).status).toBe(200);
  }
  expect((await request(f.app).post('/uploadsLimiter').set('actor', 'b')).status).toBe(200);
});
it('una decodificación por usuario mantiene el puesto hasta terminar incluso si el cliente cierra', async () => {
  const f = fixture();
  let finish!: () => void;
  const first = f.limits.decode(
    'a',
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
      })
  );
  await expect(f.limits.decode('a', async () => {})).rejects.toMatchObject({
    code: 'RATE_LIMITED',
  });
  await f.limits.decode('b', async () => {});
  finish();
  await first;
  await f.limits.decode('a', async () => {});
});
it('los valores por defecto son los de la spec y rechaza una ventana inválida', () => {
  expect(validateRateLimitEnv({})).toMatchObject({
    RATE_LIMIT_GENERAL_MAX: 300,
    RATE_LIMIT_UPLOADS_MAX: 120,
    RATE_LIMIT_STRICT_MAX: 30,
    RATE_LIMIT_ATTACHMENT_MAX: 20,
    RATE_LIMIT_IP_MAX: 6000,
    RATE_LIMIT_LOGIN_MAX: 10,
    RATE_LIMIT_LOGIN_IP_MAX: 100,
    RATE_LIMIT_REGISTER_MAX: 30,
    RATE_LIMIT_PASSWORD_RESET_MAX: 3,
    RATE_LIMIT_RESET_IP_MAX: 100,
    RATE_LIMIT_PASSWORD_VALIDATE_MAX: 30,
    RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX: 30,
  });
  expect(() => validateRateLimitEnv({ RATE_LIMIT_MINUTE_MS: '0' })).toThrow();
});
