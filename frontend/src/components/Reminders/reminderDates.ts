import type { Reminder } from '../../types';
import { isoWeekday, nextDate, RepeatFrequency, RepeatRule } from './repeat';

// Un día es siempre 'YYYY-MM-DD' en la hora de Madrid, la del servidor, esté donde esté el aparato:
// se compara y se ordena como texto.

const MADRID = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const known = new WeakMap<Date, string>();
/** "2030-01-09 10:00". */
const inMadrid = (date: Date): string => {
  const text = known.get(date) ?? MADRID.format(date);
  known.set(date, text);
  return text;
};
/** Los días del calendario se cuentan en UTC, que no cambia de hora. */
const utcDay = (year: number, month: number, date: number): string =>
  new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);
const numbers = (day: string) => day.split('-').map(Number) as [number, number, number];

export const dayOf = (date: Date): string => inMadrid(date).slice(0, 10);
export const timeOf = (date: Date): string => inMadrid(date).slice(11, 16);
/** El instante de un día a una hora; sin hora, a mediodía. */
export const atTime = (day: string, time = '12:00'): Date => {
  const asUtc = Date.parse(`${day}T${time}:00Z`);
  const winter = new Date(asUtc - 3_600_000);
  const summer = new Date(asUtc - 7_200_000);
  // La hora repetida de octubre es la segunda, como en Postgres; la que falta en marzo, la siguiente.
  return [winter, summer].find(date => inMadrid(date) === `${day} ${time}`) ?? winter;
};
export const addDays = (day: string, days: number): string => {
  const [year, month, date] = numbers(day);
  return utcDay(year, month, date + days);
};
export const weekStart = (day: string): string => addDays(day, 1 - isoWeekday(day));
/** El primer día del mes que está `months` meses después del de `day`. */
export const monthStart = (day: string, months = 0): string => {
  const [year, month] = numbers(day);
  return utcDay(year, month + months, 1);
};
export const isDay = (text: string | null): text is string =>
  !!text && /^\d{4}-\d{2}-\d{2}$/.test(text) && utcDay(...numbers(text)) === text;

export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
/** Las iniciales de la semana, con la X del miércoles. */
export const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const parts = (day: string) => {
  const [year, month, date] = numbers(day);
  return { year, month: MONTHS[month - 1], date, weekday: WEEKDAYS[isoWeekday(day) - 1] };
};
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

const daysApart = (a: string, b: string): number =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
/** "3 feb", con el año si es otro y queda a más de medio año. */
export const shortDay = (day: string, today: string): string => {
  const { year, month, date } = parts(day);
  return `${date} ${month.slice(0, 3)}${day.slice(0, 4) === today.slice(0, 4) || daysApart(day, today) < 180 ? '' : ` ${year}`}`;
};
/** "Hoy", "Mañana", "Ayer" o "lun 21 dic". */
export const dayName = (day: string, today: string): string => {
  if (day === today) return 'Hoy';
  if (day === addDays(today, 1)) return 'Mañana';
  if (day === addDays(today, -1)) return 'Ayer';
  return `${parts(day).weekday.slice(0, 3)} ${shortDay(day, today)}`;
};
/** "Miércoles 23 de diciembre". */
export const longDay = (day: string): string => {
  const { weekday, date, month } = parts(day);
  return `${capital(weekday)} ${date} de ${month}`;
};
/** "diciembre 2026". */
export const monthName = (day: string): string => `${parts(day).month} ${parts(day).year}`;
/** "21 a 27 de diciembre" o "28 dic a 3 ene". */
export const weekName = (start: string): string => {
  const from = parts(start);
  const to = parts(addDays(start, 6));
  return from.month === to.month
    ? `${from.date} a ${to.date} de ${to.month}`
    : `${from.date} ${from.month.slice(0, 3)} a ${to.date} ${to.month.slice(0, 3)}`;
};

