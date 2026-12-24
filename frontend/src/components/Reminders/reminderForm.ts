import type { Reminder, ReminderInput, ReminderStep, RepeatInput } from '../../types';
import { atTime, dayOf, isPending, timeOf } from './reminderDates';
import { isoWeekday, minGapDays, nextDate, RepeatFrequency, RepeatRule } from './repeat';

export interface Via {
  push: boolean;
  email: boolean;
}
export const NO_VIA: Via = { push: false, email: false };

/** Lo que se está escribiendo en el editor. */
export interface ReminderFields {
  title: string;
  description: string;
  day: string;
  /** null: todo el día. */
  time: string | null;
  repeat: { freq: RepeatFrequency; every: number; days: number[]; until: string | null } | null;
  /** Minutos antes con hora, días antes si es de todo el día; null: sin aviso. */
  notice: number | null;
  /** Por dónde llega el aviso. Sin aviso, ninguna de las dos. */
  via: Via;
  folderId: number | null;
  note: Reminder['note'];
  steps: ReminderStep[];
}
export type ReminderDraft = Partial<ReminderFields> & { day: string };

export const newFields = (draft: ReminderDraft): ReminderFields => ({
  title: '',
  description: '',
  time: null,
  repeat: null,
  notice: null,
  via: NO_VIA,
  folderId: null,
  note: null,
  steps: [],
  ...draft,
});

export const fieldsOf = (reminder: Reminder): ReminderFields => {
  const day = dayOf(reminder.dateTime);
  const { repeat, note, hasTime } = reminder;
  return {
    title: reminder.title,
    description: reminder.description ?? '',
    day,
    time: hasTime ? timeOf(reminder.dateTime) : null,
    repeat: repeat && {
      freq: repeat.freq,
      every: repeat.every,
      days: repeat.days ?? [isoWeekday(day)],
      until: repeat.until,
    },
    // Sin elegir, el aviso sale una hora antes o el día antes.
    notice:
      reminder.sendEmail || reminder.sendPush
        ? (reminder.noticeBefore ?? (hasTime ? 60 : 1))
        : null,
    via: { push: reminder.sendPush, email: reminder.sendEmail },
    folderId: reminder.folderId,
    note,
    steps: reminder.steps,
  };
};

/** La regla tal como la guardará el servidor: el día 31 de una serie mensual no se pierde. */
export const ruleOf = (fields: ReminderFields, old?: Reminder | null): RepeatRule | null => {
  if (!fields.repeat) return null;
  const { freq, every, days, until } = fields.repeat;
  const byMonth = (kind?: RepeatFrequency) => kind === 'monthly' || kind === 'yearly';
  const kept =
    byMonth(freq) &&
    byMonth(old?.repeat?.freq) &&
    dayOf(old!.dateTime) === fields.day &&
    old!.repeat;
  return {
    freq,
    every,
    days: freq === 'weekly' ? days : null,
    anchorDay: kept ? kept.anchorDay : Number(fields.day.slice(8)),
    until,
  };
};

const TIMED: [number, string][] = [
  [0, 'A la hora'],
  [15, '15 minutos antes'],
  [60, '1 hora antes'],
  [1440, 'Un día antes'],
];
const ALL_DAY: [number, string][] = [
  [0, 'El mismo día, a las 9:00'],
  [1, 'Un día antes, a las 9:00'],
  [7, 'Una semana antes'],
];
/** Los avisos que caben: en una serie de todo el día, ninguno llega antes de la vez anterior. */
export const noticesFor = (fields: ReminderFields): [number, string][] => {
  if (fields.time !== null) return TIMED;
  const rule = ruleOf(fields);
  return rule ? ALL_DAY.filter(([days]) => days < minGapDays(rule)) : ALL_DAY;
};
const fitNotice = (fields: ReminderFields): ReminderFields => {
  const { notice } = fields;
  if (notice === null) return fields;
  const fits = noticesFor(fields).filter(([before]) => before <= notice);
  return { ...fields, notice: fits[fits.length - 1]?.[0] ?? 0 };
};

