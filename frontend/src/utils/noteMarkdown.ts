/**
 * Lo que la app entiende de Markdown: títulos (# a ###), listas, casillas, **negrita** y *cursiva*.
 * El texto guardado nunca se reescribe; lo que no está aquí se enseña tal cual.
 */
export type LineKind = 'text' | 'heading' | 'bullet' | 'number' | 'task';

export interface NoteLine {
  kind: LineKind;
  /** Lo que va delante del texto: sangría y marca, con su espacio. */
  prefix: string;
  indent: string;
  text: string;
  /** 1 a 3 en los títulos. */
  level?: number;
  /** El número tal como está escrito. */
  number?: number;
  checked?: boolean;
}

export function parseLine(line: string): NoteLine {
  const heading = /^(#{1,3})[ \t]+(?=\S)/.exec(line);
  if (heading)
    return {
      kind: 'heading',
      prefix: heading[0],
      indent: '',
      text: line.slice(heading[0].length),
      level: heading[1].length,
    };
  // «•» es como se escribían las viñetas antes: sigue en versiones antiguas del historial.
  const item = /^([ \t]*)(?:([-*+•])|(\d{1,9})\.)[ \t]+/.exec(line);
  if (!item) return { kind: 'text', prefix: '', indent: '', text: line };
  const [prefix, indent, , digits] = item;
  if (digits !== undefined)
    return { kind: 'number', prefix, indent, text: line.slice(prefix.length), number: +digits };
  const task = /^\[([ xX])\](?:[ \t]+|$)/.exec(line.slice(prefix.length));
  if (task) {
    const whole = prefix + task[0];
    return {
      kind: 'task',
      prefix: whole,
      indent,
      text: line.slice(whole.length),
      checked: task[1] !== ' ',
    };
  }
  return { kind: 'bullet', prefix, indent, text: line.slice(prefix.length) };
}

/** Un trozo en negrita o cursiva, con sus marcas dentro: de `from` a `to`, y cuánto ocupa cada marca. */
export interface Emphasis {
  from: number;
  to: number;
  size: 1 | 2;
}

const MAX_OPEN = 50;
const blank = (char: string | undefined) => char === undefined || /\s/.test(char);

/** Las reglas de CommonMark para los asteriscos: abren pegados a lo que sigue y cierran pegados a lo que hay antes. */
export function emphasis(text: string): Emphasis[] {
  const found: Emphasis[] = [];
  const open: { end: number; left: number; size: number; both: boolean }[] = [];
  for (const run of text.matchAll(/\\.|\*+/g)) {
    if (run[0][0] === '\\') continue;
    const size = run[0].length;
    let at = run.index ?? 0;
    let left = size;
    const opens = !blank(text[at + size]);
    const closes = !blank(text[at - 1]);
    for (let i = open.length - 1; closes && left > 0 && i >= 0; i--) {
      const start = open[i];
      if ((start.both || opens) && (start.size + size) % 3 === 0 && (start.size % 3 || size % 3))
        continue;
      open.length = i + 1;
      while (left > 0 && start.left > 0) {
        const used = left >= 2 && start.left >= 2 ? 2 : 1;
        found.push({ from: start.end - used, to: at + used, size: used });
        start.end -= used;
        start.left -= used;
        at += used;
        left -= used;
      }
      if (start.left === 0) open.pop();
    }
    if (opens && left > 0) {
      open.push({ end: at + left, left, size, both: closes });
      if (open.length > MAX_OPEN) open.shift();
    }
  }
  return found.sort((a, b) => a.from - b.from || b.to - a.to);
}

export interface Segment {
  text: string;
  bold: boolean;
  italic: boolean;
}

/** El texto sin las marcas, en trozos con el mismo aspecto. */
export function segments(text: string): Segment[] {
  const spans = emphasis(text);
  if (!spans.length) return text ? [{ text, bold: false, italic: false }] : [];
  const steps = spans
    .flatMap(({ from, to, size }) => [
      { at: from, size, on: 1 },
      { at: to - size, size, on: -1 },
    ])
    .sort((a, b) => a.at - b.at);
  const result: Segment[] = [];
  let bold = 0;
  let italic = 0;
  let previous = 0;
  const push = (end: number) => {
    if (end > previous)
      result.push({ text: text.slice(previous, end), bold: bold > 0, italic: italic > 0 });
  };
  for (const step of steps) {
    push(step.at);
    previous = step.at + step.size;
    if (step.size === 2) bold += step.on;
    else italic += step.on;
  }
  push(text.length);
  return result;
}

/** Lo que se lee de un texto: sin marcas de negrita ni cursiva. */
export const plain = (text: string): string =>
  segments(text)
    .map(part => part.text)
    .join('');

/** Una línea como se lee: el número de una lista cuenta como texto; las demás marcas, no. */
export function plainLine(line: string): string {
  const { kind, prefix, text } = parseLine(line);
  return (kind === 'number' ? prefix.trimStart() : '') + plain(text);
}

/** Una línea lista para enseñar: su marca como se ve («•», una casilla, el número) y su texto en trozos. */
export function readLine(line: string): { level?: number; mark: string; parts: Segment[] } {
  const { kind, prefix, indent, text, level, checked } = parseLine(line);
  const marks = {
    text: '',
    heading: '',
    bullet: `${indent}• `,
    number: prefix,
    // El último carácter pide el dibujo de texto, no el emoji.
    task: `${indent}${checked ? '\u2611' : '\u2610'}\uFE0E `,
  };
  return { level, mark: marks[kind], parts: segments(text) };
}
