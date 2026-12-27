import { digest } from './finish';
import { EntryError, MAX_IMAGE_BYTES, SourceImage } from './types';

const IMAGES = /^(image\/)?(png|jpe?g|gif|webp)$/i;

/** El final del nombre de un archivo, sin el punto. */
export const extension = (path: string): string => /\.([^./]+)$/.exec(path)?.[1] ?? '';
export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** Por qué no se trae un adjunto, según su tipo o su extensión; `undefined` si es una imagen que sí. */
export function refusal(type: string): string | undefined {
  if (IMAGES.test(type)) return undefined;
  if (/^image\/|^(heic|heif|svg|bmp|tiff?|avif)$/i.test(type))
    return 'este tipo de imagen no se admite';
  if (/^audio\/|^(3gp|amr|mp3|m4a|ogg|wav)$/i.test(type)) return 'los audios no se traen';
  return 'los archivos adjuntos no se traen';
}

/** Una imagen escrita en base64 en el propio archivo. Se descifra al enviarla. */
export const imageFromBase64 = (name: string, data: Blob): SourceImage => ({
  name,
  identity: async () => digest((await data.text()).replace(/\s+/g, '')),
  async read() {
    if (data.size > MAX_IMAGE_BYTES * 1.5) throw new EntryError('es demasiado grande');
    let text: string;
    try {
      text = atob((await data.text()).replace(/\s+/g, ''));
    } catch {
      throw new EntryError('está dañada');
    }
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes;
  },
});
