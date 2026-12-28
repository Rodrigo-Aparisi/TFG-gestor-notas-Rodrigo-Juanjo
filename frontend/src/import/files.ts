import { baseName, extension } from './media';
import { EntryError, LeftOut, MAX_IMAGE_BYTES, SourceImage } from './types';
import { cleanPath, ZipEntry } from './zip';

/** Los archivos del zip por su ruta, y cuáles se han usado ya. */
export class ZipFiles {
  private readonly byPath = new Map<string, ZipEntry[]>();
  private readonly used = new Set<ZipEntry>();

  constructor(readonly entries: ZipEntry[]) {
    for (const entry of entries) {
      const same = this.byPath.get(entry.path);
      if (same) same.push(entry);
      else this.byPath.set(entry.path, [entry]);
    }
  }

  /** Lo que hay en esa ruta: lo de la parte de la nota o, si ahí no está, lo distinto de las demás. */
  private at(from: ZipEntry, path: string): ZipEntry[] {
    const all = this.byPath.get(cleanPath(`${from.path}/../${path}`)) ?? [];
    const own = all.find(entry => entry.part === from.part);
    if (own) return [own];
    return all.filter((entry, i) => all.findIndex(e => e.identity === entry.identity) === i);
  }

  /** El archivo que nombra una nota, desde la carpeta de esa nota. Si podría ser más de uno, ninguno. */
  find(from: ZipEntry, path: string): ZipEntry | undefined {
    const found = this.at(from, path);
    if (found.length !== 1) return undefined;
    this.used.add(found[0]);
    return found[0];
  }

  /** Otras partes traen archivos distintos con esa ruta. */
  repeated(from: ZipEntry, path: string): boolean {
    return this.at(from, path).length > 1;
  }

  use(entry: ZipEntry | undefined) {
    if (entry) this.used.add(entry);
  }

  /** Lo que nadie ha usado y no es ruido del sistema. */
  unused(): ZipEntry[] {
    return this.entries.filter(
      entry => !this.used.has(entry) && !/(^|\/)(__MACOSX\/|\.DS_Store$)/.test(entry.path)
    );
  }
}

export const imageFrom = (entry: ZipEntry): SourceImage => ({
  name: baseName(entry.path),
  identity: async () => entry.identity,
  read: () => entry.read(MAX_IMAGE_BYTES),
});

export const ofType = (entries: ZipEntry[], type: string) =>
  entries.filter(entry => extension(entry.path).toLowerCase() === type);

/** El texto de un archivo; si no se puede leer, queda apuntado y no hay texto. */
export async function readText(
  entry: ZipEntry,
  max: number,
  leftOut: LeftOut[]
): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await entry.read(max));
  } catch (e) {
    if (!(e instanceof EntryError)) throw e;
    leftOut.push({ name: entry.path, reason: e.message });
    return undefined;
  }
}
