import schedule from 'node-schedule';
import logger from '../config/logger';
import { expireTrash } from './noteLifecycle';
export const setupTrashCleanup = () => {
  schedule.scheduleJob('0 3 * * *', async () => {
    try {
      await expireTrash();
    } catch {
      logger.error('Error durante la limpieza de la papelera:');
    }
  });
};