/** Elegir cuándo sin haber elegido por dónde pone `usual`; quitar el aviso quita las dos vías. */
export const setNotice = (
  fields: ReminderFields,
  notice: number | null,
  usual: Via
): ReminderFields => ({
  ...fields,
  notice,
  via: notice === null ? NO_VIA : fields.via.push || fields.via.email ? fields.via : usual,
});
/** Sin ninguna vía no hay aviso; elegir una cuando no lo había lo pone a su hora. */
export const setVia = (fields: ReminderFields, change: Partial<Via>): ReminderFields => {
  const via = { ...fields.via, ...change };
  if (!via.push && !via.email) return { ...fields, via, notice: null };
  return { ...fields, via, notice: fields.notice ?? 0 };
};
/**
 * El aviso de uno nuevo si nadie lo toca: a su hora por teléfono y correo, si la cuenta tiene algún
 * aparato con avisos. El de hoy sin hora no avisa cuando ya han pasado las 9: saldría al guardarlo.
 */
export const usualNotice = (
  { day, time }: Pick<ReminderFields, 'day' | 'time'>,
  devices: boolean,
  now: Date
): Pick<ReminderFields, 'notice' | 'via'> =>
  devices && (time !== null || atTime(day, '09:00') > now)
    ? { notice: 0, via: { push: true, email: true } }
    : { notice: null, via: NO_VIA };

export const withUsual = (fields: ReminderFields, devices: boolean, now: Date): ReminderFields => ({
  ...fields,
  ...usualNotice(fields, devices, now),
});

/** De minutos antes de su hora a días antes. */
export const allDayNotice = (minutes: number): number => (minutes === 1440 ? 1 : 0);

export const setTime = (fields: ReminderFields, time: string | null): ReminderFields => {
  let { notice } = fields;
  if (notice !== null && (time === null) !== (fields.time === null)) {
    if (time === null) notice = allDayNotice(notice);
    else notice = notice === 0 ? 0 : 1440;
  }
  return fitNotice({ ...fields, time, notice });
};

export const setDay = (fields: ReminderFields, day: string): ReminderFields => {
  const { repeat } = fields;
  if (!repeat) return { ...fields, day };
  const weekday = isoWeekday(day);
  // Con un solo día marcado, la serie se muda; con varios, el nuevo se suma.
  const days = repeat.days.includes(weekday)
    ? repeat.days
    : repeat.days.length > 1
      ? [...repeat.days, weekday].sort()
      : [weekday];
  const until = repeat.until && repeat.until < day ? null : repeat.until;
  return fitNotice({ ...fields, day, repeat: { ...repeat, days, until } });
};

export const setFrequency = (
  fields: ReminderFields,
  freq: RepeatFrequency | null
): ReminderFields =>
  fitNotice({
    ...fields,
    repeat: freq && {
      freq,
      every: fields.repeat?.every ?? 1,
      days: [isoWeekday(fields.day)],
      until: fields.repeat?.until ?? null,
    },
  });

export const setEvery = (fields: ReminderFields, every: number): ReminderFields =>
  fields.repeat
    ? fitNotice({
        ...fields,
        repeat: { ...fields.repeat, every: Math.min(99, Math.max(1, every)) },
      })
    : fields;

/** Marca o quita un día de la semana. Siempre queda uno, y la fecha cae en uno marcado. */
export const toggleWeekday = (fields: ReminderFields, weekday: number): ReminderFields => {
  const { repeat } = fields;
  if (!repeat) return fields;
  const days = repeat.days.includes(weekday)
    ? repeat.days.filter(day => day !== weekday)
    : [...repeat.days, weekday].sort();
  if (!days.length) return fields;
  const next: ReminderFields = { ...fields, repeat: { ...repeat, days } };
  if (days.includes(isoWeekday(fields.day))) return fitNotice(next);
  const everyWeek: RepeatRule = { freq: 'weekly', every: 1, days, anchorDay: 1, until: null };
  return setDay(next, nextDate(everyWeek, fields.day) ?? fields.day);
};

const filled = (steps: ReminderStep[]) =>
  steps.map(step => ({ ...step, text: step.text.trim() })).filter(step => step.text);
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const repeatInput = ({ repeat }: ReminderFields): RepeatInput | null =>
  repeat && {
    freq: repeat.freq,
    every: repeat.every,
    ...(repeat.freq === 'weekly' && { days: repeat.days }),
    until: repeat.until,
  };

