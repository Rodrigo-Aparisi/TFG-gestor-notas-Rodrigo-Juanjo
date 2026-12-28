import { AxiosError, AxiosResponse, CanceledError, InternalAxiosRequestConfig } from 'axios';
import { isNativeApp } from './nativeApp';
import { sessionClosedError } from './tokenStore';

/**
 * La sesión en la app de iPhone. La lleva la parte nativa (`AppSession.swift`): hace ella las
 * peticiones, guarda en el llavero la llave de renovar y aquí solo llega el resto de la respuesta.
 */
interface Answer {
  status: number;
  data: unknown;
}
type Method = 'login' | 'secondStep' | 'refresh' | 'logout' | 'close';
type Bridge = {
  Capacitor: { nativePromise(plugin: string, method: Method, options: object): Promise<Answer> };
};

const call = (method: Method, options: object = {}) =>
  (globalThis as unknown as Bridge).Capacitor.nativePromise('AppSession', method, options);

const METHODS: Record<string, Method> = {
  '/auth/login': 'login',
  '/auth/second-step': 'secondStep',
  '/auth/refresh': 'refresh',
  '/auth/logout': 'logout',
};
/** Si esta petición la hace la parte nativa. */
export const isAppRoute = (path: string): boolean => isNativeApp() && path in METHODS;

/** Lo que falla sale con la misma forma que en axios, para que nadie tenga que distinguirlos. */
const failed = (error: unknown): Error => {
  const code = (error as { code?: unknown } | undefined)?.code;
  if (code === 'SESSION_CHANGED') return sessionClosedError();
  return code === 'OFFLINE'
    ? new AxiosError('Network Error', AxiosError.ERR_NETWORK)
    : new AxiosError('La parte nativa no ha podido con la sesión', String(code ?? 'NATIVE'));
};

export async function askApp<T>(
  path: string,
  body: object,
  signal?: AbortSignal
): Promise<AxiosResponse<T>> {
  const method = METHODS[path];
  if (signal?.aborted) throw new CanceledError();
  let onAbort = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () => {
      // Nadie espera ya esta entrada: si el servidor la acepta, su llave no se puede quedar.
      if (method === 'login' || method === 'secondStep') closeAppSession();
      reject(new CanceledError());
    };
  });
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const { status, data } = await Promise.race([
      call(method, body).catch((error: unknown) => Promise.reject(failed(error))),
      cancelled,
    ]);
    const config = {} as InternalAxiosRequestConfig;
    const response = { status, data: data as T, statusText: '', headers: {}, config };
    if (status >= 200 && status < 300) return response;
    throw new AxiosError(
      `Request failed with status code ${status}`,
      status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      undefined,
      response
    );
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Si la parte nativa no ha podido usar el llavero: al salir, la llave puede seguir en el teléfono. */
export const keychainFailed = (error: unknown): boolean =>
  (error as { code?: unknown } | undefined)?.code === 'KEYCHAIN';

/** Tira la llave guardada. Si ahora no se puede, la parte nativa lo hace antes de volver a usarla. */
export function closeAppSession(): void {
  if (isNativeApp()) void call('close').catch(() => undefined);
}
