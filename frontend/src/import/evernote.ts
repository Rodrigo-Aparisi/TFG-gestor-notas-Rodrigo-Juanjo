import { digest } from './finish';
import { htmlToText } from './html';
import { imageFromBase64, refusal } from './media';
import { DraftNote, LeftOut, MAX_IMAGE_BYTES, MAX_NOTE_BYTES, SourceImage } from './types';

const CHUNK = 1024 * 1024;

interface Range {
  from: number;
  to: number;
}
/** Dónde está una nota en el archivo y dónde sus adjuntos, que pueden pesar mucho. */
interface NoteRange extends Range {
  data: Range[];
  cut: boolean;
}

/**
 * Busca marcas en el archivo sin tenerlo entero en memoria. Lee cada byte como una letra: las marcas
 * son inglés corriente y así las posiciones son las del archivo.
 */
class Scanner {
  private text = '';
  private base = 0;
  private at = 0;
  private readonly decoder = new TextDecoder('windows-1252');

  constructor(private readonly file: Blob) {}

  /** La primera de estas marcas a partir de aquí, y se coloca detrás de ella. */
  async next(marks: string[]): Promise<{ mark: string; from: number; to: number } | undefined> {
    for (;;) {
      let found: { mark: string; index: number } | undefined;
      for (const mark of marks) {
        const index = this.text.indexOf(mark, this.at);
        if (index >= 0 && (!found || index < found.index)) found = { mark, index };
      }
      if (found) {
        this.at = found.index + found.mark.length;
        return { mark: found.mark, from: this.base + found.index, to: this.base + this.at };
      }
      const end = this.base + this.text.length;
      if (end >= this.file.size) return undefined;
      // Una marca puede quedar partida entre dos trozos.
      const keep = Math.max(this.at, this.text.length - 16);
      const more = await this.file.slice(end, end + CHUNK).arrayBuffer();
      this.text = this.text.slice(keep) + this.decoder.decode(more);
      this.base += keep;
      this.at = 0;
    }
  }
}

async function* notesIn(file: Blob): AsyncGenerator<NoteRange> {
  const scanner = new Scanner(file);
  for (;;) {
    const start = await scanner.next(['<note>']);
    if (!start) return;
    const note: NoteRange = { from: start.from, to: file.size, data: [], cut: true };
    for (;;) {
      const found = await scanner.next(['</note>', '<![CDATA[', '<data']);
      if (!found) break;
      if (found.mark === '</note>') {
        note.to = found.to;
        note.cut = false;
        break;
      }
      // Dentro del texto de la nota esas marcas no significan nada.
      if (found.mark === '<![CDATA[') {
        if (!(await scanner.next([']]>']))) break;
        continue;
      }
      const open = await scanner.next(['>']);
      const close = open && (await scanner.next(['</data>']));
      if (!open || !close) break;
      note.data.push({ from: open.to, to: close.from });
    }
    yield note;
    if (note.cut) return;
  }
}

/** La nota sin el contenido de sus adjuntos. */
function withoutData(file: Blob, { from, to, data }: NoteRange): Blob {
  const pieces: Blob[] = [];
  let at = from;
  for (const range of data) {
    pieces.push(file.slice(at, range.from));
    at = range.to;
  }
  return new Blob([...pieces, file.slice(at, to)]);
}

const child = (element: Element | undefined, name: string): Element | undefined =>
  element && [...element.children].find(({ localName }) => localName === name);
const textOf = (element: Element | undefined, name: string): string =>
  child(element, name)?.textContent?.trim() ?? '';

function date(text: string): Date | undefined {
  const part = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(text)?.slice(1).map(Number);
  return part && new Date(Date.UTC(part[0], part[1] - 1, part[2], part[3], part[4], part[5]));
}

/** Las tareas de Evernote van fuera del texto, agrupadas por el sitio que ocupan en él. */
function tasksOf(note: Element): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  const weight = (task: Element) => textOf(task, 'sortWeight');
  const tasks = [...note.children].filter(({ localName }) => localName === 'task');
  tasks.sort((a, b) => (weight(a) < weight(b) ? -1 : weight(a) > weight(b) ? 1 : 0));
  for (const task of tasks) {
    const due = date(textOf(task, 'dueDate'))?.toLocaleDateString('es-ES', { dateStyle: 'long' });
    const done = textOf(task, 'taskStatus') === 'completed' ? 'x' : ' ';
    const line = `- [${done}] ${textOf(task, 'title')}${due ? ` (vence el ${due})` : ''}`;
    const group = textOf(task, 'taskGroupNoteLevelID');
    groups.set(group, [...(groups.get(group) ?? []), line]);
  }
  return groups;
}

