import { LocalIcon } from '../LocalIcon';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Note, SortType, SortDirection } from '../../types';
import { noteService } from '../../services/api';
import { ActionMenu } from '../ActionMenu';
import { noteTitle } from '../../utils/noteTitle';
import '../../styles/noteSort.css';
import DateFilter from './DateFilter';
export type NoteFilters = {
  sortType: SortType;
  sortDirection: SortDirection;
  searchText: string;
  startDate: Date | null;
  endDate: Date | null;
};
export const initialNoteFilters: NoteFilters = {
  sortType: 'date',
  sortDirection: 'desc',
  searchText: '',
  startDate: null,
  endDate: null,
};
export function filterNotes(notes: Note[], filters: NoteFilters): Note[] {
  const { sortType, sortDirection, searchText, startDate, endDate } = filters;
  const query = searchText.trim().toLowerCase();
  return notes
    .filter(note => {
      if (query && !`${note.title} ${note.content || ''}`.toLowerCase().includes(query))
        return false;
      if (!startDate) return true;
      const date = new Date(note.created_at);
      if (!endDate) return date.toDateString() === startDate.toDateString();
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      return date >= startDate && date <= end;
    })
    .sort((a, b) => {
      const pin = Number(!!b.is_pinned) - Number(!!a.is_pinned);
      if (pin) return sortType === 'pinned' && sortDirection === 'asc' ? -pin : pin;
      const comparison =
        sortType === 'title'
          ? noteTitle(a).localeCompare(noteTitle(b))
          : new Date(a.updated_at || a.created_at).getTime() -
            new Date(b.updated_at || b.created_at).getTime();
      return sortDirection === 'asc' ? comparison : -comparison;
    });
}
interface NoteSortProps {
  notes: Note[];
  onNotesFiltered?: (notes: Note[]) => void;
  filters?: NoteFilters;
  onFiltersChange?: React.Dispatch<React.SetStateAction<NoteFilters>>;
  /** Más botones al final de la fila. */
  children?: React.ReactNode;
}
const NoteSort: React.FC<NoteSortProps> = ({
  notes,
  onNotesFiltered,
  filters: controlled,
  onFiltersChange,
  children,
}) => {
  const [local, setLocal] = useState(initialNoteFilters);
  const filters = controlled ?? local;
  const setFilters = onFiltersChange ?? setLocal;
  const { sortType, sortDirection, searchText } = filters;
  const update = (patch: Partial<NoteFilters>) =>
    setFilters(previous => ({ ...previous, ...patch }));
  const [showSearch, setShowSearch] = useState(
    () => Boolean(searchText) || localStorage.getItem('notesShowSearch') === 'true'
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  // Solo la lupa lleva el cursor a la casilla: si ya estaba abierta al cargar, no lo roba
  const openedByButton = useRef(false);
  useEffect(() => {
    if (showSearch && openedByButton.current) searchRef.current?.focus();
  }, [showSearch]);
  useEffect(() => {
    let live = true;
    void noteService
      .getUserSortPreferences()
      .then(response => {
        if (live && response.success && response.preferences)
          setFilters(prev => ({
            ...prev,
            sortType: response.preferences.sortType as SortType,
            sortDirection: response.preferences.sortDirection as SortDirection,
          }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [setFilters]);
  const filtered = useMemo(() => filterNotes(notes, filters), [notes, filters]);
  useEffect(() => {
    onNotesFiltered?.(filtered);
  }, [filtered, onNotesFiltered]);
  const handleSort = async (type: SortType) => {
    // Por título se empieza por la A; por fecha o fijadas, por lo más reciente.
    const first = type === 'title' ? 'asc' : 'desc';
    const other = sortDirection === 'desc' ? 'asc' : 'desc';
    const direction = type === sortType ? other : first;
    update({ sortType: type, sortDirection: direction });
    try {
      await noteService.saveUserSortPreferences(type, direction);
    } catch {
      /* La selección sigue activa en esta página. */
    }
  };
  const toggleSearch = (open: boolean) => {
    openedByButton.current = open;
    setShowSearch(open);
    localStorage.setItem('notesShowSearch', String(open));
  };

  // Función para mostrar el texto del criterio de ordenación actual
  const getSortTypeText = () => {
    switch (sortType) {
      case 'title':
        return 'Por título';
      case 'date':
        return 'Por modificación';
      case 'pinned':
        return 'Por fijadas';
      default:
        return 'Ordenar';
    }
  };

  return (
    <div className="note-sort-container">
      {showSearch && (
        <div className="search-container">
          <input
            ref={searchRef}
            type="text"
            placeholder="Buscar en notas..."
            aria-label="Buscar en notas"
            value={searchText}
            onChange={e => update({ searchText: e.target.value })}
            onKeyDown={e => {
              if (e.key !== 'Escape') return;
              update({ searchText: '' });
              toggleSearch(false);
              searchButtonRef.current?.focus();
            }}
            className="search-input"
          />
          {searchText && (
            <button
              className="clear-search"
              aria-label="Limpiar búsqueda"
              onClick={() => {
                update({ searchText: '' });
              }}
            >
              <LocalIcon className="fas fa-times" />
            </button>
          )}
        </div>
      )}

      <div className="filter-section">
        <div className="sort-buttons">
          <div className="sort-dropdown">
            <ActionMenu
              label="Ordenar notas"
              chosen={`${getSortTypeText()}, ${sortDirection === 'asc' ? 'ascendente' : 'descendente'}`}
              icon={
                <>
                  {getSortTypeText()}
                  <LocalIcon
                    className={`fas fa-arrow-${sortDirection === 'asc' ? 'up' : 'down'}`}
                  />
                </>
              }
              items={[
                { label: 'Por título', onSelect: () => handleSort('title') },
                { label: 'Por modificación', onSelect: () => handleSort('date') },
                { label: 'Por fijadas', onSelect: () => handleSort('pinned') },
              ]}
            />
          </div>

          {/* Componente DateFilter */}
          <DateFilter
            notes={notes}
            onDateFilter={() => {}}
            onClearFilter={() => update({ startDate: null, endDate: null })}
            range={{ startDate: filters.startDate, endDate: filters.endDate }}
            onRangeChange={range => update(range)}
          />

          <button
            ref={searchButtonRef}
            className="search-button"
            onClick={() => toggleSearch(!showSearch)}
            title={showSearch ? 'Ocultar búsqueda' : 'Buscar en notas'}
          >
            <LocalIcon className="fas fa-search" />
          </button>
          {children}
        </div>
      </div>
    </div>
  );
};

export default NoteSort;
