interface Saved {
  id: string;
  version?: number;
  attachments?: unknown;
}

/** La lista con lo que ha devuelto el servidor, sin que una respuesta tardía pise otra posterior. */
export const withSaved = <T extends Saved>(notes: T[], saved: Partial<T> & Pick<T, 'id'>): T[] =>
  notes.map(note => {
    if (note.id !== saved.id) return note;
    if (saved.version !== undefined && saved.version < (note.version ?? 0)) return note;
    return { ...note, ...saved, attachments: saved.attachments ?? note.attachments };
  });
