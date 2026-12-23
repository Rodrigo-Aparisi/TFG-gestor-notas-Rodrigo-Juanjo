import type { BatchItem, Reminder } from '../../types';
import type { RepeatRule } from './repeat';
import { atTime, byDate, timeOf } from './reminderDates';
import { allDayNotice } from './reminderForm';

/** Los atrasados de una misma serie, juntos; uno suelto es un grupo de uno. */
export interface LateGroup {
  key: string;
  /** Del más antiguo al último. */
  reminders: Reminder[];
  loose: boolean;
  /** Cómo se repite, si la serie sigue viva. */
  repeat: RepeatRule | null;
}

/** `all`: donde buscar la vez viva de cada serie, que es la que sabe cómo se repite. */
export const lateGroups = (late: Reminder[], all: Iterable<Reminder>): LateGroup[] => {
  const rules = new Map<string, RepeatRule>();
  for (const { seriesId, repeat } of all) if (seriesId && repeat) rules.set(seriesId, repeat);
  const groups = new Map<string, LateGroup>();
  for (const reminder of [...late].sort(byDate)) {
    const { id, seriesId } = reminder;
    const key = seriesId ?? id;
    const group = groups.get(key);
    if (group) group.reminders.push(reminder);
    else
      groups.set(key, {
        key,
        reminders: [reminder],
        loose: !seriesId,
        repeat: (seriesId && rules.get(seriesId)) || null,
      });
  }
  return [...groups.values()];
};

export const doneItem = ({ id }: Reminder): BatchItem => ({ id, statusId: 2 });

/** A otro día con su hora. Si ese día la hora ya ha pasado, queda para todo el día. */
export const movedItem = (reminder: Reminder, day: string, now: Date): BatchItem => {
  const { id, hasTime, noticeBefore } = reminder;
  const timed = atTime(day, timeOf(reminder.dateTime));
  if (hasTime && timed > now) return { id, dateTime: timed, hasTime, noticeBefore };
  return {
    id,
    dateTime: atTime(day),
    hasTime: false,
    noticeBefore: hasTime && noticeBefore !== null ? allDayNotice(noticeBefore) : noticeBefore,
  };
};
