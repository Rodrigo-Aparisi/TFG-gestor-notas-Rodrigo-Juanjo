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
  /** Las palabras de la fecha: «manana a las 9». */
  words: string;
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
/** Los números en letra que pueden seguir a una fecha. Sin «una»: «mañana una tarta». */
const SPOKEN =
  'primero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|' +
  'dieci(?:seis|siete|ocho|nueve)|veint(?:e|i[a-z]+)|treinta|cuarenta|cincuenta|cuarto|media';
const DAY_NAMES = WEEKDAYS.map(plain);
const MONTH_NAMES = MONTHS.map(plain);

const START = '(^|[^\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';
const NUMBER = `(\\d{1,2}|${Object.keys(NUMBERS).join('|')})`;
const DAY = `(${DAY_NAMES.join('|')})`;
const MONTH = `(${MONTH_NAMES.join('|')})`;
const SHORT_MONTH = '(?:ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)';
const word = (source: string) => new RegExp(START + source + END, 'u');

/** Lo que cambia el sentido de la fecha que va detrás: «la reunión de mañana», «por la mañana». */
const NOT_A_DATE = new RegExp(
  START + '(?:de|por|la|esta|una|a|media|cada|todo|toda|sobre|entre|en|con|contra) $',
  'u'
);
/** «Hasta mañana», «entre hoy y mañana»: un plazo, no el día. */
const LIMIT = new RegExp(START + '(?:desde|hasta|entre) $', 'u');

