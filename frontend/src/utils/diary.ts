import { addDays, dayOf } from '../components/Reminders/reminderDates';
import type { Note } from '../types';
import { plainLine } from './noteMarkdown';
import { clock } from './templates';

const BOX = /^(\s*)[-*+] \[([ xX])\](?: (.*))?$/;
const HEADING = /^#{1,6}\s/;

/** "Hoy", "Ayer", "Mañana", el año si es otro, o nada. */
export function dayLabel(day: string, today = dayOf(new Date())): string {
  if (day === today) return 'Hoy';
  if (day === addDays(today, -1)) return 'Ayer';
  if (day === addDays(today, 1)) return 'Mañana';
  return day.slice(0, 4) === today.slice(0, 4) ? '' : day.slice(0, 4);
}

/**
 * El id de la nota de un día: el mismo en todos los aparatos de la cuenta, para que dos sin
 * conexión no hagan dos notas del mismo día. Es un UUID de versión 8 sacado de cuenta y día.
 */
export async function diaryNoteId(account: string, day: string): Promise<string> {
  const text = new TextEncoder().encode(`olympus-diario:${account}:${day}`);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', text)).slice(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** Dónde empieza y acaba un apartado, sin su encabezado ni los huecos del final. */
function section(lines: string[], name: string): [number, number] | undefined {
  const at = lines.findIndex(
    line =>
      HEADING.test(line) &&
      line
        .replace(/^#+\s+/, '')
        .trim()
        .toLowerCase() === name
  );
  if (at < 0) return undefined;
  const next = lines.findIndex((line, index) => index > at && HEADING.test(line));
  let end = next < 0 ? lines.length : next;
  while (end > at + 1 && !lines[end - 1]!.trim()) end--;
  return [at + 1, end];
}

const boxesOf = (content: string) =>
  content.split('\n').flatMap(line => {
    const box = BOX.exec(line);
    return box ? [{ done: box[2] !== ' ', text: (box[3] ?? '').trim() }] : [];
  });

/** Lo que quedó sin marcar en un día y no está ya en el otro. */
export function leftOver(before: string, today: string): string[] {
  const here = new Set(boxesOf(today).map(box => box.text));
  const left = boxesOf(before).filter(box => !box.done && box.text && !here.has(box.text));
  return Array.from(new Set(left.map(box => box.text)));
}

/** Pone casillas en "Hoy": en el sitio de la primera si está vacía o, si no, tras la última. */
export function bring(content: string, boxes: string[]): string {
  if (!boxes.length) return content;
  const lines = content ? content.split('\n') : [];
  const added = boxes.map(box => `- [ ] ${box}`);
  const [from, to] = section(lines, 'hoy') ?? [0, lines.length];
  const at = lines.flatMap((line, index) =>
    index >= from && index < to && BOX.test(line) ? [index] : []
  );
  const first = at[0];
  if (first !== undefined && !BOX.exec(lines[first]!)?.[3]?.trim())
    lines.splice(first, 1, ...added);
  else lines.splice((at.at(-1) ?? to - 1) + 1, 0, ...added);
  return lines.join('\n');
}

/** Añade una línea al final de "Apuntes" o, si no lo hay, de la nota. `at`: con su hora. */
export function jot(content: string, text: string, at?: Date): string {
  const line = `- ${at ? `${clock(at)} ` : ''}${text.trim().replace(/\s*\n\s*/g, ' ')}`;
  const lines = content ? content.split('\n') : [];
  const place = section(lines, 'apuntes');
  if (place) {
    const [from, to] = place;
    // Un punto vacío es el sitio donde se iba a escribir.
    if (to > from && /^\s*[-*+]\s*$/.test(lines[to - 1]!)) lines.splice(to - 1, 1, line);
    else lines.splice(to, 0, line);
    return lines.join('\n');
  }
  const before = content.trimEnd();
  if (!before) return line;
  const list = /^\s*[-*+] /.test(before.split('\n').at(-1)!);
  return `${before}\n${list ? '' : '\n'}${line}`;
}

export const noteOfDay = (notes: Note[], day: string): Note | undefined =>
  notes.find(note => note.diary_day === day);

/** El último día escrito antes de `day`. */
export const writtenBefore = (notes: Note[], day: string): Note | undefined =>
  notes.reduce<Note | undefined>(
    (last, note) =>
      note.diary_day && note.diary_day < day && note.diary_day > (last?.diary_day ?? '')
        ? note
        : last,
    undefined
  );

/** El mismo día del año anterior. El 29 de febrero no tiene. */
export function yearBefore(day: string): string | undefined {
  const before = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  return addDays(before, 0) === before ? before : undefined;
}

/** Las notas que se crearon un día, menos la del propio día, de la primera a la última. */
export const createdOn = (notes: Note[], day: string): Note[] =>
  notes
    .filter(note => !note.diary_day && dayOf(new Date(note.created_at)) === day)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

/** Lo que se cuenta de un día al recordarlo: sus apuntes o, si no hay, lo que tenga escrito. */
export function dayExcerpt(content: string): string {
  const lines = content.split('\n');
  const said = lines.filter(line => /^\s*[-*+] \S/.test(line) && !BOX.test(line));
  return (said.length ? said : lines.filter(line => !HEADING.test(line)))
    .map(line => plainLine(line).trim())
    .filter(Boolean)
    .join(' ');
}
