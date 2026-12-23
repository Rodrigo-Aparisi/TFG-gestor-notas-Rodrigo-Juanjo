import { BusyError, createTurns } from '../mcp/turns';

/** Un trabajo que acaba cuando se le dice. */
function job() {
  let end!: () => void;
  const ended = new Promise<void>(done => (end = done));
  const work = jest.fn(() => ended);
  return { work, end };
}
const settle = () => new Promise(done => setImmediate(done));

it('da un turno por cuenta y unos pocos en total, y pasa el hueco al siguiente que cabe', async () => {
  const turn = createTurns(2, 1000);
  const [a, a2, b, c] = [job(), job(), job(), job()];
  const all = [turn('a', a.work), turn('a', a2.work), turn('b', b.work), turn('c', c.work)];
  await settle();
  expect([a, a2, b, c].map(j => j.work.mock.calls.length)).toEqual([1, 0, 1, 0]);
  b.end();
  await settle();
  // Sigue sin entrar la segunda de a, y c no espera detrás de ella.
  expect([a2, c].map(j => j.work.mock.calls.length)).toEqual([0, 1]);
  a.end();
  await settle();
  expect(a2.work).toHaveBeenCalledTimes(1);
  a2.end();
  c.end();
  await Promise.all(all);
});

it('quien espera demasiado o no cabe en la cola se va, y un fallo devuelve el turno', async () => {
  const turn = createTurns(1, 20, 1);
  const long = job();
  const first = turn('a', long.work);
  const late = job();
  const waiting = turn('b', late.work);
  await expect(turn('c', jest.fn())).rejects.toThrow(BusyError);
  await expect(waiting).rejects.toThrow(BusyError);
  long.end();
  await first;
  expect(late.work).not.toHaveBeenCalled();
  await expect(turn('a', () => Promise.reject(new Error('roto')))).rejects.toThrow('roto');
  await expect(turn('a', () => Promise.resolve(7))).resolves.toBe(7);
});

it('quien se va deja la cola en el momento y no llega a consultar', async () => {
  const turn = createTurns(1, 60_000, 1);
  const long = job();
  const first = turn('a', long.work);
  const gone = new AbortController();
  const left = job();
  const waiting = turn('b', left.work, gone.signal);
  gone.abort();
  await expect(waiting).rejects.toThrow(BusyError);
  // Su sitio en la cola queda libre para otro.
  const next = turn('c', () => Promise.resolve(7));
  long.end();
  await first;
  await expect(next).resolves.toBe(7);
  await expect(turn('b', left.work, gone.signal)).rejects.toThrow();
  expect(left.work).not.toHaveBeenCalled();
});
