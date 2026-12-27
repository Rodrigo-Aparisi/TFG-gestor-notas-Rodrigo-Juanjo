import { refreshTimeoutError, sessionClosedError } from './tokenStore';
export interface RefreshPorts {
  store: {
    get(): string | null;
    set(token: string | null): void;
    epoch(): number;
    subscribeClose(listener: () => void): () => void;
  };
  request(signal: AbortSignal): Promise<string>;
  version?: () => string;
  cookieVersion?: () => string;
  exclusive?: (signal: AbortSignal, work: () => Promise<string>) => Promise<string>;
  peer?: (excluded: string | null, signal: AbortSignal) => Promise<string | null>;
  conflict?: (error: unknown) => boolean;
  conflictWait?: (signal: AbortSignal) => Promise<void>;
}
/**
 * Lo que se espera a renovar. Bastante más que el margen de 5 s del servidor: una recarga que llega
 * detrás de un guardado lento recibe la llave nueva cuando ese guardado termina, y cortarla la pierde.
 */
const PATIENCE = 15_000;
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
export function createSessionCoordinator(ports: RefreshPorts) {
  let flight: { epoch: number; promise: Promise<string> } | undefined;
  const coordinator: {
    refresh(excluded?: string | null, cookieVersion?: string): Promise<string>;
  } = {
    refresh(excluded: string | null = ports.store.get(), cookieVersion?: string): Promise<string> {
      const epoch = ports.store.epoch();
      const needsCookie = () =>
        cookieVersion !== undefined && ports.cookieVersion?.() === cookieVersion;
      const finish = (work: Promise<string>): Promise<string> =>
        cookieVersion === undefined
          ? work
          : work.then(token => {
              if (ports.store.epoch() !== epoch) throw sessionClosedError();
              return needsCookie() ? coordinator.refresh(token, cookieVersion) : token;
            });
      if (flight?.epoch === epoch) return finish(flight.promise);
      const version = ports.version?.();
      const controller = new AbortController();
      const signal = controller.signal;
      const unsubscribe = ports.store.subscribeClose(() => controller.abort(sessionClosedError()));
      const timer = setTimeout(() => controller.abort(refreshTimeoutError()), PATIENCE);
      const check = () => {
        if (ports.store.epoch() !== epoch || ports.version?.() !== version)
          throw sessionClosedError();
        if (signal.aborted) throw signal.reason;
      };
      const accept = (token: string) => {
        check();
        if (!token || typeof token !== 'string') throw new Error('Respuesta de sesión inválida');
        ports.store.set(token);
        return token;
      };
      const work = async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          check();
          const shared = needsCookie() ? null : await ports.peer?.(excluded, signal);
          check();
          if (shared) return accept(shared);
          try {
            return accept(await ports.request(signal));
          } catch (error) {
            check();
            if (attempt === 1 || !ports.conflict?.(error)) throw error;
            await abortable(ports.conflictWait?.(signal) ?? Promise.resolve(), signal);
            check();
          }
        }
        throw new Error('Renovación agotada');
      };
      const started = Promise.resolve().then(() => {
        check();
        return ports.exclusive ? ports.exclusive(signal, () => abortable(work(), signal)) : work();
      });
      const promise = abortable(started, signal)
        .catch(error => {
          if (ports.store.epoch() !== epoch || ports.version?.() !== version)
            throw sessionClosedError();
          throw error;
        })
        .finally(() => {
          clearTimeout(timer);
          unsubscribe();
          if (flight?.promise === promise) flight = undefined;
        });
      flight = { epoch, promise };
      return finish(promise);
    },
  };
  return coordinator;
}
