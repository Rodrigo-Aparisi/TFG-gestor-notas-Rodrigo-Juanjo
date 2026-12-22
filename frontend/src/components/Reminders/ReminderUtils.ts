import { Reminder, NewReminder } from '../../types';
import { formatDateForInput as formatDateForInputUtil } from '../../utils/dateFormatter';

export const formatDate = (date: Date): string => {
  return date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const formatTime = (date: Date): string => {
  return date.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

// Use centralized utility for formatDateForInput
export const formatDateForInput = formatDateForInputUtil;

export const getWeekStart = (date: Date) => {
  const start = new Date(date);
  const day = start.getDay();
  const diff = day === 0 ? 6 : day - 1;
  start.setDate(start.getDate() - diff);
  return start;
};

export const getDayReminders = (reminders: Reminder[], date: Date) => {
  return reminders.filter(reminder => {
    const reminderDate = new Date(reminder.dateTime);
    return (
      reminderDate.getDate() === date.getDate() &&
      reminderDate.getMonth() === date.getMonth() &&
      reminderDate.getFullYear() === date.getFullYear()
    );
  });
};

export const hasReminders = (reminders: Reminder[], date: Date) => {
  return reminders.some(reminder => {
    const reminderDate = new Date(reminder.dateTime);
    return (
      reminderDate.getDate() === date.getDate() &&
      reminderDate.getMonth() === date.getMonth() &&
      reminderDate.getFullYear() === date.getFullYear()
    );
  });
};

export function reminderDateTime(reminder: NewReminder): Date {
  const date = new Date(reminder.date);
  if (!Number.isFinite(date.getTime())) throw new Error('Elige una fecha válida');
  if (reminder.hasTime) {
    if (!/^\d{2}:\d{2}$/.test(reminder.time)) throw new Error('Elige una hora válida');
    const [hour, minute] = reminder.time.split(':').map(Number);
    if (hour > 23 || minute > 59) throw new Error('Elige una hora válida');
    date.setHours(hour, minute, 0, 0);
    if (date.getTime() <= Date.now()) throw new Error('Esa hora ya ha pasado');
  } else {
    date.setHours(12, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date < today) throw new Error('Ese día ya ha pasado');
  }
  return date;
}