const EACH: Record<RepeatFrequency, [string, string]> = {
  daily: ['Cada día', 'días'],
  weekly: ['Cada semana', 'semanas'],
  monthly: ['Cada mes', 'meses'],
  yearly: ['Cada año', 'años'],
};
const listed = (words: string[]) =>
  words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} y ${words[words.length - 1]}`;

/** "Cada semana: lunes y jueves, hasta el 3 feb". */
export const repeatText = (rule: RepeatRule, today: string): string => {
  const [one, many] = EACH[rule.freq];
  const days = rule.freq === 'weekly' && rule.days && rule.days.length > 1 ? rule.days : [];
  return [
    rule.every === 1 ? one : `Cada ${rule.every} ${many}`,
    days.length ? `: ${listed([...days].sort().map(day => WEEKDAYS[day - 1]))}` : '',
    rule.until ? `, hasta el ${shortDay(rule.until, today)}` : '',
  ].join('');
};

/** Las próximas veces de una serie entre dos días, sin contar la que ya existe. */
export const nextTimes = (reminder: Reminder, from: string, to: string): string[] => {
  const days: string[] = [];
  let day = reminder.repeat && nextDate(reminder.repeat, dayOf(reminder.dateTime));
  while (reminder.repeat && day && day <= to) {
    if (day >= from) days.push(day);
    day = nextDate(reminder.repeat, day);
  }
  return days;
};

export const isPending = (reminder: Reminder): boolean => reminder.statusId === 1;
/**
 * Cuándo toca: su fecha o, si se ha pospuesto a más tarde, la hora a la que vuelve a avisar.
 * Posponer el aviso previo de una cita no cambia cuándo es la cita.
 */
export const dueOf = ({
  dateTime,
  hasTime,
  snoozedUntil,
}: Pick<Reminder, 'dateTime' | 'hasTime' | 'snoozedUntil'>): {
  dateTime: Date;
  hasTime: boolean;
} =>
  snoozedUntil && (hasTime ? snoozedUntil > dateTime : dayOf(snoozedUntil) >= dayOf(dateTime))
    ? { dateTime: snoozedUntil, hasTime: true }
    : { dateTime, hasTime };
/** Cuándo suena su aviso: a la hora pospuesta o con la antelación elegida; todo el día, a las 9:00. */
export const noticeAt = (
  reminder: Pick<Reminder, 'dateTime' | 'hasTime' | 'snoozedUntil' | 'noticeBefore'>
): Date => {
  const { dateTime, hasTime } = dueOf(reminder);
  if (hasTime && !(reminder.hasTime && dateTime === reminder.dateTime)) return dateTime;
  // Un día antes es a la misma hora de Madrid, como lo calcula el servidor: no siempre son 24 horas.
  if (hasTime && reminder.noticeBefore === 1440)
    return atTime(addDays(dayOf(dateTime), -1), timeOf(dateTime));
  return hasTime
    ? new Date(+dateTime - (reminder.noticeBefore ?? 60) * 60_000)
    : atTime(addDays(dayOf(dateTime), -(reminder.noticeBefore ?? 1)), '09:00');
};
/** Con hora, vence al llegar; todo el día, al acabar el día. */
export const isLate = (reminder: Reminder, now: Date): boolean =>
  isPending(reminder) && isPast(dueOf(reminder), now);
const isPast = ({ dateTime, hasTime }: { dateTime: Date; hasTime: boolean }, now: Date) =>
  hasTime ? dateTime <= now : dayOf(dateTime) < dayOf(now);

/** Por día y, dentro del día, los de todo el día antes que los que llevan hora. */
export const byDate = (a: Reminder, b: Reminder): number => {
  const [one, two] = [dueOf(a), dueOf(b)];
  return (
    dayOf(one.dateTime).localeCompare(dayOf(two.dateTime)) ||
    Number(one.hasTime) - Number(two.hasTime) ||
    +one.dateTime - +two.dateTime ||
    a.id.localeCompare(b.id)
  );
};

export type ReminderSections = Record<'late' | 'today' | 'tomorrow' | 'week' | 'later', Reminder[]>;
export const inSections = (reminders: Reminder[], now: Date): ReminderSections => {
  const sections: ReminderSections = { late: [], today: [], tomorrow: [], week: [], later: [] };
  const today = dayOf(now);
  const tomorrow = addDays(today, 1);
  const sunday = addDays(weekStart(today), 6);
  for (const reminder of reminders.filter(isPending).sort(byDate)) {
    const day = dayOf(dueOf(reminder).dateTime);
    if (isLate(reminder, now)) sections.late.push(reminder);
    else if (day === today) sections.today.push(reminder);
    else if (day === tomorrow) sections.tomorrow.push(reminder);
    else if (day <= sunday) sections.week.push(reminder);
    else sections.later.push(reminder);
  }
  return sections;
};
