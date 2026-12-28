import { noteSaveError } from '../utils/apiError';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { acceptMedia } from '../utils/mediaDescriptor';
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { authService } from './auth';
import type {
  BatchItem,
  NoteBirth,
  NoteTemplate,
  PushAccount,
  PushSettings,
  Reminder,
  ReminderChange,
  ReminderInput,
  TemplateText,
  User,
} from '../types';
import {
  authEvents,
  emitSessionExpired,
  emitSessionUnconfirmed,
  PRIVATE_SESSION_CLOSED_EVENT,
} from '../utils/authEvents';
import { keychainFailed } from './appSession';
import { isSessionClosedError, sessionClosedError, tokenStore } from './tokenStore';
import { endsSession, leavesUnconfirmed } from './offline/phoneSession';
import { sessionVersion, synchronizeSession } from './sessionLifecycle';

export interface NotePermission {
  recipientUserId: string;
  username: string;
  canEdit: boolean;
  includeImages: boolean;
}

export interface Recipient {
  id: string;
  username: string;
}

// Interfaces para el servicio de cuenta
interface UpdateUserData {
  username: string;
  email: string;
  currentPassword: string;
  newPassword?: string;
}

interface UpdateResponse {
  user: User;
  message: string;
}

interface ShareNoteOptions {
  includeImages?: boolean;
  canEdit?: boolean;
}

// Crear instancia de axios
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true, // Envía cookies automáticamente (incluye refresh_token)
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest', // Defensa CSRF: el backend la exige en métodos mutantes
  },
});
api.interceptors.response.use(response => {
  response.data = acceptMedia(response.data);
  return response;
});

interface SessionRequest extends InternalAxiosRequestConfig {
  _epoch?: number;
  _version?: string;
  _retry?: boolean;
  _release?: () => void;
}
const outdated = (config: SessionRequest) =>
  config._epoch !== tokenStore.epoch() || config._version !== sessionVersion();
api.interceptors.request.use((config: SessionRequest) => {
  if (synchronizeSession()) throw sessionClosedError();
  if (config._epoch !== undefined && outdated(config)) throw sessionClosedError();
  config._epoch = tokenStore.epoch();
  config._version = sessionVersion();
  if (
    config.data &&
    typeof config.data === 'object' &&
    !(config.data instanceof FormData) &&
    !(config.data instanceof Blob) &&
    /(?:^|\/)(?:notes|user-groups)(?:\/|$)/.test(config.url || '')
  ) {
    const data = { ...config.data };
    delete data.images;
    delete data.attachments;
    config.data = data;
  }

  const controller = new AbortController();
  const external = config.signal;
  const externalCancellation = config.cancelToken;
  const cancellation = axios.CancelToken.source();
  const abort = () => {
    controller.abort();
    cancellation.cancel(undefined, config);
  };
  externalCancellation?.subscribe(abort);
  external?.addEventListener?.('abort', abort);
  if (external?.aborted) abort();
  authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, abort);
  // Conserva la señal del llamador; el cierre privado usa además la cancelación de Axios.
  config.signal = external ?? controller.signal;
  config.cancelToken = cancellation.token;
  config._release = () => {
    external?.removeEventListener?.('abort', abort);
    authEvents.removeEventListener(PRIVATE_SESSION_CLOSED_EVENT, abort);
    externalCancellation?.unsubscribe(abort);
    config.cancelToken = externalCancellation;
  };
  const token = authService.getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  else delete config.headers.Authorization;
  return config;
});
api.interceptors.response.use(
  response => {
    const config = response.config as SessionRequest;
    config._release?.();
    if (outdated(config)) throw sessionClosedError();
    return response;
  },
  async (error: unknown) => {
    if (isSessionClosedError(error)) throw error;
    if (!axios.isAxiosError(error) || !error.config) throw error;
    const original = error.config as SessionRequest;
    original._release?.();
    if (outdated(original)) throw sessionClosedError();
    if (error.response?.status !== 401 || original._retry) throw error;
    original._retry = true;
    const authorization = original.headers.Authorization;
    const rejected =
      typeof authorization === 'string' && authorization.startsWith('Bearer ')
        ? authorization.slice(7)
        : null;
    try {
      const current = tokenStore.get();
      const token =
        current && current !== rejected ? current : await authService.refreshAccessToken(rejected);
      if (outdated(original)) throw sessionClosedError();
      original.headers.Authorization = `Bearer ${token}`;
      return api(original);
    } catch (refreshError) {
      if (isSessionClosedError(refreshError) || outdated(original)) throw sessionClosedError();
      if (leavesUnconfirmed(refreshError)) emitSessionUnconfirmed();
      // Sin respuesta que mirar, quien ha hecho la petición la trata como lo que es: sin conexión. Si es el
      // llavero del iPhone el que no deja, sale con su causa: la red puede ir bien.
      if (!endsSession(refreshError))
        throw keychainFailed(refreshError)
          ? new AxiosError((refreshError as Error).message, 'KEYCHAIN', original)
          : new AxiosError('Network Error', AxiosError.ERR_NETWORK, original);
      authService.logout();
      emitSessionExpired();
      throw error;
    }
  }
);

