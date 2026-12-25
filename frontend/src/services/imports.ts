import type { ImportSource, NotePart } from '../import/types';
import api from './api';

/** Una importación que todavía se puede deshacer. */
export interface PastImport {
  id: string;
  source: ImportSource;
  createdAt: string;
  folder: string | null;
  notes: number;
}

/** `new`: acaba de entrar. `mine`: entró antes, en esta misma importación. `exists`: en otra. */
export interface SavedNote {
  key: string;
  id: string;
  state: 'new' | 'mine' | 'exists';
}

export const imports = {
  async list(): Promise<PastImport[]> {
    return (await api.get<{ imports: PastImport[] }>('/imports')).data.imports;
  },
  /** La misma huella abre la misma importación: así se sigue donde se cortó. */
  async open(
    body: { source: ImportSource; folder: string; fingerprint: string },
    signal: AbortSignal
  ): Promise<{ id: string; folderId: number }> {
    const { data } = await api.post<{ import: { id: string; folderId: number } }>(
      '/imports',
      body,
      { signal }
    );
    return data.import;
  },
  async notes(id: string, parts: NotePart[], signal: AbortSignal): Promise<SavedNote[]> {
    const notes = parts.map(({ images, ...note }) =>
      images.length ? { ...note, withImages: true } : note
    );
    const { data } = await api.post<{ notes: SavedNote[] }>(
      `/imports/${id}/notes`,
      { notes },
      { signal }
    );
    return data.notes;
  },
  async image(
    { id, noteId, place }: { id: string; noteId: string; place: number },
    image: Blob,
    signal: AbortSignal
  ): Promise<'attached' | 'removed'> {
    const { data } = await api.put<{ state: 'attached' | 'removed' }>(
      `/imports/${id}/notes/${noteId}/images/${place}`,
      image,
      { signal, headers: { 'Content-Type': image.type } }
    );
    return data.state;
  },
  async undo(id: string): Promise<{ trashed: number; kept: number }> {
    return (await api.post<{ trashed: number; kept: number }>(`/imports/${id}/undo`, {})).data;
  },
};
