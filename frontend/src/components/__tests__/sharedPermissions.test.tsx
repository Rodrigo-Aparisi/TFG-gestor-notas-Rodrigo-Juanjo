import { MemoryRouter } from 'react-router-dom';
import * as confirmDialogs from '../../utils/confirmDialog';
import { draftStore } from '../../services/draftStore';
import { PrivateImage } from '../PrivateImage';
import React from 'react';
import toast from 'react-hot-toast';
import { act, render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import SharedNoteCard from '../Notes/SharedNoteCard';
import SharedEditor from '../Notes/SharedEditor';
import NoteImage from '../Notes/NoteImage';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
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
type Leave = (id: string) => Promise<boolean>;
const Card = ({ note: shown, onLeave = vi.fn() }: { note: SharedNote; onLeave?: Leave }) => (
  <SharedNoteCard note={shown} onOpen={vi.fn()} onLeave={onLeave} onExport={vi.fn()} />
);
const Open = ({ note: shown }: { note: SharedNote }) => (
  <SharedEditor
    note={shown}
    drafts={useNoteDrafts<SharedNote>(
      async (id, fields) => (await mockUpdate(id, fields)).note,
      'shared'
    )}
    onClose={vi.fn()}
    onLeave={vi.fn()}
    onExport={vi.fn()}
  />
);
const title = () => screen.getByRole('textbox', { name: 'Título de la nota' });
const card = () => screen.queryByRole('button', { name: 'Título' });
const leave = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dejar de recibir esta nota' }));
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
      <span data-testid="has">{String(shared.sharedNotes.length > 0)}</span>
      <button onClick={() => void shared.loadSharedNotes()}>Recargar</button>
      {shared.sharedNotes.map(n => (
        <SharedNoteCard
          key={n.id}
          note={n}
          onOpen={vi.fn()}
          onLeave={shared.handleLeaveSharedNote}
          onExport={vi.fn()}
        />
      ))}
    </>
  );
}
it('una imagen puesta en el texto se ve en su sitio, no como quitada ni otra vez debajo', () => {
  const id = '22222222-2222-4222-8222-222222222222';
  const images = [`/api/media/shared/n/attachments/${id}`];
  const shown = { ...note, content: `antes ![[img:${id}]] después`, images };
  render(<Open note={shown} />, { wrapper: MemoryRouter });
  expect(document.querySelector('.note-picture img')).toBeTruthy();
  expect(screen.queryByText('Imagen quitada')).toBeNull();
  expect(document.querySelector('.note-editor-images img')).toBeNull();
});
it('una imagen del texto que no se comparte lo dice, y no que la hayan quitado', () => {
  const id = '22222222-2222-4222-8222-222222222222';
  const hidden = { ...note, content: `antes ![[img:${id}]]`, images: [], include_images: false };
  const view = render(<Open note={hidden} />, { wrapper: MemoryRouter });
  expect(screen.getByText('Imagen no compartida')).toBeTruthy();
  expect(screen.queryByText('Imagen quitada')).toBeNull();
  // Compartidas ya las imágenes, si sigue faltando es que la han quitado.
  view.rerender(<Open note={{ ...hidden, include_images: true }} />);
  expect(screen.getByText('Imagen quitada')).toBeTruthy();
  expect(screen.queryByText('Imagen no compartida')).toBeNull();
});
it('el editor ve imágenes pero solo guarda título y contenido', async () => {
  render(<Open note={note} />, { wrapper: MemoryRouter });
  expect(document.querySelector('.note-editor-images img')).toBeTruthy();
  expect(screen.queryByTitle('Eliminar imagen')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Añadir imagen' })).toBeNull();
  expect(document.querySelector('input[type="file"]')).toBeNull();
  fireEvent.change(title(), { target: { value: 'Nuevo' } });
  await act(async () => {
    fireEvent.blur(title());
  });
  expect(mockUpdate).toHaveBeenCalledWith('n', { title: 'Nuevo' });
});
it('el lector sin imágenes no tiene edición ni descriptores renderizados', () => {
  render(<Open note={{ ...note, can_edit: false, include_images: false }} />, {
    wrapper: MemoryRouter,
  });
  expect(title()).toHaveAttribute('readonly');
  expect(document.querySelector('.note-editor img')).toBeNull();
});
it('un cambio de permisos con el mismo id actualiza la nota abierta', () => {
  const view = render(<Open note={note} />, { wrapper: MemoryRouter });
  expect(title()).not.toHaveAttribute('readonly');
  view.rerender(<Open note={{ ...note, can_edit: false, include_images: false }} />);
  expect(title()).toHaveAttribute('readonly');
  expect(document.querySelector('.note-editor img')).toBeNull();
});
it('la tarjeta solo enseña la imagen si quien comparte la incluye', () => {
  const view = render(<Card note={note} />);
  expect(document.querySelector('img')).toBeTruthy();
  view.rerender(<Card note={{ ...note, include_images: false }} />);
  expect(document.querySelector('img')).toBeNull();
});
it('NoteImage conserva el borrado explícito para su propietario', () => {
  const remove = vi.fn();
  render(<NoteImage imageUrl="/a.png" index={0} onDelete={remove} />);
  fireEvent.click(screen.getByTitle('Eliminar imagen'));
  expect(remove).toHaveBeenCalledTimes(1);
});
it('abandonar retira la tarjeta y el indicador después del éxito', async () => {
  render(<Harness />);
  await screen.findByRole('button', { name: 'Título' });
  leave();
  await act(async () => {});
  expect(mockLeave).toHaveBeenCalledWith('n');
  expect(card()).toBeNull();
  expect(screen.getByTestId('has').textContent).toBe('false');
});
it('cancelar salida no llama al servicio', async () => {
  render(<Harness />);
  await screen.findByRole('button', { name: 'Título' });
  vi.mocked(confirmDialogs.confirmDialog).mockResolvedValue(false);
  leave();
  expect(mockLeave).not.toHaveBeenCalled();
  expect(card()).toBeTruthy();
});

it.each(['nota', 'sesión'])(
  'la respuesta solo vale para la nota y la sesión de la pregunta (cambia: %s)',
  async change => {
    let answer!: (value: boolean) => void;
    vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve;
        })
    );
    const onLeave = vi.fn().mockResolvedValue(true);
    const view = render(<Card note={note} onLeave={onLeave} />);
    leave();
    if (change === 'nota') view.rerender(<Card note={{ ...note, id: 'otra' }} onLeave={onLeave} />);
    else act(() => tokenStore.clear());
    await act(async () => answer(true));
    expect(onLeave.mock.calls).toEqual(change === 'nota' ? [['n']] : []);
  }
);
it('un fallo de salida conserva la nota y deja volver a intentarlo', async () => {
  render(<Harness />);
  await screen.findByRole('button', { name: 'Título' });
  mockLeave.mockRejectedValueOnce(new Error('señuelo privado'));
  leave();
  await act(async () => {});
  expect(card()).toBeTruthy();
  leave();
  await act(async () => {});
  expect(card()).toBeNull();
});
it('una recarga anterior a la salida no vuelve a insertar la nota', async () => {
  render(<Harness />);
  await screen.findByRole('button', { name: 'Título' });
  let finish!: (r: { sharedNotes: SharedNote[] }) => void;
  mockGet.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  fireEvent.click(screen.getByText('Recargar'));
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  leave();
  await act(async () => {});
  await act(async () => {
    finish({ sharedNotes: [note] });
  });
  expect(card()).toBeNull();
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
  await screen.findByRole('button', { name: 'Título' });
  leave();
  await waitFor(() =>
    expect(error).toHaveBeenCalledExactlyOnceWith('Demasiadas solicitudes. Espera un minuto.')
  );
  leave();
  await waitFor(() => expect(success).toHaveBeenCalledWith('Ya no recibes esta nota'));
});
