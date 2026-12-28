// Arranque del backend (spec A 3.1): valida el entorno, prepara los directorios de ficheros
// subidos, espera a la base de datos y sirve la app (app.ts). La base, las rutas y las tareas se
// cargan después de validar, porque database.ts construye el pool al importarse.
import './config/loadEnv';
import { logger } from './config/logger';
import { AppEnv, InvalidEnvError, startupWarnings, validateEnv } from './config/env';
import { ensureUploadDirs, getUploadsDir } from './config/uploads';
import type { ScheduledTask } from './utils/shutdown';

/** Espera a la base al arrancar: 10 intentos de 2 s cada 2 s, unos 40 s antes de rendirse. */
const DB_WAIT = { attempts: 10, delayMs: 2000, timeoutMs: 2000 };
/** Lo más que espera el cierre del pool si el arranque falla: una conexión colgada no lo para. */
const POOL_END_TIMEOUT_MS = 5000;

async function main(): Promise<void> {
  let env: AppEnv;
  try {
    env = validateEnv();
  } catch (err) {
    const invalid = err instanceof InvalidEnvError ? err.names.join(', ') : 'desconocida';
    logger.error(`[STARTUP] Configuración de entorno inválida: ${invalid}`);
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

  const { cleanupSessions, cleanupResets, cleanupPasskeyChallenges, cleanupSecondStepTickets } =
    await import('./services/sessionCleanup');
  const { createApp } = await import('./app');
  const { setupTrashCleanup } = await import('./utils/cleanupTasks');
  const { startEmailWorker } = await import('./email/worker');
  const { startPushRounds, startPushWorker } = await import('./push/worker');
  const { startReminderWorker } = await import('./reminders/worker');
  const { startAttachmentWorker } = await import('./attachments/worker');
  const { attachmentRepository } = await import('./attachments/runtime');
  const { createShutdown, trackRuns } = await import('./utils/shutdown');
  const app = createApp();

  async function cleanupExpiredTokens() {
    try {
      await cleanupSessions(pool);
    } catch {
      logger.error('Error al limpiar sesiones');
    }
    try {
      await cleanupResets(pool);
    } catch {
      logger.error('Error al limpiar tokens de restablecimiento');
    }
    try {
      await cleanupPasskeyChallenges(pool);
    } catch {
      logger.error('Error al limpiar retos de passkeys');
    }
    try {
      await cleanupSecondStepTickets(pool);
    } catch {
      logger.error('Error al limpiar entradas a medias del segundo paso');
    }
  }

  // Al arrancar y cada hora: si solo fuera cada día, reiniciar a menudo la dejaría sin hacer.
  const tokenRuns = trackRuns();
  void tokenRuns.run(cleanupExpiredTokens);
  const cleanupIntervalId = setInterval(
    () => void tokenRuns.run(cleanupExpiredTokens),
    60 * 60 * 1000
  );
  // Las tareas que el apagado para y espera; todas menos la primera arrancan con el servidor.
  const tasks: ScheduledTask[] = [
    {
      name: 'limpieza de tokens',
      stop: () => clearInterval(cleanupIntervalId),
      inFlight: tokenRuns.inFlight,
    },
  ];

  const server = app.listen(env.PORT, () => {
    logger.info(`Servidor ejecutándose en el puerto ${env.PORT}`);
    logger.info(`Directorio de uploads: ${uploadsDir}`);
    logger.info(`Entorno: ${env.NODE_ENV}`);

    // Iniciar tareas programadas
    tasks.push(setupTrashCleanup(), startEmailWorker({ intervalMs: 60000 }));
    tasks.push(startAttachmentWorker(attachmentRepository(), uploadsDir), startReminderWorker());
    // Arrancan también sin llaves de avisos: lo que solo iba al teléfono sale entonces por correo.
    tasks.push(startPushWorker(), startPushRounds());
  });

  const shutdown = createShutdown({
    server,
    pool,
    tasks,
    logger,
    exit: code => process.exit(code),
  });
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void main();
