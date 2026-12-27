import toast from 'react-hot-toast';
import type { Note } from '../types';
import { getErrorStatus, getFriendlyErrorMessage } from '../utils/errorMessages';
import { PhotoError, receive } from './capture';
import { installed } from './offline/phone';
import { unanswered } from './offline/phoneSession';
import { sameSession } from './sessionLifecycle';
import { isSessionClosedError } from './tokenStore';

/**
 * Lo que otra app ha compartido con Olympus. El worker (`sw/worker.js`) lo deja en una caché del
 * teléfono y aquí se pasa a la bandeja. No se borra hasta que está guardado, así que aguanta sin
 * conexión, con la sesión caducada y con la app cerrada a medias.
 */
export interface Shared {
  id: string;
  at: number;
  title: string;
  text: string;
  url: string;
  /** Cuántas fotos lleva; cada una está en `/shared/<id>/<n>`. */
  photos: number;
  /** La persona lo ha compartido de verdad: puede guardarse solo. */
  accepted?: boolean;
  /** La cuenta que lo intentó guardar. No puede acabar en la bandeja de otra. */
  account?: string;
  /** Ya no se guarda: solo queda acabar de borrar sus fotos. */
  dropped?: boolean;
}

const CACHE = 'olympus-shared';
/** La última cuenta que ha entrado aquí. Sigue apuntada si caduca la sesión, no si se cierra. */
const OWNER = 'olympus.shared-owner';
const DAY = 24 * 60 * 60_000;
/** Solo para leer: abrir una caché la crea, y borrar la copia no debe dejar nada en el teléfono. */
const stored = async () => ((await caches.has(CACHE)) ? caches.open(CACHE) : undefined);
const place = (id: string, photo?: number) =>
  `/shared/${encodeURIComponent(id)}${photo === undefined ? '' : `/${photo}`}`;

/** Se arregla solo con el tiempo: sin red, el servidor caído o la sesión caducada. */
export const passing = (error: unknown): boolean => {
  if (error instanceof PhotoError) return false;
  if (isSessionClosedError(error) || unanswered(error)) return true;
  const status = getErrorStatus(error);
  return status !== undefined && (status >= 500 || [401, 408, 429].includes(status));
};

const viewing = () =>
  window.location.pathname === '/capture'
    ? new URLSearchParams(window.location.search).get('id')
    : null;

const running = new Map<string, Promise<Note[] | undefined>>();
const told = new Set<string>();

const write = async (record: Shared) =>
  (await caches.open(CACHE)).put(place(record.id), new Response(JSON.stringify(record)));

/** Todo lo que hay, también lo que quedó a medio borrar. */
async function all(): Promise<Shared[]> {
  if (!shared.available()) return [];
  const cache = await stored();
  if (!cache) return [];
  const records: Shared[] = [];
  for (const { url } of await cache.keys()) {
    if (!/^\/shared\/[^/]+$/.test(new URL(url).pathname)) continue;
    const found = await cache.match(url);
    if (found) records.push(await found.json());
  }
  return records.sort((a, b) => a.at - b.at);
}

/** Lo apuntado con ese id, si no se está borrando. */
async function find(id: string): Promise<Shared | undefined> {
  const record: Shared | undefined = await (await (await stored())?.match(place(id)))?.json();
  return record?.dropped ? undefined : record;
}

async function store(id: string, account: string, check: () => void): Promise<Note[] | undefined> {
  const record = await shared.read(id, account);
  if (!record) return undefined;
  await write({ ...record, accepted: true, account });
  const { title, text, url } = record;
  const files = await shared.photos(record);
  check();
  const notes = await receive({ id, title, text, url, files });
  await shared.drop(id);
  return notes;
}

/** Una foto no sirve: se guarda lo demás, si lo hay. Dice si lo había. */
async function withoutPhotos(
  { id, title, text, url }: Shared,
  error: PhotoError,
  check: () => void
) {
  const rest = !!(title || text || url);
  check();
  if (rest) await receive({ id, title, text, url });
  await shared.drop(id);
  toast.error(
    rest
      ? `${error.message}. Se ha guardado lo demás, sin fotos: siguen en tu galería.`
      : `${error.message}. No se ha guardado, pero sigue en tu galería.`
  );
  return rest;
}

