import { acceptMedia } from '../utils/mediaDescriptor';
import { isRefreshConflict, waitRefreshConflict } from './refreshConflict';
import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { startAuthentication } from '@simplewebauthn/browser';
import { User } from '../types';
import { tokenStore, sessionClosedError, isSessionClosedError, trackLogout } from './tokenStore';
import { createSessionCoordinator } from './sessionCoordinator';
import { createSessionBridge, ChannelPort } from './sessionBridge';
import {
  beginSession,
  mediaCookieRevision,
  markMediaCookies,
  closeSession,
  sessionVersion,
  localSessionVersion,
  synchronizeSession,
  waitForSessionLogouts,
} from './sessionLifecycle';
import { askApp, isAppRoute, keychainFailed } from './appSession';
import { ceremony } from './passkeySupport';
import { EntryError } from './entryError';
import {
  getErrorCode,
  getFriendlyErrorMessage,
  getRequestErrorMessage,
  SIGN_IN_LOCKED,
  WRONG_SIGN_IN,
} from '../utils/errorMessages';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true, // Send HttpOnly cookies (refresh_token) automatically
  headers: {
    'X-Requested-With': 'XMLHttpRequest', // Defensa CSRF: el backend la exige en métodos mutantes
  },
});
api.interceptors.response.use(response => {
  response.data = acceptMedia(response.data);
  return response;
});

/** Abrir, renovar y cerrar la sesión. En la app de iPhone lo hace la parte nativa. */
async function ask<T>(
  path: string,
  body: object,
  config: AxiosRequestConfig
): Promise<AxiosResponse<T>> {
  if (!isAppRoute(path)) return api.post<T>(path, body, config);
  const response = await askApp<T>(path, body, config.signal as AbortSignal | undefined);
  return { ...response, data: acceptMedia(response.data) as T };
}

let channel: ChannelPort | undefined;
try {
  if (window.isSecureContext && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('olympus-session-v1');
  }
} catch {
  channel = undefined;
}
const bridge = createSessionBridge({
  getToken: tokenStore.get,
  version: sessionVersion,
  localVersion: localSessionVersion,
  channel,
  lock:
    typeof navigator.locks?.request === 'function'
      ? async (signal, work) =>
          navigator.locks.request('olympus-session-refresh', { mode: 'exclusive', signal }, work)
      : undefined,
});
const refresh = createSessionCoordinator({
  store: tokenStore,
  cookieVersion: mediaCookieRevision,
  version: sessionVersion,
  ...bridge,
  request: async signal => {
    const epoch = tokenStore.epoch(),
      version = sessionVersion();
    const response = await ask<{ token: string }>('/auth/refresh', {}, { signal });
    if (epoch !== tokenStore.epoch() || version !== sessionVersion()) throw sessionClosedError();
    markMediaCookies();
    return response.data.token;
  },
  conflict: isRefreshConflict,
  conflictWait: waitRefreshConflict,
});

// Interfaces
interface LoginCredentials {
  email: string;
  password: string;
}

interface RegisterData {
  username: string;
  email: string;
  password: string;
}

interface AuthResponse {
  token: string;
  // refreshToken eliminado — ahora en cookie HttpOnly gestionada por el servidor
  user: User;
}