/** Otra fecha que no se sabe leer: con ella, lo entendido puede estar mal. */
const UNREAD = word(
  '(?:' +
    [
      ...DAY_NAMES,
      ...MONTH_NAMES,
      'sabados|domingos|santo|ramos|pascua|pasad[oa]|ayer|anteayer',
      `\\d{1,2} (?:de )?${SHORT_MONTH}`,
      '\\d{1,2}[/–-]\\d{1,2}',
      `(?:dia|del|este) (?:\\d{1,2}|${SPOKEN})|el (?:${SPOKEN})`,
      'cada|a diario|diariamente|l[oa]s (?:dias|mananas|tardes|noches|madrugadas|semanas|meses)',
      `(?:en|dentro de) (?:\\d+|un[oa]?s?|${SPOKEN}|un par de) (?:minutos?|horas?|dias?|semanas?|mes|meses|anos?)`,
      'que viene|proxim[oa]|finde|fin(?:al|ales)? de (?:semana|mes|ano)',
    ].join('|') +
    ')'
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
  '(?: ?h(?:oras|\\.)?)?(?: ?([ap])\\.?m\\.?)?(?: en punto)?' +
  '(?: (?:de|por) la (manana|tarde|noche|madrugada)| del (mediodia))?';
/** «9 o 10», «9'30», «9 y treinta», «9–10», «9 hasta las 10»: la hora no acaba ahí. */
const MORE_TIME = new RegExp(
  `^(?: ?['’´\`:.,/–—-] ?\\d| (?:hasta|menos|y pico|y algo)(?![\\p{L}])|(?: [aeouy])? (?:\\d|(?:${SPOKEN})${END})| [aeouy] una${END})`,
  'u'
);
/** «De 5 a las 7», «desde las 5 a las 7». */
const FROM_TIME = new RegExp(
  START + `(?:de|desde|entre)(?: las?)? ${NUMBER}(?:[:.]\\d{2}| y \\p{L}+)? $`,
  'u'
);
/** «A las 3 mujeres» no es una hora. */
const COUNTED = /^ (?!(?:antes|despues|tras)(?!\p{L}))\p{L}{2,}[aeo]s(?!\p{L})/u;
const readTime = (match: string[], rest: string, before: string): Found<string> => {
  const [, , written, digits, sign, spoken, half, part, noon] = match;
  if (MORE_TIME.test(rest) || FROM_TIME.test(before)) return DOUBT;
  // «A las 2 horas de comer», «a las 2 h de comer»
  if (/h(?:oras|\.)?$/.test(match[0]) && /^ (?:de|antes|despues) /.test(rest)) return DOUBT;
  const said = part ?? noon;
  if (half && said) return DOUBT;
  if (!digits && !spoken && !half && !said && COUNTED.test(rest)) return DOUBT;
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

/** Pegado a otra cosa: «ana@hoy.es», «#mañana», «el 24-26», «el 1.er». */
const GLUED_BEFORE = /[@./#_–—-]$/;
const GLUED_AFTER = /^[@./#_–—-][\p{L}\p{N}]/u;
/** «El 24 al 26», «el 24, 25 y 26», «el lunes, 11», «el 15 de enero 2028». */
const MORE_DAYS = /^(?: ?[,:/–—-]| al?| [yoe])? ?\d/;
const MONTH_AFTER = new RegExp(`^ (?:de )?${SHORT_MONTH}${END}|^ del? \\d`, 'u');
/** Lo que puede ir detrás de «el 5» en medio de una frase; «el 5 capítulo» no es un día. */
const AFTER_NUMBER = new RegExp(
  '^(?: *(?:$|[^\\p{L}\\p{N} ])|' +
    ' (?:al?|con|para|por|en|sin|y|o|si|que|antes|despues|desde|hasta|porque|sobre|el|l[ao]s?|una?|mis?|sus?|' +
    `\\p{L}+[aei]r(?:se|l[aeo]s?|me|te|nos)?)${END})`,
  'u'
);

type DayRule = [
  source: string,
  read: (match: string[], rest: string, before: string) => Found<string>,
];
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
      `el (?:${DAY} )?(?:dia )?(\\d{1,2}) de ${MONTH}(?: del? (\\d{4}))?`,
      ([, , weekday, day, name, written], rest) => {
        // «El 15 de enero de 28»: un año a medias.
        if (MORE_DAYS.test(rest) || /^ del? \d/.test(rest)) return DOUBT;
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
      `el (?:${DAY} )?(?:dia )?(\\d{1,2})`,
      ([, , weekday, day], rest, before) => {
        if (MORE_DAYS.test(rest) || MONTH_AFTER.test(rest)) return DOUBT;
        if (/^(?: ?[%€$]| del? | por ciento)/.test(rest)) return weekday ? DOUBT : undefined;
        if (!weekday && before.trim() && !AFTER_NUMBER.test(rest)) return DOUBT;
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
      ([, , name], rest) => {
        if (MORE_DAYS.test(rest)) return DOUBT;
        const days = (DAY_NAMES.indexOf(name) + 1 - isoWeekday(today) + 7) % 7;
        return addDays(today, days || 7);
      },
    ],
  ];
};

/** Une lo que queda a los lados de un corte, y solo limpia ahí. */
const join = (left: string, right: string, first: boolean) => {
  if (first) return right;
  // Entre dos cortes, o detrás del último, no queda nada: «mañana, a las 9».
  if (/^[\s,;:-]*$/.test(right)) return left.replace(/[\s,;:-]+$/, '') + ' ';
  if (!left.trim()) return right.replace(/^[\s,;:.-]+/, '');
  if (/\(\s*$/.test(left))
    return /^\s*\)/.test(right)
      ? left.replace(/\s*\(\s*$/, '') + right.replace(/^\s*\)/, '')
      : left.trimEnd() + right.replace(/^[\s,;:]+/, '');
  if (/^[,;:.!?)]/.test(right)) return left.replace(/[\s,;:-]+$/, '') + right;
  return `${left.trimEnd()} ${right.trimStart()}`;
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
      if (NOT_A_DATE.test(before)) return undefined;
      if (GLUED_BEFORE.test(before) || GLUED_AFTER.test(rest)) return DOUBT;
      return read(match, rest, before);
    })
  );
  if (doubt || days.length > 1 || times.length > 1 || !cuts.length) return null;
  if (UNREAD.test(left) || (times.length && UNREAD_WITH_TIME.test(left))) return null;

  let title = '';
  let from = 0;
  cuts.sort(([one], [other]) => one - other);
  for (const [start, end] of cuts) {
    title = join(title, written.slice(from, start), from === 0);
    from = end;
  }
  title = join(title, written.slice(from), false).replace(/\s+/g, ' ').trim();
  if (!/[^\s\p{P}]/u.test(title)) return null;
  if (/^\s*\p{Lu}/u.test(written)) title = title[0].toLocaleUpperCase('es') + title.slice(1);
  const words = cuts.map(([start, end]) => plain(written.slice(start, end))).join(' ');
  return { title, day: days[0] ?? null, time: times[0] ?? null, words };
};

/** El día, cuando no se escribe nada más: «3 de enero», «el lunes», «mañana». */
export const readDay = (text: string, now: Date): string | null => {
  // `readDate` lee frases: se le da una con lo justo para que quede algo al quitar la fecha.
  for (const start of ['x ', 'x el ']) {
    const read = readDate(start + text, now);
    if (read?.title === 'x' && read.day && !read.time) return read.day;
  }
  return null;
};
