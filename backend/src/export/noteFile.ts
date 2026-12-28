import { namePeople } from '../tasks/read';
import type { Template } from '../templates/service';

/** Los datos de una nota que van en las propiedades del principio de su archivo. */
export interface NoteProperties {
  id: string;
  title: string;
  color: string | null;
  /** Solo en las que escribió otra persona o son de un grupo. */
  author?: string;
  /** Cuándo la compartieron. De una nota recibida no se dice nada más de su dueño. */
  shared?: Date;
  folders?: string[];
  pinned?: boolean;
  created?: Date;
  updated?: Date;
}

export const LINK = /\[\[([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]\]/gi;
/** El sitio de una imagen adjunta dentro del texto. */
export const IMAGE = /!\[\[img:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]\]/gi;
export const NOT_INCLUDED = 'nota que no está en esta copia';
const EMPTY_NOTE = 'Nota vacía';

/** Las personas por su nombre. De quien no se sabe, "alguien": su nombre no se da por tener su id. */
const people = (text: string, nameOf: (id: string) => string | undefined = () => undefined) =>
  namePeople(text, (id, due) => `@${nameOf(id) ?? 'alguien'}${due ? ` (${due})` : ''}`);

/** El título o, si no tiene, su primera línea con texto. `titleOf` da el título de las que enlaza. */
export function noteName(
  note: { title: string; content: string },
  titleOf: (id: string) => string | undefined
): string {
  const title = note.title.trim();
  if (title) {
    return title;
  }
  for (const line of note.content.split('\n')) {
    const text = namePeople(line, () => '@alguien')
      .replace(IMAGE, '')
      .slice(0, 1000)
      .replace(/^(?:#{1,3}|[ \t]*[-*+•](?:[ \t]+\[[ xX]\])?)(?:[ \t]+|$)/, '')
      .replace(LINK, (_, id: string) => titleOf(id.toLowerCase())?.trim() || 'Nota enlazada')
      .replace(/\*/g, '')
      .trim();
    if (text) {
      return text;
    }
  }
  return EMPTY_NOTE;
}

/** El cuerpo como está guardado, con los enlaces por ruta: así funcionan en Obsidian. */
export const linkedBody = (
  content: string,
  linkOf: (id: string) => { path: string; name: string } | undefined,
  nameOf?: (id: string) => string | undefined
): string =>
  people(content, nameOf).replace(LINK, (_, id: string) => {
    const link = linkOf(id.toLowerCase());
    if (!link) {
      return NOT_INCLUDED;
    }
    const name = link.name.replace(/[[\]|\s\p{Cc}]+/gu, ' ').trim();
    return `[[${link.path.replace(/\.md$/, '')}${name && `|${name}`}]]`;
  });

const upFrom = (path: string) => '../'.repeat(path.split('/').length - 1);

/** El cuerpo con cada imagen en su sitio, y las que no lo tienen. `images` va de id a ruta. */
export function placedImages(
  body: string,
  path: string,
  images: ReadonlyMap<string, string>
): { body: string; rest: string[] } {
  const placed = new Set<string>();
  const text = body.replace(IMAGE, (_, found: string) => {
    const id = found.toLowerCase();
    const image = images.get(id);
    if (!image) {
      return '(imagen quitada)';
    }
    placed.add(id);
    return `![](${upFrom(path)}${encodeURI(image)})`;
  });
  return { body: text, rest: [...images].flatMap(([id, to]) => (placed.has(id) ? [] : [to])) };
}

/** El archivo entero. `body` ya lleva los enlaces y las imágenes con sitio; `images`, las demás: son
 * rutas desde la raíz de la copia. */
export function noteFile(
  note: NoteProperties,
  path: string,
  body: string,
  images: string[]
): string {
  const properties = {
    olympus_id: note.id,
    title: note.title.trim() ? note.title : undefined,
    author: note.author,
    shared: note.shared,
    folders: note.folders,
    color: note.color ?? undefined,
    pinned: note.pinned,
    created: note.created,
    updated: note.updated,
  };
  const pictures = images.map(image => `![](${upFrom(path)}${encodeURI(image)})`).join('\n');
  return `${frontMatter(properties)}${body}${pictures && `\n\n${pictures}`}\n`;
}

/** Una plantilla, con lo que rellena al usarla. Sus huecos quedan como se guardan: `{{fecha}}`. */
export const templateFile = (
  { id, name, title, content, reminder, repeat }: Omit<Template, 'version'>,
  folder: string | undefined
): string =>
  `${frontMatter({
    olympus_template: id,
    name,
    title: title.trim() ? title : undefined,
    folder,
    reminder: reminder ?? undefined,
    repeat: repeat ?? undefined,
  })}${content}\n`;

const frontMatter = (properties: object): string =>
  `---\n${Object.entries(properties)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${yaml(value)}`)
    .join('\n')}\n---\n`;

/** JSON es YAML válido: ningún título puede añadir propiedades. Se escapan además los separadores
 * de línea que YAML 1.1 cuenta como salto y JSON deja tal cual. */
const yaml = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[\u007f-\u009f\u2028\u2029\ufeff]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
  );
