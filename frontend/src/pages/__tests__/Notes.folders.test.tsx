import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import Notes from '../Notes';
import Navigation from '../../components/Layout/Navigation';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { noteService } from '../../services/api';
import { draftStore } from '../../services/draftStore';
import { Note } from '../../types';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('../../services/api', () => ({
  noteService: {
    getNotes: vi.fn(),
    getGroups: vi.fn(),
    getSharedNotes: vi.fn(),
    getUserSortPreferences: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    createGroup: vi.fn(),
    addNoteToGroup: vi.fn(),
    removeNoteFromGroup: vi.fn(),
  },
}));

const row = (id: string) =>
  ({
    id,
    title: `Nota ${id}`,
    content: 'Texto',
    version: 1,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    is_pinned: false,
  }) as Note;
const folder = (id: string, name: string, note_ids: string[] = []) => ({
  id,
  name,
  color: '#336699',
  note_ids,
});

const desktop = (matches: boolean) =>
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: matches && media.includes('min-width'),
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  draftStore.clear();
  draftStore.activate('u');
  desktop(false);
  vi.spyOn(toast, 'error').mockReturnValue('');
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [row('a'), row('b')] });
  vi.mocked(noteService.getGroups).mockResolvedValue({
    groups: [folder('1', 'Casa', ['a']), folder('2', 'Trabajo', ['a'])],
  } as never);
  vi.mocked(noteService.getSharedNotes).mockResolvedValue({ sharedNotes: [] });
  vi.mocked(noteService.getUserSortPreferences).mockResolvedValue({
    success: true,
    preferences: { sortType: 'date', sortDirection: 'desc' },
  });
  vi.mocked(noteService.createNote).mockResolvedValue({ note: row('nueva') } as never);
  vi.mocked(noteService.addNoteToGroup).mockResolvedValue({} as never);
  vi.mocked(noteService.removeNoteFromGroup).mockResolvedValue({} as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = async (at = '/notes') => {
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <FoldersProvider account="u">
        <Navigation />
        <Notes />
      </FoldersProvider>
    </MemoryRouter>
  );
  await screen.findByRole('button', { name: 'Nota a' });
  return view;
};
const sidebar = () => within(screen.getByRole('navigation', { name: 'Principal' }));
const newNote = () => fireEvent.click(sidebar().getByRole('button', { name: 'Nueva nota' }));
const card = (container: HTMLElement, id: string) =>
  within(container.querySelector<HTMLElement>(`.note-card[data-note-id="${id}"]`)!);
const write = async (text: string) => {
  const area = screen.getByRole('textbox', { name: 'Contenido de la nota' });
  fireEvent.change(area, { target: { value: text } });
  await act(async () => {
    fireEvent.blur(area);
  });
};
const folders = () => fireEvent.click(screen.getByRole('button', { name: /^Carpetas/ }));

it('la tarjeta dice en qué carpetas está, menos la que se está viendo', async () => {
  const { container, unmount } = await show();
  expect(card(container, 'a').getByText('Casa')).toBeInTheDocument();
  expect(card(container, 'a').getByText('Trabajo')).toBeInTheDocument();
  expect(card(container, 'b').queryByText('Casa')).toBeNull();
  unmount();
  const inside = await show('/notes?group=1');
  await waitFor(() => expect(card(inside.container, 'a').queryByText('Casa')).toBeNull());
  expect(card(inside.container, 'a').getByText('Trabajo')).toBeInTheDocument();
});

it('desde la nota se pone y se quita de varias carpetas sin cerrar la lista', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Nota b' }));
  folders();
  const casa = screen.getByRole('menuitemcheckbox', { name: 'Casa' });
  expect(casa).toHaveAttribute('aria-checked', 'false');
  await act(async () => {
    fireEvent.click(casa);
  });
  expect(noteService.addNoteToGroup).toHaveBeenCalledWith('1', 'b');
  expect(screen.getByRole('menuitemcheckbox', { name: 'Casa' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Casa' }));
  });
  expect(noteService.removeNoteFromGroup).toHaveBeenCalledWith('1', 'b');
});

