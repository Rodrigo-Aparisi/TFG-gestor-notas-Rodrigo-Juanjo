import fs from 'fs';
import { z } from 'zod';
import { IOS_APP_ORIGIN } from '../middleware/csrf';

/**
 * Entero de una variable de entorno: si falta, vale `def`; si está, tiene que ser un entero en
 * [min, max]. Una cadena vacía es un error, no el valor por defecto (K-88).
 */
const intVar = (name: string, min: number, max: number, def: number) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) {
        return def;
      }
      const n = /^\d+$/.test(value) ? Number(value) : NaN;
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${name} must be an integer between ${min} and ${max}`,
        });
        return z.NEVER;
      }
      return n;
    });

/** Texto opcional: vacío cuenta como ausente (compose pasa `${VAR:-}` cuando no hay valor). */
const optionalText = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(value => (value === '' ? undefined : value), schema.optional());

const isAbsoluteHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Mismas entradas y orígenes que csrfOrigins, sin incluir valores en los errores. */
const originList = (name: string, extra: string[] = []) =>
  optionalText(
    z.string().refine(
      value =>
        value
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
          .every(s => {
            if (extra.includes(s)) {
              return true;
            }
            try {
              const url = new URL(s);
              return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === s;
            } catch {
              return false;
            }
          }),
      `${name} must be a list of http(s) origins such as https://example.com without a path or trailing slash`
    )
  );

/** Variables de la base de datos: las usan el pool de la app y el ejecutor de migraciones. */
const dbShape = {
  DB_HOST: z.string().min(1, 'DB_HOST is required'),
  DB_PORT: intVar('DB_PORT', 1, 65535, 5432),
  DB_USER: z.string().min(1, 'DB_USER is required'),
  DB_PASSWORD: z.string().min(1, 'DB_PASSWORD is required'),
  DB_NAME: z.string().min(1, 'DB_NAME is required'),
  DB_SSL: z
    .enum(['true', 'false'], { message: 'DB_SSL must be true or false' })
    .default('false')
    .transform(value => value === 'true'),
  DB_SSL_CA: optionalText(z.string()),
  PG_POOL_MAX: intVar('PG_POOL_MAX', 1, 100, 10),
  PG_IDLE_TIMEOUT: intVar('PG_IDLE_TIMEOUT', 0, 86_400_000, 30_000),
  PG_CONN_TIMEOUT: intVar('PG_CONN_TIMEOUT', 1, 60_000, 2_000),
};

/** Correo (spec A 3.1): un servidor SMTP propio si hay SMTP_HOST; si no, la cuenta de Gmail. */
const mailShape = {
  SMTP_HOST: optionalText(z.string()),
  SMTP_PORT: intVar('SMTP_PORT', 1, 65535, 587),
  SMTP_SECURE: z
    .enum(['true', 'false'], { message: 'SMTP_SECURE must be true or false' })
    .default('false')
    .transform(value => value === 'true'),
  SMTP_USER: optionalText(z.string()),
  SMTP_PASS: optionalText(z.string()),
  MAIL_FROM: optionalText(z.string().email('MAIL_FROM must be an email address')),
  EMAIL_USER: optionalText(z.string()),
  EMAIL_APP_PASSWORD: optionalText(z.string()),
};

/** Avisos al teléfono: las llaves que los firman. Sin ellas la aplicación no los ofrece. */
const pushShape = {
  PUSH_PUBLIC_KEY: optionalText(
    z.string().regex(/^[A-Za-z0-9_-]{87}$/, 'PUSH_PUBLIC_KEY must be a VAPID public key')
  ),
  PUSH_PRIVATE_KEY: optionalText(
    z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'PUSH_PRIVATE_KEY must be a VAPID private key')
  ),
};

/** El dominio de las passkeys. Sin él la aplicación no las ofrece. */
const passkeyShape = {
  PASSKEY_RP_ID: optionalText(
    z
      .string()
      .regex(
        /^[a-z0-9-]+(\.[a-z0-9-]+)*$/,
        'PASSKEY_RP_ID must be a domain such as notas.example.com, without https:// or port'
      )
  ),
};

