import { addDays, atTime, dayOf, longDay, timeOf } from '../components/Reminders/reminderDates';
import type { NoteTemplate, TemplateText } from '../types';

/** Lo que una plantilla rellena al empezar una nota: la fecha, la hora y las preguntas. */
const HOLE = /\{\{(fecha|hora|\?[^{}\n]+)\}\}/g;

/** Dónde están, para enseñarlos por su nombre: "Fecha", "Hora" o la pregunta. */
export const holesIn = (text: string): { from: number; to: number; name: string }[] =>
  Array.from(text.matchAll(HOLE), ({ 0: all, 1: hole = '', index }) => ({
    from: index,
    to: index + all.length,
    name: hole === 'fecha' ? 'Fecha' : hole === 'hora' ? 'Hora' : hole.slice(1).trim() || '...',
  }));

/** "24 de diciembre". */
export const plainDay = (day: string): string => longDay(day).split(' ').slice(1, 4).join(' ');
/** "9:05". */
export const clock = (date: Date): string => timeOf(date).replace(/^0/, '');

/** Lo que pregunta, sin repetir y en el orden en que sale. */
export function questionsOf({ title, content }: Pick<TemplateText, 'title' | 'content'>): string[] {
  const asked = Array.from(`${title}\n${content}`.matchAll(HOLE), hole => hole[1] ?? '')
    .filter(hole => hole.startsWith('?'))
    .map(hole => hole.slice(1).trim())
    .filter(Boolean);
  return Array.from(new Set(asked));
}

/** El texto ya relleno. Lo que no se contesta queda como "...". */
export const fillTemplate = (
  text: string,
  {
    now = new Date(),
    answers = {},
    missing = '...',
  }: { now?: Date; answers?: Record<string, string>; missing?: string } = {}
): string =>
  text.replace(HOLE, (_, hole: string) => {
    if (hole === 'fecha') return plainDay(dayOf(now));
    if (hole === 'hora') return clock(now);
    const question = hole.slice(1).trim();
    return (Object.hasOwn(answers, question) && answers[question]?.trim()) || missing;
  });

/** Cuándo avisa la nota empezada ahora. */
export const reminderDate = (
  { days, time }: NonNullable<TemplateText['reminder']>,
  now = new Date()
): Date => atTime(addDays(dayOf(now), days), time);

const MISSING = '\uE000';
/** El título ya relleno: "Reunión con" sin contestar con quién se queda en "Reunión". */
export const startedTitle = (title: string, answers: Record<string, string>, now: Date): string =>
  fillTemplate(title, { now, answers, missing: MISSING })
    .replace(/(?:\s+(?:con|a|del|de))?\s*\uE000\s*$/, '')
    .replaceAll(MISSING, '...')
    .trim()
    .slice(0, 200);

export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const short = (time: string) => time.replace(/^0/, '');

/** "Al día siguiente, 9:00". */
export function reminderText({ days, time }: NonNullable<TemplateText['reminder']>): string {
  const when: Record<number, string> = {
    0: 'El mismo día',
    1: 'Al día siguiente',
    7: 'A la semana',
  };
  return `${when[days] ?? `A los ${days} días`}, ${short(time)}`;
}

/** "Cada jueves, 17:00". */
export function repeatText({ every, day, time }: NonNullable<TemplateText['repeat']>): string {
  const when = {
    daily: 'Cada día',
    weekly: `Cada ${WEEKDAYS[(day ?? 1) - 1]}`,
    monthly: `El día ${day} de cada mes`,
  }[every];
  return `${when}, ${short(time)}`;
}

/** El texto de una nota para guardarlo como plantilla: las casillas, sin marcar. */
export const asTemplate = (content: string): string =>
  content.replace(/^(\s*(?:[-*+]|\d+[.)]) )\[[xX]\](?= |$)/gm, '$1[ ]');

const text = (name: string, title: string, lines: string[]): TemplateText => ({
  name,
  title,
  content: lines.join('\n'),
  folderId: null,
  reminder: null,
  repeat: null,
});

/** La de la nota del día mientras no se cambie. El título es la fecha y lo pone la app. */
export const DIARY_TEXT = text('Diario', '', ['## Hoy', '- [ ] ', '', '## Apuntes', '']);

/** La plantilla de la nota del día: la suya o la que viene con la app. */
export const diaryTemplate = (templates: NoteTemplate[]): NoteTemplate =>
  templates.find(template => template.isDiary) ?? {
    ...DIARY_TEXT,
    id: '',
    isDiary: true,
    version: 0,
  };

/** Las que se ofrecen para añadir. */
export const SAMPLES: (TemplateText & { about: string })[] = [
  {
    ...text('Viaje', 'Viaje a {{?Destino}}', [
      'Salida: {{?Qué día sales}}',
      '',
      '## Antes',
      '- [ ] Billetes',
      '- [ ] Alojamiento',
      '',
      '## Maleta',
      '- [ ] Documentación',
      '- [ ] Cargador',
    ]),
    about: 'Destino, billetes y maleta',
  },
  {
    ...text('Revisión de la semana', 'Revisión del {{fecha}}', [
      '## Qué ha salido bien',
      '- ',
      '',
      '## Qué se queda pendiente',
      '- [ ] ',
      '',
      '## La semana que viene',
      '- [ ] ',
    ]),
    repeat: { every: 'weekly', day: 4, time: '17:00' },
    about: 'Qué salió, qué queda, qué viene',
  },
  {
    ...text('Libro', '{{?Título del libro}}', [
      'De {{?Autor}}. Empezado el {{fecha}}.',
      '',
      '## Ideas',
      '- ',
      '',
      '## Citas',
      '- ',
    ]),
    about: 'Autor, ideas y citas',
  },
];