it('si no se puede poner en la carpeta, se dice y la casilla sigue vacía', async () => {
  vi.mocked(noteService.addNoteToGroup).mockRejectedValue(new Error('red'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Nota b' }));
  folders();
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Casa' }));
  });
  expect(toast.error).toHaveBeenCalledWith('No se pudo poner la nota en la carpeta Casa');
  expect(screen.getByRole('menuitemcheckbox', { name: 'Casa' })).toHaveAttribute(
    'aria-checked',
    'false'
  );
});

it('una carpeta nueva creada desde la nota la lleva dentro, y no las seleccionadas', async () => {
  vi.mocked(noteService.createGroup).mockResolvedValue({
    group: folder('3', 'Viajes', ['b']),
  } as never);
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Nota b' }));
  folders();
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Nueva carpeta' }));
  });
  fireEvent.change(screen.getByLabelText('Nombre de la carpeta'), {
    target: { value: 'Viajes' },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Crear carpeta' }));
  });
  expect(noteService.createGroup).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Viajes', noteIds: ['b'] })
  );
});

it('una nota creada dentro de una carpeta entra en ella', async () => {
  await show('/notes?group=1');
  newNote();
  expect(within(screen.getByRole('dialog')).getByText('Casa')).toBeInTheDocument();
  await write('Pan');
  await waitFor(() => expect(noteService.addNoteToGroup).toHaveBeenCalledWith('1', 'nueva'));
  expect(noteService.createNote).toHaveBeenCalledOnce();
});

it('fuera de una carpeta, la nota nueva no entra en ninguna', async () => {
  await show();
  newNote();
  await write('Pan');
  await waitFor(() => expect(noteService.createNote).toHaveBeenCalledOnce());
  expect(noteService.addNoteToGroup).not.toHaveBeenCalled();
});

it('si la nota nueva no entra en la carpeta, queda guardada y se avisa', async () => {
  vi.mocked(noteService.addNoteToGroup).mockRejectedValue(new Error('red'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await show('/notes?group=1');
  newNote();
  await write('Pan');
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'La nota se ha guardado, pero no ha entrado en la carpeta Casa'
    )
  );
  expect(screen.getByRole('textbox', { name: 'Contenido de la nota' })).toBeInTheDocument();
  expect(noteService.createNote).toHaveBeenCalledOnce();
});

describe('tablero o lista', () => {
  const list = () => fireEvent.click(screen.getByRole('button', { name: 'Ver como lista' }));

  it('el botón cambia a filas y vuelve al tablero', async () => {
    const { container } = await show();
    expect(container.querySelector('.masonry-grid')).not.toBeNull();
    list();
    expect(container.querySelector('.masonry-grid')).toBeNull();
    expect(container.querySelectorAll('.note-list .note-row')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Ver como tablero' }));
    expect(container.querySelector('.masonry-grid')).not.toBeNull();
  });

  it('en el escritorio la lista abre la nota al lado y marca su fila', async () => {
    desktop(true);
    const { container } = await show();
    list();
    fireEvent.click(screen.getByRole('button', { name: 'Nota a' }));
    expect(container.querySelector('.notes-layout .note-editor-panel')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Nota a' })).toHaveAttribute('aria-current', 'true');
    // Se pasa a otra nota sin cerrar
    fireEvent.click(screen.getByRole('button', { name: 'Nota b' }));
    expect(screen.getByRole('button', { name: 'Nota b' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('textbox', { name: 'Título de la nota' })).toHaveValue('Nota b');
  });

  it('en una pantalla estrecha la lista abre la nota en su ventana', async () => {
    const { container } = await show();
    list();
    fireEvent.click(screen.getByRole('button', { name: 'Nota a' }));
    expect(container.querySelector('.note-editor-panel')).toBeNull();
    expect(document.querySelector('.note-editor-window')).not.toBeNull();
  });
});
