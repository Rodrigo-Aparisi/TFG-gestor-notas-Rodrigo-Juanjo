import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import toast from 'react-hot-toast';
import { calendarService } from '../services/api';
import { Reminder, NewReminder, EditingReminder, UpdateReminderData } from '../types';
import '../styles/reminders.css';

// Importar componentes
import ReminderForm from '../components/Reminders/ReminderForm';
import ReminderDetail from '../components/Reminders/ReminderDetail';
import ReminderPopup from '../components/Reminders/ReminderPopup';
import MiniCalendar from '../components/Reminders/MiniCalendar';
import WeekView from '../components/Reminders/WeekView';
import ReminderDashboard from '../components/Reminders/ReminderDashboard';
import { getWeekStart, reminderDateTime } from '../components/Reminders/ReminderUtils';

const Reminders: React.FC = () => {
  const location = useLocation();
  const requestedDate = new URLSearchParams(location.search).get('date');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<number>(1);
  const [expandedDay, setExpandedDay] = useState<Date | null>(null);
  const [focusedReminder, setFocusedReminder] = useState<Reminder | null>(null);
  const [editingReminder, setEditingReminder] = useState<EditingReminder | null>(null);
  const [editingStatus, setEditingStatus] = useState<number>(focusedReminder?.statusId || 1);
  const [isFromPopup, setIsFromPopup] = useState(false);
  const [newReminder, setNewReminder] = useState<NewReminder>({
    title: '',
    description: '',
    date: new Date(),
    time: '',
    statusId: 1,
    hasTime: false,
    sendEmail: false,
  });

  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  useEffect(() => {
    let active = true;
    const loadReminders = async () => {
      setLoading(true);
      setLoadError('');
      try {
        // Obtener el primer día de la semana actual
        const weekStart = getWeekStart(selectedDate);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);

        // Obtener el primer y último día del mes visible
        const monthStart = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
        const monthEnd = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);

        // Calcular el rango más amplio que incluya tanto la semana como el mes
        const startDate = new Date(Math.min(weekStart.getTime(), monthStart.getTime()));
        startDate.setDate(startDate.getDate() - 7); // Una semana extra antes

        const endDate = new Date(Math.max(weekEnd.getTime(), monthEnd.getTime()));
        endDate.setDate(endDate.getDate() + 7); // Una semana extra después

        const response = await calendarService.getReminders({
          startDate,
          endDate,
        });

        if (response && response.reminders) {
          const transformedReminders = response.reminders.map((reminder: Reminder) => ({
            ...reminder,
            dateTime: new Date(reminder.dateTime),
          }));

          if (active) setReminders(transformedReminders);
        }
      } catch {
        if (active) setLoadError('No se pudieron cargar los recordatorios');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadReminders();
    return () => {
      active = false;
    };
  }, [currentMonth, selectedDate, loadAttempt]);

  useEffect(() => {
    if (!requestedDate || !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) return;
    const date = new Date(`${requestedDate}T12:00:00`);
    if (!Number.isFinite(date.getTime())) return;
    setSelectedDate(date);
    setNewReminder(previous => ({ ...previous, date }));
    setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setExpandedDay(date);
  }, [requestedDate]);

  // Restaurar overflow al desmontar para evitar que el scroll quede bloqueado
  useEffect(() => {
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    if (editingReminder) {
      const textarea = document.querySelector(
        '.reminder-edit-content textarea'
      ) as HTMLTextAreaElement;
      if (textarea) {
        textarea.style.height = 'auto';
        textarea.style.height = `${textarea.scrollHeight}px`;
      }
    }
  }, [editingReminder]);

  const handleCreateReminder = async () => {
    try {
      if (!newReminder.title) {
        toast.error('Por favor ingresa un título');
        return;
      }

      const dateTime = reminderDateTime(newReminder);

      const reminderData = {
        title: newReminder.title,
        description: newReminder.description,
        dateTime: dateTime,
        statusId: selectedStatus,
        hasTime: newReminder.hasTime,
        sendEmail: newReminder.sendEmail,
      };

      const response = await calendarService.createReminder(reminderData);

      if (response.reminder) {
        setReminders(previous => [
          ...previous,
          { ...response.reminder, dateTime: new Date(response.reminder.dateTime) },
        ]);
        toast.success('Recordatorio creado');
        setNewReminder({
          title: '',
          description: '',
          date: selectedDate,
          time: '',
          statusId: 1,
          hasTime: false,
          sendEmail: false,
        });
      }
    } catch (error) {
      console.error('Error:');
      toast.error(getFriendlyErrorMessage(error, 'No se pudo crear el recordatorio'));
    }
  };

  const handleDeleteReminder = async (id: string) => {
    if (!window.confirm('¿Eliminar este recordatorio? Esta acción no se puede deshacer.')) {
      return;
    }
    try {
      await calendarService.deleteReminder(id);
      setReminders(prev => prev.filter(reminder => reminder.id !== id));
      // Cerrar el popup o modal
      setFocusedReminder(null);
      setEditingReminder(null);
      document.body.style.overflow = '';
      toast.success('Recordatorio eliminado');
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, 'No se pudo eliminar el recordatorio'));
    }
  };

  const handleDateSelect = (date: Date) => {
    setSelectedDate(date);
    setNewReminder(prev => ({
      ...prev,
      date: date,
    }));

    if (
      date.getMonth() !== currentMonth.getMonth() ||
      date.getFullYear() !== currentMonth.getFullYear()
    ) {
      setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    }
  };

  const handleReminderClick = (reminder: Reminder, e: React.MouseEvent) => {
    e.stopPropagation();
    setFocusedReminder(reminder);
    setEditingReminder(null);
    setEditingStatus(reminder.statusId || 1);
    document.body.style.overflow = 'hidden';
  };

  const handleSaveReminder = async () => {
    if (!focusedReminder || !editingReminder) return;

    try {
      if (!Number.isFinite(editingReminder.dateTime.getTime()))
        throw new Error('Elige una fecha válida');
      const changedDate =
        editingReminder.dateTime.getTime() !== new Date(focusedReminder.dateTime).getTime() ||
        editingReminder.hasTime !== focusedReminder.hasTime;
      if (
        changedDate &&
        editingReminder.hasTime &&
        editingReminder.dateTime.getTime() <= Date.now()
      )
        throw new Error('Esa hora ya ha pasado');
      const updatePayload: UpdateReminderData = {
        title: editingReminder.title,
        description: editingReminder.description,
        dateTime: editingReminder.dateTime.toISOString(),
        statusId: editingStatus,
        hasTime: editingReminder.hasTime,
        sendEmail: editingReminder.sendEmail,
      };

      const response = await calendarService.updateReminder(focusedReminder.id, updatePayload);

      if (response?.reminder) {
        // Actualizar el estado local
        setReminders(prev =>
          prev.map(reminder =>
            reminder.id === focusedReminder.id
              ? response.reminder // ya mapeado por calendarService.updateReminder
              : reminder
          )
        );

        toast.success('Recordatorio guardado');
        setEditingReminder(null);
        setFocusedReminder(null);
        document.body.style.overflow = '';
      }
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, 'No se pudo guardar el recordatorio'));
    }
  };

  const handleCloseReminder = () => {
    setFocusedReminder(null);
    setEditingReminder(null);
    setIsFromPopup(false);
    document.body.style.overflow = '';
  };

  const handlePrevMonth = () => {
    const newDate = new Date(currentMonth);
    newDate.setMonth(newDate.getMonth() - 1);
    setCurrentMonth(newDate);
  };

  const handleNextMonth = () => {
    const newDate = new Date(currentMonth);
    newDate.setMonth(newDate.getMonth() + 1);
    setCurrentMonth(newDate);
  };

  return (
    <div className="calendar-container">
      {loading && (
        <p role="status" aria-label="Carga de recordatorios">
          Cargando recordatorios...
        </p>
      )}
      {loadError && (
        <div role="alert">
          <p>{loadError}</p>
          <button
            type="button"
            aria-label="Reintentar recordatorios"
            onClick={() => setLoadAttempt(n => n + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      {!loading && !loadError && reminders.length === 0 && <p>No hay recordatorios para mostrar</p>}
      {
        <>
          <div className="calendar-header">
            <button className="nav-button nav-button-prev" onClick={handlePrevMonth}>
              {new Date(
                currentMonth.getFullYear(),
                currentMonth.getMonth() - 1,
                1
              ).toLocaleDateString('es-ES', { month: 'long' })}
            </button>

            <h2>{currentMonth.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</h2>

            <button className="nav-button nav-button-next" onClick={handleNextMonth}>
              {new Date(
                currentMonth.getFullYear(),
                currentMonth.getMonth() + 1,
                1
              ).toLocaleDateString('es-ES', { month: 'long' })}
            </button>
          </div>

          <div className="main">
            {((!loading && !loadError) || reminders.length > 0) && (
              <WeekView
                selectedDate={selectedDate}
                currentMonth={currentMonth}
                reminders={reminders}
                focusedReminder={focusedReminder}
                onDateSelect={handleDateSelect}
                onReminderClick={handleReminderClick}
                onShowMore={setExpandedDay}
              />
            )}

            <div className="calendar-and-form">
              <div className="calendar-mini-grid">
                <MiniCalendar
                  currentMonth={currentMonth}
                  selectedDate={selectedDate}
                  reminders={reminders}
                  onDateSelect={handleDateSelect}
                  onMonthChange={setCurrentMonth}
                />
              </div>

              {/* Nuevo componente Dashboard */}
              <div className="reminder-dashboard-container">
                {((!loading && !loadError) || reminders.length > 0) && (
                  <ReminderDashboard
                    reminders={reminders}
                    onReminderClick={handleReminderClick}
                    selectedDate={selectedDate}
                  />
                )}
              </div>

              <ReminderForm
                newReminder={newReminder}
                selectedDate={selectedDate}
                selectedStatus={selectedStatus}
                setNewReminder={setNewReminder}
                setSelectedStatus={setSelectedStatus}
                handleCreateReminder={handleCreateReminder}
                handleDateSelect={handleDateSelect}
              />
            </div>
          </div>
        </>
      }

      {expandedDay && (
        <ReminderPopup
          date={expandedDay}
          reminders={reminders.filter(reminder => {
            const reminderDate = new Date(reminder.dateTime);
            return (
              reminderDate.getDate() === expandedDay.getDate() &&
              reminderDate.getMonth() === expandedDay.getMonth() &&
              reminderDate.getFullYear() === expandedDay.getFullYear()
            );
          })}
          onClose={() => setExpandedDay(null)}
          onEditReminder={reminder => {
            setFocusedReminder(reminder);
            setEditingReminder({
              title: reminder.title,
              description: reminder.description ?? '',
              dateTime: new Date(reminder.dateTime),
              hasTime: reminder.hasTime,
              sendEmail: reminder.sendEmail || false,
            });
            setEditingStatus(reminder.statusId);
            setIsFromPopup(true);
          }}
          onDeleteReminder={handleDeleteReminder}
          setIsFromPopup={setIsFromPopup}
        />
      )}

      {focusedReminder && (
        <ReminderDetail
          focusedReminder={focusedReminder}
          editingReminder={editingReminder}
          editingStatus={editingStatus}
          setEditingReminder={setEditingReminder}
          setEditingStatus={setEditingStatus}
          handleSaveReminder={handleSaveReminder}
          handleDeleteReminder={handleDeleteReminder}
          handleCloseReminder={handleCloseReminder}
          isFromPopup={isFromPopup}
          setIsFromPopup={setIsFromPopup}
        />
      )}
    </div>
  );
};

export default Reminders;
