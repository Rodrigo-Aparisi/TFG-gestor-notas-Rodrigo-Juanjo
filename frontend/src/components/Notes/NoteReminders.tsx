import { useMemo, useRef, useState } from 'react';
import { useFolders } from '../../contexts/FoldersContext';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import type { NoteRemindersData } from '../../hooks/useNoteReminders';
import { useNow } from '../../hooks/useNow';
import { useOffline } from '../../hooks/usePhone';
import { useWide } from '../../hooks/useWide';
import type { ReminderDraft } from '../Reminders/reminderForm';
import { EMPTY_DRAFT, QuickAdd } from '../Reminders/QuickAdd';
import { dayOf } from '../Reminders/reminderDates';
import { ReminderRow } from '../Reminders/ReminderRow';
import '../../styles/reminders.css';

interface NoteRemindersProps {
  noteId: string;
  data: NoteRemindersData;
  onOpen: (id: string) => void;
  /** Uno nuevo en el editor, con lo que ya se haya escrito. */
  onNew: (draft: ReminderDraft) => void;
}

/** Los recordatorios de una nota, dentro de ella: verlos, completarlos y añadir otro. */
export function NoteReminders({ noteId, data, onOpen, onNew }: NoteRemindersProps) {
  const now = useNow();
  const today = dayOf(now);
  const { groups } = useFolders();
  const folders = useMemo(() => new Map(groups.map(group => [group.id, group])), [groups]);
  const [quick, setQuick] = useState(EMPTY_DRAFT);
  const wide = useWide();
  const root = useRef<HTMLElement>(null);
  useKeepFocus(root, '.reminder-check, .quick-add > input');
  const { reminders, failed } = data;
  const offline = useOffline();

  return (
    <section
      ref={root}
      className="note-reminders"
      aria-label="Recordatorios de la nota"
      onKeyDown={event => {
        // Ctrl+Intro cierra la nota: aquí se llevaría lo que se está escribiendo.
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) event.stopPropagation();
      }}
    >
      {reminders.length > 0 && (
        <>
          <h2>
            Recordatorios <span>{reminders.length}</span>
          </h2>
          <ul>
            {reminders.map(reminder => (
              <ReminderRow
                key={reminder.id}
                reminder={reminder}
                dated
                inNote
                now={now}
                busy={data.busy}
                folders={folders}
                onToggle={one => void data.toggle(one)}
                onToggleStep={(one, stepId, done) => void data.toggleStep(one, stepId, done)}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </>
      )}
      {failed && !offline && (
        <p role="alert" className="note-reminders-error">
          No se pudieron cargar los recordatorios.{' '}
          <button type="button" className="pill" onClick={() => void data.reload()}>
            Reintentar
          </button>
        </p>
      )}
      {/* Lo que ya se estuviera escribiendo no desaparece al perder la conexión. */}
      {offline && !quick.title.trim() ? (
        <p className="note-reminders-offline">Para añadir recordatorios hace falta conexión.</p>
      ) : (
        <QuickAdd
          draft={quick}
          day={today}
          today={today}
          wide
          /* En un móvil "Nuevo recordatorio..." no cabía junto al día y los botones */
          placeholder={wide ? undefined : 'Recordatorio...'}
          submitLabel="Añadir"
          onChange={setQuick}
          onSave={input => data.create({ ...input, noteId })}
          onMore={fields => {
            setQuick(EMPTY_DRAFT);
            onNew(fields);
          }}
        />
      )}
    </section>
  );
}
