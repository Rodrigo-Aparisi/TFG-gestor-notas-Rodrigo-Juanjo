import { isNativeApp } from './nativeApp';

export interface Shared {
  id: string;
  at: number;
  title: string;
  text: string;
  url: string;
  /** Cuántas fotos lleva. */
  photos: number;
  /** La persona lo ha compartido de verdad: puede guardarse solo. */
  accepted?: boolean;
  /** La cuenta que lo intentó guardar. No puede acabar en la bandeja de otra. */
  account?: string;
  /** Ya no se guarda: solo queda acabar de borrar sus fotos. */
  dropped?: boolean;
}

/** Dónde espera lo compartido hasta que está en la bandeja. */
interface SharedBox {
  available(): boolean;
  records(): Promise<Shared[]>;
  read(id: string): Promise<Shared | undefined>;
  photos(record: Shared): Promise<Blob[]>;
  write(record: Shared): Promise<unknown>;
  drop(id: string): Promise<void>;
  clear(): Promise<unknown>;
  /** De quién es el teléfono, para quien guarda fuera de la web. */
  owner(account: string): void;
}

const CACHE = 'olympus-shared';
/** Solo para leer: abrir una caché la crea, y borrar la copia no debe dejar nada en el teléfono. */
const stored = async () => ((await caches.has(CACHE)) ? caches.open(CACHE) : undefined);
const place = (id: string, photo?: number) =>
  `/shared/${encodeURIComponent(id)}${photo === undefined ? '' : `/${photo}`}`;

/** En el navegador: una caché que llena el worker (`sw/worker.js`). La foto n está en `/shared/<id>/<n>`. */
const cacheBox: SharedBox = {
  available: () => 'caches' in window,
  async records() {
    const cache = await stored();
    if (!cache) return [];
    const records: Shared[] = [];
    for (const { url } of await cache.keys()) {
      if (!/^\/shared\/[^/]+$/.test(new URL(url).pathname)) continue;
      const found = await cache.match(url);
      if (found) records.push(await found.json());
    }
    return records;
  },
  read: async id => (await (await stored())?.match(place(id)))?.json(),
  async photos({ id, photos }) {
    const cache = await stored();
    if (!cache) return [];
    const found = await Promise.all(
      Array.from({ length: photos }, async (_, index) =>
        (await cache.match(place(id, index)))?.blob()
      )
    );
    return found.filter(photo => !!photo);
  },
  write: async record =>
    (await caches.open(CACHE)).put(place(record.id), new Response(JSON.stringify(record))),
  async drop(id) {
    const cache = await stored();
    if (!cache) return;
    for (const { url } of await cache.keys())
      if (new URL(url).pathname.startsWith(`${place(id)}/`)) await cache.delete(url);
    // El registro, lo último: ya dice que se está borrando (`shared.drop`).
    await cache.delete(place(id));
  },
  clear: () => caches.delete(CACHE),
  owner: () => undefined,
};

type Bridge = {
  convertFileSrc(path: string): string;
  nativePromise<T>(plugin: string, method: string, options: object): Promise<T>;
};
const bridge = () => (globalThis as unknown as { Capacitor: Bridge }).Capacitor;
const call = <T = void>(method: string, options: object = {}) =>
  bridge().nativePromise<T>('SharedInbox', method, options);
/** Cada cosa compartida, tal como la escribió la extensión, y dónde está cada foto suya. */
const items = async () =>
  (await call<{ items: { record: string; photos: string[] }[] }>('list')).items.map(
    ({ record, photos }) => ({ record: JSON.parse(record) as Shared, photos })
  );

/** En el iPhone: la carpeta que la app comparte con su extensión (`ios/App/Compartir`). */
const nativeBox: SharedBox = {
  available: () => true,
  records: async () => (await items()).map(({ record }) => record),
  read: async id => (await nativeBox.records()).find(record => record.id === id),
  async photos({ id }) {
    const paths = (await items()).find(({ record }) => record.id === id)?.photos ?? [];
    return Promise.all(
      paths.map(async path => {
        const response = await fetch(bridge().convertFileSrc(path));
        // Falta una foto: mejor que siga esperando que guardarlo a medias y borrar el resto.
        if (!response.ok) throw new Error('No se ha podido leer una foto compartida');
        return response.blob();
      })
    );
  },
  write: record => call('write', { id: record.id, record: JSON.stringify(record) }),
  drop: id => call('drop', { id }),
  clear: () => call('clear'),
  owner: account => void call('owner', { account }).catch(() => undefined),
};

export const sharedBox = (): SharedBox => (isNativeApp() ? nativeBox : cacheBox);
