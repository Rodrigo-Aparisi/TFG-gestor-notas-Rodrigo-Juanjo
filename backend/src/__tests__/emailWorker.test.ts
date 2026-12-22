import { ScheduledTask } from '../utils/shutdown';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: {} }));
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
