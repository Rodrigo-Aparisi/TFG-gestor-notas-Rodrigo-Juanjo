import React from 'react';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, jest } from '@jest/globals';
import { useNotes } from '../../hooks/useNotes';
import Trash from '../Trash';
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
const mockGet = jest.fn(async () => ({ notes: [note] }));
const mockTrash = jest.fn(async () => ({
  notes: [{ ...note, is_deleted: true, deleted_at: '2026-12-01' }],
}));
const mockDelete = jest.fn(async (_id: string) => {});
const mockBulk = jest.fn(async (_ids: string[]) => ({ success: true }));
const mockRestore = jest.fn(async (_id: string) => ({ note }));
const mockEmpty = jest.fn(async () => ({}));
const mockGroups = jest.fn(() => ({
  groups: [],
  activeGroup: 'main',
  handleGroupSelect: () => {},
  handleDeleteGroup: async () => {},
}));
const mockSort = jest.fn(() => null);
const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock('../../services/api', () => ({
  noteService: {
    getNotes: () => mockGet(),
    getTrashNotes: () => mockTrash(),
    deleteNote: (id: string) => mockDelete(id),
    deleteMultipleNotes: (ids: string[]) => mockBulk(ids),
    restoreNote: (id: string) => mockRestore(id),
    emptyTrash: () => mockEmpty(),
  },
}));
jest.mock('../../hooks/useNoteGroups', () => ({ useGroups: () => mockGroups() }));
jest.mock('../../components/Notes/NoteSort', () => ({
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
  mockBulk.mockReset().mockResolvedValue({ success: true });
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
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});
function Harness() {
  const n = useNotes();
  return (
    <>
      <span data-testid="notes">{n.notes.length}</span>
      <span data-testid="marked">{n.markedNotes.length}</span>
      <button onClick={() => void n.handleDeleteNote('n')}>Eliminar una</button>
      <button onClick={() => n.setMarkedNotes(['n', 'm'])}>Marcar dos</button>
      <button onClick={() => void n.handleDeleteMarkedNotes()}>Eliminar marcadas</button>
    </>
  );
}
async function show() {
  render(<Harness />);
  await waitFor(() => expect(screen.getByTestId('notes').textContent).toBe('1'));
}
it('avisa antes de papelera y cancelar conserva la nota', async () => {
  await show();
  jest.mocked(window.confirm).mockReturnValue(false);
  fireEvent.click(screen.getByText('Eliminar una'));
  expect(window.confirm).toHaveBeenCalledWith(
    'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo. ¿Continuar?'
  );
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByTestId('notes').textContent).toBe('1');
});
it('aceptar elimina una vez y actualiza la lista después del éxito', async () => {
  await show();
  await act(async () => {
    fireEvent.click(screen.getByText('Eliminar una'));
  });
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockDelete).toHaveBeenCalledWith('n');
  expect(screen.getByTestId('notes').textContent).toBe('0');
});
it('el lote usa una petición con todos los ids y aviso de revocación', async () => {
  await show();
  fireEvent.click(screen.getByText('Marcar dos'));
  await act(async () => {
    fireEvent.click(screen.getByText('Eliminar marcadas'));
  });
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('revoca los permisos'));
  expect(mockBulk).toHaveBeenCalledTimes(1);
  expect(mockBulk).toHaveBeenCalledWith(['n', 'm']);
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByTestId('marked').textContent).toBe('0');
});
it('un fallo del lote conserva notas y marcas para reintentar', async () => {
  await show();
  fireEvent.click(screen.getByText('Marcar dos'));
  mockBulk.mockRejectedValueOnce(new Error('señuelo privado'));
  await act(async () => {
    fireEvent.click(screen.getByText('Eliminar marcadas'));
  });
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
