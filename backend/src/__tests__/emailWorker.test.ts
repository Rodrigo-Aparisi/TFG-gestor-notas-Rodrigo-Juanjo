import { ScheduledTask } from '../utils/shutdown';
import { Pool } from 'pg';
import { createEmailJobs, EmailJob } from '../email/jobs';
import { runEmailJob } from '../email/worker';
import { passwordResets } from '../services/passwordReset';
import { logger } from '../config/logger';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: {} }));
jest.mock('../config/logger', () => ({ logger: { error: jest.fn() } }));
type Worker = ScheduledTask & { wake(): void };
const start = (run: () => Promise<boolean>): Worker =>
  jest.requireActual('../email/worker').startEmailWorker({ intervalMs: 60000, run });
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});
it('despierta inmediatamente, drena de uno en uno y se detiene', async () => {
  const run = jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
  const task = start(run);
  await jest.advanceTimersByTimeAsync(0);
  await task.inFlight();
  expect(run).toHaveBeenCalledTimes(2);
  task.wake();
  await jest.advanceTimersByTimeAsync(0);
  await task.inFlight();
  expect(run).toHaveBeenCalledTimes(3);
  task.stop();
  task.wake();
  await jest.advanceTimersByTimeAsync(120000);
  expect(run).toHaveBeenCalledTimes(3);
});
it('no solapa ejecuciones y expone el envío en curso al apagado', async () => {
  let finish!: (value: boolean) => void;
  const run = jest.fn(
    () =>
      new Promise<boolean>(resolve => {
        finish = resolve;
      })
  );
  const task = start(run);
  await jest.advanceTimersByTimeAsync(0);
  task.wake();
  await jest.advanceTimersByTimeAsync(60000);
  expect(run).toHaveBeenCalledTimes(1);
  expect(task.inFlight()).not.toBeNull();
  task.stop();
  finish(true);
  await task.inFlight();
  expect(run).toHaveBeenCalledTimes(1);
});
it('un fallo del proceso no impide el siguiente ciclo ni registra datos privados', async () => {
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const run = jest
    .fn()
    .mockRejectedValueOnce(new Error('direccion token enlace título'))
    .mockResolvedValue(false);
  const task = start(run);
  await jest.advanceTimersByTimeAsync(0);
  await task.inFlight();
  await jest.advanceTimersByTimeAsync(60000);
  await task.inFlight();
  task.stop();
  expect(run).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(spy.mock.calls)).not.toContain('direccion');
  spy.mockRestore();
});

const privateValues = [
  'destino-privado@example.test',
  'Asunto privado del correo',
  'Texto privado del recordatorio',
  'https://example.test/reset-password#token=secreto-privado',
  'token-privado-del-enlace',
];
const smtpError = Object.assign(new Error(privateValues.join(' ')), {
  code: 'ECONNREFUSED',
  responseCode: 550,
  response: privateValues.join(' '),
});

function failedAttempt(kind: EmailJob['kind'], attempts: number) {
  const now = new Date('2026-12-22T12:00:00Z');
  const job: EmailJob = {
    id: 'trabajo',
    kind,
    user_id: 'usuario',
    reminder_id: kind === 'reminder' ? 'recordatorio' : null,
    send_at: now,
    deadline_at: new Date(+now + 3600000),
    attempts,
    lease_token: 'reserva-privada',
    lease_until: new Date(+now + 300000),
  };
  const query = jest.fn();
  const jobs = createEmailJobs({ query } as unknown as Pool, () => now);
  jest.spyOn(jobs, 'claimEmailJob').mockResolvedValue(job);
  jest.spyOn(jobs, 'isCurrent').mockResolvedValue(true);
  jest.spyOn(jobs, 'readReminder').mockResolvedValue({
    user_id: job.user_id,
    title: privateValues[1],
    description: privateValues[2],
    date_time: now,
    has_time: true,
  });
  jest
    .spyOn(jobs, 'readAccount')
    .mockResolvedValue({ email: privateValues[0], username: 'Nombre privado' });
  const send = jest.fn().mockRejectedValue(smtpError);
  const sender = {
    sendReminderEmail: send,
    sendPasswordResetEmail: send,
    sendPasskeyAddedEmail: send,
    sendEmailChangedEmail: send,
    sendSecondStepEmail: send,
    sendContactEmail: jest.fn(),
  };
  const resets = {
    ...passwordResets,
    issueForUser: jest.fn().mockResolvedValue({
      email: privateValues[0],
      username: 'Nombre privado',
      token: privateValues[4],
      expiresAt: job.deadline_at,
    }),
  };
  return { job, query, send, resets, run: () => runEmailJob(jobs, sender, resets) };
}

