import * as confirmDialogs from '../../../utils/confirmDialog';
import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import NoteSort, { initialNoteFilters } from '../NoteSort';
import DateFilter from '../DateFilter';
import GroupSidebar from '../GroupSidebar';
import CreateNoteForm from '../CreateNoteForm';
import { Note } from '../../../types';
import { noteService } from '../../../services/api';
import { openMenu } from '../../__tests__/openMenu';
vi.mock('../../../services/api', () => ({
  noteService: { getUserSortPreferences: vi.fn(), saveUserSortPreferences: vi.fn() },
}));
const notes = [
  { id: 'a', title: 'Alfa', content: '', created_at: '2026-01-01', updated_at: '2026-02-01' },
  { id: 'b', title: 'Beta', content: '', created_at: '2026-01-02', updated_at: '2026-01-02' },
] as Note[];
beforeEach(() => {
  vi.mocked(noteService.getUserSortPreferences).mockResolvedValue({
    success: true,
    preferences: { sortType: 'date', sortDirection: 'desc' },
  });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});
it('N7 ordena por modificación y mantiene las fijadas en otros órdenes', async () => {
  const filtered = vi.fn();
  const view = render(<NoteSort notes={notes} onNotesFiltered={filtered} />);
  await waitFor(() => expect(filtered).toHaveBeenLastCalledWith(notes));
  view.rerender(
    <NoteSort notes={[notes[0], { ...notes[1], is_pinned: true }]} onNotesFiltered={filtered} />
  );
  await waitFor(() => expect(filtered.mock.lastCall?.[0][0].id).toBe('b'));
});
it('N3 mantiene búsqueda al refrescar y vacía resultados al borrar la última', async () => {
  const filtered = vi.fn();
  const view = render(<NoteSort notes={notes} onNotesFiltered={filtered} />);
  await waitFor(() => expect(filtered).toHaveBeenCalled());
  fireEvent.click(screen.getByTitle('Buscar en notas'));
  fireEvent.change(screen.getByPlaceholderText('Buscar en notas...'), {
    target: { value: 'Alfa' },
  });
  view.rerender(<NoteSort notes={[]} onNotesFiltered={filtered} />);
  await waitFor(() => expect(filtered).toHaveBeenLastCalledWith([]));
  expect(screen.getByPlaceholderText('Buscar en notas...')).toHaveValue('Alfa');
});
it('N8 desde enero 31 avanza a febrero', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 31));
  render(<DateFilter notes={notes} onDateFilter={vi.fn()} onClearFilter={vi.fn()} />);
  fireEvent.click(screen.getByTitle('Filtrar por fecha'));
  fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
  expect(screen.getByText('febrero de 2026')).toBeVisible();
});
it('P1 no muestra lápiz ni flechas sin acciones', () => {
  render(
    <GroupSidebar
      groups={[
        { id: 'a', name: 'A', color: '', noteIds: [] },
        { id: 'b', name: 'B', color: '', noteIds: [] },
      ]}
      activeGroup="trash"
      onGroupSelect={vi.fn()}
      onDeleteGroup={vi.fn()}
    />
  );
  openMenu('Acciones de A');
  expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Eliminar carpeta']);
});
it('N9 N11 nota nueva fallida queda abierta y no ofrece exportar', async () => {
  const close = vi.fn();
  render(
    <CreateNoteForm
      newNote={{ title: 'Título', content: 'Texto', images: [] }}
      isExpanded
      isLoading={false}
      setNewNote={vi.fn()}
      setIsExpanded={close}
      handleCreateNote={vi.fn().mockResolvedValue(false)}
      handleKeyDown={vi.fn()}
      insertList={vi.fn()}
      handleImageUpload={vi.fn()}
      autoResizeTextarea={vi.fn()}
      handleExportNote={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /Crear/ }));
  await waitFor(() => expect(close).not.toHaveBeenCalled());
  expect(screen.queryByTitle('Exportar')).toBeNull();
});

