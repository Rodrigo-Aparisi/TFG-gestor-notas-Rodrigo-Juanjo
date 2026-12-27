import type { Note, NoteBirth } from '../../types';
import { forgetWords } from './lastWords';

/** Lo último que se sabe del servidor sobre una nota. */
export interface Copy {
  id: string;
  note: Note;
  /** Desde esta versión hasta la de `note`, todos los cambios son de este teléfono. */
  mine: number;
}
export interface Text {
  title: string;
  content: string;
}
/** Lo que falta por subir de una nota: un estado, no una lista de operaciones. */
export interface Pending extends Text {
  id: string;
  /** El servidor aún no la tiene, o no ha confirmado que la tenga. */
  create?: boolean;
  base: Text & { version: number };
  /** Textos enviados sin respuesta: el servidor puede haberlos guardado. */
  sent: Text[];
  /**
   * Lo que escribió antes otra ventana sin haber visto esto: sube primero, cada texto a su versión
   * del historial. Vacío, ya ha subido y falta que lo de aquí no se junte con ello.
   */
  before?: Text[];
  /** Al elegir en un choque, cada texto queda en su propia versión del historial. */
  separate?: boolean;
  /** El texto elegido, que sube después de dejar el de este teléfono en el historial. */
  then?: Text;
  /** La versión del servidor cuando la nota cambió en los dos sitios. */
  other?: Note;
  trash?: boolean;
  /** Se ha pedido tirarla y no se sabe si llegó: para recuperarla hay que decírselo al servidor. */
  trashed?: boolean;
  /** Quien la recibe dejará de verla, y se ha aceptado. */
  confirmShared?: boolean;
  /** Se ha juntado con estas notas: no se tira hasta que el servidor tenga lo suyo en ellas. */
  after?: string[];
  /** El servidor no la acepta: se dice y no se repite hasta que cambie. */
  error?: string;
  /** Carpeta en la que entra al crearse. */
  folder?: string;
  /** Lo que lleva solo al crearse: el día del que es y su recordatorio. */
  born?: NoteBirth;
  /** Si tiene que estar en la bandeja. Sin valor, no hay nada que decir. */
  inbox?: boolean;
  /** La creación ya enviada decía si va en la bandeja. */
  inboxSent?: boolean;
  /** Fotos que esperan en este teléfono, en el orden en que se ven. */
  photos?: string[];
  since: number;
  changed: number;
}
export interface SavedImage {
  /** Su dirección en el servidor. */
  id: string;
  blob: Blob;
}

/** Una foto hecha o recibida aquí que el servidor aún no tiene en su nota. */
export interface SavedPhoto {
  id: string;
  blob: Blob;
  /** Ya está subida con este id y falta ponerla en la nota. */
  attachment?: string;
}

export const STORES = ['notes', 'queue', 'kv', 'images', 'photos'] as const;
type StoreName = (typeof STORES)[number];

const PREFIX = 'olympus-';
const nameOf = (account: string) => PREFIX + account;

export const ask = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open(account: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(nameOf(account), 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      // Quien ya tenía la copia conserva sus notas: solo se crea lo que falte.
      for (const name of STORES)
        if (!db.objectStoreNames.contains(name))
          db.createObjectStore(name, name === 'kv' ? undefined : { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export interface Tx {
  notes: IDBObjectStore;
  queue: IDBObjectStore;
  kv: IDBObjectStore;
  images: IDBObjectStore;
  photos: IDBObjectStore;
}

/** La base de una cuenta en este navegador. */
export class PhoneDb {
  private handle?: Promise<IDBDatabase>;
  private closed = false;
  constructor(readonly account: string) {}

  private connect(): Promise<IDBDatabase> {
    if (this.closed) return Promise.reject(new Error('La copia de este dispositivo está cerrada'));
    if (!this.handle) {
      const handle = open(this.account).then(db => {
        // Otra ventana la está borrando: hay que soltarla para que pueda.
        db.onversionchange = () => this.close();
        db.onclose = () => {
          if (this.handle === handle) this.handle = undefined;
        };
        if (this.closed) db.close();
        return db;
      });
      handle.catch(() => {
        if (this.handle === handle) this.handle = undefined;
      });
      this.handle = handle;
    }
    return this.handle;
  }

  /**
   * Una transacción: todo o nada, y la promesa se cumple cuando ya está en el disco. `work` solo
   * puede esperar a peticiones de la propia transacción.
   */
  async run<T>(
    stores: readonly StoreName[],
    mode: 'readonly' | 'readwrite',
    work: (tx: Tx) => Promise<T>
  ): Promise<T> {
    const once = async () => {
      const db = await this.connect();
      const transaction = db.transaction(stores, mode, { durability: 'strict' });
      const done = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('No se pudo guardar en este dispositivo'));
      });
      done.catch(() => undefined);
      const tx = Object.fromEntries(
        stores.map(name => [name, transaction.objectStore(name)])
      ) as unknown as Tx;
      let result: T;
      try {
        result = await work(tx);
      } catch (error) {
        try {
          transaction.abort();
        } catch {
          // Ya había terminado.
        }
        throw error;
      }
      await done;
      return result;
    };
    try {
      return await once();
    } catch (error) {
      // iOS puede cortar la conexión con la app en segundo plano: se abre otra vez.
      if (this.closed || (error as Error)?.name !== 'InvalidStateError') throw error;
      this.handle = undefined;
      return once();
    }
  }

  close() {
    this.closed = true;
    void this.handle?.then(
      db => db.close(),
      () => undefined
    );
  }
}

export function destroyDb(account: string): Promise<void> {
  forgetWords(account);
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(nameOf(account));
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    // Otra ventana aún la tiene abierta: se borrará en cuanto la suelte.
    request.onblocked = () => resolve();
  });
}