/** Cifra los secretos del segundo paso. Sin ella no se puede encender; perderla los inutiliza. */
const secondStepShape = {
  SECOND_STEP_KEY: optionalText(
    z.string().regex(/^[0-9a-f]{64}$/, 'SECOND_STEP_KEY must be 64 lowercase hex characters')
  ),
};

/** Máximo de peticiones de un limitador (spec A 3.4): entero positivo; vacío o ausente, el de hoy. */
const maxVar = (def: number) =>
  optionalText(z.coerce.number().int().positive()).transform(value => value ?? def);

/** Máximos y ventanas de los limitadores (rateLimiter.ts). */
const rateLimitShape = {
  RATE_LIMIT_LOGIN_MAX: maxVar(10),
  RATE_LIMIT_LOGIN_IP_MAX: maxVar(100),
  RATE_LIMIT_PASSWORD_RESET_MAX: maxVar(3),
  RATE_LIMIT_RESET_IP_MAX: maxVar(100),
  RATE_LIMIT_PASSWORD_VALIDATE_MAX: maxVar(30),
  RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX: maxVar(30),
  RATE_LIMIT_GENERAL_MAX: maxVar(300),
  RATE_LIMIT_STRICT_MAX: maxVar(30),
  RATE_LIMIT_CONTACT_MAX: maxVar(5),
  RATE_LIMIT_REGISTER_MAX: maxVar(30),
  RATE_LIMIT_UPLOADS_MAX: maxVar(120),
  RATE_LIMIT_ATTACHMENT_MAX: maxVar(20),
  RATE_LIMIT_IP_MAX: maxVar(6000),
  RATE_LIMIT_MINUTE_MS: intVar('RATE_LIMIT_MINUTE_MS', 1, 3600000, 60000),
  RATE_LIMIT_LOGIN_MS: intVar('RATE_LIMIT_LOGIN_MS', 1, 3600000, 900000),
  RATE_LIMIT_RESET_MS: intVar('RATE_LIMIT_RESET_MS', 1, 86400000, 3600000),
  RATE_LIMIT_UPLOAD_MS: intVar('RATE_LIMIT_UPLOAD_MS', 1, 86400000, 600000),
  RATE_LIMIT_HOUR_MS: intVar('RATE_LIMIT_HOUR_MS', 1, 86400000, 3600000),
};

const envShape = {
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: intVar('PORT', 1, 65535, 3001),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ...dbShape,
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  API_URL: optionalText(
    z.string().refine(isAbsoluteHttpUrl, 'API_URL must be an absolute http(s) URL')
  ),
  APP_URL_2: optionalText(z.string()),
  UPLOADS_DIR: optionalText(z.string()),
  ALLOWED_ORIGINS: originList('ALLOWED_ORIGINS', [IOS_APP_ORIGIN]),
  FRONTEND_URL: originList('FRONTEND_URL'),
  APP_URL: originList('APP_URL'),
  ...mailShape,
  ...pushShape,
  ...passkeyShape,
  ...secondStepShape,
  ...rateLimitShape,
};

/** Claves que valida el arranque (las usa el test que compara con backend/.env.example). */
export const ENV_KEYS = Object.keys(envShape);

const checkDbSsl = (env: { DB_SSL: boolean; DB_SSL_CA?: string }, ctx: z.RefinementCtx) => {
  if (env.DB_SSL_CA === undefined) {
    return;
  }
  if (!env.DB_SSL) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DB_SSL_CA'],
      message: 'DB_SSL_CA requires DB_SSL=true',
    });
  } else if (!fs.existsSync(env.DB_SSL_CA)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DB_SSL_CA'],
      message: `DB_SSL_CA file not found: ${env.DB_SSL_CA}`,
    });
  }
};

const checkSmtpAuth = (env: { SMTP_USER?: string; SMTP_PASS?: string }, ctx: z.RefinementCtx) => {
  if ((env.SMTP_USER === undefined) !== (env.SMTP_PASS === undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['SMTP_USER'],
      message: 'SMTP_USER and SMTP_PASS go together',
    });
  }
};

