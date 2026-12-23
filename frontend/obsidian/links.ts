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

/** Qué archivo enseña una imagen del texto. Si hay duda, ninguno. */
export class PictureIndex {
  private readonly exact: Set<string>;
  private readonly byKey = new Map<string, string[]>();
  private readonly byName = new Map<string, string[]>();

  constructor(paths: string[]) {
    this.exact = new Set(paths);
    for (const path of paths) {
      const key = pathKey(path);
      const name = key.slice(key.lastIndexOf('/') + 1);
      this.byKey.set(key, [...(this.byKey.get(key) ?? []), path]);
      this.byName.set(name, [...(this.byName.get(name) ?? []), path]);
    }
  }

  find(target: string, notePath: string): string | undefined {
    const folder = notePath.includes('/') ? notePath.slice(0, notePath.lastIndexOf('/')) : '';
    const beside = target.startsWith('/') ? undefined : inVault(`${folder}/${target}`);
    const fromRoot = /^\.\.?\//.test(target) ? undefined : inVault(target);
    const there = new Set(
      [beside, fromRoot].flatMap(path =>
        path === undefined
          ? []
          : this.exact.has(path)
            ? [path]
            : (this.byKey.get(pathKey(path)) ?? [])
      )
    );
    if (there.size || fromRoot === undefined) {
      return there.size === 1 ? [...there][0] : undefined;
    }
    // Obsidian también las encuentra por el nombre, o por el final de la ruta.
    const end = `/${pathKey(fromRoot)}`;
    const named = (this.byName.get(end.slice(end.lastIndexOf('/') + 1)) ?? []).filter(path =>
      `/${pathKey(path)}`.endsWith(end)
    );
    return named.length === 1 ? named[0] : undefined;
  }
}

/** Sin `.` ni `..`; nada, si se sale de la bóveda. */
function inVault(path: string): string | undefined {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') {
      if (!parts.pop()) {
        return undefined;
      }
    } else if (part && part !== '.') {
      parts.push(part);
    }
  }
  return parts.join('/');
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
