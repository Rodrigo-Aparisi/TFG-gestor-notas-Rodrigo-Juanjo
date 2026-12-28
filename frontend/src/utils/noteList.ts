import { emphasis, parseLine, peopleIn, personTo, type Emphasis } from './noteMarkdown';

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

/** Si lo último escrito es una @ que empieza palabra. */
const endsInAt = (before: string) => /(^|\s)@$/.test(before);
/** Se acaba de escribir @ en una casilla: quien escribe quiere decir quién la hace. */
export const asksPerson = (text: string, at: number): boolean =>
  endsInAt(text.slice(lineStart(text, at), at)) && lineAt(text, at).kind === 'task';

/** De quién es la tarea de la línea, si es una casilla y la tiene alguien. */
export function personOfLine(text: string, at: number): { id: string; due: string | null } | null {
  const line = lineAt(text, at);
  const [person] = line.kind === 'task' ? peopleIn(line.text) : [];
  return person ? { id: person.id, due: person.due } : null;
}

/** Dice quién hace la tarea de la línea, y para qué día; `null`, nadie. Una línea normal pasa a ser casilla. */
export function assignTask(
  text: string,
  at: number,
  id: string | null,
  due: string | null = null
): TextEdit {
  const from = lineStart(text, at);
  const to = lineEnd(text, at);
  // Con el cursor dentro de la viñeta o de la sangría se escribe detrás de ellas.
  const { kind, prefix } = lineAt(text, at);
  const indent = /^[ \t]*/.exec(text.slice(from, to))?.[0] ?? '';
  const cut = Math.max(at, from + (prefix || indent).length);
  let left = text.slice(from, cut);
  let right = text.slice(cut, to);
  const typed = endsInAt(left);
  if (typed) left = left.slice(0, -1);
  if (id && kind !== 'task') {
    left = `${indent}- [ ] ${left.slice((prefix || indent).length)}`;
  }
  const mark = id ? personTo(id, due) : '';
  const [old] = peopleIn(left + right);
  if (old) {
    // La @ escrita sobra, y con ella uno de sus espacios.
    if (typed && /^(\s|$)/.test(right)) left = left.replace(/\s$/, '');
    const line = left + right;
    const [{ from: start, to: end }] = peopleIn(line);
    left = line.slice(0, start);
    if (!mark) left = left.replace(/[ \t]$/, '');
    right = line.slice(end);
  } else if (mark && !typed) {
    left = `${left}${right}`.replace(/([^ \t])[ \t]*$/, '$1 ');
    right = '';
  }
  const select = from + left.length + mark.length;
  return { from, to, insert: left + mark + right, select: [select, select] };
}

/** Ctrl+B sin nada elegido: abre la marca, sale de ella por el final o la quita si se está en medio. */
function markAtCursor(text: string, cursor: number, mark: '**' | '*'): TextEdit {
  const { start, prefix, text: rest } = lineAt(text, cursor);
  const base = start + prefix.length;
  const at = Math.max(cursor, base) - base;
  const size = mark.length;
  const before = /\**$/.exec(rest.slice(0, at))?.[0].length ?? 0;
  const after = /^\**/.exec(rest.slice(at))?.[0].length ?? 0;
  const has = (count: number) => (size === 2 ? count >= 2 : count % 2 === 1);
  const edit = (from: number, to: number, insert: string, select: number): TextEdit => ({
    from: base + from,
    to: base + to,
    insert,
    select: [base + select, base + select],
  });
  if (has(before) && has(after)) return edit(at - size, at + size, '', at - size);

  // Al salir, el espacio recién escrito también sale: pegado por dentro, la marca no cerraría.
  const kept = rest.slice(0, at).trimEnd();
  const gap = rest.slice(kept.length, at);
  const stars = rest.slice(at, at + after);
  const closed = emphasis(kept + stars + gap + rest.slice(at + after)).find(
    span => span.size === size && span.to > kept.length && span.to <= kept.length + after
  );
  if (closed) {
    const out = closed.to - kept.length;
    return gap
      ? edit(kept.length, at + out, stars.slice(0, out) + gap, at + out)
      : edit(at, at, '', at + out);
  }
  const inside = emphasis(rest).find(
    span => span.size === size && span.from < at && at < span.to - size
  );
  if (inside) {
    const { from, to } = inside;
    const cursorAt = Math.max(from, at - size);
    return edit(from, to, rest.slice(from + size, to - size), cursorAt);
  }
  return edit(at, at, mark + mark, at + size);
}

