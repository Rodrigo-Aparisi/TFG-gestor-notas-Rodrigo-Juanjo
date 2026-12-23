/** Cómo se escribe una nota de Olympus en un archivo de Obsidian, y cómo se vuelve a leer. */

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** `[[algo]]`, con `!` delante si es un archivo incrustado: esos no se traducen nunca. */
const TOKEN = /(!?)\[\[([^[\]\r\n]+)\]\]/g;
const IMAGES_START = '%% olympus-imagenes %%';
const IMAGES_END = '%% fin %%';
export const IMAGES_FOLDER = 'Imágenes';
/** Las propiedades que pone el programa, además de `olympus_id` y `title`. */
export const OUR_EXTRAS = ['folders', 'color', 'created'];

export interface Image {
  id: string;
  format: string;
}
export interface Block {
  key: string;
  text: string;
}
export interface FileParts {
  id?: string;
  title?: string;
  /** Las demás propiedades, tal como están escritas. */
  extras: Block[];
  body: string;
}

export const isId = (text: string): boolean => UUID.test(text);
export const imageFile = (image: Image): string =>
  `${image.id}.${image.format === 'jpeg' ? 'jpg' : image.format}`;

/** Un valor YAML de una línea. Lo que no se entiende no cuenta. */
function scalar(text: string): string | undefined {
  const value = text.trim();
  if (value.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      return typeof parsed === 'string' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  if (value.startsWith("'")) {
    return /^'(?:[^']|'')*'$/.test(value) ? value.slice(1, -1).replaceAll("''", "'") : undefined;
  }
  return !value || /^[[{|>&*!%@`#]/.test(value) ? undefined : value.replace(/\s+#.*$/, '');
}

export function readParts(text: string): FileParts {
  const none: FileParts = { extras: [], body: text };
  const head = /^\uFEFF?---[ \t]*\r?\n((?:[^\r\n]*\r?\n)*?)---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!head) {
    return none;
  }
  const blocks: Block[] = [];
  for (const line of head[1].match(/[^\n]*\n/g) ?? []) {
    const key = /^([^\s#\-[\]{}"'][^:\r\n]*):(?=\s)/.exec(line)?.[1].trim();
    if (key) {
      blocks.push({ key, text: line });
    } else if (blocks.length) {
      blocks[blocks.length - 1].text += line;
    } else if (/^\s*(?:#|$)/.test(line)) {
      blocks.push({ key: '', text: line });
    } else {
      // Dos rayas horizontales con texto en medio, no propiedades.
      return none;
    }
  }
  const value = (key: string) => {
    const block = blocks.find(b => b.key === key);
    return block && scalar(block.text.slice(block.text.indexOf(':') + 1));
  };
  const id = value('olympus_id');
  return {
    id: id && isId(id) ? id.toLowerCase() : undefined,
    title: value('title'),
    extras: blocks.filter(b => b.key !== 'olympus_id' && b.key !== 'title'),
    body: text.slice(head[0].length),
  };
}

/** Quita solo el último bloque de imágenes: el que puso el programa. Lo escrito detrás se queda. */
export function withoutImages(body: string): string {
  const start = body.lastIndexOf(IMAGES_START);
  const end = start < 0 ? -1 : body.indexOf(IMAGES_END, start);
  if (end < 0) {
    return body;
  }
  return (
    body.slice(0, start).replace(/(?:\r\n\r\n|\n\n)$/, '') + body.slice(end + IMAGES_END.length)
  );
}

const plainTokens = (content: string): string[] =>
  [...content.matchAll(TOKEN)].filter(t => !t[1] && !UUID.test(t[2])).map(t => t[2]);

/** Las notas que un texto enlaza con su id a la vista. */
export const linkedIds = (content: string): string[] =>
  [...content.matchAll(TOKEN)].filter(t => !t[1] && UUID.test(t[2])).map(t => t[2].toLowerCase());

/** `links` guarda cada enlace escrito y su nota: así se puede volver al texto exacto. */
export function toVaultBody(content: string, linkOf: (id: string) => string | undefined) {
  const literal = new Set(plainTokens(content));
  const links = new Map<string, string>();
  const body = content.replace(TOKEN, (whole, bang: string, inner: string) => {
    const link = bang || !UUID.test(inner) ? undefined : linkOf(inner.toLowerCase());
    if (!link || literal.has(link) || (links.get(link) ?? inner) !== inner) {
      return whole;
    }
    links.set(link, inner);
    return `[[${link}]]`;
  });
  return { body, links };
}

export interface LinkMemory {
  /** El último texto conocido de la nota: un `[[...]]` que ya estaba así en él no es un enlace. */
  content: string;
  links: Map<string, string>;
  /** Los que se escribieron en Obsidian hacia una nota que aún no existía. */
  open: string[];
}

/** `body` va ya sin las imágenes. */
export function fromVaultBody(
  body: string,
  memory: LinkMemory,
  known: (id: string) => boolean,
  resolve: (target: string) => string | undefined
) {
  const open = new Set<string>();
  const links = new Map<string, string>();
  const literal = new Set(plainTokens(memory.content).filter(t => !memory.open.includes(t)));
  const content = body.replace(TOKEN, (whole, bang: string, inner: string) => {
    if (bang || UUID.test(inner) || literal.has(inner)) {
      return whole;
    }
    // Si la nota enlazada va a la papelera, quien la enlaza no cambia.
    const before = memory.links.get(inner);
    const id = before && known(before.toLowerCase()) ? before : (resolve(inner) ?? before);
    if (!id) {
      open.add(inner);
      return whole;
    }
    links.set(inner, id);
    return `[[${id}]]`;
  });
  return { content, links, open: [...open] };
}

export interface FileNote {
  id: string;
  color: string | null;
  created: string;
  images: Image[];
}

/** El archivo entero. `extras` son las propiedades de la persona; `body`, ya con sus enlaces. */
export function writeFile(
  note: FileNote,
  title: string | undefined,
  folders: string[],
  extras: Block[],
  body: string
): string {
  const taken = new Set(extras.map(b => b.key));
  const ours = {
    olympus_id: note.id,
    title,
    folders: folders.length > 1 ? folders : undefined,
    color: note.color ?? undefined,
    created: note.created,
  };
  const head = Object.entries(ours)
    .filter(([key, value]) => value !== undefined && !taken.has(key))
    .map(([key, value]) => `${key}: ${yaml(value)}\n`)
    .join('');
  const images =
    note.images.length || body.includes(IMAGES_START)
      ? `\n\n${[
          IMAGES_START,
          ...note.images.map(i => `![[${IMAGES_FOLDER}/${imageFile(i)}]]`),
          IMAGES_END,
        ].join('\n')}`
      : '';
  return `---\n${head}${extras.map(b => b.text).join('')}---\n${body}${images}`;
}

/** Lo escrito en Obsidian como archivo nuevo: sin la identidad ni las imágenes de la otra nota. */
export function copyFile(parts: FileParts, keep: string[], title?: string): string {
  const extras = parts.extras.filter(b => !OUR_EXTRAS.includes(b.key) || keep.includes(b.key));
  const body = withoutImages(parts.body);
  const named = title === undefined ? '' : `title: ${yaml(title)}\n`;
  const head = named + extras.map(b => b.text).join('');
  // Con un texto que empieza por rayas hacen falta las propiedades, aunque estén vacías.
  return head || /^\uFEFF?---/.test(body) ? `---\n${head || 'tags:\n'}---\n${body}` : body;
}

/** JSON es YAML válido, salvo unos separadores de línea que hay que escapar. */
const yaml = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[\u007f-\u009f\u2028\u2029\ufeff]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
  );
