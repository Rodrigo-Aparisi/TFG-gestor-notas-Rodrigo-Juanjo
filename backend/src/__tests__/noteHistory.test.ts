import { BIG_LOSS, JOIN_MS, changedSpan, planVersion } from '../services/noteHistory';

const start = new Date('2026-12-23T10:00:00Z');
const soon = new Date(+start + 60_000);
const long = 'x'.repeat(BIG_LOSS);
const last = (content: string, extra = {}) => ({
  title: 'T',
  content,
  author_id: 'ana',
  origin: 'edit' as const,
  peak_length: content.length + 2,
  started_at: start,
  ...extra,
});
const next = (content: string, author = 'ana') => ({ title: 'T', content, author });

describe('changedSpan', () => {
  it.each([
    ['hola', 'hola mundo', 0, 6],
    ['hola mundo', 'hola', 6, 0],
    ['uno dos tres', 'uno DOS tres', 3, 3],
    ['aaa', 'aa', 1, 0],
    ['', '', 0, 0],
  ])('%j a %j', (before, after, removed, added) => {
    expect(changedSpan(before, after)).toEqual({ removed, added });
  });
});

describe('planVersion', () => {
  it('junta lo que la misma persona escribe seguido', () => {
    expect(planVersion(last('hola'), next('hola mundo'), soon)).toEqual({ join: true, peak: 12 });
  });
  it.each([
    ['otra persona', last('hola'), next('hola mundo', 'luis'), soon],
    ['pasados diez minutos', last('hola'), next('hola mundo'), new Date(+start + JOIN_MS)],
    ['después de recuperar', last('hola', { origin: 'restore' }), next('hola mundo'), soon],
    ['al borrar mucho de golpe', last(`a${long}`), next('a'), soon],
    ['al pegar encima', last(long), next('y'.repeat(BIG_LOSS)), soon],
  ])('no junta: %s', (_name, from, to, now) => {
    expect(planVersion(from, to, now).join).toBe(false);
  });
  it('no junta cuando se va borrando poco a poco lo escrito', () => {
    const almost = last('x'.repeat(20), { peak_length: 20 + 2 + BIG_LOSS - 10 });
    expect(planVersion(almost, next('x'.repeat(11)), soon).join).toBe(true);
    expect(planVersion(almost, next('x'.repeat(10)), soon)).toEqual({ join: false, peak: null });
  });
  it('un borrado seguido es una versión, no una por cada trozo', () => {
    const deleting = last(long + long, { peak_length: null });
    expect(planVersion(deleting, next(''), soon)).toEqual({ join: true, peak: null });
  });
  it('lo que se escribe después de borrar vuelve a estar protegido', () => {
    const deleting = last('', { peak_length: null });
    const typed = planVersion(deleting, next(long), soon);
    expect(typed).toEqual({ join: true, peak: BIG_LOSS + 2 });
    expect(planVersion(last(long, { peak_length: typed.peak }), next(''), soon).join).toBe(false);
  });
});
