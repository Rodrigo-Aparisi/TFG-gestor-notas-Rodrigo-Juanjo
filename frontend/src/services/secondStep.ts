import api from './api';

export interface SecondStepStatus {
  /** Si el servidor tiene puesta la clave que hace falta para encenderlo. */
  available: boolean;
  enabled: boolean;
  since: string | null;
  rescueLeft: number;
}

/** Lo que se enseña una sola vez, al encenderlo. */
export interface SecondStepSetup {
  secret: string;
  uri: string;
  rescueCodes: string[];
}

const PATH = '/account/second-step';

/** El código que se pide además de la contraseña. */
export const secondStep = {
  status: async (): Promise<SecondStepStatus> => (await api.get(PATH)).data,
  start: async (password: string, signal: AbortSignal): Promise<SecondStepSetup> =>
    (await api.post(`${PATH}/start`, { password }, { signal })).data,
  confirm: async (code: string, rescueCode: string): Promise<void> => {
    await api.post(`${PATH}/confirm`, { code, rescueCode });
  },
  disable: async (password: string, code: string): Promise<void> => {
    await api.post(`${PATH}/disable`, { password, code });
  },
  newRescue: async (password: string, code: string): Promise<string[]> =>
    (await api.post(`${PATH}/rescue`, { password, code })).data.rescueCodes,
};
