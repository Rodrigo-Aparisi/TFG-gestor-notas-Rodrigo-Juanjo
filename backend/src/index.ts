// Arranque del backend (spec A 3.1): valida el entorno, prepara los directorios de ficheros
// subidos, espera a la base de datos y sirve la app (app.ts). La base, las rutas y las tareas se
// cargan después de validar, porque database.ts construye el pool al importarse.
import './config/loadEnv';
import { logger } from './config/logger';
import { AppEnv, startupWarnings, validateEnv } from './config/env';
import { ensureUploadDirs, getUploadsDir } from './config/uploads';

/** Espera a la base al arrancar: 10 intentos de 2 s cada 2 s, unos 40 s antes de rendirse. */
const DB_WAIT = { attempts: 10, delayMs: 2000, timeoutMs: 2000 };
/** Lo más que espera el cierre del pool antes de salir con error: una conexión colgada no lo para. */
const POOL_END_TIMEOUT_MS = 5000;

async function main(): Promise<void> {
  let env: AppEnv;
  try {
    env = validateEnv();
  } catch (err) {
    logger.error('[STARTUP] Configuración de entorno inválida');
    process.exit(1);
  }
  for (const warning of startupWarnings(env)) {
    logger.warn(`[STARTUP] ${warning}`);
  }

  const uploadsDir = getUploadsDir();
  ensureUploadDirs(uploadsDir);

  // Plantillas de correo: si faltan o no compilan, se para aquí y no con el primer correo.
  const { loadEmailTemplates } = await import('./services/emailService');
  try {
    loadEmailTemplates();
  } catch {
    logger.error('[STARTUP] Plantillas de correo ausentes o no válidas');
    process.exit(1);
  }

  const { pool } = await import('./database');
  const { closeWithin, DatabaseUnavailableError, waitForDatabase } =
    await import('./utils/dbHealth');
  try {
    await waitForDatabase(pool, {
      ...DB_WAIT,
      onRetry: (attempt, reason) =>
        logger.warn(`[STARTUP] La base de datos no responde (intento ${attempt}): ${reason}`),
    });
  } catch (err) {
    const reason = err instanceof DatabaseUnavailableError ? err.reason : 'other';
    logger.error('[STARTUP] Sin base de datos, el backend no arranca', {
      reason: reason,
    });
    await closeWithin(() => pool.end(), POOL_END_TIMEOUT_MS);
    process.exit(1);
  }

  const { createApp } = await import('./app');
  const { setupTrashCleanup } = await import('./utils/cleanupTasks');
  const { setupEmailScheduler } = await import('./utils/emailTasks');
  const app = createApp();

  async function cleanupExpiredTokens() {
    try {
      const result = await pool.query(
        'DELETE FROM password_reset_tokens WHERE expires_at < NOW() OR used = TRUE'
      );
      if (result.rowCount && result.rowCount > 0) {
        logger.info(`Tokens expirados eliminados: ${result.rowCount}`);
      }
    } catch (error) {
      logger.error('Error al limpiar tokens');
    }
  }

  // Ejecutar cada día
  const cleanupIntervalId = setInterval(cleanupExpiredTokens, 24 * 60 * 60 * 1000);

  const server = app.listen(env.PORT, () => {
    logger.info(`Servidor ejecutándose en el puerto ${env.PORT}`);
    logger.info(`Directorio de uploads: ${uploadsDir}`);
    logger.info(`Entorno: ${env.NODE_ENV}`);

    // Iniciar tareas programadas
    setupTrashCleanup();
    setupEmailScheduler();
  });

  async function shutdown(signal: string): Promise<void> {
    logger.info(`Señal ${signal} recibida — iniciando apagado graceful`);
    clearInterval(cleanupIntervalId);
    server.close(() => {
      logger.info('Servidor HTTP cerrado');
    });
    try {
      await pool.end();
      logger.info('Pool de PostgreSQL cerrado correctamente');
    } catch (err) {
      logger.error('Error al cerrar el pool de PostgreSQL');
    }
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