// Servicios de notas
export const noteService = {
  deleteMultipleNotes: async (noteIds: string[]) =>
    (await api.post('notes/bulk-delete', { noteIds })).data,
  /** Mueve notas a la papelera. Si alguna está compartida, el servidor pide confirmarlo (409). */
  trashNotes: async (noteIds: string[], confirmShared = false) =>
    (await api.post('notes/trash', { noteIds, confirmShared })).data,

  listNotePermissions: async (
    noteId: string,
    signal?: AbortSignal
  ): Promise<{ permissions: NotePermission[] }> =>
    (await api.get(`notes/${noteId}/permissions`, { signal })).data,
  setNotePermission: async (noteId: string, recipientUserId: string, options: ShareNoteOptions) =>
    (await api.patch(`notes/${noteId}/permissions/${recipientUserId}`, options)).data,
  revokeNotePermission: async (noteId: string, recipientUserId: string): Promise<void> => {
    await api.delete(`notes/${noteId}/permissions/${recipientUserId}`);
  },
  leaveSharedNote: async (noteId: string): Promise<void> => {
    await api.delete(`notes/shared-notes/${noteId}/permission`);
  },

  getNotes: async () => {
    try {
      const response = await api.get('notes', { params: { paginate: false } });
      return response.data;
    } catch (error) {
      console.error('Error fetching notes:');
      throw error;
    }
  },

  // Obtener notas de la papelera
  getTrashNotes: async () => {
    try {
      const response = await api.get('notes/trash');
      return response.data;
    } catch (error) {
      console.error('Error fetching trash notes:');
      throw error;
    }
  },

  restoreNote: async (id: string) => {
    try {
      const response = await api.post(`notes/trash/${id}/restore`);
      return response.data;
    } catch (error) {
      console.error('Error restoring note:');
      throw error;
    }
  },

  emptyTrash: async () => {
    try {
      const response = await api.delete('notes/trash/empty');
      return response.data;
    } catch (error) {
      console.error('Error emptying trash:');
      throw error;
    }
  },

  createNote: async (
    noteData: {
      /** Si se repite el alta con el mismo id, no se crea otra. */
      id?: string;
      title: string;
      content: string;
      attachmentIds?: string[];
      /** Nace en la bandeja. */
      inbox?: boolean;
    } & NoteBirth
  ) => {
    try {
      const response = await api.post('notes', noteData);
      return response.data;
    } catch (error) {
      console.error('Error creating note:');
      throw error;
    }
  },

  shareNote: async (
    noteId: string,
    recipientUserId: string,
    options: ShareNoteOptions | boolean = {}
  ) => {
    const shareOptions: ShareNoteOptions =
      typeof options === 'boolean'
        ? { includeImages: options, canEdit: false }
        : { includeImages: true, canEdit: false, ...options };

    const response = await api.post('notes/share', {
      noteId,
      recipientUserId,
      includeImages: shareOptions.includeImages,
      canEdit: shareOptions.canEdit,
    });

    return response.data;
  },

  updateSharedNotePermissions: async (
    noteId: string,
    recipientUserId: string,
    options: ShareNoteOptions
  ) => {
    const response = await api.put(`notes/${noteId}/share-permissions`, {
      recipientUserId,
      ...options,
    });
    return response.data;
  },

  getSharedNotes: async () => {
    try {
      const response = await api.get('notes/shared-notes');

      return response.data;
    } catch (error) {
      console.error('Error fetching shared notes:');
      throw error;
    }
  },

  updateNote: async (
    id: string,
    noteData: { title?: string; content?: string; version?: number }
  ) => {
    try {
      const response = await api.put(`notes/${id}`, noteData);
      if (!response.data) {
        throw new Error('No se recibieron datos del servidor');
      }
      return response.data;
    } catch (error) {
      throw noteSaveError(error);
    }
  },

  updateSharedNote: async (
    id: string,
    noteData: { title?: string; content?: string; version?: number }
  ) => {
    try {
      const response = await api.put(`notes/shared-notes/${id}`, noteData);
      if (!response.data) {
        throw new Error('No se recibieron datos del servidor');
      }
      return response.data;
    } catch (error) {
      throw noteSaveError(error);
    }
  },

  searchUsers: async (query: string, signal?: AbortSignal): Promise<{ users: Recipient[] }> => {
    const response = await api.get('notes/users', { params: { query }, signal });
    return response.data;
  },
  searchGroupUsers: async (
    groupId: string,
    query: string,
    signal?: AbortSignal
  ): Promise<{ users: Recipient[] }> => {
    const response = await api.get('user-groups/' + groupId + '/search-users', {
      params: { q: query },
      signal,
    });
    return response.data;
  },

  deleteNote: async (id: string) => {
    try {
      await api.delete(`notes/${id}`);
    } catch (error) {
      console.error('Error deleting note:');
      throw error;
    }
  },

  togglePin: async (id: string) => {
    const response = await api.patch(`notes/${id}/pin`);
    return response.data;
  },

  /** La mete en la bandeja o la saca. Repetirlo no cambia nada. */
  setInbox: async (id: string, inbox: boolean) => {
    const response = await api.patch(`notes/${id}/inbox`, { inbox });
    return response.data;
  },

  toggleMark: async (id: string) => {
    const response = await api.patch(`notes/${id}/mark`);
    return response.data;
  },

  unmarkAllNotes: async () => {
    const response = await api.post('notes/unmark-all');
    return response.data;
  },

  createGroup: async (groupData: { name: string; color: string; noteIds: string[] }) => {
    try {
      const response = await api.post('/groups', groupData);
      return response.data;
    } catch (error) {
      console.error('Error creating group:');
      throw error;
    }
  },

  getGroups: async () => {
    try {
      const response = await api.get('/groups');
      return response.data;
    } catch (error) {
      console.error('Error fetching groups:');
      throw error;
    }
  },

  updateGroup: async (groupId: string, groupData: { name: string; color: string }) => {
    try {
      const response = await api.put(`/groups/${groupId}`, groupData);
      return response.data;
    } catch (error) {
      console.error('Error updating group:');
      throw error;
    }
  },

  reorderGroups: async (groupIds: string[]) => {
    try {
      const response = await api.put('/groups/reorder', { groupIds });
      return response.data;
    } catch (error) {
      console.error('Error reordering groups:');
      throw error;
    }
  },

  addNoteToGroup: async (groupId: string, noteId: string) => {
    try {
      const response = await api.post('/groups/add-note', { groupId, noteId });
      return response.data;
    } catch (error) {
      console.error('Error adding note to group:');
      throw error;
    }
  },

  removeNoteFromGroup: async (groupId: string, noteId: string) => {
    try {
      const response = await api.delete(`/groups/${groupId}/notes/${noteId}`);
      return response.data;
    } catch (error) {
      console.error('Error removing note from group:');
      throw error;
    }
  },

  deleteGroup: async (groupId: string) => {
    try {
      const response = await api.delete(`/groups/${groupId}`);
      return response.data;
    } catch (error) {
      console.error('Error deleting group:');
      throw error;
    }
  },

  getUserSortPreferences: async () => {
    try {
      const response = await api.get('notes/sort-preferences');
      return response.data;
    } catch {
      console.error('Error al obtener preferencias de ordenación:');

      // Crear un objeto de respuesta de respaldo con valores por defecto
      const savedType = localStorage.getItem('notesSortType') || 'date';
      const savedDirection = localStorage.getItem('notesSortDirection') || 'desc';

      return {
        success: true,
        preferences: {
          sortType: savedType,
          sortDirection: savedDirection,
        },
      };
    }
  },

  saveUserSortPreferences: async (sortType: string, sortDirection: string) => {
    try {
      const response = await api.post('notes/sort-preferences', {
        sortType,
        sortDirection,
      });
      return response.data;
    } catch (error) {
      console.error('Error al guardar preferencias de ordenación:');
      throw error;
    }
  },
};

