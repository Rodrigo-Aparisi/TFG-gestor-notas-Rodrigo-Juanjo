import type { Note } from '../../../types';
import type { Text } from '../db';
import type { Server } from '../sync';

type Fault = 'before' | 'after' | number;
interface Row extends Note {
  /** Todos los textos que ha tenido, como el historial de verdad. */
  history: Text[];
}

const failure = (status: number, code?: string, extra: object = {}) =>
  Object.assign(new Error(code ?? String(status)), {
    response: { status, data: { error: { code, message: code } } },
    ...extra,
  });
const plain = ({ history: _history, ...note }: Row): Note => ({ ...note });

/** Un servidor con las reglas del de verdad: versiones, choques, altas repetidas y papelera. */
export class FakeServer implements Server {
  rows = new Map<string, Row>();
  folders: string[] = [];
  calls: string[] = [];
  online = true;
  /** Fallos de las próximas peticiones, en orden; `undefined` es que va bien. */
  faults: (Fault | undefined)[] = [];
  shared = new Set<string>();
  private clock = Date.parse('2026-12-24T10:00:00Z');

  private async request<T>(name: string, work: () => T): Promise<T> {
    this.calls.push(name);
    await Promise.resolve();
    const fault = this.faults.shift();
    if (!this.online || fault === 'before') throw new Error('Network Error');
    if (typeof fault === 'number') throw failure(fault);
    const result = work();
    if (fault === 'after') throw new Error('Network Error');
    return result;
  }
  private now = () => new Date((this.clock += 1000)).toISOString();

  /** Una nota que ya existe, o un cambio hecho desde el ordenador. */
  put(id: string, title: string, content = ''): Row {
    const row = this.rows.get(id);
    if (row) {
      Object.assign(row, { title, content, version: row.version! + 1, updated_at: this.now() });
      row.history.push({ title, content });
      return row;
    }
    const at = this.now();
    const made: Row = {
      id,
      title,
      content,
      version: 1,
      user_id: 'ana',
      is_pinned: false,
      is_marked: false,
      color: null,
      created_at: at,
      updated_at: at,
      images: [],
      is_deleted: false,
      history: [{ title, content }],
    };
    this.rows.set(id, made);
    return made;
  }
  text(id: string) {
    const { title, content } = this.rows.get(id)!;
    return title + '|' + content;
  }
  /** Las notas fuera de la papelera, por título. */
  titles() {
    return Array.from(this.rows.values())
      .filter(row => !row.is_deleted)
      .map(row => row.title)
      .sort();
  }

  list = () =>
    this.request('list', () =>
      Array.from(this.rows.values())
        .filter(row => !row.is_deleted)
        .map(plain)
    );
  create = ({ id, title, content }: Text & { id: string }) =>
    this.request('create', () => {
      const row = this.rows.get(id);
      if (row && row.user_id !== 'ana') throw failure(409, 'NOTE_ID_TAKEN');
      return row
        ? { note: plain(row), existed: true }
        : { note: plain(this.put(id, title, content)) };
    });
  update = (id: string, change: Text & { version: number }) =>
    this.request('update', () => {
      const row = this.rows.get(id);
      if (!row || row.is_deleted) throw failure(404);
      if (row.version !== change.version) throw failure(409, 'NOTE_CONFLICT', { note: plain(row) });
      if (row.title !== change.title || row.content !== change.content)
        this.put(id, change.title, change.content);
      return plain(row);
    });
  trash = (id: string, confirmShared: boolean) =>
    this.request('trash', () => {
      const row = this.rows.get(id);
      if (!row) throw failure(404);
      if (this.shared.has(id) && !confirmShared) throw failure(409, 'NOTE_SHARED');
      row.is_deleted = true;
    });
  restore = (id: string) =>
    this.request('restore', () => {
      const row = this.rows.get(id);
      if (!row?.is_deleted) throw failure(404);
      row.is_deleted = false;
      return plain(row);
    });
  addToFolder = (folder: string, id: string) =>
    this.request('folder', () => {
      this.folders.push(folder + ':' + id);
    });
}
