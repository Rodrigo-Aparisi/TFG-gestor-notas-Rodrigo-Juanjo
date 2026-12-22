import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import Notes from '../Notes';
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
    deleteNote: vi.fn(),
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
      <Notes />
    </MemoryRouter>
  );
  await screen.findByDisplayValue('needle b');
  await waitFor(() => expect(first(view.container)).toBe('a'));
  expect(view.container.querySelectorAll('.masonry-grid_column').length).toBeGreaterThan(1);
  if (search) {
    fireEvent.click(screen.getByTitle('Buscar en notas'));
    fireEvent.change(screen.getByPlaceholderText('Buscar en notas...'), {
      target: { value: 'needle' },
    });
  }
  const title = screen.getByDisplayValue('needle b');
  const textarea = title
    .closest('[data-note-id]')!
    .querySelector<HTMLTextAreaElement>('[data-note-content]')!;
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
it.each([false, true])(
  'G7 guarda entre título y texto sin remonte ni pérdida de foco (búsqueda=%s)',
  async search => {
    const { container, textarea } = await edit(search);
    expect(textarea).toHaveFocus();
    expect(container.querySelector('[data-note-id=b] [data-note-content]')).toBe(textarea);
    expect(first(container)).toBe('a');
    act(() => {
      textarea.blur();
    });
    await waitFor(() => {
      if (search) expect(container.querySelector('[data-note-id=b]')).toBeNull();
      else expect(first(container)).toBe('b');
    });
  }
);
it.each(['orden', 'búsqueda', 'fecha', 'fijado'])(
  'G7 el cambio explícito de %s se aplica durante la edición',
  async action => {
    const { container } = await edit();
    if (action === 'orden') {
      // El primer clic ordena de la A a la Z y el segundo, al revés
      const byTitle = () => {
        fireEvent.click(screen.getByRole('button', { name: /^Ordenar notas/ }));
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
    if (action === 'fijado') {
      vi.mocked(noteService.togglePin).mockResolvedValue({
        note: { ...notes[1], is_pinned: true },
      });
      fireEvent.click(
        within(container.querySelector('[data-note-id=b]') as HTMLElement).getByTitle('Fijar nota')
      );
    }
    await waitFor(() => {
      if (action === 'fecha') expect(container.querySelector('[data-note-id=b]')).toBeNull();
      else expect(first(container)).toBe(action === 'búsqueda' ? 'c' : 'b');
    });
  }
);
it.each(['Fijar nota', 'Compartir nota', 'Eliminar'])(
  'G7 mantiene el foco y el orden al pasar del texto al botón %s',
  async label => {
    const { container } = await edit();
    const card = container.querySelector('[data-note-id=b]') as HTMLElement;
    const button =
      label === 'Eliminar' ? within(card).getByText(label) : within(card).getByTitle(label);
    act(() => button.focus());
    expect(button).toHaveFocus();
    expect(container.querySelector('[data-note-id=b]')).toBe(card);
    expect(first(container)).toBe('a');
    act(() => screen.getByPlaceholderText('Añade una nota...').focus());
    await waitFor(() => expect(first(container)).toBe('b'));
  }
);
it('G7 libera la lista al recibir foco fuera aunque la tarjeta enfocada desaparezca sin blur', async () => {
  const { container, textarea } = await edit();
  // El navegador puede retirar el elemento enfocado sin emitir blur.
  textarea.remove();
  const outside = document.createElement('button');
  document.body.append(outside);
  try {
    act(() => outside.focus());
    await waitFor(() => expect(first(container)).toBe('b'));
  } finally {
    outside.remove();
  }
});
it('G7 borrar elimina la tarjeta aunque haya una edición activa', async () => {
  const { container } = await edit();
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
  vi.mocked(noteService.deleteNote).mockResolvedValue(undefined);
  fireEvent.click(
    within(container.querySelector('[data-note-id=c]') as HTMLElement).getByText('Eliminar')
  );
  await waitFor(() => expect(container.querySelector('[data-note-id=c]')).toBeNull());
});
