import { startReminderWorker } from '../reminders/worker';

jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../config/logger', () => ({ logger: { error: jest.fn() } }));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('revisa al arrancar y cada minuto, sin solapar pasadas ni morir por un fallo', async () => {
  let finish: () => void = () => undefined;
  const run = jest
    .fn()
    .mockRejectedValueOnce(new Error('sin base'))
    .mockImplementationOnce(() => new Promise<void>(resolve => (finish = resolve)))
    .mockResolvedValue(undefined);
  const task = startReminderWorker({ run });
  await jest.advanceTimersByTimeAsync(0);
  expect(run).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(60000);
  expect(run).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(60000);
  expect(run).toHaveBeenCalledTimes(2);
  finish();
  await jest.advanceTimersByTimeAsync(60000);
  expect(run).toHaveBeenCalledTimes(3);
  task.stop();
});

it('al parar avisa a la pasada en curso y no empieza otra', async () => {
  let isStopped: () => boolean = () => false;
  let finish: () => void = () => undefined;
  const run = jest.fn((stopped: () => boolean) => {
    isStopped = stopped;
    return new Promise<void>(resolve => (finish = resolve));
  });
  const task = startReminderWorker({ run });
  await jest.advanceTimersByTimeAsync(0);
  expect(isStopped()).toBe(false);
  task.stop();
  expect(isStopped()).toBe(true);
  const waiting = task.inFlight();
  expect(waiting).not.toBeNull();
  finish();
  await waiting;
  await jest.advanceTimersByTimeAsync(120000);
  expect(run).toHaveBeenCalledTimes(1);
});
