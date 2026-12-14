import React from 'react';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, jest } from '@jest/globals';
import SharedNoteCard from '../Notes/SharedNoteCard';
import NoteImage from '../Notes/NoteImage';
import { useSharedNotes } from '../../hooks/useSharedNotes';
import { SharedNote } from '../../types';
const note: SharedNote = {
  id: 'n',
  title: 'Título',
  content: 'Texto',
  color: '#ffffff',
  images: ['/uploads/note-images/a.png'],
  can_edit: true,
  include_images: true,
  shared_by: 'Owner',
  created_at: '2026-12-01',
};
const mockGet = jest.fn(async (): Promise<{ sharedNotes: SharedNote[] }> => ({ sharedNotes: [] }));
const mockLeave = jest.fn(async (_id: string) => {});
const mockUpdate = jest.fn(async (_id: string, _body: unknown) => ({ success: true }));
jest.mock('../../services/api', () => ({
  noteService: {
    getSharedNotes: () => mockGet(),
    leaveSharedNote: (id: string) => mockLeave(id),
    updateSharedNote: (id: string, body: unknown) => mockUpdate(id, body),
  },
}));
const mockImage = jest.fn(() => ({ loaded: true, error: false }));
jest.mock('../../hooks/useImageLoader', () => ({ useImageLoader: () => mockImage() }));
const props = {
  focusedNoteId: null,
  handleFocus: () => {},
  handleFocusIndicatorClick: () => {},
  autoResizeTextarea: () => {},
};
beforeEach(() => {
  mockGet.mockReset().mockResolvedValue({ sharedNotes: [note] });
  mockImage.mockReset().mockReturnValue({ loaded: true, error: false });
  mockLeave.mockReset().mockResolvedValue(undefined);
  mockUpdate.mockReset().mockResolvedValue({ success: true });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});
function Harness() {
  const shared = useSharedNotes();
  return (
    <>
      <span data-testid="has">{String(shared.hasSharedNotes)}</span>
      <button onClick={() => void shared.loadSharedNotes()}>Recargar</button>
      {shared.sharedNotes.map(n => (
        <SharedNoteCard
          key={n.id}
          {...props}
          note={n}
          handleLeaveSharedNote={shared.handleLeaveSharedNote}
        />
      ))}
    </>
  );
}
it('el editor ve imágenes pero solo guarda título y contenido', async () => {
  const view = render(<SharedNoteCard {...props} note={note} />);
  expect(screen.getByAltText('Imagen 1')).toBeTruthy();
  expect(screen.queryByTitle('Eliminar imagen')).toBeNull();
  expect(screen.queryByTitle('Insertar imagen')).toBeNull();
  expect(view.container.querySelector('input[type="file"]')).toBeNull();
  fireEvent.change(screen.getByDisplayValue('Título'), { target: { value: 'Nuevo' } });
  await act(async () => {
    fireEvent.blur(screen.getByDisplayValue('Nuevo'));
  });
  expect(mockUpdate).toHaveBeenCalledWith('n', { title: 'Nuevo', content: 'Texto' });
});
it('el lector sin imágenes no tiene edición ni descriptores renderizados', () => {
  render(<SharedNoteCard {...props} note={{ ...note, can_edit: false, include_images: false }} />);
  expect((screen.getByDisplayValue('Título') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByAltText('Imagen 1')).toBeNull();
});
it('un cambio de permisos con el mismo id actualiza la tarjeta', () => {
  const view = render(<SharedNoteCard {...props} note={note} />);
  view.rerender(
    <SharedNoteCard {...props} note={{ ...note, can_edit: false, include_images: false }} />
  );
  expect((screen.getByDisplayValue('Título') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByAltText('Imagen 1')).toBeNull();
});
it('NoteImage conserva el borrado explícito para su propietario', () => {
  const remove = jest.fn();
  render(<NoteImage imageUrl="/a.png" index={0} onDelete={remove} />);
  fireEvent.click(screen.getByTitle('Eliminar imagen'));
  expect(remove).toHaveBeenCalledTimes(1);
});
it('abandonar retira la tarjeta y el indicador después del éxito', async () => {
  render(<Harness />);
  await screen.findByDisplayValue('Título');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
  });
  expect(mockLeave).toHaveBeenCalledWith('n');
  expect(screen.queryByDisplayValue('Título')).toBeNull();
  expect(screen.getByTestId('has').textContent).toBe('false');
});
it('cancelar salida no llama al servicio', async () => {
  render(<Harness />);
  await screen.findByDisplayValue('Título');
  jest.mocked(window.confirm).mockReturnValue(false);
  fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
  expect(mockLeave).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Título')).toBeTruthy();
});
it('un fallo de salida conserva la nota y vuelve a habilitar el botón', async () => {
  render(<Harness />);
  await screen.findByDisplayValue('Título');
  mockLeave.mockRejectedValueOnce(new Error('señuelo privado'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
  });
  expect(screen.getByDisplayValue('Título')).toBeTruthy();
  expect(
    (screen.getByRole('button', { name: 'Dejar de recibir esta nota' }) as HTMLButtonElement)
      .disabled
  ).toBe(false);
});
it('una recarga anterior a la salida no vuelve a insertar la nota', async () => {
  render(<Harness />);
  await screen.findByDisplayValue('Título');
  let finish!: (r: { sharedNotes: SharedNote[] }) => void;
  mockGet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  fireEvent.click(screen.getByText('Recargar'));
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
  });
  await act(async () => {
    finish({ sharedNotes: [note] });
  });
  expect(screen.queryByDisplayValue('Título')).toBeNull();
});
