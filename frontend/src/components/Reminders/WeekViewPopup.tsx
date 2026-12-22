import { createPortal } from 'react-dom';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { confirmDialog } from '../../utils/confirmDialog';
import { tokenStore } from '../../services/tokenStore';
import { useNavigate } from 'react-router-dom';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import { LocalIcon } from '../LocalIcon';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { calendarService } from '../../services/api';
import WeekView from './WeekView';
import { Reminder, NewReminder } from '../../types';
import {
  getWeekStart,
  formatDate,
  formatTime,
  formatDateForInput,
  reminderDateTime,
} from './ReminderUtils';
import ReminderForm from './ReminderForm';
import '../../styles/weekViewPopup.css';

interface WeekViewPopupProps {
  onClose: () => void;
}

const WeekViewPopup: React.FC<WeekViewPopupProps> = ({ onClose }) => {
  const navigate = useNavigate();
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [currentWeekStart, setCurrentWeekStart] = useState(() => getWeekStart(new Date()));
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [focusedReminder, setFocusedReminder] = useState<Reminder | null>(null);
  const [reminderDetails, setReminderDetails] = useState<Reminder | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<number>(1);
  const [newReminder, setNewReminder] = useState<NewReminder>({
    title: '',
    description: '',
    date: selectedDate,
    time: '',
    statusId: 1,
    hasTime: false,
    sendEmail: false,
  });

  const dialogRef = useRef<HTMLDivElement>(null);
  const formButton = useRef<HTMLButtonElement>(null);
  const current = useRef({ live: true, newReminder, selectedStatus });
  current.current.newReminder = newReminder;
  current.current.selectedStatus = selectedStatus;
  useEffect(() => {
    const state = current.current;
    state.live = true;
    return () => {
      state.live = false;
    };
  }, []);
  const leave = async (action: () => void) => {
    const epoch = tokenStore.epoch();
    const asked = current.current.newReminder;
    const status = current.current.selectedStatus;
    if (showCreateForm && (asked.title.trim() || asked.description.trim())) {
      if (
        !(await confirmDialog({
          title: 'Descartar recordatorio',
          message: '¿Descartar el recordatorio? Se perderá lo que has escrito.',
          confirmText: 'Descartar',
          danger: true,
        }))
      )
        return;
    }
    if (
      !current.current.live ||
      epoch !== tokenStore.epoch() ||
      asked !== current.current.newReminder ||
      status !== current.current.selectedStatus
    )
      return;
    action();
  };
  const cancelForm = () =>
    void leave(() => {
      setShowCreateForm(false);
      setNewReminder({
        title: '',
        description: '',
        date: selectedDate,
        time: '',
        hasTime: false,
        sendEmail: false,
      });
      setSelectedStatus(1);
      formButton.current?.focus();
    });
  const close = () => void leave(onClose);
  useLayerFocus(dialogRef, true, close);

  // Solo la última petición puede cambiar lo que se ve: una anterior puede acabar más tarde
  const lastRequest = useRef(0);

  // Obtener recordatorios para la semana actual
  const loadReminders = useCallback(async (date: Date) => {
    const request = ++lastRequest.current;
    try {
      setIsLoading(true);
      setLoadError('');

      // Obtener el primer día de la semana
      const weekStart = getWeekStart(date);
      setCurrentWeekStart(weekStart);

      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6);

      // Ampliar el rango para incluir datos adicionales
      const startDate = new Date(weekStart);
      startDate.setDate(startDate.getDate() - 7);

      const endDate = new Date(weekEnd);
      endDate.setDate(endDate.getDate() + 7);

      const response = await calendarService.getReminders({
        startDate,
        endDate,
      });

      if (request !== lastRequest.current) return;

      if (response && response.reminders) {
        const transformedReminders = response.reminders.map((reminder: Reminder) => ({
          ...reminder,
          dateTime: new Date(reminder.dateTime),
        }));

        setReminders(transformedReminders);
        setHasLoaded(true);
      }
    } catch {
      if (request === lastRequest.current) {
        setLoadError('No se pudieron cargar los recordatorios');
      }
    } finally {
      if (request === lastRequest.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReminders(selectedDate);
  }, [selectedDate, loadReminders]);

  useEffect(() => {
    // Actualizar newReminder cuando cambia selectedDate
    setNewReminder(prev => ({
      ...prev,
      date: selectedDate,
    }));
  }, [selectedDate]);

  const handleDateSelect = (date: Date) => {
    setSelectedDate(date);
  };

  const handleReminderClick = (reminder: Reminder, e: React.MouseEvent) => {
    e.stopPropagation();

    // Verificar si es el mismo recordatorio que ya está seleccionado
    if (focusedReminder?.id === reminder.id) {
      // Si es el mismo, desmarcar ambos estados
      setFocusedReminder(null);
      setReminderDetails(null);
    } else {
      // Si es un recordatorio diferente, seleccionarlo
      setFocusedReminder(reminder);
      setReminderDetails(reminder);
    }
  };

  const handleShowMore = (date: Date) => {
    void leave(() => {
      navigate(`/reminders?date=${formatDateForInput(date)}`);
      onClose();
    });
  };

  const handlePrevWeek = () => {
    const newDate = new Date(selectedDate);
    newDate.setDate(newDate.getDate() - 7);
    setSelectedDate(newDate);
  };

  const handleNextWeek = () => {
    const newDate = new Date(selectedDate);
    newDate.setDate(newDate.getDate() + 7);
    setSelectedDate(newDate);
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
        toast.success('Recordatorio creado');
        // Recargar recordatorios
        await loadReminders(selectedDate);

        // Resetear el formulario
        setNewReminder({
          title: '',
          description: '',
          date: selectedDate,
          time: '',
          statusId: 1,
          hasTime: false,
          sendEmail: false,
        });

        // Ocultar el formulario
        setShowCreateForm(false);
      }
    } catch (error) {
      console.error('Error:');
      toast.error(getFriendlyErrorMessage(error, 'No se pudo crear el recordatorio'));
    }
  };

  const formatWeekRange = (weekStart: Date) => {
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const startMonth = weekStart.toLocaleDateString('es-ES', { month: 'long' });
    const endMonth = weekEnd.toLocaleDateString('es-ES', { month: 'long' });

    const startDay = weekStart.getDate();
    const endDay = weekEnd.getDate();

    if (startMonth === endMonth) {
      return `${startDay} - ${endDay} de ${startMonth}`;
    } else {
      return `${startDay} de ${startMonth} - ${endDay} de ${endMonth}`;
    }
  };

  const formatReminderDateTime = (dateTime: Date) => {
    const dateStr = formatDate(dateTime);

    // Si el recordatorio tiene hora, la mostramos
    if (reminderDetails?.hasTime) {
      const timeStr = formatTime(dateTime);
      return `${dateStr} a las ${timeStr}`;
    }

    return dateStr;
  };

  return createPortal(
    <div className="week-view-popup-container" onClick={close}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Vista Semanal"
        tabIndex={-1}
        className="week-view-popup"
        onClick={e => e.stopPropagation()}
      >
        <div className="week-view-popup-header">
          <button
            className="week-nav-button prev-week-button"
            onClick={handlePrevWeek}
            aria-label="Semana anterior"
          >
            <LocalIcon className="fas fa-chevron-left" />
          </button>

          <div className="week-view-popup-title">
            <h2>Vista Semanal</h2>
            <span className="week-range">{formatWeekRange(currentWeekStart)}</span>
          </div>

          <button
            className="week-nav-button next-week-button"
            onClick={handleNextWeek}
            aria-label="Semana siguiente"
          >
            <LocalIcon className="fas fa-chevron-right" />
          </button>

          <button className="close-button" onClick={close} aria-label="Cerrar">
            <LocalIcon className="fas fa-times" />
          </button>
        </div>

        <div className="week-view-popup-content">
          {/* Con sitio reservado y la semana sin quitar: si no, el formulario saltaría */}
          <div className="week-loading" role="status">
            {isLoading && 'Cargando calendario...'}
          </div>
          {loadError && (
            <div role="alert">
              <p>{loadError}</p>
              <button
                type="button"
                aria-label="Reintentar recordatorios"
                onClick={() => loadReminders(selectedDate)}
              >
                Reintentar
              </button>
            </div>
          )}
          {hasLoaded && !loadError && (
            <>
              <WeekView
                selectedDate={selectedDate}
                currentMonth={new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)}
                reminders={reminders}
                focusedReminder={focusedReminder}
                onDateSelect={handleDateSelect}
                onReminderClick={handleReminderClick}
                onShowMore={handleShowMore}
              />

              {reminderDetails && (
                <div className="reminder-quick-view">
                  <div className={`reminder-quick-view-card status-${reminderDetails.statusId}`}>
                    <div className="reminder-quick-view-header">
                      <h3>{reminderDetails.title}</h3>
                      <span className="reminder-date">
                        {formatReminderDateTime(reminderDetails.dateTime)}
                        {reminderDetails.sendEmail && (
                          <span
                            className="notification-indicator"
                            title="Notificación por email activada"
                          ></span>
                        )}
                      </span>
                    </div>
                    {reminderDetails.description && (
                      <div className="reminder-quick-view-body">
                        <p>{reminderDetails.description}</p>
                      </div>
                    )}
                    <div className="reminder-quick-view-footer">
                      <span className={`reminder-status status-${reminderDetails.statusId}`}>
                        {reminderDetails.statusId === 1
                          ? 'Pendiente'
                          : reminderDetails.statusId === 2
                            ? 'Completado'
                            : 'Cancelado'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Fuera de la carga: al escribir la fecha cambia la semana y el campo no puede desaparecer */}
          {showCreateForm && (
            <ReminderForm
              newReminder={newReminder}
              selectedDate={selectedDate}
              selectedStatus={selectedStatus}
              setNewReminder={setNewReminder}
              setSelectedStatus={setSelectedStatus}
              handleCreateReminder={handleCreateReminder}
              handleDateSelect={handleDateSelect}
              onCancel={cancelForm}
            />
          )}
        </div>

        <div className="week-view-popup-footer">
          <div className="footer-actions">
            <button
              className="view-full-calendar-button"
              onClick={() => {
                void leave(() => {
                  navigate('/reminders');
                  onClose();
                });
              }}
            >
              Ver recordatorios
            </button>

            <button
              className="create-reminder-button btn-primary"
              ref={formButton}
              onClick={() => (showCreateForm ? cancelForm() : setShowCreateForm(true))}
            >
              <LocalIcon className="fas fa-plus" />{' '}
              {showCreateForm ? 'Ocultar formulario' : 'Nuevo recordatorio'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default WeekViewPopup;
