import { LinkReader, NoteLink, readLink } from '../services/noteLinks';
import { Person, PersonReader, readPerson } from '../services/people';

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

/** Un enlace a otra nota: `[[id]]`. Se guarda el id para que cambiar de nombre no lo rompa. */
const LINK = /\[\[([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]\]/gi;
/** El sitio de una imagen adjunta dentro del texto: `![[img:id]]`. */
const IMAGE = /!\[\[img:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]\]/gi;
/** Una persona del grupo, con el día si lo tiene: `[[@id|2027-01-02]]`. El servidor lee la misma marca en `tasks/read.ts`. */
const PERSON =
  /\[\[@([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\|([12]\d{3}-\d{2}-\d{2}))?\]\]/gi;
/** Lo que ocupa la marca más larga, la de una persona con su día. */
const MARK_LENGTH = 52;
export const linkTo = (id: string): string => `[[${id}]]`;
export const personTo = (id: string, due?: string | null): string =>
  `[[@${id}${due ? `|${due}` : ''}]]`;

interface Mark {
  from: number;
  to: number;
  id: string;
}
const marksIn = (text: string, mark: RegExp): Mark[] =>
  text.includes('[[')
    ? [...text.matchAll(mark)].map(({ 0: whole, 1: id, index = 0 }) => ({
        from: index,
        to: index + whole.length,
        id: id.toLowerCase(),
      }))
    : [];
/** Los enlaces de un texto y dónde están. */
export const linksIn = (text: string): Mark[] => marksIn(text, LINK);
/** Las imágenes que tienen sitio en un texto y dónde están. */
export const imagesIn = (text: string): Mark[] => marksIn(text, IMAGE);
/** Un día que no existe, como el 31 de febrero, cuenta como si no hubiera fecha. */
const realDay = (day: string | undefined): string | null => {
  const date = new Date(`${day}T00:00:00Z`);
  return day && !isNaN(+date) && date.toISOString().startsWith(day) ? day : null;
};
/** Las personas que nombra un texto, dónde están y con qué día. */
export const peopleIn = (text: string): (Mark & { due: string | null })[] =>
  text.includes('[[@')
    ? [...text.matchAll(PERSON)].map(({ 0: whole, 1: id, 2: day, index = 0 }) => ({
        from: index,
        to: index + whole.length,
        id: id.toLowerCase(),
        due: realDay(day),
      }))
    : [];
/** El texto con una palabra en el sitio de cada imagen. */
export const nameImages = (text: string): string =>
  text.includes('![[') ? text.replace(IMAGE, '(imagen)') : text;
/** El texto sin el sitio de sus imágenes. Una línea que solo tenía imágenes desaparece entera. */
export const withoutImages = (text: string): string =>
  text.includes('![[')
    ? text
        .split('\n')
        .flatMap(line => {
          const rest = line.replace(IMAGE, '');
          return rest !== line && !rest.trim() ? [] : [rest];
        })
        .join('\n')
    : text;
/** El texto con el nombre de cada nota y de cada persona en lugar de su marca. Lo demás no se toca. */
export const nameLinks = (text: string, read: LinkReader = readLink): string =>
  text.includes('[[')
    ? text
        .replace(PERSON, (_, id: string) => `@${readPerson(id.toLowerCase()).name}`)
        .replace(LINK, (_, id: string) => read(id.toLowerCase()).text)
    : text;
/** El principio de un texto, sin dejar a medias un enlace, una imagen ni una persona. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const near = Math.max(0, max - MARK_LENGTH + 1);
  const around = text.slice(near, max + MARK_LENGTH);
  const cut = [...imagesIn(around), ...linksIn(around), ...peopleIn(around)].find(
    ({ from, to }) => near + from < max && near + to > max
  );
  return text.slice(0, cut ? near + cut.from : max);
}

export interface Segment {
  text: string;
  bold: boolean;
  italic: boolean;
  link?: NoteLink;
  /** El id de la imagen que va aquí. */
  image?: string;
  /** La persona del grupo que se nombra aquí, y para qué día. */
  person?: Person & { due: string | null };
}

/** El texto sin las marcas, en trozos con el mismo aspecto. Cada enlace y cada persona es un trozo, ya con su nombre; cada imagen, otro. */
export function segments(
  text: string,
  read: LinkReader = readLink,
  who: PersonReader = readPerson
): Segment[] {
  const spans = emphasis(text);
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
    const look = { bold: bold > 0, italic: italic > 0 };
    const piece = text.slice(previous, end);
    let at = 0;
    const marks = [
      ...linksIn(piece).map(({ from, to, id }) => {
        const link = read(id);
        return { from, to, shown: { text: link.text, link } };
      }),
      ...imagesIn(piece).map(({ from, to, id }) => ({
        from,
        to,
        shown: { text: 'Imagen', image: id },
      })),
      ...peopleIn(piece).map(({ from, to, id, due }) => {
        const person = { ...who(id), due };
        return { from, to, shown: { text: `@${person.name}`, person } };
      }),
    ].sort((a, b) => a.from - b.from);
    for (const { from, to, shown } of marks) {
      if (from > at) result.push({ text: piece.slice(at, from), ...look });
      result.push({ ...look, ...shown });
      at = to;
    }
    if (piece.length > at) result.push({ text: piece.slice(at), ...look });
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

/** Lo que se lee de un texto: sin marcas de negrita ni cursiva, y sin imágenes. */
export const plain = (text: string, read?: LinkReader): string =>
  segments(text, read)
    .map(part => (part.image ? '' : part.text))
    .join('');

/** Una línea como se lee: el número de una lista cuenta como texto; las demás marcas, no. */
export function plainLine(line: string, read?: LinkReader): string {
  const { kind, prefix, text } = parseLine(line);
  return (kind === 'number' ? prefix.trimStart() : '') + plain(text, read);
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
