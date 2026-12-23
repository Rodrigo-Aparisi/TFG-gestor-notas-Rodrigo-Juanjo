import { logger } from '../config/logger';
import { ScheduledTask, trackRuns } from '../utils/shutdown';
import { reminderService } from './service';

/**
 * Cada minuto pasa a la siguiente vez las series cuya vez ya venció, para que el correo del aviso
 * salga aunque nadie abra la web. La primera pasada, al arrancar, recupera lo que venció parado.
 */
export function startReminderWorker({
  intervalMs = 60000,
  run = reminderService.advanceDue,
}: { intervalMs?: number; run?: (stopped: () => boolean) => Promise<void> } = {}): ScheduledTask {
  const runs = trackRuns();
  let busy = false,
    stopped = false;
  const tick = async () => {
    if (busy || stopped) {
      return;
    }
    busy = true;
    try {
      await run(() => stopped);
    } catch {
      logger.error('No se pudieron revisar las series de recordatorios');
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void runs.run(tick), intervalMs);
  void runs.run(tick);
  return {
    name: 'series de recordatorios',
    inFlight: runs.inFlight,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
