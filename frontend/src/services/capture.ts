import { Note } from '../types';
import { noteService } from './api';
import { attachments } from './attachments';
import { phone } from './offline/phone';
import { sameSession } from './sessionLifecycle';

/** Lo que llega de fuera: pegado, compartido desde otra app o escrito deprisa. */
export interface Captured {
  /** Si se repite con el mismo id, no se guarda dos veces. */
  id?: string;
  title?: string;
  text?: string;
  url?: string;
  files?: Blob[];
}

const TITLE = 200;
const CONTENT = 50_000;
export const PHOTOS = 10;

const LINK = /^https?:\/\/\S+$/i;
const PHOTO_TITLE = /^Fotos? del \d{1,2} de \p{L}+$/u;
const hostOf = (link: string): string => {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** Un título que ha puesto Olympus, no la persona: no dice nada que no esté ya en la nota. */
export const isAutoTitle = (title: string, content: string): boolean =>
  content.trim()
    ? !!title && LINK.test(content.trim()) && title === hostOf(content.trim())
    : PHOTO_TITLE.test(title);

/** El texto de la nota: qué era el título y qué era el contenido de lo recibido. */
export function compose({ title = '', text = '', url = '', files = [] }: Captured, now: Date) {
  const words = text.trim();
  const link = url.trim() || (LINK.test(words) ? words : '');
  const body =
    link && !words.includes(link) ? [words, link].filter(Boolean).join('\n') : words || link;
  let name = title.trim().replace(/\s+/g, ' ');
  if (!name && link && body === link) name = hostOf(link);
  if (!name && !body && files.length) {
    const day = now.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
    name = `${files.length === 1 ? 'Foto' : 'Fotos'} del ${day}`;
  }
  // Muchas apps mandan lo mismo como título y como texto.
  if (name === body) return { title: '', content: body };
  if (name.length <= TITLE) return { title: name, content: body };
  return { title: '', content: [name, body].filter(Boolean).join('\n') };
}

const KNOWN = ['image/png', 'image/jpeg', 'image/webp'];
const BYTES = 10 * 1024 * 1024;
const PIXELS = 24_000_000;
const SIDE = 8192;
/** Al reducir se deja bastante por debajo del tope: en un teléfono se ve igual y sube antes. */
const REDUCED = 4000;

export class PhotoError extends Error {}

/** Deja una foto como la admite el servidor. Si ya vale, no se toca. */
export async function fitPhoto(photo: Blob): Promise<Blob> {
  const known = KNOWN.includes(photo.type);
  if (typeof createImageBitmap !== 'function') return photo;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(photo);
  } catch {
    if (known) return photo;
    throw new PhotoError('Este dispositivo no sabe abrir esa foto');
  }
  try {
    const { width, height } = bitmap;
    const side = Math.max(width, height);
    if (known && photo.size <= BYTES && width * height <= PIXELS && side <= SIDE) return photo;
    const scale = Math.min(1, REDUCED / side);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const paint = canvas.getContext('2d');
    if (!paint) throw new PhotoError('No se pudo preparar la foto');
    // JPEG no tiene transparencia: sin esto, lo transparente saldría negro.
    paint.fillStyle = '#fff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.9));
    if (!small) throw new PhotoError('No se pudo preparar la foto');
    return small;
  } finally {
    bitmap.close();
  }
}

/** El id de cada trozo sale del primero, para que repetirlo tampoco duplique los demás. */
const nth = (id: string, index: number): string => {
  if (!index) return id;
  const tail = (parseInt(id.slice(-6), 16) + index) % 0x1000000;
  return id.slice(0, -6) + tail.toString(16).padStart(6, '0');
};

/**
 * La única puerta de entrada a la bandeja. Con copia en el teléfono se guarda aquí, haya conexión o
 * no, y sube solo; sin copia va directo al servidor. Lo que no cabe en una nota sigue en otra.
 */
export async function receive(captured: Captured, now = new Date()): Promise<Note[]> {
  const check = sameSession();
  const id = captured.id ?? crypto.randomUUID();
  const text = compose(captured, now);
  const files = await Promise.all((captured.files ?? []).map(fitPhoto));
  if (!text.title && !text.content && !files.length) return [];
  const parts = Math.max(
    1,
    Math.ceil(text.content.length / CONTENT),
    Math.ceil(files.length / PHOTOS)
  );
  const { store, sync } = await phone.ready();
  // Preparar las fotos tarda: si mientras ha entrado otra cuenta, esto no es suyo.
  check();
  const saved: Note[] = [];
  for (let part = 0; part < parts; part++) {
    const own = nth(id, part);
    const words = {
      title: text.title,
      content: text.content.slice(part * CONTENT, (part + 1) * CONTENT),
    };
    const photos = files.slice(part * PHOTOS, (part + 1) * PHOTOS);
    if (store) {
      const local = photos.map((blob, index) => ({ id: nth(own, 256 * (index + 1)), blob }));
      await store.capture(own, words, local);
      const note = store.note(own);
      if (note) saved.push(note);
    } else {
      // Las fotos van antes: la nota nace con ellas o no nace.
      const attachmentIds: string[] = [];
      for (const photo of photos) {
        check();
        attachmentIds.push((await attachments.upload({ kind: 'personal' }, photo)).id);
      }
      check();
      const { note } = await noteService.createNote({
        id: own,
        ...words,
        inbox: true,
        ...(attachmentIds.length && { attachmentIds }),
      });
      saved.push(note);
    }
  }
  void sync?.request();
  return saved;
}

/** Lo que hay copiado, o nada si está vacío o no se deja leer. */
export async function readClipboard(): Promise<Captured | undefined> {
  const board = navigator.clipboard;
  try {
    if (!board?.read) {
      const text = await board?.readText();
      return text?.trim() ? { text } : undefined;
    }
    const items = await board.read();
    const files: Blob[] = [];
    const texts: string[] = [];
    for (const item of items) {
      // Una foto copiada de una página trae también su dirección en HTML: interesa la foto.
      const image = item.types.find(type => type.startsWith('image/'));
      if (image) files.push(await item.getType(image));
      else if (item.types.includes('text/plain'))
        texts.push(await (await item.getType('text/plain')).text());
    }
    const text = texts.join('\n');
    return text.trim() || files.length ? { text, files } : undefined;
  } catch {
    return undefined;
  }
}