it('crear una nota sin título lo dice junto al campo y no la envía', () => {
  const create = vi.fn();
  render(
    <CreateNoteForm
      newNote={{ title: ' ', content: 'Texto', images: [] }}
      isExpanded
      isLoading={false}
      setNewNote={vi.fn()}
      setIsExpanded={vi.fn()}
      handleCreateNote={create}
      handleKeyDown={vi.fn()}
      insertList={vi.fn()}
      handleImageUpload={vi.fn()}
      autoResizeTextarea={vi.fn()}
      handleExportNote={vi.fn()}
    />
  );
  const title = screen.getByRole('textbox', { name: 'Título de la nueva nota' });
  expect(title).toBeValid();
  fireEvent.click(screen.getByRole('button', { name: /Crear/ }));
  expect(create).not.toHaveBeenCalled();
  expect(title).toBeInvalid();
  expect(title).toHaveAccessibleDescription('Escribe un título para crear la nota');
  expect(title).toHaveFocus();
  fireEvent.change(title, { target: { value: 'Compra' } });
  expect(title).toBeValid();
});

it.each(['texto', 'preferencia'])('G5 la búsqueda se abre por %s al montar', async reason => {
  if (reason === 'preferencia') localStorage.setItem('notesShowSearch', 'true');
  render(
    <NoteSort
      notes={notes}
      filters={{ ...initialNoteFilters, searchText: reason === 'texto' ? 'Alfa' : '' }}
      onFiltersChange={vi.fn()}
    />
  );
  expect(screen.getByPlaceholderText('Buscar en notas...')).toBeVisible();
});
it('G5 un rango activo muestra indicador y permite limpiarlo tras montar', () => {
  const clear = vi.fn();
  render(
    <DateFilter
      notes={notes}
      range={{ startDate: new Date(2026, 0, 1), endDate: null }}
      onRangeChange={vi.fn()}
      onDateFilter={vi.fn()}
      onClearFilter={clear}
    />
  );
  expect(screen.getByTitle('Filtrar por fecha')).toHaveClass('active');
  fireEvent.click(screen.getByTitle('Filtrar por fecha'));
  fireEvent.click(screen.getByTitle('Limpiar filtro'));
  expect(clear).toHaveBeenCalledOnce();
});

it('el primer clic en Título ordena de la A a la Z y el segundo al revés', async () => {
  const filtered = vi.fn();
  render(<NoteSort notes={[notes[1], notes[0]]} onNotesFiltered={filtered} />);
  const byTitle = () => {
    fireEvent.click(screen.getByRole('button', { name: /^Ordenar notas/ }));
    return screen.getByRole('menuitem', { name: 'Por título' });
  };
  await waitFor(() => expect(filtered).toHaveBeenCalled());
  const ids = () => (filtered.mock.lastCall?.[0] as Note[]).map(n => n.id);
  fireEvent.click(byTitle());
  await waitFor(() => expect(ids()).toEqual(['a', 'b']));
  fireEvent.click(byTitle());
  await waitFor(() => expect(ids()).toEqual(['b', 'a']));
});
it('cancelar una nota nueva pregunta solo si hay algo escrito', async () => {
  const confirm = vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(false);
  const setNewNote = vi.fn();
  const setIsExpanded = vi.fn();
  const form = (content: string) => (
    <CreateNoteForm
      newNote={{ title: '', content, images: [] }}
      isExpanded
      isLoading={false}
      setNewNote={setNewNote}
      setIsExpanded={setIsExpanded}
      handleCreateNote={vi.fn()}
      handleKeyDown={vi.fn()}
      insertList={vi.fn()}
      handleImageUpload={vi.fn()}
      autoResizeTextarea={vi.fn()}
      handleExportNote={vi.fn()}
    />
  );
  const view = render(form('Texto'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  });
  expect(confirm).toHaveBeenCalledOnce();
  expect(setNewNote).not.toHaveBeenCalled();
  expect(setIsExpanded).not.toHaveBeenCalled();
  view.rerender(form(''));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  });
  expect(confirm).toHaveBeenCalledOnce();
  expect(setIsExpanded).toHaveBeenCalledWith(false);
  confirm.mockRestore();
});

