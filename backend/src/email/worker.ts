import { emailJobs, EmailJobs } from './jobs';
import { emailService } from '../services/emailService';
import { passwordResets } from '../services/passwordReset';
import { ScheduledTask, trackRuns } from '../utils/shutdown';

const wakes = new Set<() => void>();
export function wakeEmailWorker(): void {
  for (const wake of wakes) {
    wake();
  }
}
/** Reserva exactamente un correo y lo envía fuera de la transacción. */
export async function runEmailJob(
  jobs: EmailJobs = emailJobs,
  sender = emailService,
  resets = passwordResets
): Promise<boolean> {
  const job = await jobs.claimEmailJob();
  if (!job) {
    return false;
  }
  try {
    if (job.kind === 'reminder') {
      const reminder = await jobs.readReminder(job);
      if (!reminder) {
        await jobs.releaseEmailJob(job);
        return true;
      }
      if (
        !(await sender.sendReminderEmail(
          reminder.user_id,
          reminder.title,
          reminder.description || '',
          reminder.date_time,
          reminder.has_time === true
        ))
      ) {
        throw new Error('correo_no_enviado');
      }
    } else {
      if (!(await jobs.isCurrent(job))) {
        await jobs.releaseEmailJob(job);
        return true;
      }
      const issued = await resets.issueForUser(job.user_id);
      if (!issued || !(await jobs.isCurrent(job))) {
        await jobs.releaseEmailJob(job);
        return true;
      }
      if (!(await sender.sendPasswordResetEmail(issued.email, issued.token, issued.username))) {
        throw new Error('correo_no_enviado');
      }
    }
    await jobs.finishEmailJob(job, true);
  } catch {
    await jobs.finishEmailJob(job, false);
  }
  return true;
}
export function startEmailWorker({
  intervalMs = 60000,
  run = runEmailJob,
}: { intervalMs?: number; run?: () => Promise<boolean> } = {}): ScheduledTask & { wake(): void } {
  const runs = trackRuns();
  let busy = false,
    stopped = false,
    requested = false;
  let immediate: NodeJS.Immediate | undefined;
  const tick = async () => {
    if (busy || stopped) {
      return;
    }
    busy = true;
    try {
      do {
        requested = false;
        while (!stopped && (await run())) {
          /* reserva la siguiente solo al terminar */
        }
      } while (requested && !stopped);
    } catch {
      console.error('Fallo temporal del proceso de correo');
    } finally {
      busy = false;
    }
  };
  const wake = () => {
    if (stopped) {
      return;
    }
    requested = true;
    if (busy || immediate) {
      return;
    }
    immediate = setImmediate(() => {
      immediate = undefined;
      void runs.run(tick);
    });
  };
  const timer = setInterval(() => {
    if (busy) {
      requested = true;
    } else {
      void runs.run(tick);
    }
  }, intervalMs);
  wakes.add(wake);
  wake();
  return {
    name: 'cola de correo',
    wake,
    inFlight: runs.inFlight,
    stop: () => {
      stopped = true;
      clearInterval(timer);
      if (immediate) {
        clearImmediate(immediate);
      }
      wakes.delete(wake);
    },
  };
}
