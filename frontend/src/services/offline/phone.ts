import { AxiosError } from 'axios';
import { clientLogger } from '../../utils/clientLogger';
import { photoIdOf } from '../../utils/localPhoto';
import { keychainFailed } from '../appSession';
import { isNativeApp } from '../nativeApp';
import { sessionVersion } from '../sessionLifecycle';
import { sessionClosedError, tokenStore } from '../tokenStore';
import { destroyDb } from './db';
import { ImageKeeper } from './images';
import { phoneSession, unanswered } from './phoneSession';
import { lists, server } from './server';
import { PhoneStore } from './store';
import { type Server, Sync, type SyncEvents } from './sync';

/**
 * La copia de las notas en este aparato: si la hay, para qué cuenta, y cuándo se abre, se sube y se
 * borra. Se enciende sola donde la app está instalada; abierta en el navegador, solo si se pide.
 */
export interface PhoneState {
  mode: 'off' | 'opening' | 'on' | 'failed';
  account?: string;
  store?: PhoneStore;
  sync?: Sync;
  images?: ImageKeeper;
}

const FLAG = 'olympus.phone.';
const NO_IMAGES = 'olympus.phone-images.';
const flag = (account: string) => localStorage.getItem(FLAG + account);

export const installed = (): boolean =>
  isNativeApp() ||
  window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

let state: PhoneState = { mode: 'off' };
let ready: Promise<void> = Promise.resolve();
/** Copias que aún se abrían cuando el servidor cerró la sesión. */
const rejected = new WeakSet<PhoneState>();
const listeners = new Set<() => void>();
const set = (next: PhoneState) => {
  state = next;
  phoneSession.active = next.mode === 'opening' || next.mode === 'on';
  listeners.forEach(listener => listener());
};

/** Lo que las pantallas hacen con lo que descubre la subida. */
export const phoneEvents: SyncEvents = {};

type Check = <A extends unknown[], T>(
  call: (...args: A) => Promise<T>
) => (...args: A) => Promise<T>;
/** Solo se llama al servidor mientras siga abierta la sesión con la que se encendió la copia. */
function during(version: string, epoch: number): Check {
  return call =>
    async (...args) => {
      if (version !== sessionVersion() || epoch !== tokenStore.epoch()) throw sessionClosedError();
      return call(...args);
    };
}
function checked(check: Check): Server {
  return {
    list: check(server.list),
    create: check(server.create),
    update: check(server.update),
    trash: check(server.trash),
    restore: check(server.restore),
    addToFolder: check(server.addToFolder),
    inbox: check(server.inbox),
    uploadPhoto: check(server.uploadPhoto),
    attachPhoto: check(server.attachPhoto),
  };
}

const keepImages = () => {
  const { images, store } = state;
  void images?.run().catch(() => {
    if (store?.isOpen) clientLogger.error('No se pudieron guardar las imágenes');
  });
};
const LISTS_EVERY = 60_000;
/**
 * Carpetas, recordatorios y papelera se guardan aunque nadie haya abierto aún su pantalla. Se piden
 * con las notas, y no más de una vez por minuto.
 */
function listKeeper(store: PhoneStore, check: Check) {
  let kept = 0;
  return () => {
    const pulled = store.pulledAt ?? 0;
    if (pulled < kept + LISTS_EVERY) return;
    kept = pulled;
    for (const [key, load] of Object.entries(lists)) {
      const keep = store.keeper(key);
      void check(load)()
        .then(value => (store.isOpen ? keep(value) : undefined))
        .catch(error => {
          // A la próxima bajada se vuelve a intentar.
          kept = 0;
          if (store.isOpen && !unanswered(error))
            clientLogger.error('No se pudo guardar una lista en el teléfono');
        });
    }
  };
}
const pull = () => void state.sync?.request({ pull: true });
const visible = () => {
  if (document.visibilityState === 'visible') pull();
};

/** Quien tiene algo escrito y sin guardar lo apunta aquí, con la copia aún abierta. */
const lastCalls = new Set<() => void>();

/** Borra la copia salvo lo que falta por subir, que espera a que la misma cuenta vuelva a entrar. */
function leavePending(account: string, store: PhoneStore) {
  if (flag(account) !== 'on') {
    store.close();
    return;
  }
  void store
    .keepOnlyPending()
    .catch(() => clientLogger.error('No se pudo borrar la copia del teléfono'))
    .finally(() => store.close());
}

