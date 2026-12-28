import { emailJobs, EmailJobs } from './jobs';
import { emailService } from '../services/emailService';
import { passwordResets } from '../services/passwordReset';
import { createQueue } from '../utils/queueWorker';
import { ScheduledTask } from '../utils/shutdown';

const queue = createQueue('cola de correo', () =>
  console.error('Fallo temporal del proceso de correo')
);
export const wakeEmailWorker = queue.wake;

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
    } else if (job.kind !== 'password_reset') {
      const account = await jobs.readAccount(job);
      if (!account) {
        await jobs.releaseEmailJob(job);
        return true;
      }
      const sent =
        job.kind === 'email_changed'
          ? await sender.sendEmailChangedEmail(account.email)
          : job.kind === 'passkey_added'
            ? await sender.sendPasskeyAddedEmail(account.email, account.username)
            : await sender.sendSecondStepEmail(job.kind, account.email, account.username);
      if (!sent) {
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
  return queue.start({ intervalMs, run });
}
