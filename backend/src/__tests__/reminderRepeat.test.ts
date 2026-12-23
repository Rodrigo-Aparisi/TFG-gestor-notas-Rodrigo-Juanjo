import { readFileSync } from 'fs';
import path from 'path';
import { upcomingDates, minGapDays, nextDate, type RepeatRule } from '../reminders/repeat';

const rule = (over: Partial<RepeatRule>): RepeatRule => ({
  freq: 'daily',
  every: 1,
  days: null,
  anchorDay: 1,
  until: null,
  ...over,
});

/** Las próximas fechas a partir de una, como las verá Nix en "Próximas". */
const series = (r: RepeatRule, from: string, count: number) => upcomingDates(r, from, count);

describe('regla de repetición', () => {
  it('cada día y cada varios días, también al cambiar de mes y de año', () => {
    expect(nextDate(rule({}), '2026-12-31')).toBe('2027-01-01');
    expect(nextDate(rule({ every: 3 }), '2027-02-27')).toBe('2027-03-02');
  });

  it('cruza los cambios de hora sin repetir ni saltarse un día', () => {
    expect(series(rule({}), '2027-03-27', 2)).toEqual(['2027-03-28', '2027-03-29']);
    expect(series(rule({}), '2026-10-24', 2)).toEqual(['2026-10-25', '2026-10-26']);
  });

  it('semanal con varios días: agota la semana y salta las semanas de "cada"', () => {
    // 2026-12-21 es lunes
    const r = rule({ freq: 'weekly', every: 2, days: [1, 3, 7] });
    expect(series(r, '2026-12-21', 4)).toEqual([
      '2026-12-23',
      '2026-12-27',
      '2027-01-04',
      '2027-01-06',
    ]);
  });

  it('semanal con un solo día vuelve al mismo día', () => {
    const r = rule({ freq: 'weekly', days: [7] });
    expect(nextDate(r, '2026-12-27')).toBe('2027-01-03');
  });

  it('el 31 cae en el último día del mes corto y vuelve al 31', () => {
    const r = rule({ freq: 'monthly', anchorDay: 31 });
    expect(series(r, '2027-01-31', 4)).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ]);
  });

  it('cada varios meses cruza el año', () => {
    const r = rule({ freq: 'monthly', every: 5, anchorDay: 30 });
    expect(series(r, '2026-09-30', 2)).toEqual(['2027-02-28', '2027-07-30']);
  });

  it('el 29 de febrero cae en el 28 los años normales y vuelve al 29 en el bisiesto', () => {
    const r = rule({ freq: 'yearly', anchorDay: 29 });
    expect(series(r, '2028-02-29', 4)).toEqual([
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('el último día está incluido y después no hay más', () => {
    const r = rule({ until: '2026-12-25' });
    expect(nextDate(r, '2026-12-24')).toBe('2026-12-25');
    expect(nextDate(r, '2026-12-25')).toBeNull();
    expect(series(r, '2026-12-23', 10)).toEqual(['2026-12-24', '2026-12-25']);
  });

  it('el hueco mínimo cuenta la vuelta entre semanas', () => {
    expect(minGapDays(rule({ every: 4 }))).toBe(4);
    expect(minGapDays(rule({ freq: 'weekly', days: [1] }))).toBe(7);
    expect(minGapDays(rule({ freq: 'weekly', days: [1, 7] }))).toBe(1);
    expect(minGapDays(rule({ freq: 'weekly', every: 2, days: [1, 7] }))).toBe(6);
    expect(minGapDays(rule({ freq: 'monthly' }))).toBe(28);
    expect(minGapDays(rule({ freq: 'yearly' }))).toBe(365);
  });

  it('la web y el servidor usan el mismo archivo', () => {
    const read = (file: string) => readFileSync(path.join(__dirname, '../../..', file), 'utf8');
    expect(read('frontend/src/components/Reminders/repeat.ts')).toBe(
      read('backend/src/reminders/repeat.ts')
    );
  });
});
