import { randomUUID } from 'node:crypto';
import { Api, ListedNote, Refused } from './api';
import {
  Image,
  imageFile,
  IMAGES_FOLDER,
  PictureMemory,
  pictureTarget,
  pictureTokens,
  readPictures,
  withoutImages,
} from './file';
import { PictureIndex } from './links';
import { Entry, Rejected, Upload } from './state';
import { hashOf, pathKey, Vault, VaultFile } from './vault';

const MINUTE = 60_000;
/** Las demás, en la próxima pasada: los textos no esperan a que suba un álbum entero. */
const MAX_AT_ONCE = 50;

export interface PictureItem {
  id: string;
  entry?: Entry;
  file?: VaultFile;
  /** Las que han subido y el texto de Olympus todavía no lleva: cómo están escritas y su id. */
  found?: Map<string, string>;
}
interface Work {
  vault: Vault;
  api: Api;
  index: PictureIndex;
  now: number;
  simulate: boolean;
  /** Ni la nota ni la imagen se tocan si acaban de cambiar. */
  isRecent(changedAt: number): boolean;
  save(item: PictureItem, change: Partial<Entry>): Promise<void>;
  problem(path: string, why: string): void;
  later(): void;
  uploaded(): void;
}

/** Cómo están escritas las imágenes apuntadas en `body`, leído desde donde está ahora el archivo. */
export const knownPictures = (
  entry: Entry,
  index: PictureIndex,
  path: string,
  body = ''
): [string, string][] => {
  const kept: [string, string][] = [];
  const shown = new Map<string, string>();
  for (const [token, id] of entry.pictures ?? []) {
    const target = pictureTarget(token)!;
    const was = index.find(target, entry.path);
    const is = index.find(target, path);
    // Escrita igual, pero en el sitio nuevo de la nota enseña otro archivo: es otra imagen.
    if (was === undefined || is === undefined || was === is) {
      kept.push([token, id]);
    }
    if (was !== undefined && entry.images.some(image => image.id === id)) {
      shown.set(was, id);
    }
  }
  // Y al revés: escrita de otra forma, pero el mismo archivo, es la misma.
  const written = new Set(kept.map(([token]) => token));
  for (const token of pictureTokens(body)) {
    const id = shown.get(index.find(pictureTarget(token)!, path) ?? '');
    if (id && !written.has(token)) {
      kept.push([token, id]);
    }
  }
  return kept;
};

export const pictureMemory = (
  entry: Entry,
  index: PictureIndex,
  path: string,
  body: string
): PictureMemory => ({
  content: entry.content,
  images: entry.images,
  pictures: knownPictures(entry, index, path, body),
  waiting: entry.waiting ?? pictureTokens(entry.content),
});

/** La imagen de la nota que el programa bajó a ese archivo. */
const copyAt = (path: string, images: Image[]): string | undefined =>
  images.find(image => pathKey(`${IMAGES_FOLDER}/${imageFile(image)}`) === pathKey(path))?.id;

/** Las copias que bajó el programa, como quiera que esté escrita su ruta. */
export const copiesIn = (
  body: string,
  images: Image[],
  index: PictureIndex,
  notePath: string
): [string, string][] =>
  pictureTokens(body).flatMap((token): [string, string][] => {
    const path = index.find(pictureTarget(token)!, notePath);
    const id = path === undefined ? undefined : copyAt(path, images);
    return id ? [[token, id]] : [];
  });

