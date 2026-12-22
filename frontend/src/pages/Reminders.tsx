import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { confirmDialog } from '../utils/confirmDialog';
import { tokenStore } from '../services/tokenStore';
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
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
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
  const current = useRef({
    focusedReminder,
    editingReminder,
    editingStatus,
    expandedDay,
    reminders,
    location,
    newReminder,
    live: true,
  });
  current.current = {
    focusedReminder,
    editingReminder,
    editingStatus,
    expandedDay,
    reminders,
    location,
    newReminder,
    live: true,
  };
  useEffect(() => {
    current.current.live = true;
    return () => {
      current.current.live = false;
    };
  }, []);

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

          if (active) {
            setReminders(transformedReminders);
            setHasLoaded(true);
          }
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

  const closeForm = () => {
    setNewReminder({
      title: '',
      description: '',
      date: selectedDate,
      time: '',
      statusId: 1,
      hasTime: false,
      sendEmail: false,
    });
    setSelectedStatus(1);
    setShowForm(false);
  };

  const cancelForm = async () => {
    const epoch = tokenStore.epoch();
    const asked = current.current.newReminder;
    if (
      (asked.title.trim() || asked.description.trim()) &&
      !(await confirmDialog({
        title: 'Descartar recordatorio',
        message: '¿Descartar el recordatorio? Se perderá lo que has escrito.',
        confirmText: 'Descartar',
        danger: true,
      }))
    )
      return;
    if (
      !current.current.live ||
      epoch !== tokenStore.epoch() ||
      asked !== current.current.newReminder
    )
      return;
    closeForm();
  };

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
        closeForm();
      }
    } catch (error) {
      console.error('Error:');
      toast.error(getFriendlyErrorMessage(error, 'No se pudo crear el recordatorio'));
    }
  };

  const handleDeleteReminder = async (id: string) => {
    const epoch = tokenStore.epoch();
    const asked = current.current;
    const accepted = await confirmDialog({
      title: 'Eliminar recordatorio',
      message: '¿Eliminar este recordatorio? Esta acción no se puede deshacer.',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (
      !accepted ||
      epoch !== tokenStore.epoch() ||
      !current.current.live ||
      current.current.location !== asked.location ||
      current.current.focusedReminder?.id !== asked.focusedReminder?.id ||
      current.current.editingReminder !== asked.editingReminder ||
      current.current.expandedDay?.getTime() !== asked.expandedDay?.getTime() ||
      !(
        current.current.reminders.some(reminder => reminder.id === id) ||
        current.current.focusedReminder?.id === id
      )
    ) {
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

  const handleCloseReminder = async (keepDetail = false) => {
    const epoch = tokenStore.epoch();
    const asked = current.current;
    if (
      focusedReminder &&
      editingReminder &&
      (editingReminder.title !== focusedReminder.title ||
        editingReminder.description !== (focusedReminder.description ?? '') ||
        editingReminder.dateTime.getTime() !== new Date(focusedReminder.dateTime).getTime() ||
        editingReminder.hasTime !== focusedReminder.hasTime ||
        editingReminder.sendEmail !== (focusedReminder.sendEmail ?? false) ||
        editingStatus !== focusedReminder.statusId)
    ) {
      if (
        !(await confirmDialog({
          title: 'Descartar cambios',
          message: '¿Descartar los cambios del recordatorio? Se perderá lo que has escrito.',
          confirmText: 'Descartar',
          danger: true,
        }))
      )
        return;
    }
    if (
      !current.current.live ||
      epoch !== tokenStore.epoch() ||
      current.current.location !== asked.location ||
      current.current.focusedReminder !== asked.focusedReminder ||
      current.current.editingReminder !== asked.editingReminder ||
      current.current.editingStatus !== asked.editingStatus
    )
      return;
    if (!keepDetail) setFocusedReminder(null);
    setEditingReminder(null);
    setIsFromPopup(false);
    if (!keepDetail) document.body.style.overflow = '';
  };

  const showReminders = (hasLoaded && !loadError) || reminders.length > 0;

  const pending = loading && reminders.length === 0;

  return (
    <div className="calendar-container">
      <div className="reminders-header">
        <h1>Recordatorios</h1>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setExpandedDay(null);
            setShowForm(true);
          }}
        >
          Nuevo recordatorio
        </button>
      </div>

      {showForm && (
        <ReminderForm
          newReminder={newReminder}
          selectedDate={selectedDate}
          selectedStatus={selectedStatus}
          setNewReminder={setNewReminder}
          setSelectedStatus={setSelectedStatus}
          handleCreateReminder={handleCreateReminder}
          handleDateSelect={handleDateSelect}
          onCancel={() => void cancelForm()}
        />
      )}

      {/* Con sitio reservado: cargar otro mes no mueve la página */}
      <div className="reminders-status">
        {loading && (
          <p role="status" aria-label="Carga de recordatorios">
            Cargando recordatorios...
          </p>
        )}
        {!loading && !loadError && reminders.length === 0 && (
          <p>No hay recordatorios para mostrar</p>
        )}
      </div>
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

      {/* También mientras carga, vacía: si no, el mes bajaría al llegar la respuesta */}
      {(!loadError || reminders.length > 0) && (
        <WeekView
          selectedDate={selectedDate}
          currentMonth={currentMonth}
          reminders={reminders}
          pending={pending}
          focusedReminder={focusedReminder}
          onDateSelect={handleDateSelect}
          onReminderClick={handleReminderClick}
          onShowMore={setExpandedDay}
        />
      )}

      <div className={`month-and-list${pending ? ' pending' : ''}`}>
        <MiniCalendar
          currentMonth={currentMonth}
          selectedDate={selectedDate}
          reminders={reminders}
          onDateSelect={handleDateSelect}
          onMonthChange={setCurrentMonth}
        />
        {showReminders && (
          <ReminderDashboard
            reminders={reminders}
            onReminderClick={handleReminderClick}
            selectedDate={selectedDate}
          />
        )}
      </div>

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
          handleCloseReminder={() => void handleCloseReminder()}
          handleCancelEdit={() => void handleCloseReminder(!isFromPopup)}
          isFromPopup={isFromPopup}
          setIsFromPopup={setIsFromPopup}
        />
      )}
    </div>
  );
};

export default Reminders;
