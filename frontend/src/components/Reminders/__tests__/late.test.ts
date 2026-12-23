import type { Reminder } from '../../../types';
import type { RepeatRule } from '../repeat';
import { lateGroups, movedItem } from '../late';
import { atTime } from '../reminderDates';

const now = atTime('2026-12-23', '12:30');
const reminder = (id: string, day: string, time?: string, more: Partial<Reminder> = {}) =>
  ({
    id,
    dateTime: atTime(day, time),
    hasTime: !!time,
    noticeBefore: null,
    seriesId: null,
    repeat: null,
    ...more,
  }) as Reminder;
const daily: RepeatRule = { freq: 'daily', every: 1, days: null, until: null, anchorDay: 23 };

it('junta las veces de cada serie, en orden, y toma la repetición de la vez viva', () => {
  const late = [
    reminder('b2', '2026-12-22', '09:00', { seriesId: 's' }),
    reminder('suelto', '2026-12-21'),
    reminder('b1', '2026-12-20', '09:00', { seriesId: 's' }),
  ];
  const live = reminder('b3', '2026-12-24', '09:00', { seriesId: 's', repeat: daily });
  const groups = lateGroups(late, [...late, live]);
  expect(
    groups.map(({ reminders, loose, repeat }) => [reminders.map(r => r.id), loose, repeat])
  ).toEqual([
    [['b1', 'b2'], false, daily],
    [['suelto'], true, null],
  ]);
});

it('pasarlo a otro día conserva su hora, salvo que ese día ya haya pasado', () => {
  const early = reminder('a', '2026-12-21', '09:00', { noticeBefore: 60 });
  expect(movedItem(early, '2026-12-24', now)).toEqual({
    id: 'a',
    dateTime: atTime('2026-12-24', '09:00'),
    hasTime: true,
    noticeBefore: 60,
  });
  const today = movedItem(early, '2026-12-23', now);
  expect(today).toMatchObject({ dateTime: atTime('2026-12-23'), hasTime: false });
  const evening = reminder('b', '2026-12-21', '20:00');
  expect(movedItem(evening, '2026-12-23', now)).toMatchObject({
    dateTime: atTime('2026-12-23', '20:00'),
    hasTime: true,
  });
});
