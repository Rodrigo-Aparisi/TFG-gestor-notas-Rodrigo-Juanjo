import type { Note } from '../../types';
import { noteSaveError } from '../../utils/apiError';
import api, { calendarService, noteService, templateService } from '../api';
import { attachments } from '../attachments';
import type { SavedNote } from './store';
import type { Server } from './sync';

/** Con mala cobertura una petición puede no acabar nunca: pasado esto, cuenta como sin conexión. */
const options = { timeout: 20_000 };
/** Una foto de 10 MB con mala cobertura tarda bastante más que un texto. */
const PHOTO_TIMEOUT = 120_000;

export const server: Server = {
  list: async () =>
    (await api.get<{ notes?: Note[] }>('notes', { ...options, params: { paginate: false } })).data
      .notes ?? [],
  create: async note =>
    (await api.post<{ note: SavedNote; existed?: boolean }>('notes', note, options)).data,
  update: async (id, change) => {
    try {
      return (await api.put<{ note: SavedNote }>(`notes/${id}`, change, options)).data.note;
    } catch (error) {
      throw noteSaveError(error);
    }
  },
  trash: async (id, confirmShared) => {
    await api.post('notes/trash', { noteIds: [id], confirmShared }, options);
  },
  restore: async id =>
    (await api.post<{ note?: SavedNote }>(`notes/trash/${id}/restore`, undefined, options)).data
      .note,
  addToFolder: async (groupId, noteId) => {
    await api.post('/groups/add-note', { groupId, noteId }, options);
  },
  inbox: async (id, inbox) =>
    (await api.patch<{ note: SavedNote }>(`notes/${id}/inbox`, { inbox }, options)).data.note,
  uploadPhoto: async (id, photo) =>
    (await attachments.upload({ kind: 'personal', id }, photo, PHOTO_TIMEOUT)).id,
  attachPhoto: (id, attachment) => attachments.add({ kind: 'personal', id }, attachment, options),
};

/** Las listas que se guardan enteras, con la clave que les dan las pantallas que las enseñan. */
export const lists: Record<string, () => Promise<unknown>> = {
  folders: () => noteService.getGroups(),
  reminders: () => calendarService.getPending(),
  trash: () => noteService.getTrashNotes(),
  templates: () => templateService.list(),
};
