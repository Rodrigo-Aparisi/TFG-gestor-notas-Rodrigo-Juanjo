import { imageFrom, ofType, readText, ZipFiles } from './files';
import { baseName, extension, refusal } from './media';
import { DraftNote, LeftOut, MAX_NOTE_BYTES, SourceImage } from './types';
import { ZipEntry } from './zip';

/** Notion pone 32 letras y números detrás del nombre de cada página y de cada carpeta. */
const ID = /(?:^|\s)([0-9a-f]{32})$/i;
const LINK = /(!?)\[([^[\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

const decode = (path: string): string => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/** Dónde estaba la página, sin los identificadores ni la carpeta de la exportación. */
const placeOf = (path: string): string =>
  path
    .split('/')
    .slice(0, -1)
    .filter(folder => !/^Export(Block)?-[0-9a-f-]+$/i.test(folder))
    .map(folder => folder.replace(ID, '').trim())
    .filter(Boolean)
    .join(' / ');

function draftOf(written: string, entry: ZipEntry, files: ZipFiles): DraftNote {
  const images: SourceImage[] = [];
  const leftOut: LeftOut[] = [];

  /** Las páginas y archivos de la exportación se quedan en su nombre; las direcciones de internet, tal cual. */
  const link = (whole: string, bang: string, label: string, target: string): string => {
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) return whole;
    const path = decode(target);
    const repeated = files.repeated(entry, path);
    // Repetido no es que falte: probar con el nombre sin descifrar podría traer otra foto.
    const found = files.find(entry, path) ?? (repeated ? undefined : files.find(entry, target));
    const type = extension(path).toLowerCase();
    if (type === 'md' || type === 'csv') return label;
    if (!bang && !found) return whole;
    const missing = repeated
      ? 'está repetido en varias partes y no se sabe cuál es'
      : 'no viene en el archivo';
    const reason = refusal(type) ?? (found ? undefined : missing);
    if (reason) leftOut.push({ name: baseName(path), reason });
    else if (found) images.push(imageFrom(found));
    return bang ? '' : label;
  };

  const lines = written.replace(/\r\n?/g, '\n').split('\n');
  const heading = /^# +(.*)$/.exec(lines[0] ?? '')?.[1];
  let code = false;
  const body = (heading === undefined ? lines : lines.slice(1)).flatMap(line => {
    if (/^\s*```/.test(line)) code = !code;
    if (code) return [line];
    // Lo que rodea a un aviso destacado de Notion.
    if (/^\s*<\/?aside>\s*$/.test(line)) return [];
    const changed = line.replace(LINK, link);
    return changed !== line && !changed.trim() ? [] : [changed];
  });

  const name = baseName(entry.path).replace(/\.md$/i, '');
  const place = placeOf(entry.path);
  return {
    key: ID.exec(name)?.[1].toLowerCase() ?? `ruta:${entry.path}`.slice(-150),
    title: heading ?? name.replace(ID, '').trim(),
    text: body.join('\n').trim(),
    tail: place ? `Estaba en: ${place}` : '',
    pinned: false,
    trashed: false,
    created: entry.time,
    updated: entry.time,
    images,
    leftOut,
    file: baseName(entry.path),
  };
}

/** Lee la exportación de Notion en «Markdown y CSV»: un `.md` por página. */
export async function readNotion(
  files: ZipFiles
): Promise<{ drafts: DraftNote[]; leftOut: LeftOut[] }> {
  const drafts: DraftNote[] = [];
  const leftOut: LeftOut[] = [];
  const pages = ofType(files.entries, 'md');
  for (const entry of pages) {
    const written = await readText(entry, MAX_NOTE_BYTES, leftOut);
    if (written !== undefined) drafts.push(draftOf(written, entry, files));
  }
  pages.forEach(page => files.use(page));
  // Una tabla enlazada desde una página cuenta como usada, pero tampoco entra.
  const tables = ofType(files.entries, 'csv');
  tables.forEach(table => files.use(table));
  return {
    drafts,
    leftOut: [
      ...leftOut,
      ...tables.map(({ path }) => ({ name: path, reason: 'sus filas ya vienen como páginas' })),
      ...files.unused().map(({ path }) => ({
        name: path,
        reason: refusal(extension(path)) ?? 'ninguna nota la usa',
      })),
    ],
  };
}
