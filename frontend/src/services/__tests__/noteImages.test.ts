import { beforeEach, expect, it, vi } from 'vitest';
import type { NoteDrafts } from '../../hooks/useNoteDrafts';
import { attachments } from '../attachments';
import { DraftNote, draftStore, newNoteId } from '../draftStore';
import { addNoteImage, imagesSaved, waitingImages } from '../noteImages';
vi.mock('../attachments', () => ({ attachments: { upload: vi.fn(), add: vi.fn() } }));

const file = new File(['x'], 'a.png');
const target = (id?: string) => ({ id }) as never;
const setup = (create: (id: string) => Promise<string | undefined>) => {
  const note = { id: newNoteId(), title: '', content: '' } as DraftNote;
  let real = note.id;
  const drafts = {
    idOf: () => real,
    create: vi.fn(async () => {
      const id = await create(note.id);
      if (id) real = id;
      return id;
    }),
  };
  return { note, drafts, all: drafts as unknown as NoteDrafts<DraftNote> };
};
beforeEach(() => {
  draftStore.clear();
  draftStore.activate('u');
  vi.mocked(attachments.upload)
    .mockReset()
    .mockResolvedValue({ id: 'img' } as never);
  vi.mocked(attachments.add)
    .mockReset()
    .mockResolvedValue([{ id: 'img' }] as never);
});

it('una imagen en una nota nueva la crea con ella', async () => {
  const { note, all } = setup(async id => {
    expect(waitingImages(id)).toEqual(['img']);
    imagesSaved(id, ['img']);
    return 'n';
  });
  expect(await addNoteImage(note, all, target, file)).toEqual({ id: 'n' });
  expect(attachments.add).not.toHaveBeenCalled();
});

it('si la nota ya se estaba creando sin la imagen, se añade después', async () => {
  const { note, all } = setup(async () => 'n');
  expect(await addNoteImage(note, all, target, file)).toEqual({ id: 'n', items: [{ id: 'img' }] });
  expect(attachments.add).toHaveBeenCalledExactlyOnceWith({ id: 'n' }, 'img');
  expect(waitingImages(note.id)).toEqual([]);
});

it('si no se puede crear, la imagen espera al siguiente intento', async () => {
  const { note, all } = setup(async () => undefined);
  expect(await addNoteImage(note, all, target, file)).toBeUndefined();
  expect(waitingImages(note.id)).toEqual(['img']);
});

it('si la sesión cambia mientras sube, no crea nada', async () => {
  const { note, drafts, all } = setup(async () => 'n');
  vi.mocked(attachments.upload).mockImplementation(async () => {
    draftStore.clear();
    return { id: 'img' } as never;
  });
  expect(await addNoteImage(note, all, target, file)).toBeUndefined();
  expect(drafts.create).not.toHaveBeenCalled();
});
