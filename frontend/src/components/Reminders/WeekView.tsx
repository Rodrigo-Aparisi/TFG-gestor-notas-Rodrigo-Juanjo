import React from 'react';
import { Reminder } from '../../types';
import ReminderList from './ReminderList';
import { getWeekStart, getDayReminders } from './ReminderUtils';
// Importa sus propios estilos para que el componente se vea bien también cuando
// se renderiza fuera de la página de Recordatorios (p. ej. el popup de Vista
// Semanal abierto desde el header en cualquier página). reminders.css no tiene
// selectores globales, así que no filtra estilos.
import '../../styles/reminders.css';

interface WeekViewProps {
  selectedDate: Date;
  currentMonth: Date;
  reminders: Reminder[];
  /** Aún no se sabe si hay recordatorios: los días salen en blanco, sin decir que no los hay. */
  pending?: boolean;
  focusedReminder: Reminder | null;
  onDateSelect: (date: Date) => void;
  onReminderClick: (reminder: Reminder, e: React.MouseEvent) => void;
  onShowMore: (date: Date) => void;
}

const WeekView: React.FC<WeekViewProps> = ({
  selectedDate,
  currentMonth,
  reminders,
  pending,
  focusedReminder,
  onDateSelect,
  onReminderClick,
  onShowMore,
}) => {
  // Genera la vista de cabeceras de los días de la semana
  const generateWeekDaysHeader = () => {
    // Usar la fecha actual si no hay una fecha seleccionada
    const baseDate = selectedDate || new Date();
    const weekStart = getWeekStart(baseDate);

    // Crear un array con los 7 días de la semana
    const weekDays = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + index);
      return date;
    });

    return (
      <div className="weekdays-header">
        {weekDays.map((date, index) => {
          const dayName = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'][index];
          // Obtener los recordatorios para este día
          const dayReminders = getDayReminders(reminders, date);

          // Ordenar los recordatorios por hora
          dayReminders.sort((a, b) => {
            const dateA = new Date(a.dateTime);
            const dateB = new Date(b.dateTime);
            return dateA.getTime() - dateB.getTime();
          });

          const monthShort = date.toLocaleDateString('es-ES', { month: 'short' });

          return (
            <div
              key={`${dayName}-${date.getDate()}`}
              className={`weekday-header-item ${
                date.getMonth() !== currentMonth.getMonth() ? 'other-month' : ''
              } ${date.toDateString() === new Date().toDateString() ? 'today' : ''} ${
                date.toDateString() === selectedDate?.toDateString() ? 'selected' : ''
              }`}
            >
              <button
                type="button"
                className="weekday-header-top"
                onClick={() => onDateSelect(date)}
                aria-pressed={date.toDateString() === selectedDate.toDateString()}
              >
                {dayName} {date.getDate()} {monthShort}
              </button>

              <div className="weekday-reminders-wrapper">
                {dayReminders.length > 0 ? (
                  <ReminderList
                    reminders={dayReminders}
                    date={date}
                    maxVisible={2}
                    onReminderClick={onReminderClick}
                    onShowMore={onShowMore}
                    focusedReminder={focusedReminder}
                  />
                ) : (
                  <div className="no-reminders-indicator">
                    <span className="empty-day-text">
                      {pending ? '\u00a0' : 'Sin recordatorios'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return <div className="week-view-container">{generateWeekDaysHeader()}</div>;
};

export default WeekView;
