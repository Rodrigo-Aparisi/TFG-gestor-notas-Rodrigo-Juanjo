import { acceptMedia } from '../utils/mediaDescriptor';
import axios, { InternalAxiosRequestConfig } from 'axios';
import { authService } from './auth';
import { User, UpdateReminderData, CreateReminderData } from '../types';
import { authEvents, emitSessionExpired, PRIVATE_SESSION_CLOSED_EVENT } from '../utils/authEvents';
import { isSessionClosedError, sessionClosedError, tokenStore } from './tokenStore';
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

interface ProfileImageResponse {
  profile_image: string;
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
      const response = await api.get('notes');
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

  createNote: async (noteData: { title: string; content: string; images?: string[] }) => {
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

  updateNote: async (id: string, noteData: { title?: string; content?: string }) => {
    try {
      const response = await api.put(`notes/${id}`, noteData);
      if (!response.data) {
        throw new Error('No se recibieron datos del servidor');
      }
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 404) {
          throw new Error('Nota no encontrada');
        } else if (error.response?.status === 500) {
          throw new Error('Error del servidor al actualizar la nota');
        }
        throw new Error(error.response?.data?.error || 'Error al actualizar la nota');
      }
      throw new Error('Error inesperado al actualizar la nota');
    }
  },

  updateSharedNote: async (id: string, noteData: { title?: string; content?: string }) => {
    try {
      const response = await api.put(`notes/shared-notes/${id}`, noteData);
      if (!response.data) {
        throw new Error('No se recibieron datos del servidor');
      }
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 404) {
          throw new Error('Nota no encontrada');
        } else if (error.response?.status === 500) {
          throw new Error('Error del servidor al actualizar la nota');
        }
        throw new Error(error.response?.data?.error || 'Error al actualizar la nota');
      }
      throw new Error('Error inesperado al actualizar la nota');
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

  uploadNoteImage: async (formData: FormData) => {
    try {
      const response = await api.post('notes/upload-image', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      return response;
    } catch (error) {
      console.error('Error uploading image:');
      throw error;
    }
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
export const calendarService = {
  getReminders: async ({ startDate, endDate }: { startDate: Date; endDate: Date }) => {
    try {
      const response = await api.get('/reminders', {
        params: {
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
        },
      });
      return response.data;
    } catch (error) {
      console.error('Error en getReminders:');
      throw error;
    }
  },

  createReminder: async (data: CreateReminderData) => {
    try {
      const reminderData = {
        ...data,
        dateTime: data.dateTime.toISOString(),
        hasTime: data.hasTime,
        sendEmail: data.sendEmail,
      };

      const response = await api.post('/reminders', reminderData);
      return response.data;
    } catch (error) {
      console.error('Error creating reminder:');
      throw error;
    }
  },

  updateReminderStatus: async (id: string, statusId: number) => {
    try {
      const response = await api.patch(`/reminders/${id}/status`, { statusId });
      return response.data;
    } catch (error) {
      console.error('Error updating reminder status:');
      throw error;
    }
  },

  updateReminder: async (id: string, data: UpdateReminderData) => {
    try {
      const response = await api.put(`/reminders/${id}`, {
        title: data.title,
        description: data.description,
        dateTime: data.dateTime,
        statusId: data.statusId,
        hasTime: data.hasTime,
        sendEmail: data.sendEmail,
      });

      // El backend ya responde en camelCase; solo la fecha llega como cadena ISO.
      if (response.data?.reminder) {
        return {
          reminder: {
            ...response.data.reminder,
            dateTime: new Date(response.data.reminder.dateTime),
          },
        };
      }
      return response.data;
    } catch (error) {
      console.error('Error updating reminder:');
      throw error;
    }
  },

  deleteReminder: async (id: string) => {
    try {
      const response = await api.delete(`/reminders/${id}`);
      return response.data;
    } catch (error) {
      console.error('Error deleting reminder:');
      throw error;
    }
  },
};

// Servicios de cuenta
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
        throw new Error(error.response?.data?.error || 'Error al actualizar el usuario');
      }
      throw new Error('Error inesperado al actualizar el usuario');
    }
  },

  updateUserProfileImage: async (formData: FormData): Promise<string> => {
    try {
      const response = await api.post<ProfileImageResponse>(
        '/account/upload-profile-image',
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        }
      );

      if (!response.data || !response.data.profile_image) {
        throw new Error('No se recibió la URL de la imagen');
      }

      return response.data.profile_image;
    } catch (error) {
      console.error('Error en updateUserProfileImage:');
      if (axios.isAxiosError(error)) {
        throw new Error(error.response?.data?.message || 'Error al subir la imagen');
      }
      throw new Error('Error inesperado al subir la imagen');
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

  getUserSettings: async (_userId: string) => {
    try {
      const response = await api.get('/account/settings');
      return response.data;
    } catch (error) {
      console.error('Error fetching user settings:');
      throw error;
    }
  },

  updateUserSettings: async (
    userId: string,
    settings: Record<string, string | boolean | number>
  ) => {
    try {
      const response = await api.put('/account/settings', {
        theme: settings.theme,
        notifications_enabled: settings.notifications_enabled,
        language: settings.language,
      });
      return response.data;
    } catch (error) {
      console.error('Error updating user settings:');
      throw error;
    }
  },
};

export default api;
