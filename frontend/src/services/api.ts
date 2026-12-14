import axios from 'axios';
import { authService } from './auth';
import { User, UpdateReminderData, CreateReminderData } from '../types';
import { emitSessionExpired } from '../utils/authEvents';
import { isSessionClosedError } from './tokenStore';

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
  baseURL: process.env.REACT_APP_API_URL,
  withCredentials: true, // Envía cookies automáticamente (incluye refresh_token)
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest', // Defensa CSRF: el backend la exige en métodos mutantes
  },
});

// Interceptor para añadir el token
api.interceptors.request.use(config => {
  const token = authService.getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Cola de requests pendientes durante el refresco
let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

function subscribeTokenRefresh(cb: (token: string) => void) {
  refreshSubscribers.push(cb);
}

function onTokenRefreshed(newToken: string) {
  refreshSubscribers.forEach(cb => cb(newToken));
  refreshSubscribers = [];
}

// Interceptor para manejar errores y refresco automático de token
api.interceptors.response.use(
  response => response,
  async error => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      // Si ya hay un refresco en curso, encolar esta request
      if (isRefreshing) {
        return new Promise(resolve => {
          subscribeTokenRefresh((newToken: string) => {
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            resolve(api(originalRequest));
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const newToken = await authService.refreshAccessToken();
        onTokenRefreshed(newToken);
        isRefreshing = false;
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        isRefreshing = false;
        refreshSubscribers = [];
        // Si un logout cerró la sesión durante el refresh, ya está limpia: no avisar de nada y
        // rechazar con SessionClosedError, no con el 401 (quien trata un 401 como sesión
        // caducada, como useNotes, borraría la sesión iniciada después).
        if (isSessionClosedError(refreshError)) {
          return Promise.reject(refreshError);
        }
        authService.logout();
        emitSessionExpired();
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

// Servicios de notas
export const noteService = {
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

  updateSharedNoteImages: async (id: string, images: string[]) => {
    try {
      const response = await api.put(`notes/shared-notes/${id}`, { images });
      if (!response.data) {
        throw new Error('No se recibieron datos del servidor');
      }
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 404) {
          throw new Error('Nota no encontrada');
        } else if (error.response?.status === 500) {
          throw new Error('Error del servidor al actualizar imágenes');
        }
        throw new Error(error.response?.data?.error || 'Error al actualizar imágenes de la nota');
      }
      throw new Error('Error inesperado al actualizar imágenes de la nota');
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
    } catch (error) {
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

  getUserSettings: async (userId: string) => {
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
