/** Nombres de archivo que valen en Windows, macOS, Linux, Android y como enlace de Obsidian. */
const FORBIDDEN = /[\\/:*?"<>|#^[\]\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
const RESERVED = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;
/** Un nombre de archivo admite 255 bytes: sobra sitio para el número de los repetidos y la extensión. */
const MAX_BYTES = 100;

/** Un texto cualquiera como nombre de archivo o carpeta: nunca vacío, ni oculto, ni una ruta. */
export function safeName(text: string, fallback: string): string {
  let name = '';
  for (const letter of text.normalize('NFC').replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim()) {
    if (Buffer.byteLength(name + letter) > MAX_BYTES) {
      break;
    }
    name += letter;
  }
  name = name.replace(/^[. ]+|[. ]+$/g, '');
  if (!name) {
    return fallback;
  }
  return RESERVED.test(name) ? `_${name}` : name;
}

/** Reparte rutas sin repetir ninguna, tampoco donde «Casa» y «casa» son el mismo archivo. */
export class PathBook {
  private readonly taken = new Set<string>();
  private readonly next = new Map<string, number>();

  /** La ruta libre para ese nombre en esa carpeta: con « (2)» y siguientes si ya está cogida. */
  take(folder: string, name: string, extension = ''): string {
    const base = folder ? `${folder}/${name}` : name;
    // Pasar por mayúsculas junta también las letras con dos minúsculas, como «σ» y «ς».
    const key = (path: string) => path.normalize('NFC').toLowerCase().toUpperCase();
    const first = key(base + extension);
    for (let n = this.next.get(first) ?? 1; ; n++) {
      const path = (n === 1 ? base : `${base} (${n})`) + extension;
      if (!this.taken.has(key(path))) {
        this.taken.add(key(path));
        this.next.set(first, n + 1);
        return path;
      }
    }
  }
}
