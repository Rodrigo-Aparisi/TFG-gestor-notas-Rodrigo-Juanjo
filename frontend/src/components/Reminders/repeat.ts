// Regla de repetición de los recordatorios. Este archivo está dos veces, idéntico:
//   backend/src/reminders/repeat.ts y frontend/src/components/Reminders/repeat.ts
// El servidor decide la vez siguiente; la web solo enseña las próximas. Una prueba compara las dos.
//
// Trabaja con fechas de calendario ('YYYY-MM-DD'), nunca con instantes: así un cambio de hora no
// repite ni se salta un día. Date se usa en UTC solo para sumar.

export type RepeatFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RepeatRule {
  freq: RepeatFrequency;
  /** Cada cuántos días, semanas, meses o años. */
  every: number;
  /** Solo semanal: 1 (lunes) a 7 (domingo). */
  days: number[] | null;
  /** Mensual y anual: día elegido al empezar. El 31 cae en el último día de los meses cortos. */
  anchorDay: number;
  /** Último día posible, incluido. null = sin fin. */
  until: string | null;
}

const DAY = 86_400_000;

const toUtc = (date: string): Date => new Date(`${date}T00:00:00Z`);
const toText = (date: Date): string => date.toISOString().slice(0, 10);
const addDays = (date: string, days: number): string =>
  toText(new Date(toUtc(date).getTime() + days * DAY));

/** 1 (lunes) a 7 (domingo). */
export const isoWeekday = (date: string): number => toUtc(date).getUTCDay() || 7;

const weekDays = (rule: RepeatRule, date: string): number[] =>
  rule.days?.length ? [...rule.days].sort((a, b) => a - b) : [isoWeekday(date)];

function addMonths(date: string, months: number, anchorDay: number): string {
  const from = toUtc(date);
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth() + months;
  // El día 0 del mes siguiente es el último de este.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toText(new Date(Date.UTC(year, month, Math.min(anchorDay, lastDay))));
}

function nextWeekly(rule: RepeatRule, date: string): string {
  const today = isoWeekday(date);
  const days = weekDays(rule, date);
  const later = days.find(day => day > today);
  if (later !== undefined) {
    return addDays(date, later - today);
  }
  return addDays(date, 1 - today + 7 * rule.every + days[0] - 1);
}

function following(rule: RepeatRule, date: string): string {
  switch (rule.freq) {
    case 'daily':
      return addDays(date, rule.every);
    case 'weekly':
      return nextWeekly(rule, date);
    case 'monthly':
      return addMonths(date, rule.every, rule.anchorDay);
    case 'yearly':
      return addMonths(date, 12 * rule.every, rule.anchorDay);
  }
}

/** La vez siguiente a `date`, o null si la serie ya ha terminado. */
export function nextDate(rule: RepeatRule, date: string): string | null {
  const next = following(rule, date);
  return rule.until !== null && next > rule.until ? null : next;
}

/** Hasta `count` veces después de `date`. */
export function upcomingDates(rule: RepeatRule, date: string, count: number): string[] {
  const dates: string[] = [];
  let next = nextDate(rule, date);
  while (next !== null && dates.length < count) {
    dates.push(next);
    next = nextDate(rule, next);
  }
  return dates;
}

/** Los días que hay, como poco, entre dos veces seguidas. */
export function minGapDays(rule: RepeatRule): number {
  switch (rule.freq) {
    case 'daily':
      return rule.every;
    case 'weekly': {
      const days = [...(rule.days ?? [])].sort((a, b) => a - b);
      if (days.length < 2) {
        return 7 * rule.every;
      }
      const gaps = days.slice(1).map((day, index) => day - days[index]);
      return Math.min(...gaps, 7 * rule.every - (days[days.length - 1] - days[0]));
    }
    case 'monthly':
      return 28 * rule.every;
    case 'yearly':
      return 365 * rule.every;
  }
}
