// Apagado ordenado del backend (decisión 8 del plan A5, K-128). Las piezas llegan inyectadas para
// poder probarlo con dobles y temporizadores falsos (src/__tests__/shutdown.test.ts).
//
// Orden: para las tareas programadas; cierra el servidor HTTP y espera a la vez su callback (las
// peticiones activas) y las ejecuciones de tareas en curso, con un plazo; cierra el pool al final,
// porque las peticiones y las tareas lo usan hasta terminar. Sale con 0 si todo terminó a tiempo y
// con 1 si el apagado fue forzado o el pool no cerró: un cierre forzado no garantiza que lo cortado
// termine antes del pool, y el código de salida lo deja visible.
import { closeWithin } from './dbHealth';

/** Plazo para peticiones y tareas en curso. Con el del pool, cabe en `stop_grace_period: 15s`. */
const DRAIN_TIMEOUT_MS = 5000;
/** Plazo para cerrar el pool (el mismo `POOL_END_TIMEOUT_MS` que usa el arranque). */
const POOL_END_TIMEOUT_MS = 5000;
/**
 * Cada cuánto se cierran las conexiones keep-alive ociosas mientras se espera. `server.close()`
 * solo cierra las que están ociosas en ese momento: una conexión que termina su petición después
 * queda abierta hasta su keepAliveTimeout, y el callback de close no llega hasta entonces.
 */
const IDLE_SWEEP_MS = 250;

const HTTP_REQUESTS = 'peticiones HTTP';

/** Una tarea programada: cómo pararla y su ejecución en curso, si la hay. */
export interface ScheduledTask {
  name: string;
  stop(): void;
  inFlight(): Promise<unknown> | null;
}

export interface ShutdownDeps {
  server: {
    close(callback: () => void): unknown;
    closeAllConnections(): void;
    closeIdleConnections(): void;
  };
  pool: { end(): Promise<void> };
  /** Se lee al apagar: las tareas que arrancan en el callback de `listen` se añaden después. */
  tasks: readonly ScheduledTask[];
  logger: {
    info(message: string, meta?: object): unknown;
    error(message: string, meta?: object): unknown;
  };
  exit(code: number): void;
}

/** Devuelve el manejador de señales. Una segunda señal no hace nada. */
export function createShutdown(deps: ShutdownDeps): (signal: string) => Promise<void> {
  const { server, pool, tasks, logger, exit } = deps;
  let started = false;

  return async function shutdown(signal: string): Promise<void> {
    if (started) {
      return;
    }
    started = true;
    logger.info(`Señal ${signal} recibida: empieza el apagado ordenado`);

    for (const task of tasks) {
      task.stop();
    }

    const pending = new Set<string>([HTTP_REQUESTS]);
    const waits: Promise<void>[] = [
      new Promise<void>(resolve => {
        server.close(() => {
          logger.info('Servidor HTTP cerrado');
          pending.delete(HTTP_REQUESTS);
          resolve();
        });
      }),
    ];
    for (const task of tasks) {
      const run = task.inFlight();
      if (!run) {
        continue;
      }
      pending.add(task.name);
      waits.push(
        run.then(
          () => {
            pending.delete(task.name);
          },
          () => {
            pending.delete(task.name);
          }
        )
      );
    }

    const sweep = setInterval(() => server.closeIdleConnections(), IDLE_SWEEP_MS);
    const drained = await closeWithin(async () => {
      await Promise.all(waits);
    }, DRAIN_TIMEOUT_MS);
    clearInterval(sweep);

    let code = 0;
    if (!drained) {
      server.closeAllConnections();
      logger.error('Plazo de apagado vencido: apagado forzado', { pendiente: [...pending] });
      code = 1;
    }

    if (await closeWithin(() => pool.end(), POOL_END_TIMEOUT_MS)) {
      logger.info('Pool de PostgreSQL cerrado');
    } else {
      logger.error('El pool de PostgreSQL no cerró a tiempo');
      code = 1;
    }
    exit(code);
  };
}

/**
 * Lleva la cuenta de las ejecuciones en curso de una tarea, para que el apagado las espere.
 * `run` devuelve la ejecución tal cual (con su error, si falla); `inFlight` da una promesa que
 * termina cuando acaban todas las que estaban en curso, o `null` si no hay ninguna.
 */
export function trackRuns(): {
  run<T>(fn: () => Promise<T>): Promise<T>;
  inFlight(): Promise<void> | null;
} {
  const running = new Set<Promise<void>>();
  return {
    run<T>(fn: () => Promise<T>): Promise<T> {
      const execution = Promise.resolve().then(fn);
      const settled = execution.then(
        () => undefined,
        () => undefined
      );
      running.add(settled);
      void settled.then(() => running.delete(settled));
      return execution;
    },
    inFlight(): Promise<void> | null {
      if (running.size === 0) {
        return null;
      }
      return Promise.all(running).then(() => undefined);
    },
  };
}
