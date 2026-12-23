import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { useNotes } from '../../hooks/useNotes';
import Trash from '../Trash';
import toast, { Toaster } from 'react-hot-toast';
import { tokenStore } from '../../services/tokenStore';
const note = {
  id: 'n',
  title: 'Sintética',
  content: 'Texto',
  images: [],
  user_id: 'u',
  is_pinned: false,
  is_marked: false,
  color: null,
  created_at: '2026-12-01',
  updated_at: '2026-12-01',
  is_deleted: false,
  deleted_at: null,
};
const mockGet = vi.fn(async () => ({ notes: [note] }));
const mockTrash = vi.fn(async () => ({
  notes: [{ ...note, is_deleted: true, deleted_at: '2026-12-01' }],
}));
const mockDelete = vi.fn(async (_id: string) => {});
const mockMove = vi.fn(async (_ids: string[], _confirmShared?: boolean) => {});
const mockRestore = vi.fn(async (_id: string) => ({ note }));
const mockEmpty = vi.fn(async () => ({}));
const mockGroups = vi.fn(() => ({
  groups: [],
  activeGroup: 'main',
  handleGroupSelect: () => {},
  handleDeleteGroup: async () => {},
}));
const mockSort = vi.fn(() => null);
const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => window.location,
}));
vi.mock('../../services/api', () => ({
  noteService: {
    getNotes: () => mockGet(),
    getTrashNotes: () => mockTrash(),
    deleteNote: (id: string) => mockDelete(id),
    trashNotes: (...args: Parameters<typeof mockMove>) => mockMove(...args),
    restoreNote: (id: string) => mockRestore(id),
    emptyTrash: () => mockEmpty(),
  },
}));
vi.mock('../../hooks/useNoteGroups', () => ({ useGroups: () => mockGroups() }));
vi.mock('../../components/Notes/NoteSort', () => ({
  __esModule: true,
  default: () => mockSort(),
}));
beforeEach(() => {
  window.history.replaceState({}, '', '/notes');
  mockGet.mockReset().mockResolvedValue({ notes: [note] });
  mockTrash
    .mockReset()
    .mockResolvedValue({ notes: [{ ...note, is_deleted: true, deleted_at: '2026-12-01' }] });
  mockDelete.mockReset().mockResolvedValue(undefined);
  mockMove.mockReset().mockResolvedValue(undefined);
  mockRestore.mockReset().mockResolvedValue({ note });
  mockEmpty.mockReset().mockResolvedValue({});
  mockGroups.mockReset().mockImplementation(() => ({
    groups: [],
    activeGroup: 'main',
    handleGroupSelect: () => {},
    handleDeleteGroup: async () => {},
  }));
  mockSort.mockReset().mockReturnValue(null);
  mockNavigate.mockReset().mockImplementation(() => undefined);
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
});
afterEach(() => {
  act(() => toast.remove());
  cleanup();
  vi.restoreAllMocks();
});
function Harness() {
  const n = useNotes();
  return (
    <>
      <Toaster />
      <span data-testid="notes">{n.notes.length}</span>
      <span data-testid="marked">{n.markedNotes.length}</span>
      <button onClick={() => void n.handleDeleteNote('n')}>Eliminar una</button>
      <button onClick={() => n.setMarkedNotes(['n', 'm'])}>Marcar dos</button>
      <button onClick={() => n.setMarkedNotes([])}>Desmarcar</button>
      <button onClick={() => void n.handleDeleteMarkedNotes()}>Eliminar marcadas</button>
    </>
  );
}
async function show() {
  render(<Harness />);
  await waitFor(() => expect(screen.getByTestId('notes').textContent).toBe('1'));
}
const sharedNote = { response: { status: 409, data: { error: { code: 'NOTE_SHARED' } } } };
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByText(name));
  });
it('una nota sin compartir va a la papelera sin preguntar y "Deshacer" la trae de vuelta', async () => {
  await show();
  await click('Eliminar una');
  expect(confirmDialogs.confirmDialog).not.toHaveBeenCalled();
  expect(mockMove.mock.calls).toEqual([[['n']]]);
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByTestId('notes').textContent).toBe('0');
  await click('Deshacer');
  expect(mockRestore).toHaveBeenCalledExactlyOnceWith('n');
  await waitFor(() => expect(screen.getByTestId('notes').textContent).toBe('1'));
});
it('si está compartida avisa de que dejarán de verla, y cancelar la conserva', async () => {
  await show();
  mockMove.mockRejectedValueOnce(sharedNote);
  vi.mocked(confirmDialogs.confirmDialog).mockResolvedValue(false);
  await click('Eliminar una');
  expect(confirmDialogs.confirmDialog).toHaveBeenCalledWith(
    expect.objectContaining({ message: expect.stringContaining('dejará de verla') })
  );
  expect(mockMove).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('notes').textContent).toBe('1');
});
it('si está compartida y se acepta, lo repite confirmado', async () => {
  await show();
  mockMove.mockRejectedValueOnce(sharedNote);
  await click('Eliminar una');
  expect(mockMove.mock.calls).toEqual([[['n']], [['n'], true]]);
  expect(screen.getByTestId('notes').textContent).toBe('0');
});
it('una respuesta de otra sesión no mueve la nota', async () => {
  await show();
  mockMove.mockRejectedValueOnce(sharedNote);
  let answer!: (value: boolean) => void;
  vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  await click('Eliminar una');
  await act(async () => {
    tokenStore.clear();
    answer(true);
  });
  expect(mockMove).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('notes').textContent).toBe('1');
});
it('al cambiar la sesión, el aviso de deshacer desaparece', async () => {
  await show();
  await click('Eliminar una');
  expect(screen.getByText('Deshacer')).toBeInTheDocument();
  act(() => tokenStore.clear());
  expect(screen.queryByText('Deshacer')).toBeNull();
});
it('el lote usa una petición con todos los ids', async () => {
  await show();
  await click('Marcar dos');
  await click('Eliminar marcadas');
  expect(mockMove.mock.calls).toEqual([[['n', 'm']]]);
  expect(screen.getByTestId('marked').textContent).toBe('0');
});
it('un fallo del lote conserva notas y marcas para reintentar', async () => {
  await show();
  fireEvent.click(screen.getByText('Marcar dos'));
  mockMove.mockRejectedValueOnce(new Error('señuelo privado'));
  await click('Eliminar marcadas');
  expect(screen.getByTestId('notes').textContent).toBe('1');
  expect(screen.getByTestId('marked').textContent).toBe('2');
});
it('la pantalla explica restauración privada y retira la nota restaurada', async () => {
  window.history.replaceState({}, '', '/trash');
  render(<Trash />);
  await screen.findByText('Sintética');
  expect(
    screen.getByText('Al restaurar, la nota será privada. Tendrás que compartirla de nuevo.')
  ).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar' }));
  });
  expect(mockRestore).toHaveBeenCalledWith('n');
  expect(screen.queryByText('Sintética')).toBeNull();
});
it('vaciar conserva confirmación y limpia la pantalla tras éxito', async () => {
  window.history.replaceState({}, '', '/trash');
  render(<Trash />);
  await screen.findByText('Sintética');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Vaciar papelera' }));
  });
  expect(mockEmpty).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Sintética')).toBeNull();
});
it('si la papelera no carga lo dice, no la da por vacía, y deja reintentar', async () => {
  mockTrash.mockRejectedValueOnce(new Error('señuelo privado'));
  render(<Trash />);
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar la papelera');
  expect(screen.queryByText('No hay notas en la papelera')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar papelera' }));
  expect(await screen.findByText('Sintética')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});
