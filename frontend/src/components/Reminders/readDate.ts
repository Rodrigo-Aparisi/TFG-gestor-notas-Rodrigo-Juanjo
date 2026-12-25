import { plain } from './plain';
import { addDays, dayOf, isDay, MONTHS, WEEKDAYS } from './reminderDates';
import { isoWeekday } from './repeat';

// El día y la hora que alguien escribe en un recordatorio. Ante la duda no se toca nada: es peor
// guardar un día equivocado que dejar las palabras donde estaban.
// Sin «lookbehind» en las expresiones: en un Safari antiguo no dejaría arrancar la aplicación.

export interface WrittenDate {
  /** Lo escrito, sin las palabras de la fecha. */
  title: string;
  /** null: solo se ha escrito la hora. */
  day: string | null;
  /** null: todo el día. */
  time: string | null;
}

const NUMBERS: Record<string, number> = Object.fromEntries(
  'cero un dos tres cuatro cinco seis siete ocho nueve diez once doce'
    .split(' ')
    .map((word, number) => [word, number])
);
NUMBERS.una = 1;
const toNumber = (word: string) => NUMBERS[word] ?? Number(word);
const MINUTES: Record<string, number> = {
  cinco: 5,
  diez: 10,
  cuarto: 15,
  veinte: 20,
  veinticinco: 25,
  media: 30,
};
const DAY_NAMES = WEEKDAYS.map(plain);
const MONTH_NAMES = MONTHS.map(plain);

const START = '(^|[^\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';
const NUMBER = `(\\d{1,2}|${Object.keys(NUMBERS).join('|')})`;
const DAY = `(${DAY_NAMES.join('|')})`;
const MONTH = `(${MONTH_NAMES.join('|')})`;
const word = (source: string) => new RegExp(START + source + END, 'u');

/** Lo que cambia el sentido de la fecha que va detrás: «la reunión de mañana», «por la mañana». */
const NOT_A_DATE = new RegExp(
  START + '(?:de|por|la|esta|una|a|media|cada|todo|toda|sobre|entre|en|con|contra) $',
  'u'
);
/** «Hasta mañana»: un plazo, no el día. */
const LIMIT = new RegExp(START + '(?:desde|hasta) $', 'u');

/** Otra fecha que no se sabe leer: con ella, lo entendido puede estar mal. */
const UNREAD = word(
  `(?:${DAY_NAMES.join('|')}|sabados|domingos|(?:primero|uno|${NUMBER}) de ${MONTH}|\\d{1,2}/\\d{1,2}|cada|` +
    'tod[oa]s l[oa]s (?:dias|mananas|tardes|noches|semanas|meses)|' +
    `(?:en|dentro de) (?:\\d+|un[oa]s|${NUMBER}) (?:minutos?|horas?|semanas?|mes|meses|anos?)|` +
    'que viene|proxim[oa]|finde|fin de semana)'
);
/** «Esta noche a las 9»: la hora a solas se leería como las 9 de la mañana. */
const UNREAD_WITH_TIME = word('(?:hoy|manana|mediodia|tarde|noche|madrugada)');

/** Lo escrito existe pero no cuadra, o puede ser dos cosas. */
const DOUBT = 'doubt';
/** undefined: no era una fecha, y puede serlo para la regla siguiente. */
type Found<T> = T | typeof DOUBT | undefined;

/** Las horas de cada parte del día, tal como se dicen y en 24 horas. */
const PARTS: Record<string, (hour: number) => number | null> = {
  madrugada: hour => (hour <= 6 ? hour : null),
  manana: hour => (hour >= 1 && hour <= 11 ? hour : null),
  mediodia: hour => (hour === 12 ? 12 : hour >= 1 && hour <= 3 ? hour + 12 : null),
  tarde: hour => (hour >= 1 && hour <= 9 ? hour + 12 : hour >= 12 && hour <= 21 ? hour : null),
  noche: hour => (hour >= 6 && hour <= 11 ? hour + 12 : hour >= 18 && hour <= 23 ? hour : null),
  a: hour => (hour >= 1 && hour <= 12 ? hour % 12 : null),
  p: hour => (hour >= 1 && hour <= 12 ? (hour % 12) + 12 : null),
};

const TIME =
  `a las? ${NUMBER}(?:[:.](\\d{2})| (y|menos) (${Object.keys(MINUTES).join('|')}))?` +
  '(?: ?h(?:oras)?)?(?: ?([ap])\\.?m\\.?)?(?: en punto)?' +
  '(?: (?:de|por) la (manana|tarde|noche|madrugada)| del (mediodia))?';
