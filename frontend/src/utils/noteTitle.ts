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

/** El principio del texto para una tarjeta. Sin título, su primera línea ya hace de nombre y no se repite. */
export function noteExcerpt(note: { title?: string | null; content?: string | null }): string {
  const lines = (note.content ?? '').split('\n');
  if (!note.title?.trim()) {
    const named = lines.findIndex(line => line.trim().replace(/^[•*-](\s+|$)/, ''));
    if (named >= 0) lines.splice(0, named + 1);
  }
  return lines.join('\n').trim().slice(0, 600);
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
