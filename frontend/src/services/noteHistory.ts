import api from './api';
import { noteSaveError } from '../utils/apiError';

export interface NoteVersion {
  id: string;
  origin: 'start' | 'edit' | 'restore' | 'before_format' | 'proposal';
  author: string | null;
  /** De cuándo era la versión que se recuperó, si esta nació de recuperar otra. */
  restoredFrom: string | null;
  /** Quién la propuso, asistente o persona; nada si la llave del asistente ya no existe. */
  proposedBy?: string | null;
  /** La escribió por su nivel, sin que la persona la aceptara. */
  byLevel?: boolean;
  savedAt: string;
}

export interface NoteVersions {
  /** El número de guardado de la nota al pedir la lista: recuperar solo vale si sigue igual. */
  version: number;
  /** De la más nueva, que es el texto actual, a la más vieja. */
  versions: NoteVersion[];
}

export interface VersionText {
  title: string;
  content: string;
}

export interface VersionDetail {
  version: NoteVersion & VersionText;
  previous: VersionText | null;
}

/** El historial de una nota. `path` es la ruta de la nota: propia o de un grupo. */
export const noteHistory = {
  list: async (path: string, signal?: AbortSignal): Promise<NoteVersions> =>
    (await api.get(`${path}/history`, { signal })).data,

  read: async (path: string, id: string, signal?: AbortSignal): Promise<VersionDetail> =>
    (await api.get(`${path}/history/${id}`, { signal })).data,

  /** `replaced` es la versión que había antes: con ella se deshace. */
  restore: async <T>(
    path: string,
    id: string,
    version: number
  ): Promise<{ note: T; replaced: string }> => {
    try {
      return (await api.post(`${path}/history/${id}/restore`, { version })).data;
    } catch (error) {
      throw noteSaveError(error);
    }
  },
};
