import React, { useEffect, useId, useState } from 'react';
import { NewReminder } from '../../types';
import { useDateInput } from '../../hooks/useDateInput';
import StatusSelector from './StatusSelector';
import Dialog from '../Dialog';

interface ReminderFormProps {
  newReminder: NewReminder;
  selectedDate: Date;
  selectedStatus: number;
  setNewReminder: React.Dispatch<React.SetStateAction<NewReminder>>;
  setSelectedStatus: React.Dispatch<React.SetStateAction<number>>;
  handleCreateReminder: () => Promise<void>;
  handleDateSelect: (date: Date) => void;
  onCancel: () => void;
}

const ReminderForm: React.FC<ReminderFormProps> = ({
  newReminder,
  selectedDate,
  selectedStatus,
  setNewReminder,
  setSelectedStatus,
  handleCreateReminder,
  handleDateSelect,
  onCancel,
}) => {
  const { dateError, dateValue, handleDateChange, clearDraft } = useDateInput(selectedDate, day =>
    handleDateSelect(new Date(`${day}T12:00:00`))
  );
  const id = useId();
  const [busy, setBusy] = useState(false);
  const timeError = newReminder.hasTime && !newReminder.time ? 'Elige una hora válida' : '';

  // Un día elegido en el calendario sustituye a lo que hubiera a medias en el campo
  useEffect(() => clearDraft(), [selectedDate, clearDraft]);

  // Mientras se crea no se cierra: no se sabría si ha quedado guardado
  const close = () => {
    if (!busy) onCancel();
  };

  return (
    <Dialog title="Nuevo recordatorio" onClose={close}>
      <fieldset className="reminder-form" disabled={busy}>
        {(dateError || timeError) && <p role="alert">{dateError || timeError}</p>}
        <label htmlFor={`${id}-reminder-title`} className="sr-only">
          Título del recordatorio
        </label>
        <input
          id={`${id}-reminder-title`}
          type="text"
          data-autofocus
          placeholder="Título del recordatorio"
          value={newReminder.title}
          onChange={e => setNewReminder(prev => ({ ...prev, title: e.target.value }))}
        />

        <label htmlFor={`${id}-reminder-description`} className="sr-only">
          Descripción
        </label>
        <textarea
          id={`${id}-reminder-description`}
          placeholder="Descripción"
          value={newReminder.description}
          onChange={e => setNewReminder(prev => ({ ...prev, description: e.target.value }))}
        />

        <div className="date-time-container">
          <div className="date-input">
            <label htmlFor={`${id}-reminder-date`} className="sr-only">
              Fecha del recordatorio
            </label>
            <input
              id={`${id}-reminder-date`}
              type="date"
              value={dateValue}
              onChange={handleDateChange}
            />
          </div>

          <div className="time-checkbox-container">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={newReminder.hasTime}
                onChange={e =>
                  setNewReminder(prev => ({
                    ...prev,
                    hasTime: e.target.checked,
                    time: e.target.checked ? prev.time || '00:00' : '',
                  }))
                }
              />
              Incluir hora
            </label>

            {newReminder.hasTime && (
              <>
                <label htmlFor={`${id}-reminder-time`} className="sr-only">
                  Hora del recordatorio
                </label>
                <input
                  id={`${id}-reminder-time`}
                  type="time"
                  value={newReminder.time}
                  onChange={e => setNewReminder(prev => ({ ...prev, time: e.target.value }))}
                />
              </>
            )}
          </div>
        </div>

        <div className="form-check email-notification-check">
          <input
            type="checkbox"
            id={`${id}-emailNotificationCheckbox`}
            checked={newReminder.sendEmail || false}
            onChange={e =>
              setNewReminder(prev => ({
                ...prev,
                sendEmail: e.target.checked,
              }))
            }
          />
          <label htmlFor={`${id}-emailNotificationCheckbox`}>Recibir recordatorio por email</label>
        </div>

        <StatusSelector value={selectedStatus} onChange={setSelectedStatus} />
        <div className="reminder-form-actions">
          <button type="button" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button
            className="btn-primary"
            disabled={busy || !!dateError || !!timeError}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              try {
                await handleCreateReminder();
              } finally {
                setBusy(false);
              }
            }}
          >
            Crear Recordatorio
          </button>
        </div>
      </fieldset>
    </Dialog>
  );
};

export default ReminderForm;
