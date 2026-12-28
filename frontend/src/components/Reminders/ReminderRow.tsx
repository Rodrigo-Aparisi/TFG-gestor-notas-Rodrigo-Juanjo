import { useId, useState } from 'react';
import { FaBell, FaCheck, FaRedo, FaStickyNote, FaTasks } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import type { Group, Reminder } from '../../types';
import { noteTitle } from '../../utils/noteTitle';
import { dayName, dayOf, dueOf, isLate, isPending, repeatText, timeOf } from './reminderDates';

/** Por dónde avisa; '' si no avisa. */
export const viaText = ({ sendPush, sendEmail }: Pick<Reminder, 'sendPush' | 'sendEmail'>) =>
  sendPush && sendEmail
    ? 'Dispositivo y correo'
    : sendPush
      ? 'Dispositivo'
      : sendEmail
        ? 'Correo'
        : '';

/** El círculo que completa. */
export function Tick({
  name,
  done,
  onToggle,
}: {
  name: string;
  done: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      className="reminder-check"
      aria-checked={done}
      aria-label={`Completar: ${name}`}
      onClick={onToggle}
    >
      <span>
        <FaCheck aria-hidden />
      </span>
    </button>
  );
}

/** El de un recordatorio. Mientras se guarda ya se ve cambiado. */
export function Check({
  reminder,
  busy,
  onToggle,
}: {
  reminder: Reminder;
  busy: boolean;
  onToggle: () => void;
}) {
  return <Tick name={reminder.title} done={isPending(reminder) === busy} onToggle={onToggle} />;
}

export interface RowActions {
  now: Date;
  busy: ReadonlySet<string>;
  folders: ReadonlyMap<string, Group>;
  onToggle: (reminder: Reminder) => void;
  onToggleStep: (reminder: Reminder, stepId: string, done: boolean) => void;
  onOpen: (id: string) => void;
}

interface ReminderRowProps extends RowActions {
  reminder: Reminder;
  /** Con el día, además de la hora. */
  dated: boolean;
  /** Ya se está en su nota: no hace falta el enlace. */
  inNote?: boolean;
}

/** Un recordatorio en la lista: completar, abrir, y marcar sus pasos sin abrirlo. */
export function ReminderRow({
  reminder,
  dated,
  inNote = false,
  now,
  busy,
  folders,
  onToggle,
  onToggleStep,
  onOpen,
}: ReminderRowProps) {
  const [expanded, setExpanded] = useState(false);
  const stepsId = useId();
  const { steps } = reminder;
  const note = inNote || reminder.note?.isDeleted ? null : reminder.note;
  const today = dayOf(now);
  const isBusy = busy.has(reminder.id);
  const done = isPending(reminder) === isBusy;
  const folder = reminder.folderId === null ? null : folders.get(String(reminder.folderId));
  const isStepDone = (step: Reminder['steps'][number]) =>
    step.done !== busy.has(`${reminder.id}/${step.id}`);
  const due = dueOf(reminder);
  const via = isPending(reminder) && viaText(reminder);
  const when = [
    dated && dayName(dayOf(due.dateTime), today),
    due.hasTime && timeOf(due.dateTime),
  ].filter(Boolean);

  return (
    <li className={`reminder-row ${done ? 'done' : ''}`}>
      <Check reminder={reminder} busy={isBusy} onToggle={() => onToggle(reminder)} />
      <div className="reminder-main">
        <button type="button" className="reminder-open" onClick={() => onOpen(reminder.id)}>
          <span className="reminder-text">
            <span className="reminder-title">{reminder.title}</span>
            {reminder.description && (
              <span className="reminder-detail">{reminder.description}</span>
            )}
            {(reminder.repeat || folder || via) && (
              <span className="reminder-detail">
                {reminder.repeat && (
                  <span>
                    <FaRedo aria-hidden /> {repeatText(reminder.repeat, today)}
                  </span>
                )}
                {folder && (
                  <span>
                    <i className="folder-dot" style={{ backgroundColor: folder.color }} />
                    {folder.name}
                  </span>
                )}
                {via && (
                  <span>
                    <FaBell aria-hidden /> {via}
                  </span>
                )}
              </span>
            )}
          </span>
          {when.length > 0 && (
            <span className={`reminder-when ${isLate(reminder, now) && !done ? 'late' : ''}`}>
              {when.join(', ')}
            </span>
          )}
        </button>
        {(steps.length > 0 || note) && (
          <div className="reminder-extras">
            {steps.length > 0 && (
              <button
                type="button"
                className="reminder-extra"
                aria-expanded={expanded}
                aria-controls={stepsId}
                aria-label={`Pasos de ${reminder.title}: ${steps.filter(isStepDone).length} de ${steps.length}`}
                onClick={() => setExpanded(!expanded)}
              >
                <FaTasks aria-hidden /> {steps.filter(isStepDone).length}/{steps.length}
              </button>
            )}
            {note && (
              <Link className="reminder-extra" to={`/notes?note=${note.id}`}>
                <FaStickyNote aria-hidden /> <span>{noteTitle(note)}</span>
              </Link>
            )}
          </div>
        )}
        {steps.length > 0 && (
          <ul id={stepsId} className="reminder-steps" hidden={!expanded}>
            {steps.map(step => (
              <li key={step.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={isStepDone(step)}
                    onChange={() => onToggleStep(reminder, step.id, !step.done)}
                  />
                  <span>{step.text}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** Una vez que aún no existe: se ve, pero lo que se abre es la serie. */
export function NextTimeRow({
  reminder,
  onOpen,
}: {
  reminder: Reminder;
  onOpen: (id: string) => void;
}) {
  return (
    <li className="next-time">
      <button type="button" className="reminder-open" onClick={() => onOpen(reminder.id)}>
        <span className="reminder-title">{reminder.title}</span>
        <span className="reminder-when">
          <FaRedo aria-hidden /> Próxima vez{reminder.hasTime && `, ${timeOf(reminder.dateTime)}`}
        </span>
      </button>
    </li>
  );
}
