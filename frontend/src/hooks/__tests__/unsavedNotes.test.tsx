import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import api, { noteService } from '../../services/api';
import { attachments } from '../../services/attachments';
import { draftStore, newNoteId } from '../../services/draftStore';
import { exportAsPDF } from '../../utils/exportHelpers';
import type { GroupNote, Note, SharedNote } from '../../types';
import { useNotes } from '../useNotes';
import { useNoteDrafts } from '../useNoteDrafts';
import { useSharedNotes } from '../useSharedNotes';
import { useUserGroups } from '../useUserGroups';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('../../utils/exportHelpers', () => ({ cancelPrint: vi.fn(), exportAsPDF: vi.fn() }));
vi.mock('../../services/attachments', () => ({
  attachments: { upload: vi.fn(), add: vi.fn(), remove: vi.fn() },
  attachmentMessage: () => 'Fallo',
}));
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  noteService: {
    getNotes: vi.fn(),
    getSharedNotes: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    trashNotes: vi.fn(),
  },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter initialEntries={['/notes']}>{children}</MemoryRouter>
);
const file = new File(['x'], 'a.png');
const image = { id: 'img', url: '/img' };
const later = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => (resolve = done));
  return { promise, resolve };
};
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.clearAllMocks();
  draftStore.clear();
  draftStore.activate('cuenta');
  vi.mocked(attachments.upload).mockResolvedValue(image as never);
  vi.mocked(attachments.add).mockResolvedValue([image] as never);
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [] } as never);
  vi.mocked(noteService.trashNotes).mockResolvedValue({} as never);
  vi.mocked(api.delete).mockResolvedValue({} as never);
  vi.mocked(api.get).mockImplementation(async url => ({
    data:
      url === '/user-groups'
        ? { groups: [{ id: 'g', name: 'Equipo', members: [] }] }
        : { notes: [] },
  }));
});

/** Los dos sitios donde se crean notas: el grupo borra para siempre, el personal va a la papelera. */
const places = {
  grupo: async () => {
    const { result } = renderHook(() => useUserGroups(), { wrapper });
    await waitFor(() => expect(result.current.userGroups).toHaveLength(1));
    await act(async () => void (await result.current.selectGroup('g')));
    return {
      view: () => result.current,
      create: (answer: Promise<unknown>) => vi.mocked(api.post).mockReturnValue(answer as never),
      gone: api.delete,
    };
  },
  personal: async () => {
    const { result } = renderHook(() => useNotes(), { wrapper });
    await act(settle);
    return {
      view: () => result.current,
      create: (answer: Promise<unknown>) =>
        vi
          .mocked(noteService.createNote)
          .mockReturnValue(answer.then(value => (value as { data: unknown }).data) as never),
      gone: noteService.trashNotes,
    };
  },
};
type View = {
  handleAddImage: (note: Note & GroupNote, file: File) => Promise<void>;
  drafts: ReturnType<typeof useNoteDrafts<Note & GroupNote>>;
  closing: Parameters<ReturnType<typeof useNoteDrafts>['close']>[1];
};

describe.each(['grupo', 'personal'] as const)('nota nueva solo con una imagen, %s', place => {
  it('cerrarla mientras se crea no la borra', async () => {
    const { view, create, gone } = await places[place]();
    const { promise, resolve } = later();
    create(promise);
    const blank = { id: newNoteId(), title: '', content: '' } as Note & GroupNote;
    const now = () => view() as unknown as View;
    await act(async () => {
      const adding = now().handleAddImage(blank, file);
      await settle();
      const closed = now().drafts.close(blank, now().closing);
      resolve({ data: { note: { ...blank, id: 'n', attachments: [image], images: ['/img'] } } });
      await Promise.all([adding, closed]);
    });
    expect(gone).not.toHaveBeenCalled();
  });

  it('cerrarla con una imagen a medio subir no la borra', async () => {
    const { view, create, gone } = await places[place]();
    const blank = { id: newNoteId(), title: '', content: '' } as Note & GroupNote;
    const now = () => view() as unknown as View;
    create(Promise.resolve({ data: { note: { ...blank, id: 'n2', content: 'Uno' } } }));
    act(() => now().drafts.setField(blank, 'content', 'Uno'));
    await act(async () => now().drafts.commit(blank));
    act(() => now().drafts.setField(blank, 'content', ''));
    const { promise, resolve } = later();
    vi.mocked(attachments.upload).mockReturnValue(promise as never);
    vi.mocked(noteService.updateNote).mockResolvedValue({
      note: { ...blank, id: 'n2', content: '' },
    } as never);
    vi.mocked(api.put).mockResolvedValue({
      data: { note: { ...blank, id: 'n2', content: '' } },
    } as never);
    await act(async () => {
      const adding = now().handleAddImage(blank, file);
      await now().drafts.close(blank, now().closing);
      resolve(image);
      await adding;
    });
    expect(gone).not.toHaveBeenCalled();
    expect(attachments.add).toHaveBeenCalledTimes(1);
  });
});

it('lo escrito mientras la nota va a la papelera no se pierde', async () => {
  const note = { id: 'n', title: 'Compra', content: 'Pan', version: 1 } as Note;
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [note] } as never);
  const { result } = renderHook(() => useNotes(), { wrapper });
  await waitFor(() => expect(result.current.notes).toHaveLength(1));
  const { promise, resolve } = later();
  vi.mocked(noteService.trashNotes).mockReturnValue(promise as never);
  await act(async () => {
    const trashing = result.current.handleDeleteNote('n');
    await settle();
    result.current.drafts.setField(note, 'content', 'Pan y leche');
    resolve({});
    await trashing;
  });
  expect(result.current.notes).toEqual([]);
  expect(draftStore.pending()).toMatchObject([{ fields: { content: 'Pan y leche' } }]);
});