// La única forma de abrir una sesión: con contraseña, con el segundo paso o con passkey.
// `signal` la cancela: quien se va de la pantalla no debe quedar dentro. La petición sigue
// hasta 3 s porque el servidor puede haberla aceptado ya: entonces se cierra esa sesión, y la
// siguiente entrada espera a que termine para que el cierre no caiga sobre ella.
async function enter(
  path: string,
  body: object,
  signal?: AbortSignal,
  words: Record<string, string> = {}
): Promise<AuthResponse> {
  await waitForSessionLogouts();
  if (signal?.aborted) throw sessionClosedError();
  synchronizeSession();
  const epoch = tokenStore.epoch();
  const version = sessionVersion();
  const request = new AbortController();
  const sent = ask<AuthResponse>(path, body, { signal: request.signal });
  const onCancel = () => {
    const limit = setTimeout(() => request.abort(), 3000);
    trackLogout(
      sent
        .finally(() => clearTimeout(limit))
        .then(({ data }) => {
          // Otra pestaña ha cambiado la sesión: la cookie ya puede ser la suya
          if (tokenStore.epoch() !== epoch || sessionVersion() !== version) return;
          return data?.token ? authService.revokeSession(data.token) : undefined;
        })
        .catch(() => undefined)
    );
  };
  signal?.addEventListener('abort', onCancel, { once: true });
  try {
    const response = await sent;
    if (signal?.aborted) throw sessionClosedError();
    if (tokenStore.epoch() !== epoch || sessionVersion() !== version) throw sessionClosedError();
    if (response.data?.token) {
      beginSession();
      markMediaCookies();
      tokenStore.set(response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.user));
    }
    return response.data;
  } catch (error: unknown) {
    if (isSessionClosedError(error)) throw error;
    if (signal?.aborted) throw sessionClosedError();
    const ticket = (error as { response?: { data?: { ticket?: unknown } } }).response?.data?.ticket;
    const code = getErrorCode(error);
    throw new EntryError(
      keychainFailed(error)
        ? SIGN_IN_LOCKED
        : ((code && words[code]) ?? getFriendlyErrorMessage(error, 'Error en el inicio de sesión')),
      code,
      typeof ticket === 'string' ? ticket : undefined
    );
  } finally {
    signal?.removeEventListener('abort', onCancel);
  }
}

export const authService = {
  refreshMediaCookies: (revision: string): Promise<string> => {
    if (synchronizeSession()) return Promise.reject(sessionClosedError());
    return refresh.refresh(tokenStore.get(), revision);
  },

  login: (credentials: LoginCredentials, signal?: AbortSignal): Promise<AuthResponse> =>
    enter('/auth/login', credentials, signal, { INVALID_CREDENTIALS: WRONG_SIGN_IN }),

  /** Termina la entrada que `login` dejó a medias con un `EntryError` con `ticket`. */
  finishSecondStep: (ticket: string, code: string, signal?: AbortSignal): Promise<AuthResponse> =>
    enter('/auth/second-step', { ticket, code }, signal),

  /** `null` si la persona no quiso usar la passkey. */
  enterWithPasskey: async (signal?: AbortSignal): Promise<AuthResponse | null> => {
    let response;
    try {
      const { data } = await api.post('/auth/passkey/options', {}, { signal });
      response = await ceremony(() => startAuthentication({ optionsJSON: data }), signal);
    } catch (error: unknown) {
      if (signal?.aborted) throw sessionClosedError();
      throw new Error(
        getRequestErrorMessage(error, 'No se ha podido usar la passkey en este navegador.')
      );
    }
    if (signal?.aborted) throw sessionClosedError();
    return response && enter('/auth/passkey', response, signal);
  },

  register: async (userData: RegisterData): Promise<AuthResponse> => {
    try {
      const response = await api.post<AuthResponse>('/auth/register', userData);
      return response.data;
    } catch (error: unknown) {
      throw new Error(getFriendlyErrorMessage(error, 'Error en el registro'));
    }
  },

  // Pide al backend que revoque la sesión: borra el refresh token de la cookie (que va sola)
  // e invalida el access token si se envía. Esta instancia no tiene el interceptor de 401 de
  // api.ts: un fallo aquí no lanza otro refresh ni otro session-expired. `signal` la cancela.
  revokeSession: async (accessToken: string | null, signal?: AbortSignal): Promise<void> => {
    await ask(
      '/auth/logout',
      {},
      {
        signal,
        timeout: 3000,
        ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
      }
    );
  },

  logout: () => {
    closeSession();
  },

  isAuthenticated: (): boolean => {
    const userStr = localStorage.getItem('user');

    if (userStr) {
      try {
        JSON.parse(userStr) as User; // Validate JSON
        return true;
      } catch {
        console.error('Error parsing user data:');
        return false;
      }
    }
    return false;
  },

  getToken: (): string | null => {
    return tokenStore.get();
  },

  refreshAccessToken: (excluded?: string | null): Promise<string> => {
    if (synchronizeSession()) return Promise.reject(sessionClosedError());
    return refresh.refresh(excluded);
  },
};

export default authService;
