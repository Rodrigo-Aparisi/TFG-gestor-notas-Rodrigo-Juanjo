/**
 * Máximos de los limitadores por variables de entorno (spec A 3.4, plan A4 Task 9.2): sin variable, el
 * máximo de hoy; con ella, el suyo; 0, negativo o no numérico no arranca. Las ventanas no cambian.
 */
import express, { RequestHandler } from 'express';
import request from 'supertest';
import { validateEnv } from '../config/env';

const LIMITERS: ReadonlyArray<[string, string, number]> = [
  ['loginLimiter', 'RATE_LIMIT_LOGIN_MAX', 5],
  ['passwordResetLimiter', 'RATE_LIMIT_PASSWORD_RESET_MAX', 3],
  ['passwordResetConfirmLimiter', 'RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX', 3],
  ['generalApiLimiter', 'RATE_LIMIT_GENERAL_MAX', 100],
  ['strictApiLimiter', 'RATE_LIMIT_STRICT_MAX', 10],
  ['contactLimiter', 'RATE_LIMIT_CONTACT_MAX', 5],
  ['registerLimiter', 'RATE_LIMIT_REGISTER_MAX', 3],
  ['uploadsLimiter', 'RATE_LIMIT_UPLOADS_MAX', 300],
];

const base = {
  NODE_ENV: 'development',
  DB_HOST: 'db',
  DB_USER: 'u',
  DB_PASSWORD: 'p',
  DB_NAME: 'n',
  JWT_SECRET: 'a'.repeat(32),
};

describe('validateEnv: RATE_LIMIT_*_MAX', () => {
  it('without the variables, each maximum is today’s', () => {
    const env = validateEnv(base);
    for (const [, name, max] of LIMITERS) {
      expect(env).toHaveProperty(name, max);
    }
  });

  it.each(LIMITERS)('%s: an empty %s is today’s maximum and a number is taken', (_l, name, max) => {
    expect(validateEnv({ ...base, [name]: '' })).toHaveProperty(name, max);
    expect(validateEnv({ ...base, [name]: '1000' })).toHaveProperty(name, 1000);
  });

  it.each(LIMITERS.flatMap(([, name]) => ['0', '-1', 'abc', '1.5'].map(value => [name, value])))(
    'rejects %s=%p',
    (name, value) => {
      expect(() => validateEnv({ ...base, [name]: value })).toThrow(name);
    }
  );
});

describe('rateLimiter: the maximum of each limiter', () => {
  const original = { ...process.env };

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in original)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, original);
  });

  /** Carga los limitadores de nuevo con el entorno de ahora y cuenta las respuestas 200 hasta el 429. */
  async function allowed(limiter: string, env: Record<string, string>, tries: number) {
    Object.assign(process.env, env, { NODE_ENV: 'production' });
    jest.resetModules();
    const limiters: Record<string, RequestHandler> = jest.requireActual(
      '../middleware/rateLimiter'
    );
    const app = express();
    app.use(limiters[limiter], (_req, res) => {
      res.sendStatus(200);
    });
    const server = app.listen(0);
    const statuses: number[] = [];
    try {
      for (let i = 0; i < tries; i++) {
        statuses.push((await request(server).get('/x')).status);
      }
    } finally {
      server.close();
    }
    return statuses;
  }

  it.each(LIMITERS)('%s allows today’s maximum without %s', async (limiter, _name, max) => {
    const statuses = await allowed(limiter, {}, max + 1);
    expect(statuses.slice(0, max).every(status => status === 200)).toBe(true);
    expect(statuses[max]).toBe(429);
  });

  it.each(LIMITERS)('%s takes its maximum from %s', async (limiter, name) => {
    expect(await allowed(limiter, { [name]: '2' }, 3)).toEqual([200, 200, 429]);
  });
});
