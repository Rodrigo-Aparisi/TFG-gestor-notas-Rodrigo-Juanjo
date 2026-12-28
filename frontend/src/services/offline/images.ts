import type { Note } from '../../types';
import { isPhotoUrl } from '../../utils/localPhoto';
import { mediaFetch } from '../mediaFetch';
import { recoverMedia } from '../mediaRecovery';
import type { PhoneStore } from './store';

const DAY = 24 * 60 * 60 * 1000;
export const RECENT = 30 * DAY;
export const ROOM = 200 * 1024 * 1024;
const OPENED = 'opened';

type Got = Blob | 'gone' | 'stop';
/** Una imagen del servidor. `gone` si esa no se puede tener; `stop` si no merece seguir ahora. */
export async function download(url: string, again = true): Promise<Got> {
  try {
    const response = await mediaFetch(url);
    if (response.status === 401 && again && (await recoverMedia())) return download(url, false);
    if (response.status === 403 || response.status === 404) return 'gone';
    if (!response.ok) return 'stop';
    const blob = await response.blob();
    return blob.type.startsWith('image/') ? blob : 'gone';
  } catch {
    return 'stop';
  }
}

/**
 * Las imágenes de las notas abiertas o cambiadas en el último mes, guardadas en el teléfono. Si no
 * caben todas, se quedan las de las notas más recientes.
 */
export class ImageKeeper {
  private running?: Promise<void>;
  private again = false;

  constructor(
    private store: PhoneStore,
    private wanted: () => boolean,
    private room = ROOM
  ) {}

  /** Se ha abierto una nota: sus imágenes también se guardan. */
  async opened(id: string) {
    const since = Date.now() - RECENT;
    const before = (await this.store.get<Record<string, number>>(OPENED)) ?? {};
    const recent = Object.entries(before).filter(([, at]) => at > since);
    await this.store.set(OPENED, { ...Object.fromEntries(recent), [id]: Date.now() });
  }

  /** Baja lo que falta y quita lo que sobra. Una pasada a la vez. */
  run(): Promise<void> {
    this.again = true;
    this.running ??= (async () => {
      while (this.again) {
        this.again = false;
        await this.pass();
      }
    })().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** De la nota más reciente a la más antigua. */
  private async recent(): Promise<string[]> {
    if (!this.wanted()) return [];
    const opened = (await this.store.get<Record<string, number>>(OPENED)) ?? {};
    const at = (note: Note) => Math.max(Date.parse(note.updated_at) || 0, opened[note.id] ?? 0);
    const urls = this.store
      .notes()
      .map(note => ({ at: at(note), images: note.images ?? [] }))
      .filter(note => note.images.length && note.at > Date.now() - RECENT)
      .sort((a, b) => b.at - a.at)
      .flatMap(note => note.images.filter(url => !isPhotoUrl(url)));
    return Array.from(new Set(urls));
  }

  private async pass() {
    const [urls, saved] = await Promise.all([this.recent(), this.store.images()]);
    const drop = (ids: string[]) => {
      ids.forEach(id => saved.delete(id));
      return this.store.dropImages(ids);
    };
    const listed = new Set(urls);
    await drop(Array.from(saved.keys()).filter(id => !listed.has(id)));

    let used = 0;
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      let size = saved.get(url);
      if (size === undefined) {
        if (!this.store.isOpen || !this.wanted()) return;
        const got = await download(url);
        if (got === 'stop') return;
        if (got === 'gone') continue;
        size = got.size;
        if (used + size <= this.room) {
          // Primero el sitio y luego la nueva, para no pasar nunca del tope.
          const rest = urls.slice(i + 1).filter(id => saved.has(id));
          let total = used + size + rest.reduce((sum, id) => sum + (saved.get(id) ?? 0), 0);
          const extra: string[] = [];
          while (total > this.room && rest.length) {
            const last = rest.pop() as string;
            total -= saved.get(last) ?? 0;
            extra.push(last);
          }
          await drop(extra);
          await this.store.keepImage(url, got);
          saved.set(url, size);
        }
      }
      if (used + size > this.room) {
        await drop(urls.slice(i).filter(id => saved.has(id)));
        return;
      }
      used += size;
    }
  }
}
