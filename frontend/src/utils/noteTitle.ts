const MAX_LENGTH = 80;
export const EMPTY_NOTE = 'Nota vacía';

/**
 * Cómo se llama una nota: su título o, si no tiene, su primera línea con texto.
 * El título es opcional, así que nada debe enseñar `note.title` a secas.
 */
export function noteTitle(note: { title?: string | null; content?: string | null }): string {
  const title = note.title?.trim();
  if (title) return title;
  for (const line of (note.content ?? '').split('\n')) {
    const text = line.trim().replace(/^[•*-](\s+|$)/, '');
    if (!text) continue;
    const letters = Array.from(text);
    return letters.length > MAX_LENGTH ? letters.slice(0, MAX_LENGTH).join('') + '…' : text;
  }
  return EMPTY_NOTE;
}

/** El texto de una nota para un archivo: el título solo si es suyo, para no repetir la primera línea. */
export function noteAsText(note: {
  title?: string | null;
  content?: string | null;
  author?: string;
}): string {
  const author = note.author && `Por: ${note.author}`;
  return [note.title?.trim(), author, note.content].filter(Boolean).join('\n\n');
}