// Servicios de calendario
type Wire<T> = Omit<T, 'dateTime' | 'snoozedUntil' | 'createdAt' | 'updatedAt'> &
  Record<'dateTime' | 'createdAt' | 'updatedAt', string> & { snoozedUntil: string | null };
type WireReminder = Wire<Reminder>;

/** Las fechas llegan como texto ISO. */
const toReminder = (wire: WireReminder): Reminder => ({
  ...wire,
  dateTime: new Date(wire.dateTime),
  snoozedUntil: wire.snoozedUntil ? new Date(wire.snoozedUntil) : null,
  createdAt: new Date(wire.createdAt),
  updatedAt: new Date(wire.updatedAt),
});
const toChange = (data: {
  reminder: WireReminder;
  next?: WireReminder;
  removedId?: string;
}): ReminderChange => ({
  reminder: toReminder(data.reminder),
  ...(data.next && { next: toReminder(data.next) }),
  ...(data.removedId && { removedId: data.removedId }),
});

export const calendarService = {
  /** Todos los pendientes, atrasados incluidos. `more`: hay más de los que caben. */
  getPending: async (): Promise<{ reminders: Reminder[]; more: boolean }> => {
    const { data } = await api.get<{ reminders: WireReminder[]; more: boolean }>(
      '/reminders/pending'
    );
    return { reminders: data.reminders.map(toReminder), more: data.more };
  },

  /** Una página de completados, del último al primero. */
  getDone: async (
    cursor?: string | null
  ): Promise<{ reminders: Reminder[]; next: string | null }> => {
    const { data } = await api.get<{ reminders: WireReminder[]; next: string | null }>(
      '/reminders/done',
      { params: cursor ? { cursor } : {} }
    );
    return { reminders: data.reminders.map(toReminder), next: data.next };
  },

  getReminders: async ({
    startDate,
    endDate,
  }: {
    startDate: Date;
    endDate: Date;
  }): Promise<Reminder[]> => {
    const { data } = await api.get<{ reminders: WireReminder[] }>('/reminders', {
      params: { startDate: startDate.toISOString(), endDate: endDate.toISOString() },
    });
    return data.reminders.map(toReminder);
  },

  /** Uno, aunque no esté en ninguna lista. */
  getReminder: async (id: string): Promise<Reminder> => {
    const { data } = await api.get<{ reminder: WireReminder }>(`/reminders/${id}`);
    return toReminder(data.reminder);
  },

  searchReminders: async (query: string): Promise<Reminder[]> => {
    const { data } = await api.get<{ reminders: WireReminder[] }>('/reminders/search', {
      params: { query },
    });
    return data.reminders.map(toReminder);
  },

  createReminder: async (input: ReminderInput): Promise<Reminder> => {
    const { data } = await api.post<{ reminder: WireReminder }>('/reminders', input);
    return toReminder(data.reminder);
  },

  /** Solo cambia los campos que se envían. */
  updateReminder: async (
    id: string,
    patch: Partial<ReminderInput>,
    /** En una serie, `one` cambia solo esta vez. */
    scope?: 'one'
  ): Promise<ReminderChange> =>
    toChange((await api.put(`/reminders/${id}`, { ...patch, ...(scope && { scope }) })).data),

  /** Completa o cambia de fecha varios: todos o ninguno. */
  batchReminders: async (items: BatchItem[]): Promise<ReminderChange[]> => {
    const { data } = await api.post<{ changes: Parameters<typeof toChange>[0][] }>(
      '/reminders/batch',
      { items }
    );
    return data.changes.map(toChange);
  },

  /** Los pendientes de una nota. */
  getNoteReminders: async (noteId: string): Promise<Reminder[]> => {
    const { data } = await api.get<{ reminders: WireReminder[] }>(`/reminders/note/${noteId}`);
    return data.reminders.map(toReminder);
  },

  updateReminderStatus: async (id: string, statusId: number): Promise<ReminderChange> =>
    toChange((await api.patch(`/reminders/${id}/status`, { statusId })).data),

  /** Vuelve a avisar a esa hora, sin mover la fecha. null: ya no está pospuesto. */
  snoozeReminder: async (id: string, until: Date | null): Promise<Reminder> => {
    const { data } = await api.patch<{ reminder: WireReminder }>(`/reminders/${id}/snooze`, {
      until,
    });
    return toReminder(data.reminder);
  },

  setStep: async (id: string, stepId: string, done: boolean): Promise<Reminder> => {
    const { data } = await api.patch<{ reminder: WireReminder }>(
      `/reminders/${id}/steps/${stepId}`,
      { done }
    );
    return toReminder(data.reminder);
  },

  /** En una serie, `one` salta esta vez y `all` borra todas las que quedan. */
  deleteReminder: async (
    id: string,
    scope?: 'one' | 'all'
  ): Promise<{ next?: Reminder; emailSent: boolean }> => {
    const { data } = await api.delete<{ next?: WireReminder; emailSent: boolean }>(
      `/reminders/${id}`,
      { params: scope ? { scope } : {} }
    );
    return { ...(data.next && { next: toReminder(data.next) }), emailSent: data.emailSent };
  },
};