/** Lo que hay que enviar: todo si es nuevo; si no, solo lo que cambia. */
export const inputOf = (
  fields: ReminderFields,
  before: ReminderFields | null
): Partial<ReminderInput> => {
  const changed = (...keys: (keyof ReminderFields)[]) =>
    !before || keys.some(key => !same(fields[key], before[key]));
  const steps = filled(fields.steps);
  return {
    ...(changed('title') && { title: fields.title.trim() }),
    ...(changed('description') && { description: fields.description.trim() }),
    ...(changed('day', 'time') && {
      dateTime: atTime(fields.day, fields.time ?? undefined),
      hasTime: fields.time !== null,
    }),
    // El aviso depende de la hora y de cada cuánto se repite: van juntos.
    ...(changed('notice', 'via', 'time', 'repeat') && {
      sendEmail: fields.notice !== null && fields.via.email,
      sendPush: fields.notice !== null && fields.via.push,
      ...(fields.notice !== null && { noticeBefore: fields.notice }),
    }),
    ...(changed('repeat') && (before || fields.repeat) && { repeat: repeatInput(fields) }),
    ...(changed('folderId') && { folderId: fields.folderId }),
    ...(changed('note') && { noteId: fields.note?.id ?? null }),
    ...((!before || !same(steps, before.steps)) && { steps }),
  };
};

const TOGETHER: (keyof ReminderFields)[][] = [
  ['title'],
  ['description'],
  ['day'],
  ['time', 'notice', 'via'],
  ['repeat'],
  ['folderId'],
  ['note'],
  ['steps'],
];
/** Llega una versión nueva con el editor abierto: se conserva lo cambiado aquí y se toma lo demás. */
export const rebase = (
  fields: ReminderFields,
  before: ReminderFields,
  reminder: Reminder
): ReminderFields => {
  const fresh = fieldsOf(reminder);
  const mine = TOGETHER.filter(keys => keys.some(key => !same(fields[key], before[key]))).flat();
  const next = {
    ...fresh,
    ...(Object.fromEntries(mine.map(key => [key, fields[key]])) as Partial<ReminderFields>),
  };
  const find = (steps: ReminderStep[], id: string) => steps.find(step => step.id === id);
  return {
    ...next,
    repeat: canRepeat(reminder) ? next.repeat : null,
    // Un paso que aquí no se ha marcado ni desmarcado está como diga el servidor.
    steps: next.steps.map(step =>
      find(before.steps, step.id)?.done === step.done
        ? { ...step, done: find(fresh.steps, step.id)?.done ?? step.done }
        : step
    ),
  };
};

/**
 * Lo que hay que enviar, según cómo esté el recordatorio cuando toque: puede haber cambiado entre
 * que se pulsa "Guardar" y que se envía. Uno nuevo se envía entero.
 */
export type InputFor = (latest?: Reminder) => Partial<ReminderInput>;
export const inputFor =
  (fields: ReminderFields, before: ReminderFields | null): InputFor =>
  latest => {
    if (!before || !latest) return inputOf(fields, before);
    const next = rebase(fields, before, latest);
    // Si la serie ya ha avanzado, su repetición se envía igual: el servidor lo explica.
    const { repeat } = same(fields.repeat, before.repeat) ? next : fields;
    return inputOf({ ...next, repeat }, fieldsOf(latest));
  };

export interface FieldErrors {
  title?: string;
  when?: string;
}
export const errorsIn = (
  fields: ReminderFields,
  before: ReminderFields | null,
  pending: boolean,
  now: Date
): FieldErrors => {
  const errors: FieldErrors = {};
  if (!fields.title.trim()) errors.title = 'Ponle un título';
  const moved = !before || before.day !== fields.day || before.time !== fields.time;
  if (pending && moved) {
    if (fields.day < dayOf(now)) errors.when = 'Ese día ya ha pasado';
    else if (fields.time !== null && atTime(fields.day, fields.time) <= now)
      errors.when = 'Esa hora ya ha pasado';
  }
  return errors;
};

/** Una vez suelta de una serie que sigue por su cuenta: ella ya no se repite. */
export const isLoose = (reminder: Reminder | null): boolean =>
  !!reminder && !!reminder.seriesId && !reminder.repeat;
export const canRepeat = (reminder: Reminder | null): boolean =>
  !reminder || (isPending(reminder) && !isLoose(reminder));