/**
 * Pone la marca en lo elegido o, si ya la tiene todo, la quita. No puede cruzar de una línea a otra:
 * va en cada una, detrás de la viñeta y pegada a la letra.
 */
export function toggleMark(text: string, from: number, to: number, mark: '**' | '*'): TextEdit {
  const size = mark.length;
  const parts: { start: number; end: number; spans: Emphasis[] }[] = [];
  for (let line = lineStart(text, from); line <= to; line = lineEnd(text, line) + 1) {
    const { prefix, text: rest } = lineAt(text, line);
    const base = line + prefix.length;
    const spans = emphasis(rest).map(span => ({
      ...span,
      from: base + span.from,
      to: base + span.to,
    }));
    // Las marcas y los espacios de los bordes no cuentan como elegidos.
    const edge = (at: number) =>
      /\s/.test(text[at]) ||
      spans.some(
        span =>
          (at >= span.from && at < span.from + span.size) ||
          (at >= span.to - span.size && at < span.to)
      );
    let start = Math.max(from, base);
    let end = Math.min(to, base + rest.length);
    while (start < end && edge(start)) start++;
    while (end > start && edge(end - 1)) end--;
    if (start < end) parts.push({ start, end, spans });
  }
  if (!parts.length) return markAtCursor(text, to, mark);

  const cuts: { at: number; drop: number; add: string }[] = [];
  const unmark = (span: { from: number; to: number }) =>
    cuts.push({ at: span.from, drop: size, add: '' }, { at: span.to - size, drop: size, add: '' });
  const around = ({ start, end, spans }: (typeof parts)[number]) =>
    spans.find(span => span.size === size && span.from <= start && span.to >= end);
  const remove = parts.every(around);
  for (const part of parts) {
    const marked = around(part);
    if (remove && marked) unmark(marked);
    if (remove || marked) continue;
    // Lo que ya estaba marcado a medias se une a lo elegido. La otra marca no se puede partir: si
    // queda a medias, entra entera.
    let { start, end } = part;
    // Dos marcas iguales pegadas (****) no se leerían: también se unen.
    const touching = (span: Emphasis) =>
      span.size === size
        ? span.from <= end && span.to >= start
        : span.from < end && span.to > start;
    const half = (span: Emphasis) =>
      touching(span) &&
      (span.from < start || span.to > end) &&
      (span.size === size || !(span.from < start && span.to > end));
    for (let next = part.spans.find(half); next; next = part.spans.find(half)) {
      start = Math.min(start, next.from);
      end = Math.max(end, next.to);
    }
    part.spans.filter(span => span.size === size && touching(span)).forEach(unmark);
    cuts.push({ at: start, drop: 0, add: mark }, { at: end, drop: 0, add: mark });
  }
  cuts.sort((a, b) => a.at - b.at);

  const first = parts[0].start;
  const last = parts[parts.length - 1].end;
  const begin = Math.min(first, cuts[0].at);
  let insert = '';
  let done = begin;
  for (const { at, drop, add } of cuts) {
    insert += text.slice(done, Math.max(done, at)) + add;
    done = Math.max(done, at + drop);
  }
  const finish = Math.max(last, done);
  insert += text.slice(done, finish);
  const moved = (place: number, past: boolean) =>
    cuts.reduce(
      (now, { at, drop, add }) =>
        at < place || (past && at === place) ? now + add.length - Math.min(drop, place - at) : now,
      place
    );
  const single = parts.length === 1;
  return { from: begin, to: finish, insert, select: [moved(first, single), moved(last, !single)] };
}
