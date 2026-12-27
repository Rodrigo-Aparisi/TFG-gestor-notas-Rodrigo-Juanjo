import type { Reminder } from '../../../types';
import type { RepeatRule } from '../repeat';
import {
  addDays,
  atTime,
  byDate,
  dayName,
  dayOf,
  dueOf,
  inSections,
  isDay,
  isLate,
  longDay,
  monthStart,
  nextTimes,
  noticeAt,
  repeatText,
  timeOf,
  weekName,
  weekStart,
} from '../reminderDates';

const today = '2026-12-23';
const now = atTime(today, '12:30');
const reminder = (id: string, day: string, time?: string, more: Partial<Reminder> = {}) =>
  ({
    id,
    title: id,
    dateTime: atTime(day, time),
    hasTime: !!time,
    statusId: 1,
    repeat: null,
    ...more,
  }) as Reminder;
const weekly: RepeatRule = { freq: 'weekly', every: 1, days: [4, 1], anchorDay: 23, until: null };

it('el día y la hora son los de Madrid, sea cual sea la zona del aparato', () => {
  const summer = atTime('2026-07-01', '00:30');
  expect(summer.toISOString()).toBe('2026-06-30T22:30:00.000Z');
  expect([dayOf(summer), timeOf(summer)]).toEqual(['2026-07-01', '00:30']);
  expect(atTime('2026-12-23').toISOString()).toBe('2026-12-23T11:00:00.000Z');
  // La hora repetida de octubre es la segunda, como en el servidor; la que no existe, la siguiente.
  expect(atTime('2026-10-25', '02:30').toISOString()).toBe('2026-10-25T01:30:00.000Z');
  expect(timeOf(atTime('2026-03-29', '02:30'))).toBe('03:30');
  expect(isDay('2026-02-29')).toBe(false);
  expect(isDay('2026-13-01')).toBe(false);
});

it('suma días por el calendario, también al cambiar la hora o el año', () => {
  expect(addDays('2026-10-24', 1)).toBe('2026-10-25');
  expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
  expect(addDays('2026-12-28', 6)).toBe('2027-01-03');
  expect(weekStart('2026-12-27')).toBe('2026-12-21');
  expect(monthStart('2026-12-31', 2)).toBe('2027-02-01');
});

it('solo admite días que existen', () => {
  expect(isDay('2026-12-23')).toBe(true);
  expect(isDay('2026-02-30')).toBe(false);
  expect(isDay('hoy')).toBe(false);
  expect(isDay(null)).toBe(false);
});

it('dice los días como se dicen', () => {
  expect(dayName(today, today)).toBe('Hoy');
  expect(dayName('2026-12-22', today)).toBe('Ayer');
  expect(dayName('2026-12-26', today)).toBe('sáb 26 dic');
  expect(dayName('2027-01-02', today)).toBe('sáb 2 ene');
  expect(dayName('2027-12-26', today)).toBe('dom 26 dic 2027');
  expect(longDay(today)).toBe('Miércoles 23 de diciembre');
  expect(weekName('2026-12-21')).toBe('21 a 27 de diciembre');
  expect(weekName('2026-12-28')).toBe('28 dic a 3 ene');
});

it('dice la repetición en una frase', () => {
  expect(repeatText({ ...weekly, freq: 'daily', days: null }, today)).toBe('Cada día');
  expect(repeatText({ ...weekly, until: '2026-12-31' }, today)).toBe(
    'Cada semana: lunes y jueves, hasta el 31 dic'
  );
  expect(repeatText({ ...weekly, every: 2, days: [3] }, today)).toBe('Cada 2 semanas');
});

it('con hora se atrasa al llegar su hora; todo el día, al acabar el día', () => {
  expect(isLate(reminder('a', today, '12:30'), now)).toBe(true);
  expect(isLate(reminder('b', today, '12:31'), now)).toBe(false);
  expect(isLate(reminder('c', today), now)).toBe(false);
  expect(isLate(reminder('d', '2026-12-22'), now)).toBe(true);
  expect(isLate(reminder('e', '2026-12-22', undefined, { statusId: 2 }), now)).toBe(false);
});

it('reparte los pendientes en sus apartados, en orden', () => {
  const all = [
    reminder('lejos', '2026-12-28'),
    reminder('tarde', today, '20:00'),
    reminder('todo el día', today),
    reminder('atrasado', today, '09:00'),
    reminder('mañana', '2026-12-24'),
    reminder('domingo', '2026-12-27'),
    reminder('hecho', today, '20:00', { statusId: 2 }),
  ];
  const sections = inSections(all, now);
  expect(Object.values(sections).map(list => list.map(({ id }) => id))).toEqual([
    ['atrasado'],
    ['todo el día', 'tarde'],
    ['mañana'],
    ['domingo'],
    ['lejos'],
  ]);
  expect([...all].sort(byDate)[0].id).toBe('todo el día');
});

it('calcula las próximas veces dentro de una semana, sin la que ya existe', () => {
  const live = reminder('serie', '2026-12-24', '10:00', { repeat: weekly });
  expect(nextTimes(live, '2026-12-21', '2026-12-27')).toEqual([]);
  expect(nextTimes(live, '2026-12-28', '2027-01-03')).toEqual(['2026-12-28', '2026-12-31']);
  expect(nextTimes(reminder('suelta', today), today, '2027-12-31')).toEqual([]);
  expect(dayOf(live.dateTime)).toBe('2026-12-24');
});

describe('la hora efectiva', () => {
  const at = (day: string, time?: string, more = {}) => ({
    dateTime: atTime(day, time),
    hasTime: !!time,
    snoozedUntil: null as Date | null,
    noticeBefore: null as number | null,
    ...more,
  });

  it('pospuesto cuenta desde la hora nueva, y una hora pospuesta ya superada no manda', () => {
    const later = atTime('2026-12-24', '18:00');
    expect(dueOf(at('2026-12-24', '09:00', { snoozedUntil: later })).dateTime).toEqual(later);
    expect(dueOf(at('2026-12-24', undefined, { snoozedUntil: later }))).toEqual({
      dateTime: later,
      hasTime: true,
    });
    const moved = at('2026-12-25', '09:00', { snoozedUntil: later });
    expect(dueOf(moved).dateTime).toEqual(moved.dateTime);
  });

  it('el aviso suena con su antelación, a las 9 si es de todo el día, y pospuesto a su hora', () => {
    const later = atTime('2026-12-24', '18:00');
    expect(noticeAt(at('2026-12-24', '09:00', { noticeBefore: 15 }))).toEqual(
      atTime('2026-12-24', '08:45')
    );
    expect(noticeAt(at('2026-12-24', '09:00'))).toEqual(atTime('2026-12-24', '08:00'));
    expect(noticeAt(at('2026-12-24', undefined, { noticeBefore: 0 }))).toEqual(
      atTime('2026-12-24', '09:00')
    );
    expect(noticeAt(at('2026-12-24'))).toEqual(atTime('2026-12-23', '09:00'));
    for (const time of ['09:00', undefined])
      expect(noticeAt(at('2026-12-24', time, { snoozedUntil: later, noticeBefore: 15 }))).toEqual(
        later
      );
  });

  it('un día antes es a la misma hora de Madrid, también al cambiar la hora', () => {
    for (const [day, before] of [
      ['2026-03-29', '2026-03-28'],
      ['2026-10-25', '2026-10-24'],
    ])
      expect(noticeAt(at(day, '18:00', { noticeBefore: 1440 }))).toEqual(atTime(before, '18:00'));
  });
});
