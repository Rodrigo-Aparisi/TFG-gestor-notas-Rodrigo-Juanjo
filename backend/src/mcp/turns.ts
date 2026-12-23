/** No queda sitio: hay demasiadas consultas a la vez. */
export class BusyError extends Error {}

interface Waiter {
  who: string;
  start: () => void;
}

/**
 * Reparte las consultas de los asistentes antes de que pidan conexión a la base: unas pocas a la
 * vez en total y una por cuenta, para que no dejen sin conexiones a quien usa la web.
 */
export function createTurns(total: number, waitMs: number, maxWaiting = 30) {
  const busy = new Set<string>();
  const waiting: Waiter[] = [];
  const free = (who: string) => busy.size < total && !busy.has(who);

  const release = (who: string) => {
    busy.delete(who);
    for (let i = 0; i < waiting.length && busy.size < total; ) {
      if (free(waiting[i].who)) {
        waiting.splice(i, 1)[0].start();
      } else {
        i++;
      }
    }
  };

  const enter = (who: string, gone?: AbortSignal): Promise<void> => {
    gone?.throwIfAborted();
    if (free(who)) {
      busy.add(who);
      return Promise.resolve();
    }
    if (waiting.length >= maxWaiting) {
      return Promise.reject(new BusyError());
    }
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        who,
        start: () => {
          stop();
          busy.add(who);
          resolve();
        },
      };
      const leave = () => {
        stop();
        waiting.splice(waiting.indexOf(waiter), 1);
        reject(new BusyError());
      };
      const timer = setTimeout(leave, waitMs);
      const stop = () => {
        clearTimeout(timer);
        gone?.removeEventListener('abort', leave);
      };
      gone?.addEventListener('abort', leave);
      waiting.push(waiter);
    });
  };

  /** Quien se va (`gone`) deja la cola y ya no consulta nada. */
  return async <T>(who: string, work: () => Promise<T>, gone?: AbortSignal): Promise<T> => {
    await enter(who, gone);
    try {
      return await work();
    } finally {
      release(who);
    }
  };
}
