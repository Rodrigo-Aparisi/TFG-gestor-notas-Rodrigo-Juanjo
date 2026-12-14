import fs from 'fs';
import { PoolConfig } from 'pg';
import { validateDbEnv } from './env';

/**
 * Conexión a Postgres a partir de las variables DB_* y PG_* validadas (spec A 3.1, K-11, K-88).
 * La usan el pool de la app (database.ts) y el ejecutor de migraciones. DB_SSL=false (por
 * defecto): sin TLS, como el Postgres de compose en su red interna. DB_SSL=true: TLS verificando
 * el certificado del servidor, con la CA de DB_SSL_CA si se da.
 */
export function buildPoolConfig(source: NodeJS.ProcessEnv = process.env): PoolConfig {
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
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: env.PG_IDLE_TIMEOUT,
    connectionTimeoutMillis: env.PG_CONN_TIMEOUT,
  };
}
