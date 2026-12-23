/** Cómo se escribe una nota de Olympus en un archivo de Obsidian, y cómo se vuelve a leer. */

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** `[[algo]]`, con `!` delante si es un archivo incrustado: esos no se traducen nunca. */
const TOKEN = /(!?)\[\[([^[\]\r\n]+)\]\]/g;
/** Una imagen puesta en el texto: `![[ruta|300]]` o `![texto](ruta "título")`. */
const EMBED =
  /!\[\[([^[\]\r\n]+)\]\]|!\[[^[\]\r\n]*\]\((<[^<>[\]\r\n]+>|(?:[^()\s[\]]|\([^()\s[\]]*\))+)(?:[ \t]+"[^"[\]\r\n]*")?\)/g;
const ONE_EMBED = new RegExp(`^(?:${EMBED.source})$`);
/** Así se guarda en Olympus: el id de una imagen de la nota. */
const MARKED = /^!\[\[img:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]\]$/;
export const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i;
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

const embeds = (text: string): string[] => [...text.matchAll(EMBED)].map(t => t[0]);
const markedId = (token: string): string | undefined => MARKED.exec(token)?.[1];
export const markedIds = (text: string): string[] =>
  embeds(text).flatMap(token => markedId(token) ?? []);

/** El archivo que enseña, si es una imagen de la propia bóveda. */
export function pictureTarget(token: string): string | undefined {
  const [, wiki, link] = ONE_EMBED.exec(token) ?? [];
  let target: string;
  if (wiki !== undefined) {
    target = wiki.split('|')[0].replace(/\\$/, '').split('#')[0].trim();
  } else {
    try {
      target = decodeURIComponent((link ?? '').replace(/^<|>$/g, ''));
    } catch {
      return undefined;
    }
  }
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target) || !PICTURE.test(target) ? undefined : target;
}

/** Las que podrían ser un archivo de la bóveda, tal como están escritas. */
export const pictureTokens = (text: string): string[] =>
  embeds(text).filter(token => pictureTarget(token) !== undefined);

/** La copia que baja el programa lleva el id de su imagen en el nombre. */
function ownPicture(token: string, images: Image[]): string | undefined {
  const parts = pictureTarget(token)?.normalize('NFC').split('/') ?? [];
  const inPlace = parts.length === 1 || (parts.length === 2 && parts[0] === IMAGES_FOLDER);
  return inPlace
    ? images.find(image => imageFile(image) === parts[parts.length - 1])?.id
    : undefined;
}

export interface PictureMemory {
  /** El último texto conocido: una imagen escrita así en él, y que no esperaba, no se toca. */
  content: string;
  /** Las que tiene la nota en Olympus. */
  images: Image[];
  /** Cómo está escrita en el archivo cada imagen del texto, por orden. */
  pictures: [string, string][];
  /** Las que están en el texto y todavía no han subido. */
  waiting: string[];
}

/** Las imágenes del archivo, ya con la marca de Olympus las que han subido. */
export function readPictures(body: string, memory: PictureMemory) {
  const literal = new Set(embeds(memory.content).filter(t => !memory.waiting.includes(t)));
  const remembered = new Map(memory.pictures);
  const pictures: [string, string][] = [];
  const waiting = new Set<string>();
  const content = body.replace(EMBED, token => {
    if (markedId(token) || literal.has(token)) {
      return token;
    }
    const id = remembered.get(token) ?? ownPicture(token, memory.images);
    if (id) {
      pictures.push([token, id]);
      return `![[img:${id}]]`;
    }
    if (pictureTarget(token) !== undefined) {
      waiting.add(token);
    }
    return token;
  });
  return { content, pictures, waiting: [...waiting] };
}

/** Al revés: cada marca, como la escribió la persona o como la copia que baja el programa. */
function writePictures(content: string, images: Image[], old: [string, string][]) {
  const literal = new Set(embeds(content));
  const owner = new Map<string, string>();
  const seen = new Map<string, number>();
  const pictures: [string, string][] = [];
  const body = content.replace(EMBED, token => {
    const id = markedId(token);
    if (!id) {
      return token;
    }
    const mine = old.filter(([, to]) => to === id).map(([written]) => written);
    const turn = seen.get(id) ?? 0;
    seen.set(id, turn + 1);
    const image = images.find(i => i.id === id);
    const written = [
      mine[turn] ?? mine[mine.length - 1],
      image && `![[${IMAGES_FOLDER}/${imageFile(image)}]]`,
    ].find(t => t && !literal.has(t) && (owner.get(t) ?? id) === id);
    if (!written) {
      return token;
    }
    owner.set(written, id);
    pictures.push([written, id]);
    return written;
  });
  return { body, pictures };
}

/** Pone la marca en un texto que todavía tenía la imagen tal como se escribió en Obsidian. */
export const placePictures = (content: string, found: Map<string, string>): string =>
  content.replace(EMBED, token => (found.has(token) ? `![[img:${found.get(token)}]]` : token));

/**
 * Sin nada apuntado, las imágenes del archivo son las del texto de Olympus si van a la par.
 * `proven`: las que se sabe cuáles son. Si una no está en su puesto, el orden no dice nada.
 */
export function pairPictures(
  body: string,
  content: string,
  proven: [string, string][]
): [string, string][] {
  const literal = new Set(embeds(content));
  const tokens = embeds(body).filter(t => pictureTarget(t) !== undefined && !literal.has(t));
  const ids = markedIds(content);
  const pairs = tokens.map((token, n): [string, string] => [token, ids[n]]);
  const owner = new Map([...pairs, ...proven]);
  return tokens.length === ids.length && pairs.every(([token, id]) => owner.get(token) === id)
    ? pairs
    : proven;
}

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
export function toVaultBody(
  content: string,
  linkOf: (id: string) => string | undefined,
  images: Image[] = [],
  oldPictures: [string, string][] = []
) {
  const literal = new Set(plainTokens(content));
  const links = new Map<string, string>();
  const linked = content.replace(TOKEN, (whole, bang: string, inner: string) => {
    const link = bang || !UUID.test(inner) ? undefined : linkOf(inner.toLowerCase());
    if (!link || literal.has(link) || (links.get(link) ?? inner) !== inner) {
      return whole;
    }
    links.set(link, inner);
    return `[[${link}]]`;
  });
  return { ...writePictures(linked, images, oldPictures), links };
}

/** En `content`, un `[[...]]` que ya estaba así no es un enlace. */
export interface LinkMemory extends PictureMemory {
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
  const linked = body.replace(TOKEN, (whole, bang: string, inner: string) => {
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
  return { ...readPictures(linked, memory), links, open: [...open] };
}

export interface FileNote {
  id: string;
  color: string | null;
  created: string;
  /** Las que no están en el texto: van al final. */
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
