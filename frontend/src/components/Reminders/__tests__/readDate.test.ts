import { readDate } from '../readDate';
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
