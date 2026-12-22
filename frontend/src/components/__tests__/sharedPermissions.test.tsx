import * as confirmDialogs from '../../utils/confirmDialog';
import { draftStore } from '../../services/draftStore';
import { PrivateImage } from '../PrivateImage';
import React from 'react';
import toast from 'react-hot-toast';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import SharedNoteCard from '../Notes/SharedNoteCard';
import NoteImage from '../Notes/NoteImage';
import { useSharedNotes } from '../../hooks/useSharedNotes';
import { SharedNote } from '../../types';
import { tokenStore } from '../../services/tokenStore';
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
const mockGet = vi.fn<() => Promise<{ sharedNotes: SharedNote[] }>>();
const mockLeave = vi.fn<(id: string) => Promise<void>>();
const mockUpdate = vi.fn<(id: string, body: unknown) => Promise<{ note: SharedNote }>>();
vi.mock('../../services/api', () => ({
  noteService: {
    getSharedNotes: () => mockGet(),
    leaveSharedNote: (id: string) => mockLeave(id),
    updateSharedNote: (id: string, body: unknown) => mockUpdate(id, body),
  },
}));
vi.mock('../PrivateImage', () => ({ PrivateImage: vi.fn() }));
const props = {
  focusedNoteId: null,
  handleFocus: () => {},
  handleFocusIndicatorClick: () => {},
  autoResizeTextarea: () => {},
};
beforeEach(() => {
  draftStore.clear();
  draftStore.activate('cuenta');
  mockGet.mockReset().mockResolvedValue({ sharedNotes: [note] });
  vi.mocked(PrivateImage).mockImplementation(({ src, alt }) => <img src={src} alt={alt} />);
  mockLeave.mockReset().mockResolvedValue(undefined);
  mockUpdate.mockReset().mockResolvedValue({ note: { ...note, title: 'Nuevo', version: 2 } });
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
  expect(mockUpdate).toHaveBeenCalledWith('n', { title: 'Nuevo' });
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
  const remove = vi.fn();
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
  vi.mocked(confirmDialogs.confirmDialog).mockResolvedValue(false);
  fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
  expect(mockLeave).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Título')).toBeTruthy();
});

it.each(['nota', 'sesión', 'desmontaje'])(
  'no abandona una nota tras cambiar %s durante la pregunta',
  async change => {
    let answer!: (value: boolean) => void;
    vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve;
        })
    );
    const leave = vi.fn().mockResolvedValue(true);
    const card = (id: string) => (
      <SharedNoteCard {...props} note={{ ...note, id }} handleLeaveSharedNote={leave} />
    );
    const view = render(card('n'));
    fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
    if (change === 'nota') view.rerender(card('otra'));
    else if (change === 'sesión') act(() => tokenStore.clear());
    else view.unmount();
    await act(async () => answer(true));
    expect(leave).not.toHaveBeenCalled();
  }
);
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
const limited = {
  response: {
    status: 429,
    data: { error: { message: 'Demasiadas solicitudes. Espera un minuto.', code: 'LIMIT' } },
  },
};
it('dejar de recibir una nota se confirma, y si falla dice por qué', async () => {
  const success = vi.spyOn(toast, 'success').mockReturnValue('');
  const error = vi.spyOn(toast, 'error').mockReturnValue('');
  render(<Harness />);
  fireEvent.click(screen.getByText('Recargar'));
  mockLeave.mockRejectedValueOnce(limited);
  fireEvent.click(await screen.findByRole('button', { name: 'Dejar de recibir esta nota' }));
  await waitFor(() =>
    expect(error).toHaveBeenCalledExactlyOnceWith('Demasiadas solicitudes. Espera un minuto.')
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Dejar de recibir esta nota' })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir esta nota' }));
  await waitFor(() => expect(success).toHaveBeenCalledWith('Ya no recibes esta nota'));
});
