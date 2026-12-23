import React from 'react';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import Notes from '../Notes';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { noteService } from '../../services/api';
import { draftStore } from '../../services/draftStore';
import { Note } from '../../types';
vi.mock('../../services/api', () => ({
  noteService: {
    getNotes: vi.fn(),
    getGroups: vi.fn(),
    getSharedNotes: vi.fn(),
    getUserSortPreferences: vi.fn(),
    saveUserSortPreferences: vi.fn(),
    updateNote: vi.fn(),
    trashNotes: vi.fn(),
    togglePin: vi.fn(),
  },
}));
const notes = ['a', 'b', 'c', 'd'].map((id, i) => ({
  id,
  title: `needle ${id}`,
  content: 'Texto',
  version: 1,
  created_at: `2026-01-0${i + 1}`,
  updated_at: `2026-02-0${4 - i}`,
  is_pinned: false,
})) as Note[];
beforeEach(() => {
  localStorage.clear();
  draftStore.clear();
  draftStore.activate('u');
  vi.stubGlobal('innerWidth', 1000);
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes });
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  vi.mocked(noteService.getSharedNotes).mockResolvedValue({ sharedNotes: [] });
  vi.mocked(noteService.getUserSortPreferences).mockResolvedValue({
    success: true,
    preferences: { sortType: 'date', sortDirection: 'desc' },
  });
});
afterEach(() => vi.unstubAllGlobals());
const first = (container: HTMLElement) =>
  container.querySelector('.masonry-grid [data-note-id]')?.getAttribute('data-note-id');
async function edit(search = false) {
  let resolve!: (value: { note: Note }) => void;
  vi.mocked(noteService.updateNote).mockImplementation(
    () =>
      new Promise(done => {
        resolve = done;
      })
  );
  const view = render(
    <MemoryRouter>
      <FoldersProvider account="u">
        <Notes />
      </FoldersProvider>
    </MemoryRouter>
  );
  await screen.findByRole('button', { name: 'needle b' });
  await waitFor(() => expect(first(view.container)).toBe('a'));
  expect(view.container.querySelectorAll('.masonry-grid_column').length).toBeGreaterThan(1);
  if (search) {
    fireEvent.click(screen.getByTitle('Buscar en notas'));
    fireEvent.change(screen.getByPlaceholderText('Buscar en notas...'), {
      target: { value: 'needle' },
    });
  }
  fireEvent.click(screen.getByRole('button', { name: 'needle b' }));
  const title = screen.getByRole('textbox', { name: 'Título de la nota' });
  const textarea = screen.getByRole('textbox', { name: 'Contenido de la nota' });
  act(() => {
    title.focus();
  });
  fireEvent.change(title, { target: { value: search ? 'Fuera del filtro' : 'needle z' } });
  await act(async () => {
    textarea.focus();
  });
  await waitFor(() => expect(noteService.updateNote).toHaveBeenCalledOnce());
  await act(async () => {
    resolve({
      note: {
        ...notes[1],
        title: search ? 'Fuera del filtro' : 'needle z',
        updated_at: '2026-03-01',
        version: 2,
      },
    });
  });
  return { ...view, textarea };
}
const close = () => fireEvent.click(screen.getByRole('button', { name: 'Cerrar nota' }));

it.each([false, true])(
  'guardar no mueve la lista ni quita el foco hasta cerrar la nota (búsqueda=%s)',
  async search => {
    const { container, textarea } = await edit(search);
    expect(textarea).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Contenido de la nota' })).toBe(textarea);
    expect(first(container)).toBe('a');
    close();
    await waitFor(() => {
      if (search) expect(container.querySelector('.note-card[data-note-id=b]')).toBeNull();
      else expect(first(container)).toBe('b');
    });
    expect(screen.queryByRole('textbox', { name: 'Contenido de la nota' })).toBeNull();
  }
);
it.each(['orden', 'búsqueda', 'fecha'])(
  'cambiar %s con una nota abierta se aplica al momento',
  async action => {
    const { container } = await edit();
    if (action === 'orden') {
      // El primer clic ordena de la A a la Z y el segundo, al revés
      const byTitle = () => {
        fireEvent.click(screen.getByRole('button', { name: /^Ordenar notas/, hidden: true }));
        return screen.getByRole('menuitem', { name: 'Por título' });
      };
      fireEvent.click(byTitle());
      fireEvent.click(byTitle());
    }
    if (action === 'búsqueda') {
      fireEvent.click(screen.getByTitle('Buscar en notas'));
      fireEvent.change(screen.getByPlaceholderText('Buscar en notas...'), {
        target: { value: 'needle c' },
      });
    }
    if (action === 'fecha') {
      fireEvent.click(screen.getByTitle('Filtrar por fecha'));
      fireEvent.click(container.querySelector('.mini-day:not(.other-month)')!);
    }
    await waitFor(() => {
      if (action === 'fecha')
        expect(container.querySelector('.note-card[data-note-id=b]')).toBeNull();
      else expect(first(container)).toBe(action === 'búsqueda' ? 'c' : 'b');
    });
  }
);
it('fijar la nota abierta la sube al cerrarla', async () => {
  const { container } = await edit();
  vi.mocked(noteService.togglePin).mockResolvedValue({
    note: { ...notes[1], updated_at: '2025-01-01', is_pinned: true },
  });
  const editor = within(screen.getByRole('dialog'));
  await act(async () => {
    fireEvent.click(editor.getByRole('button', { name: 'Fijar nota' }));
  });
  expect(first(container)).toBe('a');
  close();
  await waitFor(() => expect(first(container)).toBe('b'));
});
it('mover a la papelera la nota abierta la quita y cierra el editor', async () => {
  const { container } = await edit();
  vi.mocked(noteService.trashNotes).mockResolvedValue(undefined);
  const editor = within(screen.getByRole('dialog'));
  fireEvent.click(editor.getByRole('button', { name: 'Más acciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Mover a la papelera' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(noteService.trashNotes).toHaveBeenCalledExactlyOnceWith(['b']);
  expect(container.querySelector('.note-card[data-note-id=b]')).toBeNull();
});
