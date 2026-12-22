import { getErrorCode, getRequestErrorMessage } from '../utils/errorMessages';
import axios from 'axios';
import api from './api';
export const groupOwnership = {
  async transfer(group: string, newOwnerId: string, password: string): Promise<void> {
    await api.post(`/user-groups/${group}/transfer-ownership`, { newOwnerId, password });
  },
  async remove(group: string, password: string): Promise<void> {
    await api.delete(`/user-groups/${group}`, { data: { password, confirmAllContent: true } });
  },
};
export function ownershipMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (getErrorCode(error) === 'REAUTH_FAILED') return 'Contraseña incorrecta';
    if (error.response?.status === 403 || error.response?.status === 404)
      return 'Ya no tienes permiso para esta acción';
  }
  return getRequestErrorMessage(error, 'No se pudo completar la operación. Vuelve a intentarlo');
}
