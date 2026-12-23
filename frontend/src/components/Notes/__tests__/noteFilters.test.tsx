import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import NoteSort, { initialNoteFilters } from '../NoteSort';
import DateFilter from '../DateFilter';
import { Note } from '../../../types';
import { noteService } from '../../../services/api';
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
it('el buscador está a la vista al entrar, con el texto que hubiera y sin robar el cursor', async () => {
  render(
    <NoteSort
      notes={notes}
      filters={{ ...initialNoteFilters, searchText: 'Alfa' }}
      onFiltersChange={vi.fn()}
    />
  );
  await act(async () => {});
  const search = screen.getByRole('textbox', { name: 'Buscar en notas' });
  expect(search).toBeVisible();
  expect(search).toHaveValue('Alfa');
  expect(search).not.toHaveFocus();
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
it('Escape y la equis vacían la búsqueda y dejan el cursor en ella', async () => {
  function Harness() {
    const [filters, setFilters] = React.useState(initialNoteFilters);
    return <NoteSort notes={notes} filters={filters} onFiltersChange={setFilters} />;
  }
  render(<Harness />);
  await act(async () => {});
  const search = screen.getByRole('textbox', { name: 'Buscar en notas' });
  search.focus();
  fireEvent.change(search, { target: { value: 'alfa' } });
  // `false`: la tecla ya está atendida y no cierra además la nota abierta en el panel
  expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(false);
  expect(search).toHaveValue('');
  expect(search).toHaveFocus();
  // Sin texto que vaciar, Escape sigue su camino
  expect(fireEvent.keyDown(search, { key: 'Escape' })).toBe(true);

  fireEvent.change(search, { target: { value: 'beta' } });
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
  expect(search).toHaveValue('');
  expect(search).toHaveFocus();
});
