import api, { noteService } from './api';

/** La de un asistente solo lee. La de Obsidian también cambia notas y las manda a la papelera. */
export type KeyPurpose = 'asistente' | 'obsidian';
export interface ReadKey {
  id: string;
  name: string;
  purpose: KeyPurpose;
  allNotes: boolean;
  folders: { id: number; name: string }[];
  reminders: boolean;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  expired: boolean;
}
export interface NewReadKey {
  name: string;
  purpose: KeyPurpose;
  days: number;
  allNotes: boolean;
  folderIds: number[];
  reminders: boolean;
  password: string;
}
export type KeyFolder = ReadKey['folders'][number];

/** Llaves con las que otro programa entra en las notas sin la contraseña de la cuenta. */
export const readKeys = {
  list: async (): Promise<ReadKey[]> => (await api.get('/account/read-keys')).data.keys,
  /** La llave entera solo llega aquí: el servidor no la guarda y no la puede repetir. */
  create: async (key: NewReadKey): Promise<{ key: ReadKey; token: string }> =>
    (await api.post('/account/read-keys', key)).data,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/account/read-keys/${id}`);
  },
  folders: async (): Promise<KeyFolder[]> =>
    ((await noteService.getGroups())?.groups ?? []).map((g: KeyFolder) => ({
      id: Number(g.id),
      name: g.name,
    })),
};

export const readAddress = () => `${window.location.origin}/api/mcp`;
/** Un solo archivo para Node: lo genera la misma construcción que la web. */
export const OBSIDIAN_PROGRAM = 'olympus-obsidian.mjs';
export const obsidianCommand = (order: string) => `node ${OBSIDIAN_PROGRAM} ${order}`;
export const claudeCommand = (token: string) =>
  `claude mcp add --scope user --transport http olympus ${readAddress()} --header "Authorization: Bearer ${token}"`;
