import { emailSchedulerService } from '../services/emailSchedulerService';
import { ScheduledTask, trackRuns } from './shutdown';

/**
 * Programa los correos de recordatorio: ahora y después cada hora. Devuelve la tarea para que el
 * apagado pare el intervalo y espere a la ejecución en curso.
 */
export function setupEmailScheduler(): ScheduledTask {
  const runs = trackRuns();
  const scheduleEmails = () => {
    void runs.run(() => emailSchedulerService.scheduleEmails());
  };

  const intervalId = setInterval(scheduleEmails, 60 * 60 * 1000); // 1 hora
  scheduleEmails();

  return {
    name: 'programador de correos',
    stop: () => clearInterval(intervalId),
    inFlight: runs.inFlight,
  };
}
