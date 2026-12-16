/**
 * Apagado ordenado (decisión 8 del plan A5, K-128): para las tareas, espera a las peticiones y a
 * las ejecuciones en curso con un plazo, cierra el pool al final y sale con 0 o con 1.
 */
import { createShutdown, ScheduledTask, trackRuns } from '../utils/shutdown';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

function setup(tasks: ScheduledTask[] = [], poolEnd?: () => Promise<void>) {
  const order: string[] = [];
  let closeCallback: (() => void) | null = null;
  const server = {
    close: jest.fn((cb: () => void) => {
      order.push('server.close');
      closeCallback = cb;
    }),
    closeAllConnections: jest.fn(() => order.push('closeAllConnections')),
    closeIdleConnections: jest.fn(),
  };
  const pool = {
    query: jest.fn(async () => {
      order.push('pool.query');
    }),
    end: jest.fn(
      poolEnd ??
        (async () => {
          order.push('pool.end');
        })
    ),
  };
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const exit = jest.fn((code: number) => {
    order.push(`exit(${code})`);
  });
  const shutdown = createShutdown({ server, pool, tasks, logger, exit });
  /** Lo que hace Node cuando la última petición termina: llama al callback de server.close. */
  const finishRequests = () => {
    order.push('callback de close');
    closeCallback?.();
  };
  const logged = () =>
    [...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls]
      .map(call => String(call[0]))
      .join('\n');
  return { order, server, pool, logger, exit, shutdown, finishRequests, logged };
}

function task(name: string, inFlight: Promise<unknown> | null = null) {
  return { name, stop: jest.fn(), inFlight: jest.fn(() => inFlight) };
}

describe('createShutdown', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('(a) con una petición activa, el pool se cierra después de la petición y del callback de close', async () => {
    const t = setup();
    // La petición activa usa la base y termina a los 2 s; el callback de close llega después.
    setTimeout(async () => {
      await t.pool.query();
      t.finishRequests();
    }, 2000);

    const done = t.shutdown('SIGTERM');
    await jest.advanceTimersByTimeAsync(1999);
    expect(t.pool.end).not.toHaveBeenCalled();
    expect(t.exit).not.toHaveBeenCalled();
    // Mientras espera, cierra las conexiones keep-alive que quedan ociosas.
    expect(t.server.closeIdleConnections).toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await done;
    expect(t.order).toEqual([
      'server.close',
      'pool.query',
      'callback de close',
      'pool.end',
      'exit(0)',
    ]);
    expect(t.server.closeAllConnections).not.toHaveBeenCalled();
    expect(t.logged()).toContain('Servidor HTTP cerrado');
    expect(t.logged()).toContain('Pool de PostgreSQL cerrado');
    expect(t.logged()).not.toContain('apagado forzado');
  });

  it('(b) si la petición no termina en 5 s: closeAllConnections, apagado forzado, pool.end y exit(1)', async () => {
    const t = setup();
    const done = t.shutdown('SIGTERM');
    await jest.advanceTimersByTimeAsync(4999);
    expect(t.server.closeAllConnections).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await done;
    expect(t.order).toEqual(['server.close', 'closeAllConnections', 'pool.end', 'exit(1)']);
    expect(t.logger.error).toHaveBeenCalledWith(
      expect.stringContaining('apagado forzado'),
      expect.objectContaining({ pendiente: ['peticiones HTTP'] })
    );
  });

  it('(c) para las tres tareas y espera a una ejecución en curso igual que a la petición', async () => {
    const run = deferred();
    const tokens = task('limpieza de tokens');
    const trash = task('limpieza de la papelera', run.promise);
    const emails = task('programador de correos');
    const t = setup([tokens, trash, emails]);

    const done = t.shutdown('SIGTERM');
    for (const each of [tokens, trash, emails]) {
      expect(each.stop).toHaveBeenCalledTimes(1);
    }
    t.finishRequests();
    await jest.advanceTimersByTimeAsync(3000);
    expect(t.pool.end).not.toHaveBeenCalled();

    run.resolve();
    await jest.advanceTimersByTimeAsync(0);
    await done;
    expect(t.order).toEqual(['server.close', 'callback de close', 'pool.end', 'exit(0)']);
  });

  it('(c) una ejecución que no termina a tiempo fuerza el apagado y queda en el log', async () => {
    const t = setup([task('programador de correos', new Promise(() => {}))]);
    const done = t.shutdown('SIGTERM');
    t.finishRequests();
    await jest.advanceTimersByTimeAsync(5000);
    await done;
    expect(t.exit).toHaveBeenCalledWith(1);
    expect(t.logger.error).toHaveBeenCalledWith(
      expect.stringContaining('apagado forzado'),
      expect.objectContaining({ pendiente: ['programador de correos'] })
    );
  });

  it('(d) una segunda señal no hace nada', async () => {
    const t = setup();
    const done = t.shutdown('SIGTERM');
    await t.shutdown('SIGINT');
    expect(t.server.close).toHaveBeenCalledTimes(1);

    t.finishRequests();
    await jest.advanceTimersByTimeAsync(0);
    await done;
    expect(t.pool.end).toHaveBeenCalledTimes(1);
    expect(t.exit).toHaveBeenCalledTimes(1);
    expect(t.exit).toHaveBeenCalledWith(0);
  });

  it('(e) exit(1) si el pool no cierra a tiempo', async () => {
    const t = setup([], () => new Promise(() => {}));
    const done = t.shutdown('SIGTERM');
    t.finishRequests();
    await jest.advanceTimersByTimeAsync(5000);
    await done;
    expect(t.exit).toHaveBeenCalledWith(1);
    expect(t.logged()).toContain('El pool de PostgreSQL no cerró a tiempo');
    expect(t.logged()).not.toContain('apagado forzado');
  });
});

describe('trackRuns', () => {
  it('da la ejecución en curso mientras dura y null cuando termina', async () => {
    const tracker = trackRuns();
    expect(tracker.inFlight()).toBeNull();

    const run = deferred();
    const result = tracker.run(() => run.promise);
    expect(tracker.inFlight()).not.toBeNull();

    run.resolve();
    await result;
    await new Promise(resolve => setImmediate(resolve));
    expect(tracker.inFlight()).toBeNull();
  });

  it('una ejecución que falla no deja la espera del apagado rota', async () => {
    const tracker = trackRuns();
    const result = tracker.run(() => Promise.reject(new Error('fallo')));
    const inFlight = tracker.inFlight();
    await expect(result).rejects.toThrow('fallo');
    await expect(inFlight).resolves.toBeUndefined();
  });
});