it('una nota compartida se exporta con lo que se ve, aunque no esté guardado', async () => {
  const note = { id: 's', title: 'Viaje', content: 'Ayer', can_edit: true } as SharedNote;
  vi.mocked(noteService.getSharedNotes).mockResolvedValue({ sharedNotes: [note] } as never);
  const { result } = renderHook(
    () => {
      const shared = useSharedNotes();
      return { shared, drafts: useNoteDrafts<SharedNote>(shared.saveSharedNote, 'shared') };
    },
    { wrapper }
  );
  await waitFor(() => expect(result.current.shared.sharedNotes).toHaveLength(1));
  act(() => result.current.drafts.setField(note, 'content', 'Hoy'));
  act(() => result.current.shared.handleExportSharedNote('pdf', 's'));
  expect(exportAsPDF).toHaveBeenCalledWith('Viaje', 'Hoy', expect.anything());
});

describe('una nota nueva cuya respuesta se perdió', () => {
  const sent = () => vi.mocked(noteService.createNote).mock.calls.map(([body]) => body);
  const retry = async (again: object, fields: object, id = newNoteId()) => {
    const { result } = renderHook(() => useNotes(), { wrapper });
    await act(settle);
    const blank = { id, title: '', content: '' } as Note;
    vi.mocked(noteService.createNote).mockRejectedValueOnce(new Error('Network Error'));
    act(() => result.current.drafts.setField(blank, 'content', 'Uno'));
    await act(async () => void (await result.current.drafts.commit(blank)));
    vi.mocked(noteService.createNote).mockResolvedValueOnce(again as never);
    act(() => {
      for (const [field, value] of Object.entries(fields))
        result.current.drafts.setField(blank, field as 'content', value as string);
    });
    await act(async () => void (await result.current.drafts.retry(blank)));
    return id.slice('new:'.length);
  };
  const there = (id: string, more: object = {}) => ({
    existed: true,
    note: { id, title: '', content: 'Uno', version: 1, ...more },
  });

  it('se repite con el mismo id, y lo escrito después entra como un cambio', async () => {
    const id = newNoteId();
    const uuid = id.slice('new:'.length);
    vi.mocked(noteService.updateNote).mockResolvedValue({
      note: { id: uuid, title: '', content: 'Uno y dos', version: 2 },
    } as never);
    await retry(there(uuid), { content: 'Uno y dos' }, id);
    expect(sent()).toEqual([
      expect.objectContaining({ id: uuid, content: 'Uno' }),
      expect.objectContaining({ id: uuid }),
    ]);
    expect(noteService.updateNote).toHaveBeenCalledExactlyOnceWith(uuid, {
      title: '',
      content: 'Uno y dos',
      version: 1,
    });
  });

  it('si se ha cambiado en otro aparato, lo escrito va en una nota aparte', async () => {
    const id = newNoteId();
    const uuid = id.slice('new:'.length);
    vi.mocked(noteService.createNote).mockResolvedValue({
      note: { id: 'otra', title: '', content: 'Uno y dos', version: 1 },
    } as never);
    await retry(there(uuid, { content: 'Otra cosa', version: 2 }), { content: 'Uno y dos' }, id);
    expect(sent()).toHaveLength(3);
    expect((sent()[2] as { id: string }).id).not.toBe(uuid);
    expect(noteService.updateNote).not.toHaveBeenCalled();
  });

  it('si también se pierde la respuesta de la nota aparte, no sale otra más', async () => {
    const id = newNoteId();
    const uuid = id.slice('new:'.length);
    const { result } = renderHook(() => useNotes(), { wrapper });
    await act(settle);
    const blank = { id, title: '', content: '' } as Note;
    const taken = there(uuid, { content: 'Otra cosa', version: 2 });
    vi.mocked(noteService.createNote)
      .mockResolvedValueOnce(taken as never)
      .mockRejectedValueOnce(new Error('Network Error'));
    act(() => result.current.drafts.setField(blank, 'content', 'Uno'));
    await act(async () => void (await result.current.drafts.commit(blank)));
    const apart = (sent()[1] as { id: string }).id;
    vi.mocked(noteService.createNote).mockResolvedValueOnce(there(apart) as never);
    vi.mocked(noteService.updateNote).mockResolvedValue({
      note: { id: apart, title: '', content: 'Uno y dos', version: 2 },
    } as never);
    act(() => result.current.drafts.setField(blank, 'content', 'Uno y dos'));
    await act(async () => void (await result.current.drafts.retry(blank)));
    expect(sent().map(body => (body as { id: string }).id)).toEqual([uuid, apart, apart]);
    expect(noteService.updateNote).toHaveBeenCalledExactlyOnceWith(apart, {
      title: '',
      content: 'Uno y dos',
      version: 1,
    });
  });

  it('si ya está en la papelera, lo escrito va en una nota aparte', async () => {
    const id = newNoteId();
    const uuid = id.slice('new:'.length);
    vi.mocked(noteService.createNote).mockResolvedValue({
      note: { id: 'otra', title: '', content: 'Uno y dos', version: 1 },
    } as never);
    await retry(there(uuid, { is_deleted: true }), { content: 'Uno y dos' }, id);
    expect(sent()).toHaveLength(3);
    expect((sent()[2] as { id: string }).id).not.toBe(uuid);
    expect(noteService.updateNote).not.toHaveBeenCalled();
  });
});
