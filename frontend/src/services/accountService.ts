import {
  CODE_MESSAGES,
  FieldsError,
  getErrorCode,
  getFriendlyErrorMessage,
  getReasonsByField,
} from '../utils/errorMessages';
import { attachments, Attachment } from './attachments';
import axios from 'axios';
import { User } from '../types';
import api from './api';
import { isSessionClosedError } from './tokenStore';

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

export type PendingOwnedGroup = {
  id: string;
  name: string;
  actions: ('transferir' | 'eliminar')[];
};

export const accountService = {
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
        } else if (getErrorCode(error) === 'PASSWORD_UNCHANGED') {
          const text = CODE_MESSAGES.PASSWORD_UNCHANGED;
          throw new FieldsError(text, { newPassword: text });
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
