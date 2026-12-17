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
      const axiosError = error as AxiosError<ApiErrorData>;
      throw new Error(
        axiosError.response?.data?.message || 'Error al actualizar la configuración del usuario'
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
          throw new Error('Contraseña actual incorrecta');
        } else if (error.response?.status === 404) {
          throw new Error('Usuario no encontrado');
        } else if (error.response?.data?.error) {
          throw new Error(error.response.data.error);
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

  deleteUserAccount: async (userId: string | undefined, password: string) => {
    if (!userId) throw new Error('ID de usuario no proporcionado');

    try {
      const response = await api.delete(`/account/delete`, {
        data: { password }, // Envía la contraseña en el cuerpo de la petición DELETE
      });
      return response.data;
    } catch (error) {
      console.error('Error al eliminar cuenta:');
      if (axios.isAxiosError(error)) {
        throw new Error(error.response?.data?.message || 'Error al eliminar la cuenta');
      }
      throw error;
    }
  },
};

export default accountService;