/** Una passkey solo vale en su dominio y los que cuelgan de él: los demás orígenes no entrarían. */
const checkPasskeyDomain = (
  env: Partial<Record<'PASSKEY_RP_ID' | 'ALLOWED_ORIGINS' | 'FRONTEND_URL' | 'APP_URL', string>>,
  ctx: z.RefinementCtx
) => {
  const domain = env.PASSKEY_RP_ID;
  if (domain === undefined) {
    return;
  }
  const origins = env.ALLOWED_ORIGINS || env.FRONTEND_URL || env.APP_URL || 'http://localhost:3000';
  const outside = origins
    .split(',')
    .map(s => s.trim())
    .filter(s => URL.canParse(s))
    .map(s => new URL(s).hostname)
    .some(host => host !== domain && !host.endsWith('.' + domain));
  if (outside) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['PASSKEY_RP_ID'],
      message: 'PASSKEY_RP_ID must be the domain, or a parent domain, of every allowed origin',
    });
  }
};

const dbEnvSchema = z.object(dbShape).superRefine(checkDbSsl);
const mailEnvSchema = z.object(mailShape).superRefine(checkSmtpAuth);
const rateLimitEnvSchema = z.object(rateLimitShape);

const envSchema = z.object(envShape).superRefine((env, ctx) => {
  checkDbSsl(env, ctx);
  checkSmtpAuth(env, ctx);
  checkPasskeyDomain(env, ctx);
  if ((env.PUSH_PUBLIC_KEY === undefined) !== (env.PUSH_PRIVATE_KEY === undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['PUSH_PUBLIC_KEY'],
      message: 'PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY go together',
    });
  }
  // Una URL de imagen rota no se ve hasta que alguien la abre: en producción, sin API_URL el
  // backend no arranca (spec A 3.1, K-20).
  if (env.NODE_ENV === 'production' && env.API_URL === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['API_URL'],
      message: 'API_URL is required in production',
    });
  }
  if (env.NODE_ENV === 'production' && env.ALLOWED_ORIGINS === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['ALLOWED_ORIGINS'],
      message: 'ALLOWED_ORIGINS is required in production',
    });
  }
});

export type AppEnv = z.infer<typeof envSchema>;
export type DbEnv = z.infer<typeof dbEnvSchema>;
export type MailEnv = z.infer<typeof mailEnvSchema>;
export type RateLimitEnv = z.infer<typeof rateLimitEnvSchema>;

/** Lleva aparte los nombres de las variables que fallan: el mensaje puede citar valores. */
export class InvalidEnvError extends Error {
  constructor(
    message: string,
    readonly names: string[]
  ) {
    super(message);
  }
}

function parse<T>(schema: z.ZodType<T, unknown>, source: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(source);
  if (!result.success) {
    const errors = result.error.issues.map(e => `  ${e.path.join('.')}: ${e.message}`).join('\n');
    const names = result.error.issues.map(e => String(e.path[0] ?? '')).filter(Boolean);
    throw new InvalidEnvError(`Invalid environment variables:\n${errors}`, [...new Set(names)]);
  }
  return result.data;
}

/** Todas las variables del backend; el arranque (index.ts) la llama antes de cargar nada más. */
export function validateEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  return parse(envSchema, source);
}

/** Solo las de la base de datos (pool y ejecutor de migraciones). */
export function validateDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  return parse(dbEnvSchema, source);
}

/** Solo las del correo: transporte y remitente. */
export function validateMailEnv(source: NodeJS.ProcessEnv = process.env): MailEnv {
  return parse(mailEnvSchema, source);
}

/** Solo los máximos de los limitadores. */
export function validateRateLimitEnv(source: NodeJS.ProcessEnv = process.env): RateLimitEnv {
  return parse(rateLimitEnvSchema, source);
}

/** Avisos del arranque que no impiden servir (K-50): fuera de producción y de los tests. */
export function startupWarnings(env: Pick<AppEnv, 'NODE_ENV'>): string[] {
  if (env.NODE_ENV !== 'development') {
    return [];
  }
  return [
    'NODE_ENV=development: cookies Secure, HSTS y trust proxy requieren production; los límites permanecen activos',
  ];
}
