/** Un cambio en el texto y dónde queda el cursor después. */
export interface TextEdit {
  text: string;
  cursor: number;
}

const MARKER = /^(\s*)([•\-*]|\d+\.)[ \t]+/;
const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (text: string, at: number) => {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end;
};

/** Enter dentro de una lista: sigue con el elemento siguiente o, si este está vacío, la termina. */
export function continueList(text: string, from: number, to = from): TextEdit | null {
  const start = lineStart(text, from);
  const line = text.slice(start, lineEnd(text, from));
  const match = MARKER.exec(line);
  // Con el cursor dentro del propio marcador, Enter es un salto de línea normal.
  if (!match || from < start + match[0].length) return null;
  if (line.length === match[0].length && from === to)
    return { text: text.slice(0, start) + text.slice(from), cursor: start };
  const [, indent, marker] = match;
  const next = `\n${indent}${/\d/.test(marker) ? `${parseInt(marker, 10) + 1}.` : '•'} `;
  return { text: text.slice(0, from) + next + text.slice(to), cursor: from + next.length };
}

/** Al escribir `- ` o `* ` al principio de una línea, el guion pasa a ser una viñeta. */
export function asBullet(text: string, cursor: number): string {
  const start = lineStart(text, cursor);
  return /^\s*[-*] $/.test(text.slice(start, cursor))
    ? `${text.slice(0, cursor - 2)}•${text.slice(cursor - 1)}`
    : text;
}

/** Pone o quita la lista en las líneas elegidas. */
export function toggleList(
  text: string,
  from: number,
  to: number,
  type: 'bullet' | 'number'
): TextEdit {
  const start = lineStart(text, from);
  const end = lineEnd(text, to);
  const lines = text.slice(start, end).split('\n');
  const isMarked = (line: string) => {
    const marker = MARKER.exec(line)?.[2];
    return !!marker && /\d/.test(marker) === (type === 'number');
  };
  const remove = lines.every(isMarked);
  const above = /^\s*(\d+)\.\s/.exec(
    text.slice(lineStart(text, start - 1), Math.max(0, start - 1))
  );
  const first = above && start > 0 ? parseInt(above[1], 10) + 1 : 1;
  const next = lines
    .map((line, index) => {
      const indent = /^\s*/.exec(line)?.[0] ?? '';
      const rest = line.replace(MARKER, '').trimStart();
      if (remove) return indent + rest;
      return `${indent}${type === 'number' ? `${first + index}.` : '•'} ${rest}`;
    })
    .join('\n');
  return {
    text: text.slice(0, start) + next + text.slice(end),
    // Con una sola línea el cursor sigue junto a la misma letra; con varias, al final del bloque.
    cursor:
      lines.length === 1
        ? Math.max(start, from + next.length - lines[0].length)
        : start + next.length,
  };
}
