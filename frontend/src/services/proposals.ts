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
/** Lo que un asistente propone o ha hecho, como lo cuenta el servidor. Las fechas, en ISO. */
export interface Proposal {
  id: string;
  kind: 'note' | 'change' | 'reminder';
  state: 'waiting' | 'accepted' | 'rejected' | 'undone';
  /** `level`: lo hizo el asistente sin preguntar. */
  decidedBy: 'person' | 'level' | null;
  assistant: string;
  reason: string | null;
  title: string;
  /** En un recordatorio, su descripción. */
  content: string | null;
  /**
   * Solo en los cambios: el texto del que partió o, una vez aceptado, el que se sustituyó. Sin
   * `read`, no es el que leyó el asistente.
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

/**
 * Lo que la persona ha dejado en pantalla. En un cambio, la versión que tiene delante; en una nota
 * nueva, la carpeta que ve.
 */
export interface Accepted extends Partial<NoteText> {
  version?: number;
  folderId?: number | null;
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
  accept: (id: string, body: Accepted) => decide(id, 'accept', body),
  reject: (id: string) => decide(id, 'reject'),
  undo: (id: string) => decide(id, 'undo'),
};

/** La nota de ahora, si lo que ha fallado es que ya no era la que se tenía delante. */
export const noteInConflict = (error: unknown): NoteNow | undefined =>
  getErrorCode(error) === 'NOTE_CONFLICT'
    ? (error as { response?: { data?: { note?: NoteNow } } }).response?.data?.note
    : undefined;
