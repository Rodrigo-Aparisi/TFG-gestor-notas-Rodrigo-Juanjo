import { readDate, readDay } from '../readDate';
import { atTime } from '../reminderDates';

// Viernes, 25 de diciembre de 2026, a las seis de la tarde.
const now = atTime('2026-12-25', '18:00');
const read = (text: string, at = now) => {
  const found = readDate(text, at);
  return found && [found.title, found.day, found.time];
};

it.each([
  // Días
  ['Café hoy', 'Café', '2026-12-25', null],
  ['Llamar al taller mañana', 'Llamar al taller', '2026-12-26', null],
  ['Mañana, llamar al taller', 'Llamar al taller', '2026-12-26', null],
  ['pasado mañana revisar', 'revisar', '2026-12-27', null],
  ['Comprar pan para mañana', 'Comprar pan', '2026-12-26', null],
  ['Dentista el lunes', 'Dentista', '2026-12-28', null],
  ['Dentista EL MIERCOLES', 'Dentista', '2026-12-30', null],
  ['Dentista el próximo sábado', 'Dentista', '2026-12-26', null],
  ['Dentista el lunes que viene', 'Dentista', '2026-12-28', null],
  ['en 3 días regar', 'regar', '2026-12-28', null],
  ['Regar dentro de dos días', 'Regar', '2026-12-27', null],
  ['pagar el 31', 'pagar', '2026-12-31', null],
  ['Pagar el 25', 'Pagar', '2026-12-25', null],
  ['Pagar el 3', 'Pagar', '2027-01-03', null],
  ['Dentista el 15 de enero', 'Dentista', '2027-01-15', null],
  ['Dentista el 15 de marzo de 2028', 'Dentista', '2028-03-15', null],
  ['Dentista el lunes 28', 'Dentista', '2026-12-28', null],
  ['Dentista el viernes 15 de enero', 'Dentista', '2027-01-15', null],
  ['Bisiesto el 29 de febrero', 'Bisiesto', '2028-02-29', null],
  ['Dentista el día 15', 'Dentista', '2027-01-15', null],
  ['Dentista el día 15 a las 9', 'Dentista', '2027-01-15', '09:00'],
  ['El 5 capítulo nuevo', 'Capítulo nuevo', '2027-01-05', null],
  ['Reunión el 5 con Ana', 'Reunión con Ana', '2027-01-05', null],
  ['Mañana comprar 3 panes', 'Comprar 3 panes', '2026-12-26', null],
  // El día de la semana de hoy es el de la semana que viene
  ['Pan el viernes', 'Pan', '2027-01-01', null],
  ['Preparar hoy la reunión de mañana', 'Preparar la reunión de mañana', '2026-12-25', null],
  ['Correr mañana por la mañana', 'Correr por la mañana', '2026-12-26', null],
  // Día y hora
  ['Llamar al taller mañana a las 9', 'Llamar al taller', '2026-12-26', '09:00'],
  ['Pan hoy a las 8 de la mañana', 'Pan', '2026-12-25', '08:00'],
  ['Cena el lunes a las nueve y media de la noche', 'Cena', '2026-12-28', '21:30'],
  ['dentista el 15 de enero a las 5 y media', 'dentista', '2027-01-15', '17:30'],
  ['José a las 10:15 el sábado', 'José', '2026-12-26', '10:15'],
  ['Tren mañana a las 9.30', 'Tren', '2026-12-26', '09:30'],
  ['Tren mañana a las 21h', 'Tren', '2026-12-26', '21:00'],
  ['Tren mañana a las 5 pm', 'Tren', '2026-12-26', '17:00'],
  ['Tren mañana a las 5 por la mañana', 'Tren', '2026-12-26', '05:00'],
  ['Tren mañana a las 3 de la madrugada', 'Tren', '2026-12-26', '03:00'],
  ['Tren mañana a las 9 menos cuarto', 'Tren', '2026-12-26', '08:45'],
  ['Tren mañana a las cinco y diez', 'Tren', '2026-12-26', '17:10'],
  ['Tren mañana a la una menos diez', 'Tren', '2026-12-26', '12:50'],
  ['Comer mañana a las 12 del mediodía', 'Comer', '2026-12-26', '12:00'],
  ['Mañana a las 9: dentista', 'Dentista', '2026-12-26', '09:00'],
  ['Pastilla mañana a las 9 antes de comer', 'Pastilla antes de comer', '2026-12-26', '09:00'],
  ['Tren mañana a las 21 h.', 'Tren', '2026-12-26', '21:00'],
  ['Tren mañana a las 14 horas', 'Tren', '2026-12-26', '14:00'],
  ['Tren mañana a las 5 h de la tarde', 'Tren', '2026-12-26', '17:00'],
  // Al recortar solo se limpia junto al corte
  ['Instalar .NET mañana', 'Instalar .NET', '2026-12-26', null],
  ['Llamar mañana :)', 'Llamar :)', '2026-12-26', null],
  ['Llamar a Ana mañana.', 'Llamar a Ana.', '2026-12-26', null],
  ['Cena (mañana a las 9) con Ana', 'Cena con Ana', '2026-12-26', '09:00'],
  ['Cena, mañana, con Ana', 'Cena, con Ana', '2026-12-26', null],
  // Solo la hora: el día lo pone quien llama
  ['Salir a las 5', 'Salir', null, '17:00'],
  ['a la una comer', 'comer', null, '13:00'],
  ['Salir a las 8', 'Salir', null, '08:00'],
])('entiende «%s»', (text, title, day, time) => {
  expect(read(text)).toEqual([title, day, time]);
});

