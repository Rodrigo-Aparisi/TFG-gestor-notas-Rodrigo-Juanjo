import {
  authEvents,
  emitPrivateSessionClosed,
  PRIVATE_SESSION_CLOSED_EVENT,
  TOKEN_UPDATED_EVENT,
} from '../utils/authEvents';

/**
 * In-memory store del access token JWT.
 *
 * El token vive solo en esta variable de módulo, nunca en localStorage ni
 * sessionStorage, de modo que un XSS no puede leerlo del almacenamiento del
 * navegador. Se repuebla en cada arranque mediante el refresh silencioso de
 * AuthContext (que usa la cookie HttpOnly `refresh_token`).
 */
let accessToken: string | null = null;

// Época de la sesión: avanza cada vez que se borra el token (logout, sesión caducada). Un
// refresh que empezó en una época anterior no guarda su token: restauraría una sesión cerrada.
let epoch = 0;

export const tokenStore = {
  get: (): string | null => accessToken,
  set: (token: string | null): void => {
    accessToken = token;
    authEvents.dispatchEvent(new Event(TOKEN_UPDATED_EVENT));
  },
  clear: (): void => {
    accessToken = null;
    epoch += 1;
    emitPrivateSessionClosed();
  },
  subscribeClose: (listener: () => void): (() => void) => {
    authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, listener);
    return () => authEvents.removeEventListener(PRIVATE_SESSION_CLOSED_EVENT, listener);
  },
  epoch: (): number => epoch,
};

const SESSION_CLOSED = 'SessionClosedError';

// Resultado de un refresh que terminó con la sesión ya cerrada: quien lo recibe no debe tocar
// el estado de sesión (puede ser ya el de otro inicio de sesión).
export const sessionClosedError = (): Error => {
  const error = new Error('La sesión se cerró durante el refresh');
  error.name = SESSION_CLOSED;
  return error;
};

export const isSessionClosedError = (error: unknown): boolean =>
  error instanceof Error && error.name === SESSION_CLOSED;

const REFRESH_TIMEOUT = 'RefreshTimeoutError';

// El servidor no ha contestado a tiempo: no dice si la sesión sigue viva o no.
export const refreshTimeoutError = (): Error => {
  const error = new Error('No se pudo renovar la sesión a tiempo');
  error.name = REFRESH_TIMEOUT;
  return error;
};

export const isRefreshTimeout = (error: unknown): boolean =>
  error instanceof Error && error.name === REFRESH_TIMEOUT;

// Logouts en curso (petición y limpieza local). El login los espera antes de enviar
// credenciales, también los que empiecen mientras espera: así ni la limpieza ni la respuesta de
// un logout (que borra la cookie del refresh token) caen sobre la sesión nueva. Cada logout está
// acotado por su plazo. Limitación aceptada: un logout que empiece cuando el login ya envió las
// credenciales no se coordina con él.
let logoutsInFlight: Promise<void> = Promise.resolve();

export const trackLogout = (logout: Promise<void>): void => {
  logoutsInFlight = Promise.all([logoutsInFlight, logout]).then(() => undefined);
};

export const logoutsSettled = async (): Promise<void> => {
  // Un logout registrado durante la espera sustituye la promesa: volver a esperar hasta que no
  // quede ninguno más nuevo.
  let awaited: Promise<void>;
  do {
    awaited = logoutsInFlight;
    await awaited;
  } while (awaited !== logoutsInFlight);
};
