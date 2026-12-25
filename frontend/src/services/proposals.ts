import api from './api';
import { getErrorCode } from '../utils/errorMessages';

export interface NoteText {
  title: string;
  content: string;
}
export interface NoteNow extends NoteText {
  id: string;
  version: number;
}
/** Lo que alguien propone o ha hecho en mis notas, como lo cuenta el servidor. Las fechas, en ISO. */
export interface Proposal {
  id: string;
  kind: 'note' | 'change' | 'reminder';
  state: 'waiting' | 'accepted' | 'rejected' | 'undone';
  /** `level`: lo hizo el asistente sin preguntar. */
  decidedBy: 'person' | 'level' | null;
  /** Un asistente mío, u otra persona que solo puede leer la nota. */
  by: 'assistant' | 'person';
  name: string;
  reason: string | null;
  title: string;
  /** En un recordatorio, su descripción. */
  content: string | null;
  /**
   * Solo en los cambios: el texto del que partió o, una vez aceptado, el que se sustituyó. Sin
   * `read`, no es el que leyó quien propone.
   */
  base: (NoteText & { version: number; read: boolean }) | null;
  /** La nota como está ahora. Su texto solo viene en los cambios que esperan. */
  note: {
    id: string;
    title: string;
    version: number;
    content: string | null;
    trashed: boolean;
  } | null;
  folder: { id: number; name: string } | null;
  reminder: { id: string | null; dateTime: string; hasTime: boolean } | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  undoable: boolean;
}

/** Lo que he propuesto yo a otra persona. Los textos solo vienen mientras espera. */
export interface MyProposal {
  id: string;
  state: 'waiting' | 'accepted' | 'rejected';
  /** De quién es la nota. */
  owner: string;
  reason: string | null;
  title: string | null;
  content: string | null;
  base: (NoteText & { version: number }) | null;
  /** Nada si ya no la veo. */
  note: { id: string; title: string; version: number; content: string | null } | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

/** Lo que la persona ha dejado en pantalla. En un cambio, la versión que tiene delante. */
export interface Accepted extends Partial<NoteText> {
  version?: number;
  dateTime?: string;
  hasTime?: boolean;
}

const decide = async (id: string, what: string, body: Accepted = {}): Promise<Proposal> =>
  (await api.post(`/proposals/${id}/${what}`, body)).data.proposal;

export const proposalService = {
  list: async (): Promise<{ waiting: Proposal[]; done: Proposal[] }> => {
    const { data } = await api.get('/proposals');
    return { waiting: data?.waiting ?? [], done: data?.done ?? [] };
  },
  mine: async (): Promise<MyProposal[]> => (await api.get('/proposals/mine')).data?.proposals ?? [],
  /** A quien comparte la nota. Sustituye a la que ya le esperase en ella. */
  send: async (noteId: string, body: NoteText & { version: number; reason?: string }) => {
    await api.post(`/proposals/shared/${noteId}`, body);
  },
  withdraw: async (id: string) => {
    await api.delete(`/proposals/mine/${id}`);
  },
  accept: (id: string, body: Accepted) => decide(id, 'accept', body),
  reject: (id: string) => decide(id, 'reject'),
  undo: (id: string) => decide(id, 'undo'),
};

/** La nota de ahora, si lo que ha fallado es que ya no era la que se tenía delante. */
export const noteInConflict = (error: unknown): NoteNow | undefined =>
  getErrorCode(error) === 'NOTE_CONFLICT'
    ? (error as { response?: { data?: { note?: NoteNow } } }).response?.data?.note
    : undefined;
