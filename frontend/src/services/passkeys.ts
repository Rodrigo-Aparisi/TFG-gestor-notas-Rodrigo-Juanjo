import { startRegistration } from '@simplewebauthn/browser';
import api from './api';
import { ceremony } from './passkeySupport';

export interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Las passkeys con las que se entra en la cuenta sin escribir la contraseña. */
export const passkeys = {
  list: async (): Promise<Passkey[] | undefined> =>
    (await api.get('/account/passkeys')).data.passkeys,
  /** `null` si la persona no quiso crearla. */
  add: async (
    name: string,
    password: string,
    signal: AbortSignal,
    code?: string
  ): Promise<Passkey | null> => {
    const { data } = await api.post(
      '/account/passkeys/options',
      { password, ...(code && { code }) },
      { signal }
    );
    const response = await ceremony(() => startRegistration({ optionsJSON: data }), signal);
    if (!response || signal.aborted) return null;
    return (await api.post('/account/passkeys', { name, response })).data;
  },
  rename: async (id: string, name: string): Promise<Passkey> =>
    (await api.patch(`/account/passkeys/${id}`, { name })).data,
  remove: async (id: string, password: string): Promise<void> => {
    await api.post(`/account/passkeys/${id}/remove`, { password });
  },
};
