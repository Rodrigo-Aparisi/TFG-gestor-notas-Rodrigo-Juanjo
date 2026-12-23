import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { calendarService } from '../../services/api';
import { tokenStore } from '../../services/tokenStore';
import { NewReminder } from '../../types';
import { getFriendlyErrorMessage } from '../../utils/errorMessages';
import ReminderForm from '../Reminders/ReminderForm';
import { reminderDateTime } from '../Reminders/ReminderUtils';

/** Crear un recordatorio desde una nota, con su nombre ya puesto. */
const NoteReminder: React.FC<{ title: string; onClose: () => void }> = ({ title, onClose }) => {
  const [reminder, setReminder] = useState<NewReminder>(() => ({
    title,
    description: '',
    date: new Date(),
    time: '',
    statusId: 1,
    hasTime: false,
    sendEmail: false,
  }));
  const [status, setStatus] = useState(1);

  const create = async () => {
    if (!reminder.title.trim()) {
      toast.error('Por favor ingresa un título');
      return;
    }
    const epoch = tokenStore.epoch();
    try {
      await calendarService.createReminder({
        title: reminder.title,
        description: reminder.description,
        dateTime: reminderDateTime(reminder),
        statusId: status,
        hasTime: reminder.hasTime,
        sendEmail: reminder.sendEmail,
      });
      if (epoch !== tokenStore.epoch()) return;
      toast.success('Recordatorio creado');
      onClose();
    } catch (error) {
      if (epoch !== tokenStore.epoch()) return;
      toast.error(getFriendlyErrorMessage(error, 'No se pudo crear el recordatorio'));
    }
  };

  return (
    <ReminderForm
      newReminder={reminder}
      selectedDate={reminder.date}
      selectedStatus={status}
      setNewReminder={setReminder}
      setSelectedStatus={setStatus}
      handleCreateReminder={create}
      handleDateSelect={date => setReminder(previous => ({ ...previous, date }))}
      onCancel={onClose}
    />
  );
};

export default NoteReminder;
