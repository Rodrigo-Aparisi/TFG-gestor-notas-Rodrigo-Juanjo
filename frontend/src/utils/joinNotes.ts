import { isAutoTitle } from '../services/capture';

interface Text {
  title: string;
  content: string;
}
const TASK = /^\s*- \[[ xX]\] /;
const BULLET = /^\s*[-*+] /;

/** Las líneas de lo que se junta, sin un título que solo repite lo que ya se ve. */
const linesOf = ({ title, content }: Text): string[] => {
  const lines = content.split('\n').filter(line => line.trim());
  return title.trim() && !isAutoTitle(title, content) ? [title.trim(), ...lines] : lines;
};

/**
 * Lo que se añade al final de `target` para juntarle `note`. En una lista entra como un punto más:
 * una casilla si acaba en casillas. Vacío si no hay texto que añadir.
 */
export function addition(target: string, note: Text): string {
  const lines = linesOf(note);
  if (!lines.length) return '';
  const last = target
    .split('\n')
    .reverse()
    .find(line => line.trim());
  const mark =
    last && TASK.test(last)
      ? '- [ ] '
      : last && BULLET.test(last)
        ? (last.trim()[0] ?? '-') + ' '
        : '';
  if (mark) {
    // Un enlace con su título es una sola cosa; varias líneas son varias.
    const single = note.content.split('\n').filter(line => line.trim()).length <= 1;
    const items = single ? [lines.join(' ')] : lines;
    const text = items
      .map(line => (TASK.test(line) || BULLET.test(line) ? line : mark + line.trim()))
      .join('\n');
    return (target.endsWith('\n') ? '' : '\n') + text;
  }
  const title = lines[0] === note.title.trim() && note.title.trim() ? note.title.trim() : '';
  const text = [title, note.content.trim()].filter(Boolean).join('\n');
  if (!target.trim()) return text;
  return (target.endsWith('\n\n') ? '' : target.endsWith('\n') ? '\n' : '\n\n') + text;
}

/** El contenido sin lo añadido, o nada si ya no está tal cual. */
export function without(content: string, added: string): string | undefined {
  if (!added) return content;
  const at = content.lastIndexOf(added);
  return at < 0 ? undefined : content.slice(0, at) + content.slice(at + added.length);
}

const COMMON = new Set(
  'para como este esta esto estos estas pero porque cuando donde desde hasta sobre entre todo toda todos todas nota notas foto fotos https http www com'.split(
    ' '
  )
);
/** Las palabras que dicen de qué va un texto ya sin acentos ni mayúsculas. */
export const topics = (text: string): string[] => [
  ...new Set((text.match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter(word => !COMMON.has(word))),
];
