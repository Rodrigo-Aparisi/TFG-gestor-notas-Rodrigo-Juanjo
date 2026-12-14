import fs from 'fs';
import { ClientConfig, PoolConfig } from 'pg';
import { validateDbEnv } from './env';

/**
 * Conexión a Postgres a partir de las variables DB_* y PG_CONN_TIMEOUT validadas (spec A 3.1,
 * K-11, K-88). La usan el ejecutor de migraciones y, con el pool, la app. DB_SSL=false (por
 * defecto): sin TLS, como el Postgres de compose en su red interna. DB_SSL=true: TLS
 * verificando el certificado del servidor, con la CA de DB_SSL_CA si se da.
 */
export function buildClientConfig(source: NodeJS.ProcessEnv = process.env): ClientConfig {
  const env = validateDbEnv(source);
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: env.DB_SSL
      ? {
          rejectUnauthorized: true,
          ...(env.DB_SSL_CA ? { ca: fs.readFileSync(env.DB_SSL_CA, 'utf8') } : {}),
        }
      : false,
    connectionTimeoutMillis: env.PG_CONN_TIMEOUT,
  };
}

/** Lo mismo más el tamaño y la inactividad del pool (PG_POOL_MAX, PG_IDLE_TIMEOUT). */
export function buildPoolConfig(source: NodeJS.ProcessEnv = process.env): PoolConfig {
  const env = validateDbEnv(source);
  return {
    ...buildClientConfig(source),
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: env.PG_IDLE_TIMEOUT,
  };
}