const readTime = (match: string[], rest: string): Found<string> => {
  const [, , written, digits, sign, spoken, half, part, noon] = match;
  // «a las 9 o 10», «a las 9 menos algo», «a las 9.5»
  if (new RegExp(`^(?:[:.,/]\\d| ?- ?\\d| menos | [yoau] ${NUMBER}${END})`, 'u').test(rest))
    return DOUBT;
  const said = part ?? noon;
  if (half && said) return DOUBT;
  // «Llamar a las 3 hermanas» no es una hora.
  if (!digits && !spoken && !half && !said && /^ \p{L}{2,}as(?!\p{L})/u.test(rest)) return DOUBT;
  const spokenHour = toNumber(written);
  const toDay = PARTS[said ?? half];
  // Sin decir más, de 1 a 7 es por la tarde; «05:00» ya está en 24 horas.
  const hour = toDay
    ? toDay(spokenHour)
    : spokenHour >= 1 && spokenHour <= 7 && written[0] !== '0'
      ? spokenHour + 12
      : spokenHour;
  const minutes = digits ? Number(digits) : spoken ? MINUTES[spoken] : 0;
  if (hour === null || hour > 23 || minutes > 59) return DOUBT;
  const total = hour * 60 + (sign === 'menos' ? -minutes : minutes);
  if (total < 0) return DOUBT;
  const two = (number: number) => String(number).padStart(2, '0');
  return `${two(Math.floor(total / 60))}:${two(total % 60)}`;
};

/** El primero de esos días que existe, no ha pasado y cae en el día de la semana que se diga. */
const firstDay = (candidates: string[], today: string, weekday?: string): Found<string> => {
  const day = candidates.find(one => isDay(one) && one >= today);
  return day && (!weekday || DAY_NAMES[isoWeekday(day) - 1] === weekday) ? day : DOUBT;
};

type DayRule = [source: string, read: (match: string[], rest: string) => Found<string>];
const dayRules = (today: string): DayRule[] => {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const date = (y: number, m: number, d: string) =>
    [String(y), String(m).padStart(2, '0'), d.padStart(2, '0')].join('-');
  return [
    ['pasado manana', () => addDays(today, 2)],
    ['manana(?: mismo)?', () => addDays(today, 1)],
    ['hoy(?: mismo)?', () => today],
    [`(?:en|dentro de) ${NUMBER} dias?`, ([, , days]) => addDays(today, toNumber(days))],
    [
      `el (?:${DAY} )?(\\d{1,2}) de ${MONTH}(?: del? (\\d{4}))?`,
      ([, , weekday, day, name, written]) => {
        const number = MONTH_NAMES.indexOf(name) + 1;
        // Hasta ocho años, por el 29 de febrero.
        const years = written ? [Number(written)] : Array.from({ length: 9 }, (_, i) => year + i);
        const days = number === 2 && day === '29' ? years : years.slice(0, 2);
        return firstDay(
          days.map(one => date(one, number, day)),
          today,
          weekday
        );
      },
    ],
    [
      `el (?:${DAY} )?(\\d{1,2})`,
      ([, , weekday, day], rest) => {
        if (/^(?: ?[%€$]| del? | por ciento)/.test(rest)) return weekday ? DOUBT : undefined;
        if (/^(?:[:.,/-]\d| [yoau] \d)/.test(rest)) return DOUBT;
        const months = [0, 1, 2].map(more => month - 1 + more);
        return firstDay(
          months.map(one => date(year + Math.floor(one / 12), (one % 12) + 1, day)),
          today,
          weekday
        );
      },
    ],
    [
      `(?:el|este|el proximo) ${DAY}(?: que viene)?`,
      ([, , name]) => {
        const days = (DAY_NAMES.indexOf(name) + 1 - isoWeekday(today) + 7) % 7;
        return addDays(today, days || 7);
      },
    ],
  ];
};

/** `now` es el instante; los días se cuentan en la hora de Madrid. */
export const readDate = (text: string, now: Date): WrittenDate | null => {
  const written = text.normalize('NFC');
  // Letra a letra, para que cada una siga en su sitio al recortar.
  let left = written
    .split('')
    .map(letter => (plain(letter).length === 1 ? plain(letter) : letter))
    .join('');
  const cuts: [start: number, end: number][] = [];
  let doubt = false;
  const search = (
    source: string,
    read: (match: string[], rest: string, before: string) => Found<string>
  ): string[] => {
    const found: string[] = [];
    for (const match of left.matchAll(new RegExp(START + `(?:para )?${source}` + END, 'gu'))) {
      const start = match.index + match[1].length;
      const end = match.index + match[0].length;
      const value = read(match, left.slice(end), left.slice(0, start));
      if (value === undefined) continue;
      if (value === DOUBT) doubt = true;
      else found.push(value);
      cuts.push([start, end]);
      left = left.slice(0, start) + '\0'.repeat(end - start) + left.slice(end);
    }
    return found;
  };
  const times = search(TIME, readTime);
  const days = dayRules(dayOf(now)).flatMap(([source, read]) =>
    search(source, (match, rest, before) => {
      if (LIMIT.test(before)) return DOUBT;
      return NOT_A_DATE.test(before) ? undefined : read(match, rest);
    })
  );
  if (doubt || days.length > 1 || times.length > 1 || !cuts.length) return null;
  if (UNREAD.test(left) || (times.length && UNREAD_WITH_TIME.test(left))) return null;

  let title = '';
  let from = 0;
  for (const [start, end] of cuts.sort(([one], [other]) => one - other)) {
    title += written.slice(from, start);
    from = end;
  }
  title = (title + written.slice(from))
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,;:.!?)])/g, '')
    .replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '');
  if (!/[^\s\p{P}]/u.test(title)) return null;
  if (/^\s*\p{Lu}/u.test(written)) title = title[0].toLocaleUpperCase('es') + title.slice(1);
  return { title, day: days[0] ?? null, time: times[0] ?? null };
};