function expectFailureLog(job: EmailJob, retryPending: boolean | null) {
  expect(logger.error).toHaveBeenCalledTimes(1);
  expect(logger.error).toHaveBeenCalledWith('Fallo al enviar correo', {
    kind: job.kind,
    attempt: job.attempts,
    retryPending,
  });
  const logged = JSON.stringify(jest.mocked(logger.error).mock.calls);
  for (const value of [...privateValues, 'Nombre privado', job.lease_token]) {
    expect(logged).not.toContain(value);
  }
}

it.each([
  ['reminder', 1, true, 'rechazo'],
  ['reminder', 4, false, 'false'],
  ['password_reset', 2, true, 'rechazo'],
  ['password_reset', 6, false, 'false'],
  ['passkey_added', 1, true, 'rechazo'],
  ['passkey_added', 6, false, 'false'],
  ['email_changed', 1, true, 'rechazo'],
  ['email_changed', 6, false, 'false'],
  ['second_step_on', 1, true, 'rechazo'],
] as const)(
  'registra una vez %s, intento %s, reintento %s y fallo %s',
  async (kind, attempt, retryPending, failure) => {
    const f = failedAttempt(kind, attempt);
    f.query.mockResolvedValue({
      rows: [{ next_attempt_at: retryPending ? new Date('2026-12-22T12:05:00Z') : null }],
    });
    if (failure === 'false') {
      f.send.mockResolvedValue(false);
    }
    await expect(f.run()).resolves.toBe(true);
    expect(f.send).toHaveBeenCalledTimes(1);
    expectFailureLog(f.job, retryPending);
  }
);

it('no anuncia un reintento del intento cuya reserva ya no existe', async () => {
  const f = failedAttempt('reminder', 3);
  f.query.mockResolvedValue({ rows: [] });
  await expect(f.run()).resolves.toBe(true);
  expectFailureLog(f.job, false);
});

it('registra el fallo aunque no pueda guardar el estado del reintento', async () => {
  const f = failedAttempt('password_reset', 2);
  f.query.mockRejectedValue(smtpError);
  await expect(f.run()).rejects.toBe(smtpError);
  expectFailureLog(f.job, null);
});

it('un envío correcto no registra un fallo', async () => {
  const f = failedAttempt('reminder', 1);
  f.send.mockResolvedValue(true);
  f.query.mockResolvedValue({ rows: [{ next_attempt_at: null }] });
  await expect(f.run()).resolves.toBe(true);
  expect(logger.error).not.toHaveBeenCalled();
});

it('el aviso de una passkey añadida sale con su propio correo y no emite un enlace de contraseña', async () => {
  const f = failedAttempt('passkey_added', 1);
  f.query.mockResolvedValue({ rows: [{ next_attempt_at: null }] });
  f.send.mockResolvedValue(true);
  await f.run();
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(f.send).toHaveBeenCalledWith(privateValues[0], 'Nombre privado');
  expect(f.resets.issueForUser).not.toHaveBeenCalled();
});

it('el aviso de cambio de correo sale con su propio correo y no emite un enlace de contraseña', async () => {
  const f = failedAttempt('email_changed', 1);
  f.query.mockResolvedValue({ rows: [{ next_attempt_at: null }] });
  f.send.mockResolvedValue(true);
  await f.run();
  expect(f.send).toHaveBeenCalledTimes(1);
  expect(f.send).toHaveBeenCalledWith(privateValues[0]);
  expect(f.resets.issueForUser).not.toHaveBeenCalled();
});

it.each(['second_step_on', 'second_step_off', 'second_step_blocked'] as const)(
  'el aviso %s sale con su propio correo y no emite un enlace de contraseña',
  async kind => {
    const f = failedAttempt(kind, 1);
    f.query.mockResolvedValue({ rows: [{ next_attempt_at: null }] });
    f.send.mockResolvedValue(true);
    await f.run();
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send).toHaveBeenCalledWith(kind, privateValues[0], 'Nombre privado');
    expect(f.resets.issueForUser).not.toHaveBeenCalled();
  }
);
