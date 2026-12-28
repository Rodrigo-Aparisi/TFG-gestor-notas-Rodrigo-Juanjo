import schedule from 'node-schedule';
import logger from '../config/logger';
import { pool } from '../database';
import { pruneProposals } from '../proposals/list';
import { pruneVersions } from '../services/noteHistory';
import { sessionClock } from '../services/sessionCredentials';
import { expireTrash } from './noteLifecycle';
import { ScheduledTask, trackRuns } from './shutdown';

/** Cada día a las 3:00 vacía la papelera caducada, aligera el historial de las notas y quita las propuestas viejas. Devuelve la tarea para que el apagado la pare. */
export const setupTrashCleanup = (): ScheduledTask => {
  const runs = trackRuns();
  const job = schedule.scheduleJob('0 3 * * *', () =>
    runs.run(async () => {
      try {
        await expireTrash();
      } catch {
        logger.error('Error durante la limpieza de la papelera:');
      }
      try {
        await pruneVersions(pool, sessionClock.now());
      } catch {
        logger.error('Error al aligerar el historial de las notas:');
      }
      try {
        await pruneProposals(pool, sessionClock.now());
      } catch {
        logger.error('Error al quitar las propuestas viejas:');
      }
    })
  );
  return {
    name: 'limpieza de la papelera',
    stop: () => job.cancel(),
    inFlight: runs.inFlight,
  };
};
