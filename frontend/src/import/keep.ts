import { imageFrom, ofType, readText, ZipFiles } from './files';
import { htmlToText } from './html';
import { baseName, refusal } from './media';
import { DraftNote, LeftOut, MAX_NOTE_BYTES, SourceImage } from './types';
import { ZipEntry } from './zip';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Google cambia el nombre de las carpetas según el idioma: una nota se conoce por lo que lleva. */
const isNote = (value: unknown): value is Json =>
  isObject(value) &&
  ('createdTimestampUsec' in value || 'userEditedTimestampUsec' in value) &&
  ['title', 'textContent', 'listContent', 'attachments'].some(field => field in value);

const date = (usec: unknown): Date | undefined =>
  typeof usec === 'number' && usec > 0 ? new Date(usec / 1000) : undefined;

/** El HTML da la negrita y los títulos, pero solo vale si dice lo mismo que el texto. */
function withLook(plain: string, html: unknown): string {
  if (!text(html)) return plain;
  const rich = htmlToText(text(html)).text;
  const letters = (value: string) => value.replace(/[\s*#]/g, '');
  return letters(rich) === letters(plain) ? rich : plain;
}

const item = (entry: Json) =>
  `- [${entry.isChecked === true ? 'x' : ' '}] ` +
  // Un punto de la lista es una sola línea.
  withLook(text(entry.text), entry.textHtml).replace(/\s*\n\s*/g, ' ');

function links(annotations: unknown, written: string): string[] {
  return objects(annotations).flatMap(({ url, title }) =>
    text(url) && !written.includes(text(url))
      ? [text(title).trim() ? `${text(title).trim()} (${text(url)})` : text(url)]
      : []
  );
}

function attachments(json: Json, entry: ZipEntry, files: ZipFiles) {
  const images: SourceImage[] = [];
  const leftOut: LeftOut[] = [];
  for (const attachment of objects(json.attachments)) {
    const path = text(attachment.filePath);
    const stem = path.replace(/\.[^.]*$/, '');
    // Google escribe «.jpeg» en la nota y guarda «.jpg» en el zip.
    const found = [path, `${stem}.jpg`, `${stem}.jpeg`, `${stem}.png`]
      .map(name => files.find(entry, name))
      .find(Boolean);
    const reason =
      refusal(text(attachment.mimetype)) ?? (found ? undefined : 'no viene en el archivo');
    if (reason) leftOut.push({ name: baseName(path) || 'Un adjunto', reason });
    else if (found) images.push(imageFrom(found));
  }
  return { images, leftOut };
}

function draftOf(json: Json, entry: ZipEntry, files: ZipFiles): DraftNote {
  const body = [
    withLook(text(json.textContent), json.textContentHtml),
    objects(json.listContent).map(item).join('\n'),
  ]
    .filter(piece => piece.trim())
    .join('\n');
  const saved = links(json.annotations, body).join('\n');
  const labels = objects(json.labels)
    .map(label => text(label.name).trim())
    .filter(Boolean);
  const created = json.createdTimestampUsec ?? json.userEditedTimestampUsec;
  return {
    key: String(created).slice(0, 100),
    title: text(json.title),
    text: [body, saved].filter(Boolean).join('\n\n'),
    tail: labels.length ? `Etiquetas: ${labels.join(', ')}` : '',
    labels,
    pinned: json.isPinned === true,
    trashed: json.isTrashed === true,
    created: date(json.createdTimestampUsec),
    updated: date(json.userEditedTimestampUsec),
    file: baseName(entry.path),
    ...attachments(json, entry, files),
  };
}

/** Lee la exportación de Keep (Google Takeout): un `.json` por nota. */
export async function readKeep(
  files: ZipFiles
): Promise<{ drafts: DraftNote[]; leftOut: LeftOut[] }> {
  const drafts: DraftNote[] = [];
  const leftOut: LeftOut[] = [];
  for (const entry of ofType(files.entries, 'json')) {
    files.use(entry);
    const written = await readText(entry, MAX_NOTE_BYTES, leftOut);
    if (written === undefined) continue;
    let json: unknown;
    try {
      json = JSON.parse(written);
    } catch {
      leftOut.push({ name: entry.path, reason: 'está dañada y no se puede leer' });
      continue;
    }
    if (!isNote(json)) {
      leftOut.push({ name: entry.path, reason: 'no es una nota' });
      continue;
    }
    drafts.push(draftOf(json, entry, files));
    // La misma nota, repetida como página web.
    files.find(entry, baseName(entry.path).replace(/json$/i, 'html'));
  }
  const rest = files.unused().map(({ path }) => ({ name: path, reason: 'no es una nota' }));
  return { drafts, leftOut: [...leftOut, ...rest] };
}