/** Sube las imágenes que hay en el texto de las notas ya conocidas. */
export async function uploadPictures(
  targets: { item: PictureItem; note: ListedNote }[],
  work: Work
): Promise<void> {
  const { vault, api, index, now } = work;
  let left = MAX_AT_ONCE;

  for (const { item, note } of targets) {
    const entry = item.entry!;
    const file = item.file!;
    const body = withoutImages(file.body);
    const { waiting } = readPictures(body, pictureMemory(entry, index, file.path, body));
    if (!waiting.length) {
      continue;
    }
    const found = new Map<string, string>();
    let rejected = (entry.rejected ?? []).filter(r => r.until > now);
    let uploads = entry.uploads ?? [];
    let waits = false;
    let present: Set<string> | undefined;
    const isPresent = async (id: string) => {
      if (!present) {
        const known = entry.rev === note.rev ? entry : (await api.read([item.id]))[0];
        present = new Set(known?.images.map(image => image.id));
      }
      return present.has(id);
    };
    const remember = async (upload: Upload, step?: Upload['step']) => {
      const others = uploads.filter(u => u.id !== upload.id);
      uploads = step ? [...others, { ...upload, step }] : others;
      await work.save(item, { uploads });
    };

    for (const token of waiting) {
      const target = pictureTarget(token)!;
      const say = (why: string) => work.problem(file.path, `la imagen ${target} ${why}`);
      const path = index.find(target, file.path);
      if (!path) {
        say('no está en la bóveda, o hay varias con ese nombre');
        continue;
      }
      const copy = copyAt(path, entry.images);
      if (copy && (await isPresent(copy))) {
        found.set(token, copy);
        continue;
      }
      const version = await vault.pictureStamp(path);
      if (!version || work.isRecent(version.changedAt)) {
        waits = true;
        continue;
      }
      const { stamp } = version;
      const reject = (why: string, minutes: number) => {
        const refusal: Rejected = { stamp, why, until: now + minutes * MINUTE };
        rejected = [...rejected, refusal];
        say(why);
      };
      const refused = rejected.find(r => r.stamp === stamp);
      if (refused) {
        say(refused.why);
        continue;
      }
      if (!left && !uploads.some(u => u.step === 'done')) {
        waits = true;
        continue;
      }
      const picture = await vault.readPicture(path);
      if ('why' in picture) {
        reject(picture.why, 60);
        continue;
      }
      const hash = hashOf(picture.bytes);
      // Si ya estuvo en el texto y la han quitado de la nota, ponerla otra vez es subirla otra vez.
      let upload: Upload | undefined;
      for (const one of uploads.filter(u => u.hash === hash)) {
        upload ??= one.step !== 'placed' || (await isPresent(one.id)) ? one : undefined;
      }
      if (!upload || upload.step === 'sending') {
        if (!left) {
          waits = true;
          continue;
        }
        left--;
        upload ??= { hash, id: randomUUID(), step: 'sending' };
        // Primero se apunta: si se corta, la próxima vez va con el mismo id y no se repite.
        await remember(upload, 'sending');
        try {
          if (!work.simulate) {
            await api.upload(item.id, upload.id, picture.bytes, picture.type);
          }
        } catch (error) {
          if (!(error instanceof Refused)) {
            throw error;
          }
          const { status, code } = error;
          if (status === 0) {
            left = 0;
            reject(error.message, 10);
          } else if (status === 429 || status >= 500) {
            left = 0;
            waits = true;
          } else if (status === 404) {
            waits = true;
          } else {
            await remember(upload);
            if (code === 'IMAGE_ID_TAKEN' || code === 'ATTACHMENT_EXPIRED') {
              waits = true;
            } else {
              reject(whyNot(error), status === 409 && code === 'ATTACHMENT_LIMIT' ? 10 : 60);
            }
          }
          continue;
        }
        await remember(upload, 'done');
        work.uploaded();
      }
      found.set(token, upload.id);
    }

    if (JSON.stringify(rejected) !== JSON.stringify(entry.rejected ?? [])) {
      await work.save(item, { rejected });
    }
    if (found.size) {
      item.found = found;
    }
    if (waits) {
      work.later();
    }
  }
}

function whyNot({ status, code, message }: Refused): string {
  if (status === 413) {
    return 'pesa más de 10 MB';
  }
  if (code === 'ATTACHMENT_LIMIT') {
    return 'no cabe: la nota ya tiene 10 imágenes';
  }
  return code === 'ATTACHMENT_QUOTA'
    ? 'no cabe: no queda espacio en Olympus'
    : `no ha subido: ${message}`;
}