function resourcesOf(note: Element, file: Blob, data: Range[]) {
  const images: SourceImage[] = [];
  const leftOut: LeftOut[] = [];
  let next = 0;
  let seen = 0;
  for (const resource of note.children) {
    if (resource.localName !== 'resource') continue;
    const range = child(resource, 'data') && data[next++];
    const type = textOf(resource, 'mime');
    const image = /^image\//i.test(type);
    if (image) seen++;
    const name =
      textOf(child(resource, 'resource-attributes'), 'file-name') ||
      (image ? 'Imagen' : 'Un adjunto');
    const bytes = range ? ((range.to - range.from) * 3) / 4 : 0;
    const reason =
      refusal(type) ??
      (!bytes
        ? 'no viene en el archivo'
        : // Los saltos de línea del base64 pesan un poco: el límite exacto se mira al enviarla.
          bytes > MAX_IMAGE_BYTES * 1.1
          ? 'es demasiado grande'
          : undefined);
    if (reason) leftOut.push({ name, reason });
    else if (range) images.push(imageFromBase64(name, file.slice(range.from, range.to)));
  }
  return { images, leftOut, seen };
}

/** Las imágenes que el texto nombra, una vez cada una. */
function imagesNamed(content: string): number {
  const hashes = new Set<string>();
  for (const [media] of content.matchAll(/<en-media\b[^>]*>/g))
    if (/type="image\//i.test(media)) hashes.add(/hash="([^"]*)"/i.exec(media)?.[1] ?? '');
  return hashes.size;
}

/**
 * En XML cualquier elemento vacío puede cerrarse solo; en HTML se tragaría lo que le sigue. Los que
 * en HTML nunca llevan nada dentro se quedan como están: `<br></br>` serían dos.
 */
const closed = (xml: string) =>
  xml.replace(
    /<(?!(?:br|hr|img|area|base|col|embed|input|link|meta|source|track|wbr)\b)([a-z][\w:-]*)((?:[^"'<>]|"[^"<]*"|'[^'<]*')*)\/>/gi,
    '<$1$2></$1>'
  );

async function draftOf(note: Element, file: Blob, data: Range[]): Promise<DraftNote> {
  const content = textOf(note, 'content');
  const tasks = tasksOf(note);
  let secrets = 0;
  const { text, images, leftOut } = htmlToText(closed(content), {
    replace(element) {
      if (element.localName === 'en-crypt') {
        secrets++;
        return ['[Texto cifrado en Evernote]'];
      }
      const css = element.getAttribute('style') ?? '';
      if (!/--en-task-group:\s*true/i.test(css)) return undefined;
      const group = /--en-id:\s*([\w-]+)/i.exec(css)?.[1] ?? '';
      const lines = tasks.get(group);
      if (!lines) return undefined;
      tasks.delete(group);
      return lines;
    },
  });
  const resources = resourcesOf(note, file, data);
  leftOut.push(...resources.leftOut);
  for (let i = resources.seen; i < imagesNamed(content); i++)
    leftOut.push({ name: 'Imagen', reason: 'no viene en el archivo' });
  for (let i = 0; i < secrets; i++)
    leftOut.push({ name: 'Un texto cifrado', reason: 'solo se puede abrir en Evernote' });

  const attributes = child(note, 'note-attributes');
  if (textOf(attributes, 'reminder-time') && !textOf(attributes, 'reminder-done-time'))
    leftOut.push({ name: 'Su recordatorio', reason: 'los recordatorios no se traen' });
  const tags = [...note.children]
    .filter(({ localName }) => localName === 'tag')
    .map(tag => tag.textContent?.trim() ?? '')
    .filter(Boolean);
  const source = textOf(attributes, 'source-url');
  const title = textOf(note, 'title');
  return {
    // Evernote no da un id, y varias notas pueden ser del mismo segundo. El contenido nombra cada
    // imagen por su huella, así que otra imagen también es otra nota.
    key: `${textOf(note, 'created') || 'sin fecha'}:${await digest(`${title}\0${content}`)}`,
    title,
    // Las tareas cuyo sitio no aparece en el texto van al final.
    text: [text, [...tasks.values()].flat().join('\n')].filter(Boolean).join('\n\n'),
    tail: [
      tags.length ? `Etiquetas: ${tags.join(', ')}` : '',
      /^https?:/i.test(source) ? `Origen: ${source}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    labels: tags,
    pinned: false,
    trashed: false,
    created: date(textOf(note, 'created')),
    updated: date(textOf(note, 'updated')),
    images: [...images, ...resources.images],
    leftOut,
  };
}

/** Lee lo que exporta Evernote (`.enex`): un XML con todas las notas, que puede pesar mucho. */
export async function readEvernote(
  file: Blob
): Promise<{ drafts: DraftNote[]; leftOut: LeftOut[] }> {
  const drafts: DraftNote[] = [];
  const leftOut: LeftOut[] = [];
  for await (const range of notesIn(file)) {
    const xml = withoutData(file, range);
    const skip = async (reason: string) => {
      const title = /<title>([^<]*)/.exec(await xml.slice(0, 4096).text())?.[1].trim();
      leftOut.push({ name: title || 'Sin título', reason });
    };
    if (range.cut) {
      await skip('el archivo termina a mitad de esta nota');
      continue;
    }
    if (xml.size > MAX_NOTE_BYTES) {
      await skip('es demasiado grande');
      continue;
    }
    try {
      const parsed = new DOMParser().parseFromString(await xml.text(), 'application/xml');
      if (parsed.querySelector('parsererror')) throw new Error('XML');
      drafts.push(await draftOf(parsed.documentElement, file, range.data));
    } catch {
      await skip('está dañada y no se puede leer');
    }
  }
  return { drafts, leftOut };
}
