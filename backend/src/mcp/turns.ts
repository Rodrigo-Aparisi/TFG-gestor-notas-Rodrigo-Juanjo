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

  const enter = (who: string): Promise<void> => {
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
          clearTimeout(timer);
          busy.add(who);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(waiter), 1);
        reject(new BusyError());
      }, waitMs);
      waiting.push(waiter);
    });
  };

  return async <T>(who: string, work: () => Promise<T>): Promise<T> => {
    await enter(who);
    try {
      return await work();
    } finally {
      release(who);
    }
  };
}