// Servicios de cuenta
/** Las plantillas. Cambiar una que ya se cambió en otro sitio falla con `TEMPLATE_CHANGED`. */
export const templateService = {
  list: async (): Promise<{ templates: NoteTemplate[] }> => (await api.get('/templates')).data,
  save: async (
    id: string,
    template: TemplateText & { isDiary?: boolean; version?: number }
  ): Promise<NoteTemplate> => (await api.put(`/templates/${id}`, template)).data.template,
  remove: async (id: string): Promise<void> => void (await api.delete(`/templates/${id}`)),
};

/** Los avisos en los aparatos de la cuenta. */
export const pushApi = {
  get: async (): Promise<PushAccount> => (await api.get<PushAccount>('/push')).data,
  add: async (device: {
    endpoint: string;
    p256dh: string;
    auth: string;
    name: string;
  }): Promise<PushAccount & { deviceId: string }> => (await api.post('/push/devices', device)).data,
  remove: async (id: string): Promise<void> => void (await api.delete(`/push/devices/${id}`)),
  configure: async (patch: Partial<PushSettings>): Promise<void> =>
    void (await api.put('/push/settings', patch)),
  test: async (deviceId: string): Promise<void> =>
    void (await api.post('/push/test', { deviceId })),
};

export const accountService = {
  updateUser: async (userData: UpdateUserData): Promise<UpdateResponse> => {
    try {
      const response = await api.put<UpdateResponse>('/account/update', userData);
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          throw new Error('Contraseña actual incorrecta');
        } else if (error.response?.status === 404) {
          throw new Error('Usuario no encontrado');
        } else if (error.response?.status === 500) {
          throw new Error('Error del servidor al actualizar el usuario');
        }
        throw new Error(getFriendlyErrorMessage(error, 'Error al actualizar el usuario'));
      }
      throw new Error('Error inesperado al actualizar el usuario');
    }
  },

  getProfile: async (): Promise<User> => {
    try {
      const response = await api.get('/account/profile');
      return response.data;
    } catch (error) {
      console.error('Error fetching profile:');
      throw error;
    }
  },

  deleteAccount: async (password: string): Promise<void> => {
    try {
      await api.delete('/account/delete', { data: { password } });
    } catch (error) {
      console.error('Error deleting account:');
      throw error;
    }
  },
};

export default api;
