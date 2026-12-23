import { useCallback } from 'react';
import toast from 'react-hot-toast';
import { useNow } from '../../hooks/useNow';
import type { OpenReminder } from '../../hooks/useOpenReminder';
import { calendarService } from '../../services/api';
import type { ReminderInput } from '../../types';
import { dayOf } from '../Reminders/reminderDates';
import { ReminderEditor } from '../Reminders/ReminderEditor';

/** Crear un recordatorio desde una nota, con su nombre puesto y la nota enlazada. */
export default function NoteReminder({
  opened,
  noteId,
  title,
}: {
  opened: OpenReminder;
  noteId: string;
  title: string;
}) {
  const now = useNow();
  const { dirty, close, leave } = opened;
  const onDirty = useCallback(
    (changed: boolean) => {
      dirty.current = changed;
    },
    [dirty]
  );
  return (
    <ReminderEditor
      reminder={null}
      draft={{
        day: dayOf(now),
        title: title.slice(0, 200),
        note: { id: noteId, title, isDeleted: false },
      }}
      now={now}
      onDirty={onDirty}
      onClose={() => void close()}
      onSave={async inputFor => {
        // Uno nuevo se envía entero.
        await calendarService.createReminder(inputFor() as ReminderInput);
        toast.success('Recordatorio creado');
        leave();
      }}
    />
  );
}
