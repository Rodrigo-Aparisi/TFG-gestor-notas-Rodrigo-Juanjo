import schedule from 'node-schedule';
import logger from '../config/logger';
import { expireTrash } from './noteLifecycle';
import { ScheduledTask, trackRuns } from './shutdown';

/** Vacía la papelera caducada cada día a las 3:00. Devuelve la tarea para que el apagado la pare. */
export const setupTrashCleanup = (): ScheduledTask => {
  const runs = trackRuns();
  const job = schedule.scheduleJob('0 3 * * *', () =>
    runs.run(async () => {
      try {
        await expireTrash();
      } catch {
        logger.error('Error durante la limpieza de la papelera:');
      }
    })
  );
  return {
    name: 'limpieza de la papelera',
    stop: () => job.cancel(),
    inFlight: runs.inFlight,
  };
};
