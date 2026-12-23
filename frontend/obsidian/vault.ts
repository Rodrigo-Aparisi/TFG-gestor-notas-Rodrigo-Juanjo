import { createHash, randomUUID } from 'node:crypto';
import { constants, Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { FileParts, IMAGES_FOLDER, PICTURE, readParts } from './file';

export const MARK = '.olympus-boveda';
const MAX_PICTURE = 10 * 1024 * 1024;
const TEMP = /^\.olympus-[0-9a-f-]+\.tmp$/;
/** Discos de red o tarjetas que no saben enlazar archivos. */
const NO_LINK = ['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK', 'EINVAL'];

export interface VaultFile extends FileParts {
  /** Desde la raíz de la bóveda, siempre con `/`. */
  path: string;
  text: string;
  hash: string;
  changedAt: number;
}
export interface Scan {
  files: VaultFile[];
  /** Los nombres de la carpeta de las imágenes que bajan. */
  images: Set<string>;
  /** Las rutas de todas las imágenes de la bóveda, también las de la persona. */
  pictures: string[];
  /** Enlaces simbólicos y archivos que no son texto: están ahí, pero no se leen ni se tocan. */
  skipped: string[];
}
export interface Mark {
  id: string;
  counter: number;
}

export const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;
export const hashOf = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
/** Iguales aquí son el mismo archivo donde no se distinguen las mayúsculas. */
export const pathKey = (text: string): string => text.normalize('NFC').toLowerCase().toUpperCase();

async function writeSynced(file: string, data: string | Buffer, mode?: number) {
  const handle = await fs.open(file, 'wx', mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Escribe entero o nada, aunque se corte la luz. */
export async function writeWhole(file: string, data: string, mode?: number): Promise<void> {
  const temp = path.join(path.dirname(file), `.olympus-${randomUUID()}.tmp`);
  try {
    await writeSynced(temp, data, mode);
    await fs.rename(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}

/** Por lo que hay dentro: el nombre puede mentir. */
function pictureType(bytes: Buffer): string | undefined {
  const head = bytes.toString('latin1', 0, 12);
  if (head.startsWith('\x89PNG\r\n\x1a\n')) {
    return 'image/png';
  }
  if (head.startsWith('\xff\xd8\xff')) {
    return 'image/jpeg';
  }
  if (/^GIF8[79]a/.test(head)) {
    return 'image/gif';
  }
  return /^RIFF[^]{4}WEBP/.test(head) ? 'image/webp' : undefined;
}

export class Vault {
  constructor(readonly root: string) {}

  /** La ruta de verdad. Nunca fuera de la bóveda ni a través de un enlace simbólico. */
  private async inside(relative: string, makeFolders = false): Promise<string> {
    const parts = relative.split('/');
    if (parts.some(p => !p || p === '.' || p === '..' || p.includes('\\') || p.includes('\0'))) {
      throw new Error('Ruta fuera de la bóveda');
    }
    let at = this.root;
    for (const part of parts.slice(0, -1)) {
      at = path.join(at, part);
      if (makeFolders) {
        await fs.mkdir(at).catch(error => {
          if (codeOf(error) !== 'EEXIST') {
            throw error;
          }
        });
      }
      if (!(await fs.lstat(at)).isDirectory()) {
        throw new Error('Una carpeta de la bóveda es un enlace a otro sitio');
      }
    }
    return path.join(at, parts[parts.length - 1]);
  }

  async exists(relative: string): Promise<boolean> {
    try {
      await fs.lstat(path.join(this.root, relative));
      return true;
    } catch (error) {
      if (codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR') {
        return false;
      }
      throw error;
    }
  }

  async readMark(): Promise<Mark | undefined> {
    try {
      const mark = JSON.parse(await fs.readFile(path.join(this.root, MARK), 'utf8')) as Mark;
      return typeof mark.id === 'string' && Number.isInteger(mark.counter) ? mark : undefined;
    } catch (error) {
      if (codeOf(error) === 'ENOENT' || error instanceof SyntaxError) {
        return undefined;
      }
      throw error;
    }
  }

  writeMark(mark: Mark): Promise<void> {
    return writeWhole(path.join(this.root, MARK), JSON.stringify(mark) + '\n');
  }

  /** Si un archivo no se puede leer, falla entero: uno que falta parecería borrado. */
  async scan(): Promise<Scan> {
    const found: Scan = { files: [], images: new Set(), pictures: [], skipped: [] };
    const walk = async (folder: string) => {
      const entries: Dirent[] = await fs.readdir(path.join(this.root, folder), {
        withFileTypes: true,
      });
      for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const relative = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.name.startsWith('.')) {
          if (TEMP.test(entry.name) && entry.isFile()) {
            await fs.rm(path.join(this.root, relative), { force: true });
          }
        } else if (entry.isSymbolicLink()) {
          found.skipped.push(relative);
        } else if (entry.isDirectory()) {
          await walk(relative);
        } else if (/\.md$/i.test(entry.name)) {
          await this.readInto(found, relative);
        } else if (entry.isFile()) {
          if (folder.normalize('NFC') === IMAGES_FOLDER) {
            found.images.add(entry.name);
          }
          if (PICTURE.test(entry.name)) {
            found.pictures.push(relative);
          }
        }
      }
    };
    await walk('');
    return found;
  }

  private async readInto(found: Scan, relative: string) {
    const full = path.join(this.root, relative);
    const { mtimeMs } = await fs.stat(full);
    const bytes = await fs.readFile(full);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      found.skipped.push(relative);
      return;
    }
    const hash = hashOf(bytes);
    found.files.push({ path: relative, text, hash, changedAt: mtimeMs, ...readParts(text) });
  }

  /** Qué versión de una imagen es, sin leerla. */
  async pictureStamp(relative: string): Promise<{ stamp: string; changedAt: number } | undefined> {
    try {
      const { size, mtimeMs } = await fs.lstat(await this.inside(relative));
      return { stamp: `${relative}|${size}|${mtimeMs}`, changedAt: mtimeMs };
    } catch {
      return undefined;
    }
  }

  /** Una imagen de la persona, o por qué no puede subir. Nunca un archivo de fuera de la bóveda. */
  async readPicture(relative: string): Promise<{ bytes: Buffer; type: string } | { why: string }> {
    const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = constants;
    let handle: fs.FileHandle | undefined;
    try {
      const full = await this.inside(relative);
      handle = await fs.open(full, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      const info = await handle.stat();
      // La ruta de lo que se ha abierto de verdad: entre medias pueden haber cambiado una carpeta.
      // Solo Linux sabe decirla; en los demás se mira la ruta, y ese instante queda sin cubrir.
      const linux = process.platform === 'linux';
      const opened = linux ? fs.readlink(`/proc/self/fd/${handle.fd}`) : fs.realpath(full);
      const [real, root] = await Promise.all([opened, fs.realpath(this.root)]);
      const there = await fs.stat(real);
      const same = there.dev === info.dev && there.ino === info.ino;
      if (!info.isFile() || !same || !real.startsWith(path.join(root, path.sep))) {
        return { why: 'está fuera de la bóveda' };
      }
      if (info.size > MAX_PICTURE) {
        return { why: 'pesa más de 10 MB' };
      }
      const bytes = await handle.readFile();
      const type = pictureType(bytes);
      return type ? { bytes, type } : { why: 'no es PNG, JPEG, WebP ni GIF' };
    } catch {
      return { why: 'no se puede leer' };
    } finally {
      await handle?.close();
    }
  }

  private async unchanged(full: string, hash: string): Promise<boolean> {
    try {
      return hashOf(await fs.readFile(full)) === hash;
    } catch (error) {
      if (codeOf(error) === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  /** Da a un archivo otro nombre sin pisar nunca lo que haya. `false` si el sitio está cogido. */
  private async place(from: string, to: string): Promise<boolean> {
    try {
      await fs.link(from, to);
    } catch (error) {
      if (codeOf(error) === 'EEXIST') {
        return false;
      }
      if (!NO_LINK.includes(codeOf(error) ?? '')) {
        throw error;
      }
      try {
        await fs.copyFile(from, to, constants.COPYFILE_EXCL);
      } catch (copyError) {
        if (codeOf(copyError) === 'EEXIST') {
          return false;
        }
        throw copyError;
      }
    }
    await fs.rm(from);
    return true;
  }

  async create(relative: string, data: string | Buffer): Promise<boolean> {
    const full = await this.inside(relative, true);
    const temp = path.join(path.dirname(full), `.olympus-${randomUUID()}.tmp`);
    try {
      await writeSynced(temp, data);
      return await this.place(temp, full);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }

  /** `false`, sin tocar nada, si el archivo ya no es el que se leyó. */
  async replace(relative: string, hash: string, text: string): Promise<boolean> {
    const full = await this.inside(relative);
    const temp = path.join(path.dirname(full), `.olympus-${randomUUID()}.tmp`);
    try {
      await writeSynced(temp, text, (await fs.stat(full)).mode);
      if (!(await this.unchanged(full, hash))) {
        return false;
      }
      await fs.rename(temp, full);
      return true;
    } catch (error) {
      if (codeOf(error) === 'ENOENT') {
        return false;
      }
      throw error;
    } finally {
      await fs.rm(temp, { force: true });
    }
  }

  async move(from: string, to: string): Promise<boolean> {
    const source = await this.inside(from);
    const target = await this.inside(to, true);
    if (await this.place(source, target)) {
      return true;
    }
    // Donde no se distinguen mayúsculas, el destino ocupado puede ser el mismo archivo.
    if (pathKey(from) !== pathKey(to)) {
      return false;
    }
    const [one, other] = await Promise.all([fs.lstat(source), fs.lstat(target)]);
    if (one.dev !== other.dev || one.ino !== other.ino) {
      return false;
    }
    await fs.rename(source, target);
    return true;
  }

  /** A la papelera de Obsidian, que está dentro de la bóveda. */
  async trash(relative: string, hash: string): Promise<boolean> {
    if (!(await this.unchanged(await this.inside(relative), hash))) {
      return false;
    }
    const name = relative.split('/').pop()!.replace(/\.md$/i, '');
    for (let n = 1; ; n++) {
      if (await this.move(relative, `.trash/${name}${n === 1 ? '' : ` ${n}`}.md`)) {
        return true;
      }
    }
  }

  /** Quita una carpeta si se ha quedado vacía. */
  async dropEmpty(relative: string): Promise<void> {
    await fs.rmdir(path.join(this.root, relative)).catch(() => undefined);
  }
}