async function open(account: string, opening: PhoneState) {
  const check = during(sessionVersion(), tokenStore.epoch());
  try {
    const store = await PhoneStore.open(account);
    if (state !== opening) {
      if (rejected.has(opening)) leavePending(account, store);
      else store.close();
      return;
    }
    const sync = new Sync(store, checked(check), {
      moved: (id, newId) => phoneEvents.moved?.(id, newId),
      shared: id => phoneEvents.shared?.(id),
      folderFailed: id => phoneEvents.folderFailed?.(id),
      placed: (id, folder) => phoneEvents.placed?.(id, folder),
      born: birth => phoneEvents.born?.(birth),
      inUse: id => !!phoneEvents.inUse?.(id),
    });
    localStorage.setItem(FLAG + account, 'on');
    const images = new ImageKeeper(store, () => phone.keepsImages());
    set({ mode: 'on', account, store, sync, images });
    const pulledBefore = store.pulledAt;
    const keepLists = listKeeper(store, check);
    // Al terminar cada subida o bajada con conexión, las listas y las imágenes que falten.
    sync.subscribe(() => {
      if (!sync.state.reachable || sync.state.running) return;
      if (store.pulledAt !== pulledBefore) keepLists();
      keepImages();
    });
    pull();
    // Sin esto, el navegador puede borrar la copia si al teléfono le falta sitio.
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    clientLogger.error('No se pudo abrir la copia del teléfono');
    if (state === opening) set({ mode: 'failed', account });
  }
}

function start(account: string) {
  const opening: PhoneState = { mode: 'opening', account };
  set(opening);
  ready = open(account, opening);
}

/** Deja de usar la copia. Devuelve la que había para terminar de cerrarla. */
function detach(): PhoneState {
  const before = state;
  before.sync?.stop();
  if (before.mode !== 'off') set({ mode: 'off' });
  return before;
}

async function erase(account: string, store: PhoneStore | undefined, choice?: 'off') {
  if (choice) localStorage.setItem(FLAG + account, choice);
  else if (flag(account) === 'on') localStorage.removeItem(FLAG + account);
  store?.close();
  await destroyDb(account);
}

export const phone = {
  state: (): PhoneState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Espera a que la copia esté abierta, si la hay. */
  async ready(): Promise<PhoneState> {
    await ready;
    return state;
  },

  /** Hay una sesión de esta cuenta. */
  activate(account: string) {
    if (state.account === account) return;
    detach();
    const choice = flag(account);
    if (choice === 'on' || (choice !== 'off' && installed())) start(account);
  },

  /** Guardar las notas aquí. */
  async enable(account: string): Promise<boolean> {
    if (state.mode === 'off' || state.mode === 'failed') start(account);
    await ready;
    return state.mode === 'on';
  },

  /** Hay una copia de antes que aún no se ha abierto: no se sabe si le queda algo por subir. */
  unread: (): boolean =>
    (state.mode === 'opening' || state.mode === 'failed') &&
    !!state.account &&
    flag(state.account) === 'on',

  /** Hay copia y ahora no se llega al servidor. */
  offline: (): boolean => state.mode === 'on' && state.sync?.state.reachable === false,

  /** Si se guardan también las imágenes recientes. */
  keepsImages: (): boolean =>
    !!state.account && localStorage.getItem(NO_IMAGES + state.account) !== 'off',
  keepImages(keep: boolean) {
    if (!state.account) return;
    if (keep) localStorage.removeItem(NO_IMAGES + state.account);
    else localStorage.setItem(NO_IMAGES + state.account, 'off');
    keepImages();
    listeners.forEach(listener => listener());
  },
  /** Se ha abierto esta nota. */
  opened(id: string) {
    const { images, sync } = state;
    void images
      ?.opened(id)
      .then(() => {
        if (sync?.state.reachable) keepImages();
      })
      .catch(() => undefined);
  },
  /** Una imagen guardada aquí, o una foto que aún no se ha subido. */
  async image(url: string): Promise<Blob | undefined> {
    const { store } = await phone.ready();
    const photo = photoIdOf(url);
    const found = photo ? store?.photo(photo).then(saved => saved?.blob) : store?.image(url);
    return found?.catch(() => undefined);
  },

  /** Borrar la copia. No lo hace, y devuelve `false`, si aún queda algo por subir. */
  async disable(): Promise<boolean> {
    const { account } = state;
    if (!account) return true;
    // Sin abrirla no se sabe si queda algo.
    if (!(await phone.enable(account))) return false;
    if (state.account !== account) return true;
    const { store, sync } = state;
    await sync?.request();
    if (store?.pending().length) return false;
    if (state.account !== account) return true;
    detach();
    await erase(account, store, 'off');
    return true;
  },

  /**
   * La sesión se va a cerrar sola y la pantalla de entrada tapará lo que se escribía: es la última
   * ocasión de apuntarlo. Si la app muere antes de volver a entrar, es lo único que queda.
   */
  beforeClosing(call: () => void): () => void {
    lastCalls.add(call);
    return () => {
      lastCalls.delete(call);
    };
  },

  /** Se cierra la sesión a propósito: aquí no queda nada. */
  async logout(): Promise<void> {
    const { account, store } = detach();
    if (account) await erase(account, store);
  },
};

