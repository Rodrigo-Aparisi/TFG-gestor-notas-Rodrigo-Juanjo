import { parseLine } from './noteMarkdown';

/** Un cambio en el texto y qué queda elegido después. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  /** Principio y final de la selección en el texto nuevo. */
  select: [number, number];
}
export type ListKind = 'bullet' | 'number' | 'task';

const lineStart = (text: string, at: number) => (at > 0 ? text.lastIndexOf('\n', at - 1) + 1 : 0);
const lineEnd = (text: string, at: number) => {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end;
};
const lineAt = (text: string, at: number) => {
  const start = lineStart(text, at);
  return { start, ...parseLine(text.slice(start, lineEnd(text, at))) };
};
const isList = (kind: string): kind is ListKind => ['bullet', 'number', 'task'].includes(kind);

/** Enter dentro de una lista: sigue con el elemento siguiente o, si este está vacío, la termina. */
export function continueList(text: string, from: number, to = from): TextEdit | null {
  const { start, kind, prefix, indent, text: rest, number = 0 } = lineAt(text, from);
  // Con el cursor dentro de la propia marca, Enter es un salto de línea normal.
  if (!isList(kind) || from < start + prefix.length) return null;
  if (!rest && from === to)
    return { from: start, to: start + prefix.length, insert: '', select: [start, start] };
  const mark = prefix[indent.length];
  const bullet = mark === '•' ? '-' : mark;
  const next = `\n${indent}${kind === 'number' ? `${number + 1}.` : bullet}${kind === 'task' ? ' [ ]' : ''} `;
  const cursor = from + next.length;
  return { from, to, insert: next, select: [cursor, cursor] };
}

/** Retroceso justo detrás de la marca: la quita entera y deja el texto. */
export function leaveList(text: string, at: number): TextEdit | null {
  const { start, kind, prefix, indent } = lineAt(text, at);
  if (!isList(kind) || at !== start + prefix.length) return null;
  const from = start + indent.length;
  return { from, to: at, insert: '', select: [from, from] };
}

/** Cambia las líneas elegidas. Con una sola, el cursor sigue junto a la misma letra. */
function changeLines(
  text: string,
  from: number,
  to: number,
  change: (line: string, index: number) => string
): TextEdit {
  const start = lineStart(text, from);
  const end = lineEnd(text, to);
  const lines = text.slice(start, end).split('\n');
  const insert = lines.map(change).join('\n');
  const moved = (at: number) => Math.max(start, at + insert.length - (end - start));
  return {
    from: start,
    to: end,
    insert,
    select: lines.length === 1 ? [moved(from), moved(to)] : [start, start + insert.length],
  };
}
const linesOf = (text: string, from: number, to: number) =>
  text.slice(lineStart(text, from), lineEnd(text, to)).split('\n');

/** Pone o quita la lista en las líneas elegidas. Las vacías de en medio se quedan como están. */
export function toggleList(text: string, from: number, to: number, kind: ListKind): TextEdit {
  const lines = linesOf(text, from, to);
  const counts = (line: string) => lines.length === 1 || line.trim() !== '';
  const remove = lines.filter(counts).every(line => parseLine(line).kind === kind);
  const start = lineStart(text, from);
  const above = start > 0 ? lineAt(text, start - 1) : null;
  let number = above?.kind === 'number' ? (above.number ?? 0) : 0;
  return changeLines(text, from, to, line => {
    if (!counts(line)) return line;
    const { indent, text: rest, kind: was } = parseLine(line);
    const lead = was === 'text' ? (/^[ \t]*/.exec(line)?.[0] ?? '') : indent;
    const body = was === 'text' ? line.slice(lead.length) : rest;
    if (remove) return lead + body;
    const mark = { bullet: '-', task: '- [ ]', number: `${kind === 'number' ? ++number : 0}.` };
    return `${lead}${mark[kind]} ${body}`;
  });
}

/** Texto, título, subtítulo, apartado y vuelta a texto. */
export function nextHeading(text: string, from: number, to: number): TextEdit {
  const { level = 0 } = lineAt(text, from);
  const next = (level + 1) % 4;
  return changeLines(text, from, to, line => {
    const { kind, text: rest } = parseLine(line);
    const body = kind === 'text' ? line.trimStart() : rest;
    return next ? `${'#'.repeat(next)} ${body}` : body;
  });
}

/** Marca o desmarca la casilla de la línea. */
export function toggleTask(text: string, at: number): TextEdit | null {
  const { start, kind, prefix, checked } = lineAt(text, at);
  if (kind !== 'task') return null;
  const box = start + prefix.indexOf('[') + 1;
  return { from: box, to: box + 1, insert: checked ? ' ' : 'x', select: [at, at] };
}

/** Pone o quita las marcas alrededor de lo elegido. Sin nada elegido, deja el cursor entre ellas. */
export function toggleMark(text: string, from: number, to: number, mark: '**' | '*'): TextEdit {
  // Las marcas van pegadas a la letra: los espacios de los bordes se quedan fuera.
  const chosen = text.slice(from, to);
  const start = from + (chosen.trim() ? chosen.length - chosen.trimStart().length : 0);
  const end = chosen.trim() ? to - (chosen.length - chosen.trimEnd().length) : to;
  const size = mark.length;
  const stars = (at: number, step: 1 | -1) => {
    let count = 0;
    while (text[step === 1 ? at + count : at - 1 - count] === '*') count++;
    return count;
  };
  const has = (count: number) => (size === 2 ? count >= 2 : count % 2 === 1);
  if (has(stars(start, -1)) && has(stars(end, 1)))
    return {
      from: start - size,
      to: end + size,
      insert: text.slice(start, end),
      select: [start - size, end - size],
    };
  const inner = text.slice(start, end);
  // Una marca no puede cruzar de una línea a otra: va en cada una, detrás de la viñeta.
  const insert = inner
    .split('\n')
    .map((line, index) => {
      const { prefix, text: rest } = index ? parseLine(line) : { prefix: '', text: line };
      return rest.trim() || !inner ? `${prefix}${mark}${rest.trimEnd()}${mark}` : line;
    })
    .join('\n');
  return {
    from: start,
    to: end,
    insert,
    select: inner.includes('\n')
      ? [start, start + insert.length]
      : [start + size, start + insert.length - size],
  };
}
