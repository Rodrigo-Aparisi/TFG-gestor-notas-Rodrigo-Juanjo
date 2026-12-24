import { useRef } from 'react';
import type { RemindersData } from '../../hooks/useReminders';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import type { BatchItem, Reminder } from '../../types';
import Dialog from '../Dialog';
import { doneItem, type LateGroup, movedItem } from './late';
import { addDays, dayName, dayOf, dueOf, repeatText, timeOf } from './reminderDates';

const times = (count: number) => (count === 1 ? '1 vez sin hacer' : `${count} veces sin hacer`);

/** Lo de un grupo, en una línea: cómo se repite y cuántas van. */
export const groupDetail = ({ repeat, reminders }: LateGroup, today: string): string =>
  repeat ? `${repeatText(repeat, today)}, ${reminders.length} sin hacer` : times(reminders.length);
/** "lun 21 dic", o "lun 21 dic a ayer" si son varios. */
export const groupDays = ({ reminders }: LateGroup, today: string): string => {
  const first = dayName(dayOf(dueOf(reminders[0]).dateTime), today);
  const last = dayName(dayOf(dueOf(reminders[reminders.length - 1]).dateTime), today);
  return first === last ? first : `${first} a ${last.toLowerCase()}`;
};

/** Todo lo atrasado, para dejarlo resuelto de una vez. Cada cambio se puede deshacer. */
export function CatchUp({
  groups,
  partial,
  now,
  onBatch,
  onClose,
  returnFocus,
}: {
  groups: LateGroup[];
  /** Hay atrasados que no han llegado: no se sabe cuál es el último de cada serie. */
  partial: boolean;
  now: Date;
  onBatch: RemindersData['batch'];
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}) {
  const today = dayOf(now);
  const tomorrow = addDays(today, 1);
  const root = useRef<HTMLDivElement>(null);
  useKeepFocus(root, 'button, [role="status"]');
  const loose = groups.filter(group => group.loose).flatMap(group => group.reminders);
  const change = (reminders: Reminder[], item: (reminder: Reminder) => BatchItem, text: string) =>
    void onBatch(reminders, reminders.map(item), text);
  const move = (reminders: Reminder[], day: string) => {
    const where = day === today ? 'hoy' : 'mañana';
    change(
      reminders,
      reminder => movedItem(reminder, day, now),
      reminders.length === 1 ? `Pasado a ${where}` : `${reminders.length} pasados a ${where}`
    );
  };

  return (
    <Dialog title="Ponerse al día" onClose={onClose} returnFocus={returnFocus}>
      <div ref={root} className="catch-up">
        {groups.length === 0 && (
          <p role="status" tabIndex={-1}>
            Ya estás al día.
          </p>
        )}
        <ul>
          {groups.map(group => {
            const { key, reminders } = group;
            const count = reminders.length;
            const last = reminders[count - 1];
            return (
              <li key={key}>
                <div className="catch-up-what">
                  <span className="reminder-title">{last.title}</span>
                  <span className="reminder-detail">
                    {group.loose
                      ? [
                          dayName(dayOf(dueOf(last).dateTime), today),
                          dueOf(last).hasTime && timeOf(dueOf(last).dateTime),
                        ]
                          .filter(Boolean)
                          .join(', ')
                      : `${groupDetail(group, today)}: ${groupDays(group, today).toLowerCase()}`}
                  </span>
                </div>
                <div className="catch-up-do" role="group" aria-label={last.title}>
                  <button
                    type="button"
                    className="pill"
                    onClick={() =>
                      change(
                        reminders,
                        doneItem,
                        count === 1 ? 'Completado' : `${count} completados`
                      )
                    }
                  >
                    {count === 1 ? 'Hecho' : `Hechas las ${count}`}
                  </button>
                  {count > 1 && !partial && (
                    <button
                      type="button"
                      className="pill"
                      onClick={() =>
                        change(
                          reminders.slice(0, -1),
                          doneItem,
                          count === 2 ? 'Completado' : `${count - 1} completados`
                        )
                      }
                    >
                      Dejar solo la última
                    </button>
                  )}
                  {group.loose && (
                    <>
                      <button type="button" className="pill" onClick={() => move(reminders, today)}>
                        Pasar a hoy
                      </button>
                      <button
                        type="button"
                        className="pill"
                        onClick={() => move(reminders, tomorrow)}
                      >
                        Pasar a mañana
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {loose.length > 1 && (
          <button type="button" className="btn-primary" onClick={() => move(loose, today)}>
            {loose.length === 2 ? 'Pasar los dos a hoy' : `Pasar los ${loose.length} a hoy`}
          </button>
        )}
      </div>
    </Dialog>
  );
}
