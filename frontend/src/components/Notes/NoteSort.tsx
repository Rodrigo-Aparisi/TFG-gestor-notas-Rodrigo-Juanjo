import { LocalIcon } from '../LocalIcon';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Note, SortType, SortDirection } from '../../types';
import { noteService } from '../../services/api';
import { useClickOutside } from '../../hooks/useClickOutside';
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
          ? a.title.localeCompare(b.title)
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
}
const NoteSort: React.FC<NoteSortProps> = ({
  notes,
  onNotesFiltered,
  filters: controlled,
  onFiltersChange,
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
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Solo la lupa lleva el cursor a la casilla: si ya estaba abierta al cargar, no lo roba
  const openedByButton = useRef(false);
  useEffect(() => {
    if (showSearch && openedByButton.current) searchRef.current?.focus();
  }, [showSearch]);
  const closeMenu = useCallback(() => setIsMenuOpen(false), []);
  useClickOutside(dropdownRef, closeMenu, isMenuOpen);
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
    setIsMenuOpen(false);
    try {
      await noteService.saveUserSortPreferences(type, direction);
    } catch {
      /* La selección sigue activa en esta página. */
    }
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
            value={searchText}
            onChange={e => update({ searchText: e.target.value })}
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
          <div
            className="sort-dropdown"
            ref={dropdownRef}
            onKeyDown={e => e.key === 'Escape' && closeMenu()}
          >
            <button
              className="sort-button"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              title={`Ordenar por ${sortType === 'title' ? 'título' : sortType === 'date' ? 'fecha' : 'fijadas'}`}
            >
              {getSortTypeText()}
              <LocalIcon className={`fas fa-arrow-${sortDirection === 'asc' ? 'up' : 'down'}`} />
            </button>
            <div className={`sort-dropdown-content ${isMenuOpen ? 'show' : ''}`}>
              <div
                className={`sort-item ${sortType === 'title' ? 'active' : ''}`}
                onClick={() => handleSort('title')}
              >
                Por título
                {sortType === 'title' && (
                  <LocalIcon
                    className={`fas fa-arrow-${sortDirection === 'asc' ? 'up' : 'down'}`}
                  />
                )}
              </div>
              <div
                className={`sort-item ${sortType === 'date' ? 'active' : ''}`}
                onClick={() => handleSort('date')}
              >
                Por modificación
                {sortType === 'date' && (
                  <LocalIcon
                    className={`fas fa-arrow-${sortDirection === 'asc' ? 'up' : 'down'}`}
                  />
                )}
              </div>
              <div
                className={`sort-item ${sortType === 'pinned' ? 'active' : ''}`}
                onClick={() => handleSort('pinned')}
              >
                Por fijadas
                {sortType === 'pinned' && (
                  <LocalIcon
                    className={`fas fa-arrow-${sortDirection === 'asc' ? 'up' : 'down'}`}
                  />
                )}
              </div>
            </div>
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
            className="search-button"
            onClick={() => {
              const newShowSearch = !showSearch;
              openedByButton.current = newShowSearch;
              setShowSearch(newShowSearch);
              localStorage.setItem('notesShowSearch', newShowSearch.toString());
            }}
            title={showSearch ? 'Ocultar búsqueda' : 'Buscar en notas'}
          >
            <LocalIcon className="fas fa-search" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default NoteSort;
