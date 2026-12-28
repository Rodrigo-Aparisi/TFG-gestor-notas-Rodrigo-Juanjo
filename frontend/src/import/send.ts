import { isAxiosError } from 'axios';
import { imports } from '../services/imports';
import { sessionVersion } from '../services/sessionLifecycle';
import { sessionClosedError, tokenStore } from '../services/tokenStore';
import { getErrorCode, getErrorStatus } from '../utils/errorMessages';
import { EntryError, LeftOut, NotePart, ReadFile, ReadyNote, SourceImage } from './types';

const BATCH_NOTES = 50;
/** El servidor admite 1 MB por envío. */
const BATCH_BYTES = 500_000;
const WAITS = [1, 2, 4, 8, 16];
const IMAGE_WAITS = [1, 2, 4];
const MAX_WAIT = 60;

const LATER = 'no se ha podido guardar; trae el mismo archivo más tarde para ponerla';
const NOT_AN_IMAGE = 'no es una imagen que se pueda leer';
const NO_ROOM = 'no te queda sitio para más imágenes';

export interface Progress {
  notes: number;
  /** Las que han entrado esta vez. */
  fresh: number;
  images: number;
}
export interface Sent {
  folderId: number;
  /** Las que están ahora por esta importación; `fresh`, las que han entrado esta vez. */
  notes: number;
  fresh: number;
  /** Las que ya había traído otra importación. No se tocan. */
  already: number;
  images: number;
  leftOut: (LeftOut & { note: string })[];
}

function pause(seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, seconds * 1000);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/** Un corte de conexión, un servidor ocupado o el llavero del iPhone cerrado: repetir es seguro y suele bastar. */
function isPassing(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status !== undefined) return [408, 429, 502, 503, 504].includes(status);
  return (
    isAxiosError(error) &&
    ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT', 'KEYCHAIN'].includes(error.code ?? '')
  );
}

function askedWait(error: unknown): number {
  const headers = isAxiosError(error) ? error.response?.headers : undefined;
  const seconds = Number(headers?.['retry-after']);
  return seconds > 0 ? Math.min(seconds, MAX_WAIT) : 0;
}

/** El tipo, por cómo empieza: el nombre del archivo puede mentir. */
function imageType(bytes: Uint8Array): string | undefined {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (/^GIF8[79]a/.test(start)) return 'image/gif';
  if (/^RIFF[^]{4}WEBP/.test(start)) return 'image/webp';
  return undefined;
}

/** Por qué se queda fuera una imagen, o nada si el fallo no es cosa de ella. */
function imageRefusal(error: unknown): string | undefined {
  if (error instanceof EntryError) return error.message;
  const status = getErrorStatus(error);
  switch (getErrorCode(error)) {
    case 'ATTACHMENT_FORMAT':
      return NOT_AN_IMAGE;
    case 'ATTACHMENT_LIMIT':
      return status === 413 ? 'es demasiado grande' : 'su nota ya no admite más imágenes';
    case 'ATTACHMENT_QUOTA':
      return NO_ROOM;
    case 'ATTACHMENT_DENIED':
      return 'su nota ya no está';
    case 'ATTACHMENT_TEMPORARY':
    case 'ATTACHMENT_EXPIRED':
    case 'IMPORT_IMAGE_FAILED':
    case 'INTERNAL_ERROR':
      return LATER;
    default:
      return status === 413 ? 'es demasiado grande' : undefined;
  }
}

/** En grupos que caben en un envío. */
function* batches(notes: ReadyNote[]) {
  const encoder = new TextEncoder();
  let batch: { part: NotePart; note: string }[] = [];
  let bytes = 0;
  for (const { parts, name } of notes)
    for (const part of parts) {
      const size = encoder.encode(JSON.stringify(part)).length;
      if (batch.length && (batch.length === BATCH_NOTES || bytes + size > BATCH_BYTES)) {
        yield batch;
        batch = [];
        bytes = 0;
      }
      batch.push({ part, note: name });
      bytes += size;
    }
  if (batch.length) yield batch;
}

/**
 * Envía las notas elegidas, cada grupo con sus imágenes. Si se corta, repetir con el mismo archivo
 * sigue donde estaba: el servidor reconoce lo que ya tiene.
 */
export async function sendNotes(
  file: Pick<ReadFile, 'source' | 'fingerprint' | 'notes'> & { folder: string },
  { signal, onProgress }: { signal: AbortSignal; onProgress: (progress: Progress) => void }
): Promise<Sent> {
  const { source, fingerprint, folder, notes } = file;
  const epoch = tokenStore.epoch();
  const version = sessionVersion();

  async function request<T>(run: () => Promise<T>, waits = WAITS): Promise<T> {
    for (let turn = 0; ; turn++) {
      if (signal.aborted) throw signal.reason;
      // Con otra cuenta abierta, estas notas no son suyas.
      if (epoch !== tokenStore.epoch() || version !== sessionVersion()) throw sessionClosedError();
      try {
        return await run();
      } catch (error) {
        if (signal.aborted || !isPassing(error) || turn >= waits.length) throw error;
        await pause(Math.max(waits[turn], askedWait(error)), signal);
      }
    }
  }

  const { id, folderId } = await request(() =>
    imports.open({ source, folder, fingerprint }, signal)
  );
  const sent: Sent = { folderId, notes: 0, fresh: 0, already: 0, images: 0, leftOut: [] };
  let done = 0;
  let full = false;
  const report = () => onProgress({ notes: done, fresh: sent.fresh, images: sent.images });

  async function sendImage(image: SourceImage, noteId: string, place: number, note: string) {
    const leave = (reason: string) => sent.leftOut.push({ note, name: image.name, reason });
    if (full) return leave(NO_ROOM);
    try {
      const bytes = await image.read();
      const type = imageType(bytes);
      if (!type) return leave(NOT_AN_IMAGE);
      const blob = new Blob([bytes as BlobPart], { type });
      const state = await request(
        () => imports.image({ id, noteId, place }, blob, signal),
        IMAGE_WAITS
      );
      if (state === 'attached') sent.images += 1;
      report();
    } catch (error) {
      const reason = imageRefusal(error);
      if (!reason || signal.aborted) throw error;
      full = getErrorCode(error) === 'ATTACHMENT_QUOTA';
      leave(reason);
    }
  }

  for (const batch of batches(notes)) {
    const saved = await request(() =>
      imports.notes(
        id,
        batch.map(({ part }) => part),
        signal
      )
    );
    const states = new Map(saved.map(one => [one.key, one]));
    done += batch.length;
    for (const { state } of saved) {
      if (state === 'exists') sent.already += 1;
      else sent.notes += 1;
      if (state === 'new') sent.fresh += 1;
    }
    report();
    for (const { part, note } of batch) {
      const mine = states.get(part.key);
      if (!mine || mine.state === 'exists') continue;
      for (const [place, image] of part.images.entries())
        await sendImage(image, mine.id, place, note);
    }
  }
  return sent;
}
