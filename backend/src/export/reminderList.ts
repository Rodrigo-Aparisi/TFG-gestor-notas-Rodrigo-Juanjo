import { Reminder } from '../reminders/service';

export type ExportReminder = Omit<Reminder, 'userId' | 'note'>;

const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const UNITS = {
  daily: ['día', 'días'],
  weekly: ['semana', 'semanas'],
  monthly: ['mes', 'meses'],
  yearly: ['año', 'años'],
};
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** «2026-12-23 18:16», en la hora de Madrid. */
const moment = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Madrid',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);

function repeats({ repeat }: ExportReminder): string {
  if (!repeat) {
    return '';
  }
  const [one, many] = UNITS[repeat.freq];
  const every = repeat.every === 1 ? `cada ${one}` : `cada ${repeat.every} ${many}`;
  const days = repeat.days?.length ? `: ${repeat.days.map(d => DAYS[d - 1]).join(', ')}` : '';
  return ` (${every}${days}${repeat.until ? `, hasta el ${repeat.until}` : ''})`;
}

/** Un recordatorio como casilla de Markdown, con su descripción y sus pasos debajo. */
export function reminderLines(reminder: ExportReminder, noteLink: string | undefined): string {
  const when = moment(reminder.dateTime);
  const box = (done: boolean) => (done ? '- [x]' : '- [ ]');
  return [
    `${box(reminder.statusId === 2)} ${reminder.hasTime ? when : when.slice(0, 10)} ` +
      `**${oneLine(reminder.title)}**${repeats(reminder)}${noteLink ? ` ${noteLink}` : ''}`,
    ...(reminder.description ?? '')
      .split('\n')
      .filter(line => line.trim())
      .map(line => `  ${line}`),
    ...reminder.steps.map(step => `  ${box(step.done)} ${oneLine(step.text)}`),
    '',
  ].join('\n');
}
