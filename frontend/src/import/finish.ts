import {
  DraftNote,
  ImportFileError,
  ImportSource,
  LeftOut,
  MAX_NOTES,
  NotePart,
  ReadFile,
  ReadyNote,
  SourceImage,
} from './types';

const MAX_TITLE = 200;
const MAX_CONTENT = 50_000;
const MAX_IMAGES = 10;

/** Una huella corta y estable de un texto. */
export async function digest(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash, 0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** La huella de unas imágenes y de su orden. De una en una: pueden pesar mucho. */
async function digestOf(images: SourceImage[]): Promise<string> {
  const all: string[] = [];
  for (const image of images) all.push(await image.identity());
  return all.length ? digest(all.join('\0')) : '';
}

/** Sin partir por la mitad un emoji. */
const cutAt = (text: string, max: number) =>
  /[\uD800-\uDBFF]/.test(text[max - 1] ?? '') && text.length > max ? max - 1 : max;
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, cutAt(text, max)) : text;

/** El texto en trozos que caben en una nota. Juntos vuelven a ser el texto. */
function split(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_CONTENT) {
    const line = rest.lastIndexOf('\n', MAX_CONTENT - 1) + 1;
    // Una línea que obligue a dejar la nota medio vacía no merece la pena.
    const end = line > MAX_CONTENT / 2 ? line : cutAt(rest, MAX_CONTENT);
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...parts, rest];
}

/** El nombre con el que se habla de una nota: su título, o cómo empieza. */
export const nameOf = ({ title, text, file }: Pick<DraftNote, 'title' | 'text' | 'file'>): string =>
  clip(title.replace(/\s+/g, ' ').trim() || text.trim().split('\n')[0] || file || 'Sin título', 80);

function partsOf(draft: DraftNote, key: string): NotePart[] {
  const full = draft.title.trim();
  const title = clip(full.replace(/\s+/g, ' '), MAX_TITLE);
  const text = [full.length > MAX_TITLE ? full : '', draft.text.trimEnd(), draft.tail]
    .filter(piece => piece.trim())
    .join('\n\n');
  const texts = split(text);
  const count = Math.max(texts.length, Math.ceil(draft.images.length / MAX_IMAGES));
  const now = new Date();
  // Sin fecha, o con una que aún no ha llegado, vale la de hoy.
  const known = (date?: Date) => (date && date.getTime() >= 0 && date <= now ? date : undefined);
  const created = known(draft.created) ?? known(draft.updated) ?? now;
  const updated = known(draft.updated) ?? created;
  return Array.from({ length: count }, (_, i) => {
    const order = count > 1 ? ` (${i + 1} de ${count})` : '';
    return {
      key: i ? `${key}/${i + 1}` : key,
      title: (clip(title, MAX_TITLE - order.length) + order).trim(),
      content: texts[i] ?? '',
      pinned: draft.pinned,
      created: created.toISOString(),
      updated: (updated < created ? created : updated).toISOString(),
      images: draft.images.slice(i * MAX_IMAGES, (i + 1) * MAX_IMAGES),
    };
  });
}

/** Ajusta lo leído a lo que cabe en Olympus, sin cortar nada en silencio. */
export async function finish(
  source: ImportSource,
  drafts: DraftNote[],
  fileLeftOut: LeftOut[]
): Promise<ReadFile> {
  if (drafts.length > MAX_NOTES)
    throw new ImportFileError(
      `El archivo trae más de ${MAX_NOTES} notas. Expórtalas en varias partes.`
    );
  const leftOut = [...fileLeftOut];
  const groups = new Map<string, { draft: DraftNote; print: string; images: string }[]>();
  const kept = new Map<DraftNote, string>();
  for (const original of drafts) {
    const clean = (text: string) => text.replace(/\0/g, '');
    const draft = {
      ...original,
      title: clean(original.title),
      text: clean(original.text),
      tail: clean(original.tail),
    };
    if (!draft.title.trim() && !draft.text.trim() && !draft.images.length) {
      leftOut.push({ name: nameOf(draft), reason: 'estaba vacía' }, ...draft.leftOut);
      continue;
    }
    const print = await digest(`${draft.title}\0${draft.text}`);
    const same = groups.get(draft.key) ?? [];
    const images = await digestOf(draft.images);
    if (same.some(other => other.print === print && other.images === images)) {
      leftOut.push({ name: nameOf(draft), reason: 'estaba repetida' }, ...draft.leftOut);
      continue;
    }
    kept.set(draft, images);
    groups.set(draft.key, [...same, { draft, print, images }]);
  }

  // Con la misma clave, la primera por su huella se la queda: no depende del orden del archivo.
  const keys = new Map<DraftNote, string>();
  for (const [key, same] of groups) {
    const order = (note: (typeof same)[number]) => note.print + note.images;
    same.sort((a, b) => (order(a) < order(b) ? -1 : 1));
    for (const [i, { draft, print, images }] of same.entries()) {
      // Las imágenes solo entran en la clave si el texto no basta: así cambia lo menos posible.
      const own = print === same[i - 1]?.print ? await digest(`${print}\0${images}`) : print;
      keys.set(draft, i ? `${key}:${own}` : key);
    }
  }
  const notes: ReadyNote[] = [...kept.keys()].map(draft => ({
    name: nameOf(draft),
    trashed: draft.trashed,
    labels: draft.labels ?? [],
    parts: partsOf(draft, keys.get(draft) ?? draft.key),
    leftOut: draft.leftOut,
  }));
  return {
    source,
    // Con todas las notas, también las de la papelera: marcar o no una opción no la cambia. Y con
    // sus imágenes, que el servidor reconoce por su puesto en la nota.
    fingerprint: await digest(
      [source, ...[...keys].map(([draft, key]) => `${key}\0${kept.get(draft)}`).sort()].join('\0')
    ),
    notes,
    leftOut,
  };
}
