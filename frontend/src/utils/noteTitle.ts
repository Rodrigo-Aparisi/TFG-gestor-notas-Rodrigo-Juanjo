import { dayOf, longDay } from '../components/Reminders/reminderDates';
import { LinkReader, unreadLink } from '../services/noteLinks';
import { clip, nameLinks, plainLine, withoutImages } from './noteMarkdown';

const MAX_LENGTH = 80;
export const EMPTY_NOTE = 'Nota vacía';

const asRead = (line: string, read?: LinkReader) => plainLine(clip(line, 1000), read).trim();
/**
 * Si una línea dice algo más que la marca de una lista o de un título. No depende de cómo se llamen
 * las notas que enlaza: así la línea que da nombre es la misma en todas partes.
 */
const hasText = (line: string) => !/^(?:[-*+•]|#{1,3})?$/.test(asRead(line, unreadLink));

/** "Jueves 24 de diciembre", y el año si no es el de ahora. */
export const dayTitle = (day: string, today = dayOf(new Date())): string =>
  longDay(day) + (day.slice(0, 4) === today.slice(0, 4) ? '' : ` de ${day.slice(0, 4)}`);

/**
 * Cómo se llama una nota: su título o, si no tiene, su primera línea con texto. La de un día se
 * titula "2026-12-24" y se lee "Jueves 24 de diciembre", salvo que se le haya cambiado el nombre.
 * El título es opcional, así que nada debe enseñar `note.title` a secas.
 */
export function noteTitle(
  note: { title?: string | null; content?: string | null; diary_day?: string | null },
  read?: LinkReader
): string {
  const title = note.title?.trim();
  if (title) return title === note.diary_day ? dayTitle(title) : title;
  const line = (note.content ?? '').split('\n').find(hasText);
  if (line === undefined) return EMPTY_NOTE;
  const text = asRead(line, read);
  const letters = Array.from(text);
  return letters.length > MAX_LENGTH ? letters.slice(0, MAX_LENGTH).join('') + '…' : text;
}

/** Lo que da nombre a una nota: el título o, si no tiene, la línea que hace de título, sin leer. */
export function nameSource(note: { title?: string | null; content?: string | null }) {
  const title = note.title?.trim();
  if (title) return { title };
  const line = (note.content ?? '').split('\n').find(hasText);
  return { content: clip(line ?? '', 1000) };
}

/** El principio del texto para una tarjeta. Sin título, su primera línea ya hace de nombre y no se repite. */
export function noteExcerpt(note: { title?: string | null; content?: string | null }): string {
  const lines = (note.content ?? '').split('\n');
  if (!note.title?.trim()) {
    const named = lines.findIndex(hasText);
    if (named >= 0) lines.splice(0, named + 1);
  }
  return clip(withoutImages(lines.join('\n')).trim(), 600);
}

/** Dónde se busca una nota: como está escrita, con el nombre de sus enlaces, y también como se lee. */
export function noteSearchText(note: { title?: string | null; content?: string | null }): string {
  const content = nameLinks(withoutImages(note.content ?? ''));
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
  const content = nameLinks(withoutImages(note.content ?? ''));
  return [note.title?.trim(), author, content].filter(Boolean).join('\n\n');
}
