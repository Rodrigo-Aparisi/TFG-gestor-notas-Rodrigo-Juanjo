import api, { noteService } from './api';

/** La de Obsidian lee, cambia notas y las manda a la papelera. La de un asistente, según su nivel. */
export type KeyPurpose = 'asistente' | 'obsidian';
/** De menos a más permiso, como en el servidor. */
export const LEVELS = [
  { id: 'lee', name: 'Solo lee', detail: 'Lee lo que le dejas. No propone nada.' },
  { id: 'propone', name: 'Propone', detail: 'Todo espera a que lo aceptes.' },
  {
    id: 'apunta',
    name: 'Apunta solo',
    detail: 'Crea notas y recordatorios. Para cambiar una nota, te pregunta.',
  },
  {
    id: 'escribe',
    name: 'Escribe solo',
    detail: 'También cambia notas. Siempre puedes deshacer.',
  },
] as const;
export type Autonomy = (typeof LEVELS)[number]['id'];
export interface ReadKey {
  id: string;
  name: string;
  purpose: KeyPurpose;
  /** La de Obsidian no tiene niveles: aquí llega siempre 'lee'. */
  autonomy: Autonomy;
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
  autonomy: Autonomy;
  password: string;
}
export type KeyFolder = ReadKey['folders'][number];

/** Llaves con las que otro programa entra en las notas sin la contraseña de la cuenta. */
export const readKeys = {
  list: async (): Promise<ReadKey[]> => (await api.get('/account/read-keys')).data.keys,
  /** La llave entera solo llega aquí: el servidor no la guarda y no la puede repetir. */
  create: async (key: NewReadKey): Promise<{ key: ReadKey; token: string }> =>
    (await api.post('/account/read-keys', key)).data,
  setLevel: async (id: string, autonomy: Autonomy, password?: string): Promise<ReadKey> =>
    (await api.patch(`/account/read-keys/${id}`, { autonomy, ...(password && { password }) })).data
      .key,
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
