import { useCallback, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import type { NoteRemindersData } from '../../hooks/useNoteReminders';
import { useNow } from '../../hooks/useNow';
import { NEW_REMINDER, type OpenReminder } from '../../hooks/useOpenReminder';
import type { Reminder, ReminderInput } from '../../types';
import { dayOf } from '../Reminders/reminderDates';
import { ReminderEditor } from '../Reminders/ReminderEditor';
import type { ReminderDraft } from '../Reminders/reminderForm';

/** Un recordatorio abierto desde su nota: uno nuevo, ya enlazado, o uno de los que tiene. */
export default function NoteReminder({
  opened,
  noteId,
  title,
  draft,
  data,
}: {
  opened: OpenReminder;
  noteId: string;
  title: string;
  /** Lo que ya se había escrito del nuevo. Sin nada, lleva el nombre de la nota. */
  draft: ReminderDraft | null;
  data: NoteRemindersData;
}) {
  const now = useNow();
  const { id, dirty, close, leave } = opened;
  const { byId, loaded, create, save, remove, toggle } = data;
  const onDirty = useCallback(
    (changed: boolean) => {
      dirty.current = changed;
    },
    [dirty]
  );
  const isNew = id === NEW_REMINDER;
  // El abierto sigue en pantalla aunque salga de la lista, por ejemplo al quitarle la nota.
  const shown = useRef<Reminder | null>(null);
  const current = id === null || isNew ? null : byId.get(id);
  if (current) shown.current = current;
  else if (shown.current?.id !== id) shown.current = null;
  const open = shown.current;
  // El de la dirección ya no es de esta nota, o está completado.
  const missing = id !== null && !isNew && loaded && !open;
  useEffect(() => {
    if (missing) leave();
  }, [missing, leave]);

  if (isNew)
    return (
      <ReminderEditor
        key={NEW_REMINDER}
        reminder={null}
        draft={{
          title: title.slice(0, 200),
          day: dayOf(now),
          ...draft,
          note: { id: noteId, title, content: null, isDeleted: false },
        }}
        now={now}
        onDirty={onDirty}
        onClose={() => void close()}
        onSave={async inputFor => {
          // Uno nuevo se envía entero.
          await create(inputFor() as ReminderInput);
          toast.success('Recordatorio creado');
          leave();
        }}
      />
    );
  if (!open) return null;
  return (
    <ReminderEditor
      key={open.id}
      reminder={open}
      draft={{ day: dayOf(now) }}
      now={now}
      onDirty={onDirty}
      onClose={() => void close()}
      onSave={async (inputFor, scope) => {
        await save(open, inputFor, scope);
        toast.success('Recordatorio guardado');
        leave();
      }}
      onDelete={async scope => {
        await remove(open, scope);
        leave();
      }}
      onToggle={async (inputFor, scope) => {
        const saved = inputFor ? await save(open, inputFor, scope) : open;
        leave();
        void toggle(saved);
      }}
    />
  );
}
