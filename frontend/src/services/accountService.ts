import { FieldsError, getFriendlyErrorMessage, getReasonsByField } from '../utils/errorMessages';
import { attachments, Attachment } from './attachments';
import axios, { AxiosError } from 'axios';
import { User } from '../types';
import api from './api';
import { isSessionClosedError } from './tokenStore';

interface UserSettings {
  theme?: 'light' | 'dark';
  defaultPage?: 'notes' | 'calendar' | 'home';
  defaultNoteSort?: 'date' | 'title' | 'lastModified';
  confirmDelete?: boolean;
  notifications_enabled?: boolean;
  language?: string;
}

interface UpdateUserData {
  username: string;
  email: string;
  currentPassword: string;
  newPassword?: string;
}

interface UpdateResponse {
  reloginRequired?: boolean;
  user: User;
  message?: string;
}

interface ApiErrorData {
  message?: string;
  error?: string;
}

export type PendingOwnedGroup = {
  id: string;
  name: string;
  actions: ('transferir' | 'eliminar')[];
};

export const accountService = {
  getUserSettings: async (userId: string): Promise<UserSettings> => {
    try {
      const response = await api.get('/account/settings');

      if (!response.data) {
        throw new Error('No se encontró la configuración');
      }

      return response.data;
    } catch (error: unknown) {
      console.error('Error al obtener la configuración:');
      const axiosError = error as AxiosError<ApiErrorData>;

      if (axiosError.response?.status === 404) {
        try {
          const defaultSettings: UserSettings = {
            theme: 'dark',
            defaultPage: 'notes',
            defaultNoteSort: 'date',
            confirmDelete: true,
            notifications_enabled: true,
            language: 'es',
          };

          const newSettings = await accountService.updateUserSettings(userId, defaultSettings);
          return newSettings;
        } catch {
          console.error('Error al crear configuración por defecto:');
          return {
            theme: 'dark',
            defaultPage: 'notes',
            defaultNoteSort: 'date',
            confirmDelete: true,
          };
        }
      }

      return {
        theme: 'dark',
        defaultPage: 'notes',
        defaultNoteSort: 'date',
        confirmDelete: true,
      };
    }
  },

  updateUserSettings: async (userId: string, settings: UserSettings): Promise<UserSettings> => {
    try {
      const response = await api.put('/account/settings', {
        theme: settings.theme,
        notifications_enabled: settings.notifications_enabled,
        language: settings.language,
      });

      if (!response.data) {
        throw new Error('No se recibió respuesta del servidor');
      }

      return response.data;
    } catch (error: unknown) {
      console.error('Error al actualizar la configuración:');
      throw new Error(
        getFriendlyErrorMessage(error, 'Error al actualizar la configuración del usuario')
      );
    }
  },

  updateUser: async (userData: UpdateUserData): Promise<UpdateResponse> => {
    try {
      const response = await api.put<UpdateResponse>('/account/update', userData);
      return response.data;
    } catch (error: unknown) {
      if (isSessionClosedError(error)) throw error;
      console.error('Error detallado:');

      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          const text = 'Contraseña actual incorrecta';
          throw new FieldsError(text, { currentPassword: text });
        } else if (error.response?.status === 404) {
          throw new Error('Usuario no encontrado');
        } else {
          throw new FieldsError(
            getFriendlyErrorMessage(error, 'Error al actualizar el usuario'),
            getReasonsByField(error)
          );
        }
      }
      throw new Error('Error al actualizar el usuario');
    }
  },

  updateUserProfileImage: async (formData: FormData): Promise<Attachment> => {
    const file = formData.get('image');
    if (!(file instanceof File)) throw new Error('ATTACHMENT_FORMAT');
    const a = await attachments.upload({ kind: 'profile' }, file);
    const items = await attachments.add({ kind: 'profile' }, a.id);
    return items[0];
  },

  previewDeletion: async (password: string): Promise<{ pendingGroups: PendingOwnedGroup[] }> =>
    (await api.post('/account/deletion-preview', { password })).data,
  deleteUserAccount: async (
    userId: string | undefined,
    password: string
  ): Promise<{ message: string }> => {
    if (!userId) throw new Error('Sesión no disponible');
    return (await api.delete('/account/delete', { data: { password } })).data;
  },
};

export default accountService;