// La sesión se ha cerrado sin que nadie lo pida aquí.
tokenStore.subscribeClose(() => {
  lastCalls.forEach(call => {
    try {
      call();
    } catch {
      clientLogger.error('No se pudo apuntar lo escrito al cerrarse la sesión');
    }
  });
  const before = detach();
  if (before.account && before.store) leavePending(before.account, before.store);
  else if (before.mode === 'opening') rejected.add(before);
});

window.addEventListener('online', pull);
document.addEventListener('visibilitychange', visible);
// Otra ventana ha encendido o borrado la copia.
window.addEventListener('storage', event => {
  if (!event.key?.startsWith(FLAG)) return;
  const account = event.key.slice(FLAG.length);
  if (event.newValue !== 'on' && state.account === account) detach().store?.close();
});

/**
 * Espera a que el servidor conozca estas notas como están aquí (creadas, o ya en la papelera),
 * para lo que solo se puede hacer allí. Si no se consigue, falla como cualquier petición sin red.
 */
export async function onServer(...ids: string[]): Promise<void> {
  const { store, sync } = phone.state();
  const waiting = () =>
    ids.some(id => {
      const entry = store?.entry(id);
      return entry?.create || entry?.trash;
    });
  if (!sync || !waiting()) return;
  await sync.request();
  if (!waiting()) return;
  throw sync.state.reachable
    ? new Error('La nota no ha podido subir')
    : new AxiosError('Sin conexión', sync.state.locked ? 'KEYCHAIN' : AxiosError.ERR_NETWORK);
}

/** Una lectura que no se guarda en el teléfono: si se pierde la conexión, `empty`. */
export function unlessOffline<T>(request: Promise<T>, empty: T): Promise<T> {
  const { sync } = phone.state();
  if (!sync) return request;
  return new Promise((resolve, reject) => {
    const stop = sync.subscribe(() => {
      if (!sync.state.reachable) resolve(empty);
    });
    request
      .then(resolve, error => (unanswered(error) ? resolve(empty) : reject(error)))
      .finally(stop);
  });
}

const PATIENCE = 6000;
/** Lo que dice el servidor ahora, o falla: nunca lo guardado, que puede ser más viejo que lo que se ve. */
export async function latest<T>(key: string, request: () => Promise<T>): Promise<T> {
  const { store } = await phone.ready();
  const value = await request();
  if (store?.isOpen) void store.set(key, value).catch(() => undefined);
  return value;
}
/**
 * Una lectura que se guarda en el teléfono y, sin conexión, sale de lo guardado. Con mala
 * cobertura no se espera a que la petición falle si ya hay algo que enseñar. Con `pick`, lo pedido
 * es solo una parte de lo guardado: se saca de ahí y no se guarda.
 */
export async function cached<T, S = T>(
  key: string,
  request: () => Promise<T>,
  pick?: (saved: S) => T
): Promise<T> {
  const { store, sync } = await phone.ready();
  if (!store || !sync) return request();
  const keep = pick || !store.isOpen ? undefined : store.keeper<T>(key);
  const fresh = request().then(value => {
    if (store.isOpen) void keep?.(value).catch(() => undefined);
    return value;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Error('Sin respuesta');
  const slow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(late), PATIENCE);
  });
  try {
    return await Promise.race([fresh, slow]);
  } catch (error) {
    if (!unanswered(error) || !store.isOpen) return fresh;
    const saved = await store.get<T | S>(key).catch(() => undefined);
    if (saved === undefined) return fresh;
    fresh.catch(() => undefined);
    // Que tarde no dice por qué.
    sync.lost(error === late ? undefined : keychainFailed(error));
    return pick ? pick(saved as S) : (saved as T);
  } finally {
    clearTimeout(timer);
  }
}
