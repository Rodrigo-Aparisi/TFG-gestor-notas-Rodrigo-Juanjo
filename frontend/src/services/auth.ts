import { acceptMedia } from '../utils/mediaDescriptor';
import { isRefreshConflict, waitRefreshConflict } from './refreshConflict';
import axios from 'axios';
import { User } from '../types';
import { themeService } from './themeService';
import { tokenStore, sessionClosedError, isSessionClosedError } from './tokenStore';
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
import { getFriendlyErrorMessage } from '../utils/errorMessages';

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
    const response = await api.post<{ token: string }>('/auth/refresh', {}, { signal });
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

interface UpdateUserData {
  username: string;
  email: string;
  currentPassword: string;
  newPassword?: string;
}

interface AuthResponse {
  token: string;
  // refreshToken eliminado — ahora en cookie HttpOnly gestionada por el servidor
  user: User;
}

interface UpdateResponse {
  user: User;
  message?: string;
}

export const authService = {
  refreshMediaCookies: (revision: string): Promise<string> => {
    if (synchronizeSession()) return Promise.reject(sessionClosedError());
    return refresh.refresh(tokenStore.get(), revision);
  },

  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    await waitForSessionLogouts();
    synchronizeSession();
    const epoch = tokenStore.epoch();
    const version = sessionVersion();
    try {
      const response = await api.post<AuthResponse>('/auth/login', credentials);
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
      throw new Error(getFriendlyErrorMessage(error, 'Error en el inicio de sesión'));
    }
  },

  register: async (userData: RegisterData): Promise<AuthResponse> => {
    try {
      const response = await api.post<AuthResponse>('/auth/register', userData);
      return response.data;
    } catch (error: unknown) {
      throw new Error(getFriendlyErrorMessage(error, 'Error en el registro'));
    }
  },

  updateUser: async (userData: UpdateUserData): Promise<UpdateResponse> => {
    const epoch = tokenStore.epoch();
    const version = sessionVersion();
    try {
      const response = await api.put<UpdateResponse>('/auth/update', userData, {
        headers: { Authorization: `Bearer ${tokenStore.get()}` },
      });
      if (tokenStore.epoch() !== epoch || sessionVersion() !== version) throw sessionClosedError();
      if (response.data.user) localStorage.setItem('user', JSON.stringify(response.data.user));
      return response.data;
    } catch (error: unknown) {
      if (isSessionClosedError(error)) throw error;
      throw new Error(getFriendlyErrorMessage(error, 'Error al actualizar el usuario'));
    }
  },

  updateUserProfile: async (profileData: Partial<User>): Promise<void> => {
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        const currentUser = JSON.parse(userStr) as User;
        const updatedUser = { ...currentUser, ...profileData };
        localStorage.setItem('user', JSON.stringify(updatedUser));
      }
    } catch (error) {
      console.error('Error updating user profile:');
      throw error;
    }
  },

  // Pide al backend que revoque la sesión: borra el refresh token de la cookie (que va sola)
  // e invalida el access token si se envía. Esta instancia no tiene el interceptor de 401 de
  // api.ts: un fallo aquí no lanza otro refresh ni otro session-expired. `signal` la cancela.
  revokeSession: async (accessToken: string | null, signal?: AbortSignal): Promise<void> => {
    await api.post(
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
    themeService.resetToDefault();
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
        themeService.resetToDefault();
        return false;
      }
    }
    themeService.resetToDefault();
    return false;
  },

  getToken: (): string | null => {
    return tokenStore.get();
  },

  getRefreshToken: (): string | null => {
    // Refresh token ahora está en cookie HttpOnly gestionada por el servidor
    return null;
  },

  refreshAccessToken: (excluded?: string | null): Promise<string> => {
    if (synchronizeSession()) return Promise.reject(sessionClosedError());
    return refresh.refresh(excluded);
  },

  getCurrentUser: (): User | null => {
    const userStr = localStorage.getItem('user');
    return userStr ? JSON.parse(userStr) : null;
  },

  initializeAuth: () => {
    const userStr = localStorage.getItem('user');

    if (!userStr) {
      themeService.resetToDefault();
    }
  },
};

export default authService;