export const shared = {
  available: (): boolean => 'caches' in window,

  /** Ha entrado esta cuenta: lo que se comparta desde ahora es suyo. */
  activate(account: string) {
    localStorage.setItem(OWNER, account);
  },

  async list(): Promise<Shared[]> {
    return (await all()).filter(record => !record.dropped);
  },

  /** Lo compartido, si sigue esperando y no es de otra cuenta. */
  async read(id: string, account: string): Promise<Shared | undefined> {
    if (!shared.available()) return undefined;
    const record = await find(id);
    return record?.account && record.account !== account ? undefined : record;
  },

  async photos({ id, photos }: Shared): Promise<Blob[]> {
    const cache = await stored();
    if (!cache) return [];
    const found = await Promise.all(
      Array.from({ length: photos }, async (_, index) =>
        (await cache.match(place(id, index)))?.blob()
      )
    );
    return found.filter(photo => !!photo);
  },

  async accept(id: string): Promise<void> {
    if (!shared.available()) return;
    const record = await find(id);
    if (!record || record.accepted) return;
    // Con la sesión caducada también se sabe de quién es: puede entrar después otra persona.
    const account = record.account ?? localStorage.getItem(OWNER) ?? undefined;
    await write({ ...record, accepted: true, account });
  },

  /** A la bandeja. `undefined` si ya no estaba. La pantalla y `drain` comparten el mismo intento. */
  save(id: string, account: string, check = sameSession()): Promise<Note[] | undefined> {
    const current = running.get(id);
    if (current) return current;
    const job = store(id, account, check).finally(() => running.delete(id));
    running.set(id, job);
    return job;
  },

  async drop(id: string): Promise<void> {
    if (!shared.available()) return;
    const cache = await stored();
    if (!cache) return;
    const record: Shared | undefined = await (await cache.match(place(id)))?.json();
    // El registro se queda hasta el final, sin su texto: si esto se corta, `drain` sabe qué falta.
    if (record && !record.dropped)
      await write({ ...record, title: '', text: '', url: '', dropped: true });
    for (const { url } of await cache.keys())
      if (new URL(url).pathname.startsWith(`${place(id)}/`)) await cache.delete(url);
    await cache.delete(place(id));
  },

  /** Lo que esta cuenta ha compartido y aún no se ha guardado. */
  async waiting(account: string): Promise<Shared[]> {
    return (await shared.list()).filter(
      ({ accepted, account: owner }) => accepted && (!owner || owner === account)
    );
  },

  async clear(): Promise<void> {
    localStorage.removeItem(OWNER);
    if (shared.available()) await caches.delete(CACHE);
  },

  /** Guarda lo que quedó esperando, menos lo que se está viendo. Dice cuántas cosas ha guardado. */
  async drain(account: string): Promise<number> {
    const check = sameSession();
    let saved = 0;
    for (const record of await all()) {
      // Con otra sesión, lo que queda ya no es de quien llamó.
      check();
      const { id, at, accepted, account: owner, dropped } = record;
      if (dropped) {
        await shared.drop(id).catch(() => undefined);
        continue;
      }
      if (id === viewing()) continue;
      if (!accepted) {
        // Nadie dijo que sí: puede haberlo mandado otra web.
        if (Date.now() - at > DAY) await shared.drop(id);
        continue;
      }
      if (owner && owner !== account) continue;
      try {
        const done = await shared.save(id, account, check).then(
          notes => !!notes?.length,
          error => {
            if (error instanceof PhotoError) return withoutPhotos(record, error, check);
            throw error;
          }
        );
        if (done) saved++;
      } catch (error) {
        if (!passing(error) && !told.has(id)) {
          told.add(id);
          toast.error(getFriendlyErrorMessage(error, 'No se ha podido guardar lo compartido'));
        }
      }
    }
    return saved;
  },
};

// Con la app instalada, llegar aquí es haber elegido Olympus en Compartir. En una pestaña normal
// podría haberlo mandado otra web, y la pantalla pregunta antes.
const arrived = viewing();
if (arrived && installed()) void shared.accept(arrived).catch(() => undefined);
