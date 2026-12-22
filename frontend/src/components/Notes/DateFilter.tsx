import { LocalIcon } from '../LocalIcon';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Note } from '../../types';
import { useClickOutside } from '../../hooks/useClickOutside';

interface DateFilterProps {
  range?: { startDate: Date | null; endDate: Date | null };
  onRangeChange?: (range: { startDate: Date | null; endDate: Date | null }) => void;
  notes: Note[];
  onDateFilter: (filteredNotes: Note[]) => void;
  onClearFilter: () => void;
}

const DateFilter: React.FC<DateFilterProps> = ({
  notes,
  onDateFilter,
  onClearFilter,
  range,
  onRangeChange,
}) => {
  const [showCalendar, setShowCalendar] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [localStart, setStartDate] = useState<Date | null>(null);
  const [localEnd, setEndDate] = useState<Date | null>(null);
  const startDate = range ? range.startDate : localStart;
  const endDate = range ? range.endDate : localEnd;
  const isFiltering = startDate !== null;

  const calendarRef = useRef<HTMLDivElement>(null);

  // Hook para cerrar el calendario al hacer clic fuera
  const closeCalendar = useCallback(() => setShowCalendar(false), []);
  useClickOutside(calendarRef, closeCalendar, showCalendar);

  // Función para manejar la selección de fechas
  const handleDateSelect = (date: Date) => {
    if (onRangeChange) {
      onRangeChange(
        !startDate || endDate
          ? { startDate: date, endDate: null }
          : date < startDate
            ? { startDate: date, endDate: startDate }
            : { startDate, endDate: date }
      );
      return;
    }
    if (!startDate || (startDate && endDate)) {
      // Si no hay fecha inicial o ya hay un rango completo, comenzar un nuevo rango
      setStartDate(date);
      setEndDate(null);
    } else {
      // Si ya hay fecha inicial pero no final
      if (date < startDate) {
        // Si la nueva fecha es anterior a la inicial, intercambiar
        setEndDate(startDate);
        setStartDate(date);
      } else {
        setEndDate(date);
      }
    }
  };

  // Efecto para filtrar notas cuando cambia el rango de fechas
  useEffect(() => {
    if (startDate && !range) {
      let filtered: Note[] = [];

      if (endDate) {
        // Filtrar por rango de fechas
        filtered = notes.filter(note => {
          const noteDate = new Date(note.created_at);
          // Ajustar endDate para incluir todo el día final
          const adjustedEndDate = new Date(endDate);
          adjustedEndDate.setHours(23, 59, 59, 999);

          return noteDate >= startDate && noteDate <= adjustedEndDate;
        });
        onDateFilter(filtered);
      } else {
        // Filtrar por día específico
        filtered = notes.filter(note => {
          const noteDate = new Date(note.created_at);
          return noteDate.toDateString() === startDate.toDateString();
        });
        onDateFilter(filtered);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onDateFilter no es estable: añadirlo cambia cuándo corre el efecto. Se revisa en C.
  }, [startDate, endDate, notes, range]);

  // Función para generar los días del calendario
  const generateCalendarDays = () => {
    const days: React.ReactElement[] = [];
    const firstDay = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
    const lastDay = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);
    const startingDayIndex = (firstDay.getDay() + 6) % 7; // Ajuste para que la semana comience en lunes
    const daysInMonth = lastDay.getDate();

    // Días del mes anterior
    const prevMonthLastDay = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 0);
    for (let i = 0; i < startingDayIndex; i++) {
      const day = prevMonthLastDay.getDate() - (startingDayIndex - i - 1);
      days.push(
        <div key={`prev-${i}`} className="mini-day other-month">
          {day}
        </div>
      );
    }

    // Días del mes actual
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
      const isToday = date.toDateString() === new Date().toDateString();
      const isStartDate = startDate && date.toDateString() === startDate.toDateString();
      const isEndDate = endDate && date.toDateString() === endDate.toDateString();
      const isInRange = startDate && endDate && date >= startDate && date <= endDate;

      days.push(
        <button
          type="button"
          aria-label={date.toLocaleDateString('es-ES', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
          key={`day-${day}`}
          className={`mini-day 
            ${isToday ? 'today' : ''} 
            ${isStartDate ? 'start-date' : ''}
            ${isEndDate ? 'end-date' : ''}
            ${isInRange ? 'in-range' : ''}
          `}
          onClick={() => handleDateSelect(date)}
        >
          {day}
        </button>
      );
    }

    // Días del mes siguiente para completar la cuadrícula
    const remainingCells = 42 - days.length > 7 ? 35 - days.length : 42 - days.length;
    for (let i = 1; i <= remainingCells; i++) {
      days.push(
        <div key={`next-${i}`} className="mini-day other-month">
          {i}
        </div>
      );
    }

    return days;
  };

  // Función para limpiar el filtro
  const handleClearFilter = () => {
    setStartDate(null);
    setEndDate(null);
    onClearFilter();
  };

  // Formatear fecha para mostrar
  const formatDate = (date: Date) => {
    return date.toLocaleDateString('es-ES', {
      day: 'numeric',
      month: 'short',
    });
  };

  return (
    <div
      className="date-filter-container"
      ref={calendarRef}
      onKeyDown={event => {
        if (event.key === 'Escape' && showCalendar) {
          event.preventDefault();
          event.stopPropagation();
          closeCalendar();
          calendarRef.current?.querySelector('button')?.focus();
        }
      }}
    >
      <button
        className={`date-filter-button ${isFiltering ? 'active' : ''}`}
        onClick={() => setShowCalendar(!showCalendar)}
        title="Filtrar por fecha"
      >
        <LocalIcon className="fas fa-calendar-alt" />
        {isFiltering && <span className="filter-badge"></span>}
      </button>

      {showCalendar && (
        <div className="mini-calendar-dropdown">
          <div className="mini-calendar-header">
            <button
              className="nav-button"
              aria-label="Mes anterior"
              onClick={() => {
                const newDate = new Date(currentMonth);
                newDate.setDate(1);
                newDate.setMonth(newDate.getMonth() - 1);
                setCurrentMonth(newDate);
              }}
            >
              &lt;
            </button>
            <span>
              {currentMonth.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
            </span>
            <button
              className="nav-button"
              aria-label="Mes siguiente"
              onClick={() => {
                const newDate = new Date(currentMonth);
                newDate.setDate(1);
                newDate.setMonth(newDate.getMonth() + 1);
                setCurrentMonth(newDate);
              }}
            >
              &gt;
            </button>
          </div>
          <div className="mini-calendar-weekdays">
            {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(day => (
              <div key={day} className="mini-weekday">
                {day}
              </div>
            ))}
          </div>
          <div className="mini-calendar-days">{generateCalendarDays()}</div>
          <p className="date-hint">Pulsa un día para ver solo ese, y otro para ver el rango.</p>

          {isFiltering && (
            <div className="date-range-info">
              <span>
                {startDate && endDate
                  ? `${formatDate(startDate)} - ${formatDate(endDate)}`
                  : startDate
                    ? `${formatDate(startDate)}`
                    : ''}
              </span>
              <button
                className="clear-filter-btn"
                onClick={handleClearFilter}
                title="Limpiar filtro"
              >
                <LocalIcon className="fas fa-times" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DateFilter;
