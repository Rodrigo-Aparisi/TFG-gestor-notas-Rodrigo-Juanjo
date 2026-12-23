import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linkTo } from '../../utils/noteMarkdown';
import { noteExcerpt, noteTitle } from '../../utils/noteTitle';
import { noteService } from '../api';
import { linkNotes } from '../noteLinkSource';
import { noteLinks, readLink } from '../noteLinks';
import type { Note } from '../../types';

vi.mock('../api', () => ({ noteService: { getNotes: vi.fn(), getTrashNotes: vi.fn() } }));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const note = (id: string, title: string, content = '') => ({ id, title, content }) as Note;
const getNotes = vi.mocked(noteService.getNotes);
const getTrash = vi.mocked(noteService.getTrashNotes);
const answer = (notes: Note[], trash: Note[] = []) => {
  getNotes.mockResolvedValue({ notes } as never);
  getTrash.mockResolvedValue({ notes: trash } as never);
};
let clock = 0;
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  // Lo de antes no cuenta: tampoco el rato de espera tras un fallo. El reloj empieza cada vez en cero.
  vi.advanceTimersByTime((clock += 60_000));
  noteLinks.clear();
  getNotes.mockReset();
  getTrash.mockReset();
  answer([]);
});
afterEach(() => vi.useRealTimers());

describe('a qué lleva cada enlace', () => {
  it('los de la lista no se consultan; los demás, todos en una sola consulta', async () => {
    linkNotes([note(A, 'Compra')]);
    expect(readLink(A)).toEqual({ id: A, state: 'own', text: 'Compra' });
    expect(getNotes).not.toHaveBeenCalled();

    answer([note(A, 'Compra')], [note(B, 'Vieja')]);
    expect(readLink(B)).toMatchObject({ state: 'unknown', text: 'Nota enlazada' });
    readLink(C);
    await settle();
    expect(getNotes).toHaveBeenCalledTimes(1);
    expect(readLink(B)).toMatchObject({ state: 'trash', text: 'Vieja (en la papelera)' });
    expect(readLink(C)).toMatchObject({ state: 'missing', text: 'Nota no disponible' });
    await settle();
    expect(getNotes).toHaveBeenCalledTimes(1);
  });

  it('la que sale de la lista pasa a la papelera al momento, y la restaurada vuelve', async () => {
    linkNotes([note(A, 'Compra')]);
    linkNotes([]);
    answer([], [note(A, 'Compra')]);
    expect(readLink(A).state).toBe('trash');
    await settle();
    noteLinks.forget();
    answer([note(A, 'Compra')]);
    expect(readLink(A).state).toBe('trash');
    await settle();
    expect(readLink(A)).toMatchObject({ state: 'own', text: 'Compra' });
  });

  it('lo que cambia con una consulta en camino obliga a repetirla', async () => {
    readLink(A);
    await settle();
    noteLinks.forget();
    let reply: (value: never) => void = () => undefined;
    getNotes.mockReturnValueOnce(new Promise(resolve => (reply = resolve)));
    readLink(A);
    await settle();
    noteLinks.forget();
    answer([note(A, 'Compra')]);
    reply({ notes: [] } as never);
    await settle();
    expect(readLink(A).state).toBe('missing');
    await settle();
    expect(readLink(A).state).toBe('own');
  });

  it('si la consulta falla no se insiste hasta pasado un rato', async () => {
    getNotes.mockRejectedValueOnce(new Error('red'));
    readLink(A);
    await settle();
    expect(readLink(A).state).toBe('unknown');
    await settle();
    expect(getNotes).toHaveBeenCalledTimes(1);
    answer([note(A, 'Compra')]);
    vi.advanceTimersByTime(31_000);
    readLink(A);
    await settle();
    expect(readLink(A).state).toBe('own');
  });

  it('una nota sin título se llama igual en sus enlaces que en su tarjeta', async () => {
    const a = note(A, '', `Ver ${linkTo(B)}`);
    linkNotes([a, note(B, 'Maleta')]);
    expect(readLink(A).text).toBe('Ver Maleta');
    expect(readLink(A).text).toBe(noteTitle(a));
    linkNotes([a, note(B, 'Equipaje')]);
    expect(readLink(A).text).toBe('Ver Equipaje');

    answer([a], [note(B, 'Equipaje')]);
    linkNotes([a]);
    readLink(A);
    await settle();
    expect(readLink(A).text).toBe('Ver Equipaje (en la papelera)');
    expect(readLink(A).text).toBe(noteTitle(a));
  });

  it('ni un nombre que parece la marca de una lista cambia la línea que da nombre', () => {
    const a = note(A, '', `${linkTo(B)}\nCompra`);
    linkNotes([a, note(B, '-')]);
    expect(noteTitle(a)).toBe('-');
    expect(readLink(A).text).toBe('-');
    expect(noteExcerpt(a)).toBe('Compra');
  });
  it('si falla la consulta de un enlace que está dentro de un nombre, también se repite', async () => {
    getNotes.mockRejectedValueOnce(new Error('red'));
    linkNotes([note(A, '', `Ver ${linkTo(B)}`)]);
    expect(readLink(A).text).toBe('Ver Nota enlazada');
    await settle();
    answer([], [note(B, 'Vieja')]);
    vi.advanceTimersByTime(31_000);
    readLink(A);
    await settle();
    expect(readLink(A).text).toBe('Ver Vieja (en la papelera)');
  });

  // Sin guardar los nombres ya resueltos, esta prueba no acaba nunca.
  it('muchas notas que se enlazan todas entre sí también tienen nombre', () => {
    const ids = Array.from({ length: 20 }, (_, i) => A.slice(0, -2) + String(i + 10));
    const all = ids.map(id => note(id, '', ids.map(linkTo).join('')));
    linkNotes(all);
    all.forEach(one => expect(noteTitle(one)).toMatch(/^Nota enlazada/));
  });

  it('dos notas que se enlazan y se llaman como su enlace no dan vueltas', () => {
    const a = note(A, '', `Ver ${linkTo(B)}`);
    const b = note(B, '', `Ver ${linkTo(A)}`);
    linkNotes([a, b]);
    expect(noteTitle(a)).toMatch(/^(Ver )+Nota enlazada$/);
    expect(noteExcerpt(note(C, 'x', linkTo(A)))).toBe(linkTo(A));
  });
});
