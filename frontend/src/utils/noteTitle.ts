import { LinkReader, unreadLink } from '../services/noteLinks';
import { clip, nameLinks, plainLine } from './noteMarkdown';

const MAX_LENGTH = 80;
export const EMPTY_NOTE = 'Nota vacía';

/** Una línea como se lee, o nada si solo tiene la marca de una lista o de un título. */
const textOf = (line: string, read?: LinkReader): string => {
  const text = plainLine(clip(line, 1000), read).trim();
  return /^(?:[-*+•]|#{1,3})$/.test(text) ? '' : text;
};

/**
 * Cómo se llama una nota: su título o, si no tiene, su primera línea con texto.
 * El título es opcional, así que nada debe enseñar `note.title` a secas.
 */
export function noteTitle(
  note: { title?: string | null; content?: string | null },
  read?: LinkReader
): string {
  const title = note.title?.trim();
  if (title) return title;
  for (const line of (note.content ?? '').split('\n')) {
    const text = textOf(line, read);
    if (!text) continue;
    const letters = Array.from(text);
    return letters.length > MAX_LENGTH ? letters.slice(0, MAX_LENGTH).join('') + '…' : text;
  }
  return EMPTY_NOTE;
}

/** Lo que da nombre a una nota: el título o, si no tiene, la línea que hace de título, sin leer. */
export function nameSource(note: { title?: string | null; content?: string | null }) {
  const title = note.title?.trim();
  if (title) return { title };
  const line = (note.content ?? '').split('\n').find(text => textOf(text, unreadLink));
  return { content: clip(line ?? '', 1000) };
}

/** El principio del texto para una tarjeta. Sin título, su primera línea ya hace de nombre y no se repite. */
export function noteExcerpt(note: { title?: string | null; content?: string | null }): string {
  const lines = (note.content ?? '').split('\n');
  if (!note.title?.trim()) {
    const named = lines.findIndex(line => textOf(line));
    if (named >= 0) lines.splice(0, named + 1);
  }
  return clip(lines.join('\n').trim(), 600);
}

/** Dónde se busca una nota: como está escrita, con el nombre de sus enlaces, y también como se lee. */
export function noteSearchText(note: { title?: string | null; content?: string | null }): string {
  const content = nameLinks(note.content ?? '');
  const read = content.includes('*')
    ? `\n${content
        .split('\n')
        .map(line => plainLine(line))
        .join('\n')}`
    : '';
  return `${note.title ?? ''}\n${content}${read}`;
}

/** El texto de una nota para un archivo: el título solo si es suyo, para no repetir la primera línea. */
export function noteAsText(note: {
  title?: string | null;
  content?: string | null;
  author?: string;
}): string {
  const author = note.author && `Por: ${note.author}`;
  return [note.title?.trim(), author, nameLinks(note.content ?? '')].filter(Boolean).join('\n\n');
}