it('el formulario espera la respuesta y no descarta un borrador posterior', async () => {
  let answer!: (value: boolean) => void;
  const confirm = vi.spyOn(confirmDialogs, 'confirmDialog').mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  const setNewNote = vi.fn();
  const setIsExpanded = vi.fn();
  const form = (content: string) => (
    <CreateNoteForm
      newNote={{ title: 'Título', content, images: [] }}
      isExpanded
      isLoading={false}
      setNewNote={setNewNote}
      setIsExpanded={setIsExpanded}
      handleCreateNote={vi.fn()}
      handleKeyDown={vi.fn()}
      insertList={vi.fn()}
      handleImageUpload={vi.fn()}
      autoResizeTextarea={vi.fn()}
      handleExportNote={vi.fn()}
    />
  );
  const view = render(form('Primero'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(screen.getByDisplayValue('Primero')).toBeVisible();
  expect(setIsExpanded).not.toHaveBeenCalled();
  view.rerender(form('Posterior'));
  await act(async () => answer(true));
  expect(setNewNote).not.toHaveBeenCalled();
  expect(setIsExpanded).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Posterior')).toBeVisible();
  confirm.mockRestore();
});
it('U10 la lupa lleva el cursor a la casilla, pero cargar la página no', async () => {
  const filtered = vi.fn();
  const view = render(<NoteSort notes={notes} onNotesFiltered={filtered} />);
  await waitFor(() => expect(filtered).toHaveBeenCalled());
  fireEvent.click(screen.getByTitle('Buscar en notas'));
  expect(screen.getByPlaceholderText('Buscar en notas...')).toHaveFocus();
  view.unmount();

  // La casilla se recuerda abierta: al volver a entrar no debe robar el cursor
  filtered.mockClear();
  render(<NoteSort notes={notes} onNotesFiltered={filtered} />);
  await waitFor(() => expect(filtered).toHaveBeenCalled());
  expect(screen.getByPlaceholderText('Buscar en notas...')).not.toHaveFocus();
});
it('U10 el filtro de fecha explica cómo elegir un día o un rango', () => {
  render(<DateFilter notes={notes} onDateFilter={vi.fn()} onClearFilter={vi.fn()} />);
  fireEvent.click(screen.getByTitle('Filtrar por fecha'));
  expect(screen.getByText(/Pulsa un día para ver solo ese/)).toBeVisible();
});

it('el botón de ordenar dice el orden que hay puesto', async () => {
  render(<NoteSort notes={notes} />);
  const button = screen.getByRole('button', { name: /^Ordenar notas/ });
  expect(button).toHaveAccessibleName('Ordenar notas: Por modificación, descendente');
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Por título' }));
  await waitFor(() => expect(button).toHaveAccessibleName('Ordenar notas: Por título, ascendente'));
});
it('Escape vacía la búsqueda, la cierra y devuelve el foco a la lupa', async () => {
  function Harness() {
    const [filters, setFilters] = React.useState(initialNoteFilters);
    return (
      <div>
        <output>{filters.searchText}</output>
        <NoteSort notes={notes} filters={filters} onFiltersChange={setFilters} />
      </div>
    );
  }
  render(<Harness />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: 'Buscar en notas' }));
  const search = screen.getByRole('textbox', { name: 'Buscar en notas' });
  fireEvent.change(search, { target: { value: 'alfa' } });
  expect(screen.getByRole('status')).toHaveTextContent('alfa');
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Buscar en notas' })).toBeNull();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(screen.getByRole('button', { name: 'Buscar en notas' })).toHaveFocus();
  expect(localStorage.getItem('notesShowSearch')).toBe('false');
});