it.each([
  'Comprar pan',
  // Sin título no hay recordatorio
  'mañana',
  'mañana a las 9',
  // Dos días o dos horas
  'lunes o martes',
  'reunión el lunes o el martes',
  'reunión el lunes o martes',
  'Tienda de a las 9 a las 10',
  'Llamar a las 9 o 10',
  // Lo que se repite
  'Yoga los lunes',
  'Yoga los lunes a las 9',
  'Pastilla cada día a las 9',
  'Pastilla todos los días a las 9',
  // Lo que no es una fecha
  'Rebaja el 15 % de todo',
  'Rebaja el 15% mío',
  'Leer el 15 de la lista',
  'Comprar 9 huevos',
  'por la mañana correr',
  'Decir hasta mañana',
  'La reunión de mañana a las 9',
  'Entregar antes del lunes',
  'Entregar antes de mañana',
  'Llamar a las 3 hermanas',
  'Mañanero',
  // Lo que no existe o no cuadra
  'el 30 de febrero x',
  'el 32 x',
  'Dentista el lunes 29',
  'Dentista el 15 de marzo de 2020',
  'Pan mañana a las 25',
  'Pan mañana a las 9:75',
  'Pan mañana a las 17 de la mañana',
  // Lo ambiguo
  'a las 12 de la noche dormir',
  'a las 2 de la noche dormir',
  'Cena esta noche a las 9',
  'Cena mañana por la noche a las 9',
  'Dentista 15 de enero a las 5',
  'Dentista 15/1 a las 5',
  'Dentista la semana que viene a las 5',
  'Dentista en 2 semanas a las 5',
  'Dentista en quince días a las 5',
  'Dentista el quince a las 9',
  'Dentista el 15 marzo',
  'Dentista el 15 mar a las 9',
  'Dentista el martes 5 enero',
  'Dentista del 15 a las 9',
  'Dentista el lunes, 11',
  'Dentista el lunes 28 11',
  'Fiesta el 15 de enero 2028',
  'Procesión el viernes santo',
  'Misa el domingo de ramos',
  'Examen este 15 a las 9',
  'Fiesta mañana a las 11 y pico',
  // Lo que ya pasó
  'La reunión de pasado mañana',
  'Compré pan el lunes pasado',
  // Una hora escrita de otra manera
  "Reunión mañana a las 9'30",
  'Reunión mañana a las 9’30',
  'Reunión a las 9 y treinta',
  'Reunión a las 9 treinta',
  'Reunión mañana a las 9–10',
  'Reunión mañana a las 9 — 10',
  'Reunión mañana a las 9/10',
  'Reunión a las 9 hasta las 10',
  'Clase de 5 a las 7',
  'Clase desde las 5 a las 7',
  'Llamar a las 3 mujeres',
  'Escribir a los 5 y a las 3 doctoras',
  'Pastilla a las 2 horas de comer',
  // Varios días
  'Llamar a Juan mañana o pasado',
  'Ir el 24 al 26',
  'Ir el 24, 25 y 26',
  'Ir el 24–26 a las 9',
  'Pagar el 5 de abril y mayo',
  'Pastilla por las noches a las 9',
  'Pastilla a diario a las 9',
  'Elegir entre hoy y mañana',
  'Entre mañana y el lunes llamar',
  'Ir entre el lunes y el martes',
  // El año a medias
  'Dentista el 15 de enero de 28',
  'Dentista el 15 de enero del 28 a las 9',
  // Una duración, no una hora
  'Llamar a las 2 h de llegar',
  'Pastilla a las 2h. después de comer',
  'Pastilla a las 2h antes de comer',
  // Un número que no es el día
  'Terminar el 5 capítulo',
  'Pagar el 20 euros',
  'Entregar el 1.er trabajo',
  // Dentro de otra palabra
  'Correo a ana@hoy.es',
  'Leer www.hoy.es',
  'Buscar #mañana',
])('no toca «%s»', text => {
  expect(read(text)).toBeNull();
});

it('el día es el de Madrid, esté donde esté el aparato', () => {
  // En Madrid ya es sábado 26; en UTC sigue siendo viernes 25.
  const midnight = new Date('2026-12-25T23:30:00Z');
  expect(read('Pan hoy', midnight)).toEqual(['Pan', '2026-12-26', null]);
  expect(read('Pan el sábado', midnight)).toEqual(['Pan', '2027-01-02', null]);
});

it('lo raro que se escriba no descuadra el recorte', () => {
  expect(read('İ ^ 👍 cafe\u0301 man\u0303ana a las 9 `x`')).toEqual([
    'İ ^ 👍 café `x`',
    '2026-12-26',
    '09:00',
  ]);
});

describe('un campo donde solo se escribe el día', () => {
  const now = new Date('2026-12-24T08:05:00Z');
  it.each([
    ['3 de enero', '2027-01-03'],
    ['El 3 de enero', '2027-01-03'],
    ['lunes', '2026-12-28'],
    ['para el lunes', '2026-12-28'],
    ['Pasado mañana', '2026-12-26'],
    [' hoy ', '2026-12-24'],
    ['31', '2026-12-31'],
  ])('%s', (text, day) => expect(readDay(text, now)).toBe(day));

  it.each(['', 'cuando sea', 'cuando pueda, mañana', 'mañana a las 9', 'a las 9', '30 de febrero'])(
    'no es un día: «%s»',
    text => expect(readDay(text, now)).toBeNull()
  );
});
