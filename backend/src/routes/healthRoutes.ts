import { Router } from 'express';
import { pool } from '../database';
import { logger } from '../config/logger';
import { checkDatabase } from '../utils/dbHealth';

/** Tiempo límite del `SELECT 1`: por debajo de los 5 s del healthcheck de compose. */
export const HEALTH_DB_TIMEOUT_MS = 2000;

const router = Router();

// Salud real (spec A 3.1, K-21): 200 si la base responde, 503 `degraded` si no.
router.get('/', async (_req, res) => {
  const ok = await checkDatabase(pool, HEALTH_DB_TIMEOUT_MS, reason =>
    logger.warn('[HEALTH] La base de datos no responde', { reason: reason })
  );
  res
    .status(ok ? 200 : 503)
    .json({ status: ok ? 'ok' : 'degraded', timestamp: new Date().toISOString() });
});

export default router;
