import { Image, isId } from './file';

export interface ListedNote {
  id: string;
  rev: string;
  file: string;
  folderIds: number[];
}
export interface ListedFolder {
  id: number;
  name: string;
  file: string;
}
export interface Listing {
  account: string;
  scope: 'all' | 'folders';
  folders: ListedFolder[];
  notes: ListedNote[];
  trash: string[];
}
export interface RemoteNote {
  id: string;
  rev: string;
  title: string;
  content: string;
  color: string | null;
  created: string;
  images: Image[];
}
export interface Change {
  rev: string;
  title?: string;
  content?: string;
  move?: { from: number | null; to: number | null };
}
export interface Api {
  list(): Promise<Listing>;
  read(ids: string[]): Promise<RemoteNote[]>;
  create(
    id: string,
    note: { title: string; content: string; folderId: number | null }
  ): Promise<string>;
  change(id: string, change: Change): Promise<string>;
  trash(id: string, rev: string): Promise<void>;
  folder(name: string): Promise<number>;
  image(id: string): Promise<Buffer | undefined>;
  /** Con el mismo id se puede repetir. `removed`: subió, y ya la han quitado en Olympus. */
  upload(note: string, id: string, bytes: Buffer, type: string): Promise<'attached' | 'removed'>;
}

/** Olympus ha dicho que no a una petición concreta. Estado 0: ni siquiera ha llegado. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string
  ) {
    super(message);
  }
}
/** No se puede seguir: se le cuenta a la persona tal cual. */
export class Stop extends Error {}

/** Solo HTTPS: por HTTP la llave viaja a la vista. Menos en el propio ordenador. */
export function serverUrl(text: string): string {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Stop('Esa dirección no es válida. Ejemplo: https://mi-olympus.es');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Stop('La dirección tiene que empezar por https://');
  }
  return url.origin;
}

/** Los nombres vienen de fuera: ninguno puede ser una ruta ni un archivo oculto. */
const safeSegment = (name: unknown): boolean =>
  typeof name === 'string' && !!name && !name.startsWith('.') && !/[\\/\p{Cc}]/u.test(name);
const FORMATS = ['png', 'jpeg', 'webp', 'gif', 'avif'];
const badKey = () =>
  new Stop('La llave no vale o ha caducado. Crea otra en Ajustes y vuelve a preparar.');
const strange = () => new Stop('Olympus ha contestado algo que este programa no entiende.');

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

export function openApi(server: string, key: string): Api {
  let last: { tag: string; listing: Listing } | undefined;

  async function ask(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await fetch(`${server}/api/obsidian${path}`, {
          method,
          // La llave solo va a la dirección guardada: no se sigue ninguna redirección.
          redirect: 'error',
          signal: AbortSignal.timeout(60_000),
          headers: {
            Authorization: `Bearer ${key}`,
            ...(body !== undefined && { 'Content-Type': 'application/json' }),
            ...headers,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        throw new Stop('No se puede hablar con Olympus ahora mismo.');
      }
      if (response.ok || response.status === 304) {
        return response;
      }
      if ((response.status === 429 || response.status === 503) && attempt < 5) {
        await response.body?.cancel();
        const seconds = Number(response.headers.get('retry-after')) || 5 * attempt;
        await wait(Math.min(seconds, 60) * 1000);
        continue;
      }
      const error = ((await response.json().catch(() => ({}))) as { error?: Refused }).error;
      if (response.status === 401) {
        throw badKey();
      }
      if (response.status >= 500 || response.status === 429) {
        throw new Stop('Olympus no puede contestar ahora mismo.');
      }
      throw new Refused(response.status, error?.code, error?.message ?? 'Petición rechazada');
    }
  }
  const json = async <T>(response: Promise<Response>): Promise<T> => {
    const answer = await response;
    try {
      return (await answer.json()) as T;
    } catch {
      throw strange();
    }
  };

  return {
    async list() {
      const answer = await ask(
        'GET',
        '/notes',
        undefined,
        last && {
          'If-None-Match': last.tag,
        }
      );
      if (answer.status === 304 && last) {
        return last.listing;
      }
      const listing = await json<Listing>(Promise.resolve(answer));
      const good =
        ['all', 'folders'].includes(listing.scope) &&
        typeof listing.account === 'string' &&
        Array.isArray(listing.trash) &&
        listing.trash.every(isId) &&
        listing.folders.every(g => Number.isInteger(g.id) && safeSegment(g.file)) &&
        listing.notes.every(n => isId(n.id) && !!n.rev && safeSegment(n.file));
      if (!good) {
        throw strange();
      }
      last = { tag: answer.headers.get('etag') ?? '', listing };
      return listing;
    },
    async read(ids) {
      const { notes } = await json<{ notes: RemoteNote[] }>(ask('POST', '/notes/read', { ids }));
      if (!notes.every(n => n.images.every(i => isId(i.id) && FORMATS.includes(i.format)))) {
        throw strange();
      }
      return notes;
    },
    create: async (id, note) => (await json<{ rev: string }>(ask('PUT', '/notes/' + id, note))).rev,
    change: async (id, change) =>
      (await json<{ rev: string }>(ask('PATCH', '/notes/' + id, change))).rev,
    async trash(id, rev) {
      await ask('POST', `/notes/${id}/trash`, { rev });
    },
    folder: async name => (await json<{ id: number }>(ask('POST', '/folders', { name }))).id,
    async image(id) {
      try {
        return Buffer.from(await (await ask('GET', '/images/' + id)).arrayBuffer());
      } catch (error) {
        if (error instanceof Refused) {
          return undefined;
        }
        throw error;
      }
    },
    /** Sin reintentos ni parar la pasada: una imagen que no sube no frena los textos. */
    async upload(note, id, bytes, type) {
      let response: Response;
      let answer: { state?: string; error?: { code?: string; message?: string } };
      try {
        response = await fetch(`${server}/api/obsidian/notes/${note}/images/${id}`, {
          method: 'PUT',
          redirect: 'error',
          signal: AbortSignal.timeout(60_000),
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': type },
          body: new Uint8Array(bytes),
        });
        answer = await response.json().catch(() => ({}));
      } catch {
        throw new Refused(0, undefined, 'no se ha podido enviar');
      }
      if (response.status === 401) {
        throw badKey();
      }
      if (!response.ok) {
        const { code, message } = answer.error ?? {};
        throw new Refused(response.status, code, message ?? 'Olympus no la ha admitido');
      }
      if (answer.state !== 'attached' && answer.state !== 'removed') {
        throw strange();
      }
      return answer.state;
    },
  };
}
