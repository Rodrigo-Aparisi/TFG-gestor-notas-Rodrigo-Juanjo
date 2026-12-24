import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import { noteService } from '../../services/api';
import { draftStore } from '../../services/draftStore';
import type { Note } from '../../types';
import { useGroups } from '../useNoteGroups';
import { useNotes } from '../useNotes';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('../../utils/exportHelpers', () => ({ cancelPrint: vi.fn(), exportAsPDF: vi.fn() }));
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  noteService: {
    getNotes: vi.fn(),
    getGroups: vi.fn(),
    reorderGroups: vi.fn(),
    updateNote: vi.fn(),
    trashNotes: vi.fn(),
    toggleMark: vi.fn(),
  },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter initialEntries={['/notes']}>{children}</MemoryRouter>
);
const note = (id: string, title: string, version = 1) =>
  ({ id, title, content: 'texto', version, is_marked: false }) as unknown as Note;
const answer = (...notes: Note[]) =>
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes } as never);
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(50)));
const comeBack = async () => {
  act(() => void window.dispatchEvent(new Event('focus')));
  await settle();
};
const see = (state: 'visible' | 'hidden') =>
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  see('visible');
  draftStore.clear();
  draftStore.activate('cuenta');
  answer(note('a', 'Vieja'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const open = async () => {
  const { result } = renderHook(() => useNotes(), { wrapper });
  await settle();
  expect(titles(result.current.notes)).toEqual(['Vieja']);
  return result;
};
const titles = (notes: Note[]) => notes.map(({ title }) => title);

describe('notas', () => {
  it('trae lo cambiado al volver a la ventana y cada poco', async () => {
    const view = await open();
    answer(note('a', 'Nueva', 2));
    await comeBack();
    expect(titles(view.current.notes)).toEqual(['Nueva']);
    answer(note('a', 'Nueva', 2), note('b', 'Otra'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(titles(view.current.notes)).toEqual(['Nueva', 'Otra']);
  });

  it('con la ventana tapada no pide nada', async () => {
    await open();
    see('hidden');
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(noteService.getNotes).toHaveBeenCalledTimes(1);
  });

  it('lo que se está escribiendo no cambia ni se cierra, aunque la nota se tire en otro sitio', async () => {
    const view = await open();
    act(() => view.current.drafts.setField(view.current.notes[0], 'title', 'A medias'));
    answer(note('a', 'De fuera', 2));
    await comeBack();
    const shown = () => view.current.drafts.valueOf(view.current.notes[0], 'title');
    expect(shown()).toBe('A medias');
    answer();
    await comeBack();
    expect(view.current.notes).toHaveLength(1);
    expect(shown()).toBe('A medias');
  });

  it('una nota abierta sin cambios sigue aunque se tire en otro sitio, y se va al cerrarla', async () => {
    const view = await open();
    const close = draftStore.mountCard(view.current.drafts.keyOf('a'));
    answer();
    await comeBack();
    expect(titles(view.current.notes)).toEqual(['Vieja']);
    act(() => close());
    await comeBack();
    expect(view.current.notes).toEqual([]);
  });

  it('una respuesta anterior a un cambio hecho aquí no lo deshace', async () => {
    const view = await open();
    let reply!: (value: unknown) => void;
    vi.mocked(noteService.getNotes).mockReturnValue(new Promise(done => (reply = done)) as never);
    await comeBack();
    vi.mocked(noteService.trashNotes).mockResolvedValue({} as never);
    await act(async () => {
      void view.current.handleDeleteNote('a');
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(view.current.notes).toEqual([]);
    reply({ notes: [note('a', 'Vieja', 1), note('b', 'Otra')] });
    await settle();
    expect(view.current.notes).toEqual([]);
  });

  it('si falla no dice nada y deja lo que había', async () => {
    const view = await open();
    vi.mocked(noteService.getNotes).mockRejectedValue(new Error('sin red'));
    await comeBack();
    expect(titles(view.current.notes)).toEqual(['Vieja']);
    expect(view.current.loadError).toBe('');
    expect(toast.error).not.toHaveBeenCalled();
  });
});

it('las carpetas también se ponen al día, y un fallo no se enseña', async () => {
  const folder = (name: string) =>
    vi
      .mocked(noteService.getGroups)
      .mockResolvedValue({ groups: [{ id: 1, name, color: '#fff', note_ids: [] }] } as never);
  folder('Casa');
  const { result } = renderHook(() => useGroups('cuenta'), { wrapper });
  await settle();
  folder('Hogar');
  await comeBack();
  expect(result.current.groups.map(({ name }) => name)).toContain('Hogar');
  vi.mocked(noteService.getGroups).mockRejectedValue(new Error('sin red'));
  await comeBack();
  expect(result.current.groups.map(({ name }) => name)).toContain('Hogar');
  expect(result.current.loadError).toBe('');
});

it('ordenar carpetas no se deshace con una respuesta de antes', async () => {
  const order = (...names: string[]) => ({
    groups: names.map(name => ({ id: name, name, color: '#fff', note_ids: [] })),
  });
  const names = () => result.current.groups.map(({ name }) => name).slice(1);
  vi.mocked(noteService.getGroups).mockResolvedValue(order('Casa', 'Obra') as never);
  const { result } = renderHook(() => useGroups('cuenta'), { wrapper });
  await settle();
  let reply!: (value: unknown) => void;
  let saved!: (value: unknown) => void;
  vi.mocked(noteService.getGroups).mockReturnValueOnce(
    new Promise(done => (reply = done)) as never
  );
  vi.mocked(noteService.reorderGroups).mockReturnValue(
    new Promise(done => (saved = done)) as never
  );
  await comeBack();
  act(() => void result.current.handleMoveGroup('Obra', 'up'));
  reply(order('Casa', 'Obra'));
  await settle();
  await comeBack();
  expect(names()).toEqual(['Obra', 'Casa']);
  vi.mocked(noteService.getGroups).mockResolvedValue(order('Obra', 'Casa', 'Nueva') as never);
  saved({});
  await settle();
  await comeBack();
  expect(names()).toEqual(['Obra', 'Casa', 'Nueva']);
});
