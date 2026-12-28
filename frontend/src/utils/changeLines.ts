import { diffArrays } from 'diff';

/** Una línea de la nota de ahora, o lo que una propuesta quiere meter o sacar. */
export interface ChangeLine {
  /** El mismo aunque el cambio se coloque sobre otro texto. Las líneas iguales no se eligen. */
  id: string;
  kind: 'same' | 'in' | 'out';
  /** Casi siempre una. Las líneas en blanco van con la de al lado: solas no se podrían elegir. */
  rows: string[];
  /** Si sale elegida. */
  on: boolean;
}

const rowsOf = (text: string) => (text === '' ? [] : text.split('\n'));

interface Hunk {
  /** Desde qué línea del texto de partida, cuántas quita y cuáles pone. */
  at: number;
  out: number;
  added: string[];
}

function compare(before: string[], after: string[]) {
  // Comparar dos textos largos y muy distintos puede dejar la página parada.
  const parts = diffArrays(before, after, { timeout: 300 });
  if (!parts) return undefined;
  const hunks: Hunk[] = [];
  /** Dónde está ahora cada línea de antes. */
  const where = new Map<number, number>();
  let [from, to] = [0, 0];
  let open: Hunk | undefined;
  for (const { added, removed, value } of parts) {
    if (!added && !removed) {
      open = undefined;
      value.forEach((_, index) => where.set(from + index, to + index));
      from += value.length;
      to += value.length;
      continue;
    }
    if (!open) hunks.push((open = { at: from, out: 0, added: [] }));
    if (removed) {
      open.out += value.length;
      from += value.length;
    } else {
      open.added.push(...value);
      to += value.length;
    }
  }
  return { hunks, where };
}

/** Las líneas en blanco, con la anterior; las del principio, con la siguiente. */
function grouped<Row extends { text: string }>(rows: Row[], together: (a: Row, b: Row) => boolean) {
  const groups: Row[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    const blank = !row.text.trim() || last?.every(({ text }) => !text.trim());
    if (last && blank && together(last[last.length - 1], row)) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

/**
 * Coloca sobre la nota de ahora lo que cambia de `base` a `proposed`. Lo que la persona ha escrito
 * después se queda; lo que ya no encaja sale apagado, y también lo que quitaría líneas si no se sabe
 * qué texto leyó el asistente (`read`). Nada si los textos son demasiado distintos.
 */
export function placeChange(
  base: string,
  proposed: string,
  current: string,
  read: boolean
): ChangeLine[] | undefined {
  const [before, now] = [rowsOf(base), rowsOf(current)];
  const change = compare(before, rowsOf(proposed));
  const since = compare(before, now);
  if (!change || !since) return undefined;
  const same = (hunk: Hunk) => JSON.stringify([hunk.at, hunk.out, hunk.added]);
  const already = new Set(since.hunks.map(same));

  const outs = new Map<number, ChangeLine>();
  const inside = new Set<number>();
  const ins = new Map<number, ChangeLine[]>();
  change.hunks.forEach((hunk, number) => {
    if (already.has(same(hunk))) return;
    const { at, out, added } = hunk;
    const gone = Array.from({ length: out }, (_, index) => at + index).flatMap(row => {
      const place = since.where.get(row);
      return place === undefined ? [] : [{ row, place, text: before[row] }];
    });
    const previous = since.where.get(at - 1);
    const next = since.where.get(at + out);
    const edge = at === 0 || at + out === before.length;
    const fits =
      gone.length === out && (out > 0 || previous !== undefined || next !== undefined || edge);

    for (const group of grouped(gone, (a, b) => b.place === a.place + 1)) {
      group.slice(1).forEach(({ place }) => inside.add(place));
      outs.set(group[0].place, {
        id: `${number}-out-${group[0].row}`,
        kind: 'out',
        rows: group.map(({ text }) => text),
        on: fits && read,
      });
    }

    let place = gone.length ? gone[gone.length - 1].place + 1 : undefined;
    if (place === undefined && previous !== undefined) place = previous + 1;
    place ??= next;
    if (place === undefined && at + out === before.length) place = now.length;
    for (let row = at - 1; place === undefined && row >= 0; row--) {
      const near = since.where.get(row);
      if (near !== undefined) place = near + 1;
    }
    place ??= 0;
    const lines = grouped(
      added.map((text, index) => ({ text, index })),
      () => true
    ).map(
      (group): ChangeLine => ({
        id: `${number}-in-${group[0].index}`,
        kind: 'in',
        rows: group.map(({ text }) => text),
        on: fits,
      })
    );
    ins.set(place, [...(ins.get(place) ?? []), ...lines]);
  });

  const lines: ChangeLine[] = [];
  for (let place = 0; place <= now.length; place++) {
    lines.push(...(ins.get(place) ?? []));
    if (place === now.length || inside.has(place)) continue;
    lines.push(
      outs.get(place) ?? { id: `same-${place}`, kind: 'same', rows: [now[place]], on: true }
    );
  }
  return lines;
}

/** El texto que queda con lo elegido. */
export const chosenText = (lines: ChangeLine[], on: (line: ChangeLine) => boolean): string =>
  lines
    .filter(line => line.kind === 'same' || (line.kind === 'in') === on(line))
    .flatMap(({ rows }) => rows)
    .join('\n');
