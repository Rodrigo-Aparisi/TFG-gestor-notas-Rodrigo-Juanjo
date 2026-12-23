import { randomUUID } from 'node:crypto';
import { Api, Refused, RemoteNote } from '../api';

interface Note extends RemoteNote {
  folderIds: number[];
  trashed: boolean;
  shared: boolean;
}

/** Un Olympus en memoria que contesta como la puerta de verdad. */
export function fakeOlympus() {
  let count = 0;
  const folders = new Map<number, string>();
  const notes = new Map<string, Note>();
  /** Lo que el programa ha cambiado aquí, en orden. */
  const writes: string[] = [];
  /** Los bytes de cada imagen subida, aunque ya la hayan quitado de su nota. */
  const uploads = new Map<string, { note: string; bytes: string }>();
  const reach: { account: string; scope?: number[] } = { account: randomUUID() };

  const touch = (note: Note) => (note.rev = `r${++count}`);
  const folder = (name: string): number => {
    const id = [...folders].find(([, n]) => n === name)?.[0] ?? folders.size + 1;
    folders.set(id, name);
    return id;
  };
  const note = (fields: Partial<Note>): Note => {
    const made: Note = {
      id: randomUUID(),
      rev: '',
      title: '',
      content: '',
      color: null,
      created: new Date(Date.UTC(2026, 0, 1, 0, 0, notes.size)).toISOString(),
      images: [],
      folderIds: [],
      trashed: false,
      shared: false,
      ...fields,
    };
    touch(made);
    notes.set(made.id, made);
    return made;
  };

  const api: Api = {
    async list() {
      const { account, scope } = reach;
      const visible = [...notes.values()].filter(
        n => !scope || n.folderIds.some(id => scope.includes(id))
      );
      return {
        account,
        scope: scope ? 'folders' : 'all',
        folders: [...folders]
          .filter(([id]) => !scope || scope.includes(id))
          .map(([id, name]) => ({ id, name, file: name })),
        notes: visible
          .filter(n => !n.trashed)
          .map(n => ({
            id: n.id,
            rev: n.rev,
            folderIds: n.folderIds.filter(id => !scope || scope.includes(id)),
            file: n.title || 'Nota',
          })),
        trash: visible.filter(n => n.trashed).map(n => n.id),
      };
    },
    async read(ids) {
      return ids
        .map(id => notes.get(id))
        .filter(n => n !== undefined)
        .filter(n => !n.trashed)
        .map(({ id, rev, title, content, color, created, images }) => {
          return { id, rev, title, content, color, created, images };
        });
    },
    async create(id, { title, content, folderId }) {
      const same = notes.get(id);
      if (same) {
        return same.rev;
      }
      writes.push('create');
      return note({ id, title, content, folderIds: folderId === null ? [] : [folderId] }).rev;
    },
    async change(id, { rev, move, ...text }) {
      const changed = notes.get(id);
      if (!changed || changed.trashed) {
        throw new Refused(404, 'NOTE_NOT_FOUND', 'no está');
      }
      if (changed.rev !== rev) {
        throw new Refused(409, 'NOTE_CHANGED', 'cambió');
      }
      writes.push('change');
      Object.assign(changed, text);
      if (move) {
        const others = changed.folderIds.filter(f => f !== move.from && f !== move.to);
        changed.folderIds = [...others, ...(move.to === null ? [] : [move.to])].sort();
      }
      return touch(changed);
    },
    async trash(id, rev) {
      const old = notes.get(id);
      if (!old || old.rev !== rev || old.shared) {
        throw new Refused(409, old?.shared ? 'NOTE_SHARED' : 'NOTE_CHANGED', 'no');
      }
      writes.push('trash');
      old.trashed = true;
      touch(old);
    },
    async folder(name) {
      writes.push('folder');
      return folder(name);
    },
    async upload(id, imageId, bytes, type) {
      const owner = notes.get(id);
      if (!owner || owner.trashed) {
        throw new Refused(404, 'NOTE_NOT_FOUND', 'no está');
      }
      const same = uploads.get(imageId);
      if (same) {
        if (same.note !== id || same.bytes !== bytes.toString()) {
          throw new Refused(409, 'IMAGE_ID_TAKEN', 'es otra');
        }
        return owner.images.some(i => i.id === imageId) ? 'attached' : 'removed';
      }
      if (owner.images.length >= 10) {
        throw new Refused(409, 'ATTACHMENT_LIMIT', 'ya hay 10');
      }
      writes.push('upload');
      uploads.set(imageId, { note: id, bytes: bytes.toString() });
      owner.images = [...owner.images, { id: imageId, format: type.replace('image/', '') }];
      touch(owner);
      return 'attached';
    },
    image: async () => Buffer.from('imagen'),
  };

  return {
    reach,
    notes,
    writes,
    uploads,
    folder,
    note,
    api,
    renameFolder: (id: number, name: string) => void folders.set(id, name),
    change(changed: Pick<Note, 'id'>, fields: Partial<Note>) {
      touch(Object.assign(notes.get(changed.id)!, fields));
    },
  };
}
