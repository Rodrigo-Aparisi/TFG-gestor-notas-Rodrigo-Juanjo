import { logger } from '../config/logger';
import { emailService } from '../services/emailService';
import { digest, opaque } from '../services/sessionCredentials';
import { createQueue } from '../utils/queueWorker';
import { ScheduledTask, trackRuns } from '../utils/shutdown';
import {
  digestNotice,
  proposalNotice,
  PushNotice,
  reminderNotice,
  sharedNotice,
  taskNotice,
  templateNotice,
} from './content';
import { PushDevice, PushJob, PushJobs, pushJobs } from './jobs';
import { pushKeys, PushSender, sendPush } from './transport';

/** Con este intento, un recordatorio que solo iba al teléfono y no llega sale por correo. */
const EMAIL_AFTER_ATTEMPTS = 3;

const queue = createQueue('cola de avisos', () =>
  logger.error('Fallo temporal del proceso de avisos')
);
/** Llamar DESPUÉS de guardar: despierta la cola para que el aviso salga ya. */
export const wakePushWorker = queue.wake;

interface PushDeps {
  jobs: PushJobs;
  send: PushSender;
  email: Pick<typeof emailService, 'sendReminderEmail'>;
  enabled: () => boolean;
}
const real: PushDeps = {
  jobs: pushJobs,
  send: sendPush,
  email: emailService,
  enabled: () => pushKeys() !== null,
};

/** Reserva un aviso y lo envía fuera de la transacción a los aparatos que aún no lo tienen. */
export async function runPushJob(deps: Partial<PushDeps> = {}): Promise<boolean> {
  const { jobs, send, email, enabled } = { ...real, ...deps };
  const job = await jobs.claim();
  if (!job) {
    return false;
  }

  /**
   * Lo manda a la vez a cada aparato. `failed`: queda alguno al que volver a intentarlo.
   * `lost`: mientras tanto el aviso cambió de hora o ya no toca, y lo que falta no se manda.
   */
  const deliver = async (
    devices: PushDevice[],
    notice: (token: string) => PushNotice,
    reminder?: { id: string; at: Date }
  ) => {
    const outcomes = await Promise.all(
      devices.map(async device => {
        if (device.received) {
          return 'sent';
        }
        try {
          const token = opaque();
          const id = await jobs.startDelivery(
            job,
            device.id,
            reminder && { ...reminder, tokenDigest: digest(token) }
          );
          if (!id) {
            return 'lost';
          }
          const { message, options } = notice(token);
          const outcome = await send(device, JSON.stringify(message), options);
          if (outcome === 'sent') {
            await jobs.delivered(id);
          } else if (outcome === 'gone') {
            await jobs.forgetDevice(device.id, device.endpoint);
          }
          return outcome;
        } catch {
          return 'failed';
        }
      })
    );
    return {
      sent: outcomes.includes('sent'),
      failed: outcomes.includes('failed'),
      lost: outcomes.includes('lost'),
    };
  };

  try {
    if (job.kind !== 'reminder') {
      const notice = await otherNotice(jobs, job);
      if (!notice && job.kind === 'template' && (await jobs.dropOldTemplates(job))) {
        return true;
      }
      const result =
        notice && enabled() ? await deliver(await jobs.devices(job), () => notice) : null;
      if (result?.lost) {
        await jobs.release(job);
        return true;
      }
      // Sin nada que decir, o sin nadie a quien decírselo, el trabajo está terminado.
      await jobs.finish(job, !result?.failed);
      return true;
    }
    const reminder = await jobs.readReminder(job);
    if (!reminder) {
      await jobs.release(job);
      return true;
    }
    const devices = reminder.allowed && enabled() ? await jobs.devices(job) : [];
    const { sent, failed, lost } = await deliver(
      devices,
      token => reminderNotice(reminder, reminder.showTitle, token),
      { id: reminder.id, at: reminder.at }
    );
    if (lost) {
      await jobs.release(job);
      return true;
    }
    // Un recordatorio no se pierde: si no hay ningún aparato que lo reciba y no iba ya por correo,
    // sale por correo. Con el servicio de avisos caído, tras unos minutos de intentos o en el
    // último que cabe en su plazo.
    const giveUp = !failed || job.attempts >= EMAIL_AFTER_ATTEMPTS || jobs.lastTry(job);
    if (!sent && !reminder.sendEmail && giveUp) {
      if (!(await jobs.stillDue(job))) {
        await jobs.release(job);
        return true;
      }
      const mailed = await email.sendReminderEmail(
        job.user_id,
        reminder.title,
        reminder.description || '',
        reminder.at,
        reminder.hasTime
      );
      await jobs.finish(job, mailed);
      return true;
    }
    await jobs.finish(job, !failed);
  } catch {
    await jobs.finish(job, false);
  }
  return true;
}

async function otherNotice(jobs: PushJobs, job: PushJob): Promise<PushNotice | null> {
  if (job.kind === 'digest') {
    const found = await jobs.readDigest(job);
    // Si todo lo que hay suena ya a las nueve por su cuenta, el resumen lo repetiría.
    if (!found || found.items.every(item => item.ringsNow)) {
      return null;
    }
    // Se guarda hasta el final del día: doce horas después de su plazo, que es el mediodía.
    const ttl = (+job.deadline_at + 12 * 3_600_000 - Date.now()) / 1000;
    return digestNotice(found.items, found.showTitle, ttl);
  }
  if (job.kind === 'template') {
    const template = await jobs.readTemplate(job);
    return template && templateNotice(template, template.showTitle);
  }
  if (job.kind === 'proposals') {
    const proposal = await jobs.readProposal(job);
    return proposal && proposalNotice(proposal, proposal.showTitle);
  }
  if (job.kind === 'task_assigned') {
    const tasks = await jobs.readTasks(job);
    return tasks && taskNotice(tasks, tasks.showTitle);
  }
  const shared = await jobs.readShared(job);
  return shared && job.kind !== 'reminder'
    ? sharedNotice(job.kind, shared, shared.showTitle)
    : null;
}

export function startPushWorker({
  intervalMs = 60000,
  run = () => runPushJob(),
}: { intervalMs?: number; run?: () => Promise<boolean> } = {}): ScheduledTask & { wake(): void } {
  return queue.start({ intervalMs, run });
}

/** Cada minuto: pone en la cola los resúmenes y las notas que se repiten cuando tocan, y quita lo viejo. */
export async function runPushRounds(jobs: PushJobs = pushJobs): Promise<void> {
  await jobs.dropOldTemplates();
  if ((await jobs.enqueueDigests()) + (await jobs.enqueueTemplates()) > 0) {
    wakePushWorker();
  }
  await jobs.cleanUp();
}
export function startPushRounds({
  intervalMs = 60000,
  run = () => runPushRounds(),
}: { intervalMs?: number; run?: () => Promise<void> } = {}): ScheduledTask {
  const runs = trackRuns();
  let busy = false;
  const tick = async () => {
    if (busy) {
      return;
    }
    busy = true;
    try {
      await run();
    } catch {
      logger.error('No se pudieron preparar los avisos que salen a su hora');
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void runs.run(tick), intervalMs);
  void runs.run(tick);
  return {
    name: 'avisos a su hora',
    inFlight: runs.inFlight,
    stop: () => clearInterval(timer),
  };
}
