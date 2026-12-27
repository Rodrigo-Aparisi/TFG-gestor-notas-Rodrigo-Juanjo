import type { Note, NoteBirth, NoteReminder } from '../../../types';
import type { Attachment } from '../../attachments';
import type { Text } from '../db';
import type { Server } from '../sync';

type Fault = 'before' | 'after' | number | { status: number; code: string };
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
  /** Los recordatorios con los que han nacido notas, por su id. */
  reminders: [string, NoteReminder][] = [];
  calls: string[] = [];
  online = true;
  /** Fallos de las próximas peticiones, en orden; `undefined` es que va bien. */
  faults: (Fault | undefined)[] = [];
  shared = new Set<string>();
  /** Dos cambios seguidos se juntan en una versión del historial, salvo que se pida aparte. */
  joins = false;
  /** Fotos subidas que aún no están en su nota. */
  uploads = new Map<string, Blob>();
  private clock = Date.parse('2026-12-24T10:00:00Z');

  private async request<T>(name: string, work: () => T): Promise<T> {
    this.calls.push(name);
    await Promise.resolve();
    const fault = this.faults.shift();
    if (!this.online || fault === 'before') throw new Error('Network Error');
    if (typeof fault === 'number') throw failure(fault);
    if (typeof fault === 'object') throw failure(fault.status, fault.code);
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
      attachments: [],
      inbox: false,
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
  create = ({
    id,
    title,
    content,
    inbox = false,
    diaryDay,
    reminder,
  }: Text & { id: string; inbox?: boolean } & NoteBirth) =>
    this.request('create', () => {
      const row = this.rows.get(id);
      if (row && row.user_id !== 'ana') throw failure(409, 'NOTE_ID_TAKEN');
      if (row) return { note: plain(row), existed: true };
      if (reminder) this.reminders.push([id, reminder]);
      // Un día ocupado por otra nota: esta entra sin día.
      const taken = Array.from(this.rows.values()).some(
        other => !other.is_deleted && other.diary_day === diaryDay
      );
      const made = Object.assign(this.put(id, title, content), { inbox });
      if (diaryDay) made.diary_day = taken ? null : diaryDay;
      return { note: plain(made) };
    });
  update = (id: string, change: Text & { version: number; separate?: boolean }) =>
    this.request('update', () => {
      // Como el de verdad: una versión 0 no pasa la validación.
      if (change.version < 1) throw failure(400);
      const row = this.rows.get(id);
      if (!row || row.is_deleted) throw failure(404);
      if (row.version !== change.version) throw failure(409, 'NOTE_CONFLICT', { note: plain(row) });
      if (row.title !== change.title || row.content !== change.content) {
        if (this.joins && !change.separate && row.history.length > 1) row.history.pop();
        this.put(id, change.title, change.content);
      }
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
  /** La nota, si se puede tocar. */
  private live(id: string): Row {
    const row = this.rows.get(id);
    if (!row || row.is_deleted) throw failure(404, 'ATTACHMENT_DENIED');
    return row;
  }
  inbox = (id: string, inbox: boolean) =>
    this.request('inbox', () => plain(Object.assign(this.live(id), { inbox })));
  uploadPhoto = (id: string, photo: Blob) =>
    this.request('upload', () => {
      this.live(id);
      const attachment = crypto.randomUUID();
      this.uploads.set(attachment, photo);
      return attachment;
    });
  attachPhoto = (id: string, attachment: string) =>
    this.request('attach', () => {
      const row = this.live(id);
      const items = row.attachments!;
      if (!items.some(item => item.id === attachment)) {
        if (!this.uploads.delete(attachment)) throw failure(409, 'ATTACHMENT_EXPIRED');
        const url = `/api/media/notes/${id}/attachments/${attachment}`;
        const size = { type: 'image/png', width: 1, height: 1 };
        row.attachments = [...items, { id: attachment, url, ...size } as Attachment];
        row.images = [...(row.images ?? []), url];
      }
      return row.attachments!;
    });
}
