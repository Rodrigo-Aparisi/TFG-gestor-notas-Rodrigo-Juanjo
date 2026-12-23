import { pathKey } from './vault';

/** El título que dice el nombre de un archivo, sin el añadido que distingue a los repetidos. */
export function titleOfPath(path: string, id?: string): string {
  const stem = stemOf(path).normalize('NFC');
  const added = id ? [` (${id.slice(0, 8)})`, ` (${id})`].find(end => stem.endsWith(end)) : '';
  return added ? stem.slice(0, -added.length) : stem;
}
export const stemOf = (path: string): string => path.split('/').pop()!.replace(/\.md$/i, '');
/** La carpeta de Olympus es la primera de la ruta; las de dentro solo existen en la bóveda. */
export const topOf = (path: string): string | undefined =>
  path.includes('/') ? path.slice(0, path.indexOf('/')) : undefined;

/** A qué nota lleva un `[[...]]`, con las reglas de Obsidian. Si hay duda, a ninguna. */
export class LinkIndex {
  private readonly byPath = new Map<string, string | undefined>();
  private readonly byName = new Map<string, string | undefined>();

  /** Un archivo sin nota también cuenta: un enlace a él no puede acabar en otra. */
  constructor(files: Iterable<{ path: string; id?: string }>) {
    for (const { path, id } of files) {
      const name = pathKey(stemOf(path));
      this.byPath.set(pathKey(path.replace(/\.md$/i, '')), id);
      this.byName.set(name, this.byName.has(name) ? undefined : id);
    }
  }

  resolve(target: string): string | undefined {
    const path = target.split('|')[0].replace(/\\$/, '').trim().replace(/\.md$/i, '');
    if (!path || /[#^]/.test(path)) {
      return undefined;
    }
    const key = pathKey(path);
    return this.byPath.has(key) ? this.byPath.get(key) : this.byName.get(key);
  }
}

/** El enlace que se escribe hacia una nota, o nada si su ruta no se puede enlazar. */
export function linkTo(path: string, name: string): string | undefined {
  const target = path.replace(/\.md$/i, '');
  if (/[[\]|#^\r\n]/.test(target)) {
    return undefined;
  }
  const label = name.replace(/[[\]|\s\p{Cc}]+/gu, ' ').trim();
  return label && label !== target ? `${target}|${label}` : target;
}
