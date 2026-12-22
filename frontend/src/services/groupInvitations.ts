import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';
import axios from 'axios';
import api from './api';
export type GroupInvitation = {
  id: string;
  group_id: string;
  group_name?: string;
  recipient_username?: string;
  created_at: string;
  expires_at: string;
  state: 'pendiente' | 'aceptada' | 'rechazada' | 'revocada' | 'vencida';
};
export const groupInvitations = {
  async create(group: string, recipientUserId: string): Promise<void> {
    await api.post('/user-groups/' + group + '/members', { recipientUserId });
  },
  async incoming(signal?: AbortSignal): Promise<GroupInvitation[]> {
    return (await api.get('/user-groups/invitations', { signal })).data.invitations;
  },
  async managed(group: string, signal?: AbortSignal): Promise<GroupInvitation[]> {
    return (await api.get('/user-groups/' + group + '/invitations', { signal })).data.invitations;
  },
  async answer(id: string, action: 'accept' | 'reject', signal?: AbortSignal): Promise<void> {
    await api.post('/user-groups/invitations/' + id + '/' + action, {}, { signal });
  },
  async revoke(group: string, id: string, signal?: AbortSignal): Promise<void> {
    await api.post('/user-groups/' + group + '/invitations/' + id + '/revoke', {}, { signal });
  },
};
export function invitationMessage(
  error: unknown,
  fallback = 'No se pudo completar la invitación. Vuelve a intentarlo'
): string {
  const messages: Record<string, string> = {
    INVITATION_EXPIRED: 'La invitación ha vencido',
    INVITATION_REVOKED: 'La invitación fue revocada',
    INVITATION_ANSWERED: 'La invitación ya fue respondida',
    INVITATION_UNAUTHORIZED: 'El invitador ya no tiene autorización',
    INVITATION_PENDING: 'Ya hay una invitación pendiente',
  };
  if (axios.isAxiosError(error)) {
    const code = getErrorCode(error);
    if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(messages, code))
      return messages[code];
    if ([403, 404].includes(error.response?.status ?? 0))
      return 'La invitación ya no está disponible';
  }
  return getRequestErrorMessage(error, fallback);
}
