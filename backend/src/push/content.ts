import { PushOptions } from './transport';

// Lo que dice cada aviso. Son funciones puras: los datos llegan ya leídos y en hora de Madrid.

/** Lo que recibe el service worker. `token` solo va en los recordatorios: vale para sus botones. */
export interface PushMessage {
  kind: 'reminder' | 'digest' | 'shared' | 'template' | 'proposal' | 'task' | 'test';
  tag: string;
  title: string;
  body: string;
  url: string;
  reminderId?: string;
  token?: string;
}
export interface PushNotice {
  message: PushMessage;
  options: PushOptions;
}

const DAY_S = 86_400;
const HIDDEN = 'Desbloquea para verlo';
const MONTHS = 'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ');
const DIGEST_LINES = 4;

/** Una línea y con tope: el servicio de avisos rechaza lo que pasa de 4 KB. */
function clip(text: string | null, max = 120): string {
  const chars = Array.from((text ?? '').replace(/\s+/g, ' ').trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}
const titled = (text: string | null, max?: number) => clip(text, max) || 'Sin título';

export interface ReminderContent {
  id: string;
  title: string;
  /** Fecha del recordatorio, `AAAA-MM-DD`, y cuántos días faltan para ella. */
  day: string;
  days: number;
  time: string;
  hasTime: boolean;
  folder: string | null;
}

/** "12:00" si es hoy; "Mañana, 12:00" o "3 ene, 12:00" si avisa con antelación. */
function whenText({ day, days, time, hasTime }: ReminderContent): string {
  const [, month, date] = day.split('-').map(Number);
  const name =
    days === 0
      ? 'Hoy'
      : days === 1
        ? 'Mañana'
        : days === -1
          ? 'Ayer'
          : `${date} ${MONTHS[month - 1]}`;
  if (!hasTime) {
    return name;
  }
  return days === 0 ? time : `${name}, ${time}`;
}

export function reminderNotice(
  reminder: ReminderContent,
  showTitle: boolean,
  token: string
): PushNotice {
  const folder = clip(reminder.folder, 60);
  return {
    message: {
      kind: 'reminder',
      tag: `recordatorio-${reminder.id}`,
      title: showTitle ? titled(reminder.title, 200) : 'Tienes un recordatorio',
      body: showTitle ? `${whenText(reminder)}${folder ? ` · ${folder}` : ''}` : HIDDEN,
      url: `/reminder/${reminder.id}`,
      reminderId: reminder.id,
      token,
    },
    options: { ttl: DAY_S, urgency: 'high', topic: reminder.id.replace(/-/g, '') },
  };
}

export interface DigestItem {
  title: string;
  /** 0 es hoy; negativo, atrasado. */
  days: number;
  time: string;
  hasTime: boolean;
}

/** Lo de hoy y, al final, lo que quedó sin hacer. `null` si no hay nada que contar. */
export function digestNotice(
  items: DigestItem[],
  showTitle: boolean,
  ttl: number
): PushNotice | null {
  if (!items.length) {
    return null;
  }
  const today = items.filter(item => item.days >= 0);
  const late = items.filter(item => item.days < 0);
  const count = (n: number) => `${n} ${n === 1 ? 'recordatorio' : 'recordatorios'}`;
  const listed = today.length ? today : late;
  const lines = listed
    .slice(0, DIGEST_LINES)
    .map(item => (today.length && item.hasTime ? `${item.time} ` : '') + titled(item.title));
  if (listed.length > DIGEST_LINES) {
    lines.push(`y ${listed.length - DIGEST_LINES} más`);
  }
  if (today.length && late.length === 1) {
    const [only] = late;
    lines.push(`${only.days === -1 ? 'De ayer quedó' : 'Quedó sin hacer'}: ${titled(only.title)}`);
  } else if (today.length && late.length) {
    lines.push(`Te quedan ${late.length} atrasados`);
  }
  const title = today.length
    ? `Hoy, ${count(today.length)}`
    : late.length === 1
      ? 'Te queda 1 recordatorio atrasado'
      : `Te quedan ${late.length} recordatorios atrasados`;
  return {
    message: {
      kind: 'digest',
      tag: 'resumen',
      title: showTitle ? title : 'Tu resumen de hoy',
      body: showTitle ? lines.join('\n') : HIDDEN,
      url: '/reminders',
    },
    options: { ttl, urgency: 'normal', topic: 'resumen' },
  };
}

export interface SharedContent {
  noteId: string;
  title: string | null;
  /** Quién lo hizo. `null`: cuenta borrada o, en los cambios juntados, varias personas. */
  actor: string | null;
  /** El grupo de la nota; `null` si es una nota personal compartida. */
  group: string | null;
}
export function sharedNotice(
  kind: 'shared_new' | 'shared_changed',
  { noteId, title, actor, group }: SharedContent,
  showTitle: boolean
): PushNotice {
  const who = clip(actor, 60);
  let text: string;
  if (kind === 'shared_new') {
    text = group
      ? `${who || 'Alguien'} ha añadido una nota a ${clip(group, 60)}`
      : `${who || 'Alguien'} ha compartido una nota contigo`;
  } else {
    text = who ? `${who} ha cambiado una nota` : 'Han cambiado una nota';
  }
  return {
    message: {
      kind: 'shared',
      tag: `compartido-${noteId}`,
      title: showTitle ? text : 'Hay algo nuevo en Compartido',
      body: showTitle ? titled(title, 200) : HIDDEN,
      url: '/groups',
    },
    options: { ttl: 3 * DAY_S, urgency: 'normal', topic: noteId.replace(/-/g, '') },
  };
}

export interface TemplateContent {
  id: string;
  name: string;
}

/** Aún no hay ninguna nota: se crea al tocarlo. El de la semana que viene sustituye al de esta. */
export const templateNotice = ({ id, name }: TemplateContent, showTitle: boolean): PushNotice => ({
  message: {
    kind: 'template',
    tag: `plantilla-${id}`,
    title: showTitle ? titled(name) : 'Tienes una nota por empezar',
    body: showTitle ? 'Tócalo y se abre ya empezada.' : HIDDEN,
    url: `/notes?template=${id}`,
  },
  options: { ttl: DAY_S, urgency: 'normal', topic: id.replace(/-/g, '') },
});

export interface ProposalContent {
  id: string;
  kind: 'note' | 'change' | 'reminder';
  /** `answer`: a quien propuso, cómo quedó lo suyo. */
  from: 'assistant' | 'person' | 'answer';
  /** El nombre de la llave, el de quien propone o, en una respuesta, el del dueño. */
  name: string;
  /** Aceptada. De un asistente, que ya está hecho sin preguntar. */
  done: boolean;
}
const PROPOSED = {
  note: ['propone una nota nueva', 'ha apuntado una nota'],
  change: ['propone un cambio en una nota', 'ha cambiado una nota'],
  reminder: ['propone un recordatorio', 'ha puesto un recordatorio'],
} as const;

/** Quién y qué clase de cosa. Nunca el título ni el texto: eso se ve al entrar. */
export function proposalNotice(
  { id, kind, from, name, done }: ProposalContent,
  showTitle: boolean
): PushNotice {
  const { says, what, hidden } =
    from === 'answer'
      ? {
          says: done ? 'ha aceptado tu propuesta' : 'no ha aceptado tu propuesta',
          what: 'Tócalo para verlo.',
          hidden: 'Han respondido a tu propuesta',
        }
      : {
          says: PROPOSED[kind][done ? 1 : 0],
          what: done ? 'Tócalo para verlo o deshacerlo.' : 'Tócalo para verlo y decidir.',
          hidden: `${from === 'person' ? 'Alguien' : 'Un asistente'} ${done ? 'ha hecho algo' : 'te propone algo'}`,
        };
  return {
    message: {
      kind: 'proposal',
      tag: `propuesta-${id}`,
      title: showTitle ? `${clip(name)} ${says}` : hidden,
      body: showTitle ? what : HIDDEN,
      url: '/proposals',
    },
    options: { ttl: DAY_S, urgency: 'normal', topic: id.replace(/-/g, '') },
  };
}

export interface TaskContent {
  noteId: string;
  title: string | null;
  /** `null`: cuenta borrada o varias personas. */
  actor: string | null;
  group: string;
  /** Las que le quedan sin hacer en esa nota. */
  count: number;
}
/** Quién, dónde y en qué nota. Lo que hay que hacer se ve al entrar. */
export function taskNotice(
  { noteId, title, actor, group, count }: TaskContent,
  showTitle: boolean
): PushNotice {
  const who = clip(actor, 60);
  const what = `${count === 1 ? 'una tarea' : 'tareas'} en ${clip(group, 60)}`;
  return {
    message: {
      kind: 'task',
      tag: `tareas-${noteId}`,
      title: showTitle
        ? `${who ? `${who} te ha` : 'Te han'} asignado ${what}`
        : 'Tienes una tarea nueva',
      body: showTitle ? titled(title, 200) : HIDDEN,
      url: '/day',
    },
    // El de la nota cambiada usa su id entero, y uno no debe tapar al otro. Caben 32 caracteres.
    options: { ttl: DAY_S, urgency: 'normal', topic: `t${noteId.replace(/-/g, '').slice(1)}` },
  };
}

export const testNotice: PushNotice = {
  message: {
    kind: 'test',
    tag: 'prueba',
    title: 'Así te avisará Olympus',
    body: 'Prueba enviada desde tus ajustes',
    url: '/phone',
  },
  options: { ttl: 60, urgency: 'high', topic: 'prueba' },
};
