import { Pool, types } from 'pg';
import './config/loadEnv';
import { buildPoolConfig } from './config/dbConfig';
import { logger } from './config/logger';

// Un día sin hora se queda en su texto (AAAA-MM-DD). Por defecto llega como la medianoche local y al
// pasarlo a JSON puede salir el día anterior.
types.setTypeParser(types.builtins.DATE, day => day);

// El pool no se conecta al importarse: el arranque (index.ts) espera a la base con reintentos y
// /api/health la comprueba en cada llamada (spec A 3.1, K-21).
export const pool = new Pool(buildPoolConfig());

pool.on('error', err => {
  logger.error('Unexpected error on idle PostgreSQL client');
});
