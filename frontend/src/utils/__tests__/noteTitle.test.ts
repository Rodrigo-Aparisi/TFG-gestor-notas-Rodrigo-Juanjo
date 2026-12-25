import { expect, it } from 'vitest';
import { buildPrintDocument } from '../printDocument';
import { filterNotes, initialNoteFilters } from '../../components/Notes/NoteSort';
import type { Note } from '../../types';
import { dayTitle, noteExcerpt, noteTitle } from '../noteTitle';

it.each([
  ['el título, si lo hay', { title: ' Compra ', content: 'leche' }, 'Compra'],
  [
    'la primera línea con texto',
    { title: '', content: '\n  \nLlamar al taller\nel lunes' },
    'Llamar al taller',
  ],
  ['la línea sin su marca de lista', { title: ' ', content: '• leche\n• pan' }, 'leche'],
  [
    'la línea sin sus marcas de formato',
    { title: '', content: '## **Viaje** a *Roma*' },
    'Viaje a Roma',
  ],
  ['una marca suelta no es texto', { title: '', content: '• \npan' }, 'pan'],
  ['un aviso, si no hay nada', { title: '', content: null }, 'Nota vacía'],
])('el nombre de una nota es %s', (_caso, note, expected) => {
  expect(noteTitle(note)).toBe(expected);
});

it('una primera línea muy larga se corta sin partir un emoji', () => {
  const name = noteTitle({ title: '', content: '😀'.repeat(200) });
  expect(name).toBe('😀'.repeat(80) + '…');
});

it('por título, una nota sin título se ordena por su primera línea', () => {
  const row = (id: string, title: string, content: string) =>
    ({ id, title, content, created_at: '2026-12-01', updated_at: '2026-12-01' }) as Note;
  const notes = [row('c', 'Cena', ''), row('b', '', 'Banco'), row('a', 'Agua', '')];
  const sorted = filterNotes(notes, {
    ...initialNoteFilters,
    sortType: 'title',
    sortDirection: 'asc',
  });
  expect(sorted.map(note => note.id)).toEqual(['a', 'b', 'c']);
});

it('la nota de un día se lee con su día y se ordena por su fecha', () => {
  expect(dayTitle('2026-12-24', '2026-12-30')).toBe('Jueves 24 de diciembre');
  expect(dayTitle('2025-12-24', '2026-12-30')).toBe('Miércoles 24 de diciembre de 2025');
  const day = (title: string, diary_day = title) =>
    ({ id: title, title, content: '', diary_day, created_at: '', updated_at: '' }) as Note;
  expect(noteTitle(day('2026-12-24'))).toMatch(/^Jueves 24 de diciembre/);
  expect(noteTitle(day('Nochebuena', '2026-12-24'))).toBe('Nochebuena');
  // Por el nombre del día, el jueves iría antes que el martes.
  const sorted = filterNotes([day('2026-12-24'), day('2026-12-22')], {
    ...initialNoteFilters,
    sortType: 'title',
    sortDirection: 'asc',
  });
  expect(sorted.map(note => note.id)).toEqual(['2026-12-22', '2026-12-24']);
});

it('se busca tanto por lo que se lee como por lo que se escribió', () => {
  const notes = [{ id: 'a', title: '', content: '- [ ] **Ley** 39' } as Note];
  const found = (searchText: string) =>
    filterNotes(notes, { ...initialNoteFilters, searchText }).length;
  expect([found('ley 39'), found('**ley'), found('[ ]'), found('ley 40')]).toEqual([1, 1, 1, 0]);
});

it('se busca sin que importen los acentos ni el orden de las palabras', () => {
  const notes = [{ id: 'a', title: 'Camión', content: 'La canción del verano' } as Note];
  const found = (searchText: string) =>
    filterNotes(notes, { ...initialNoteFilters, searchText }).length;
  expect(['camion', 'CANCIÓN', 'verano  camion', 'canción del'].map(found)).toEqual([1, 1, 1, 1]);
  // Tienen que estar todas las palabras.
  expect(found('camión invierno')).toBe(0);
});

it('si solo se escriben signos, se buscan tal cual', () => {
  const notes = ['- [ ] pan', '- [x] leche', '2^3'].map(
    (content, i) => ({ id: `${i}`, title: '', content }) as Note
  );
  const found = (searchText: string) =>
    filterNotes(notes, { ...initialNoteFilters, searchText }).map(note => note.content);
  expect(found('[ ]')).toEqual(['- [ ] pan']);
  expect(found('^')).toEqual(['2^3']);
});

it('al imprimir una nota sin título, la primera línea no sale dos veces', () => {
  const doc = document.implementation.createHTMLDocument('');
  buildPrintDocument(doc, '', 'Banco\nlunes', {});
  expect(doc.title).toBe('Banco');
  expect(doc.querySelector('h1')).toBeNull();
  expect(doc.body.textContent).toBe('Bancolunes');
});

it.each([
  ['Compra', 'Pan\nLeche', 'Pan\nLeche'],
  ['', '\n• Pan\nLeche', 'Leche'],
  ['', 'Solo una línea', ''],
  [null, null, ''],
])('el extracto no repite el nombre de la nota (%s, %s)', (title, content, expected) => {
  expect(noteExcerpt({ title, content })).toBe(expected);
});

it('la marca de una imagen no sale ni en el nombre ni en el extracto', () => {
  const image = '![[img:22222222-2222-4222-8222-222222222222]]';
  const note = { title: '', content: `${image}\nPlano ${image}\n${image}\nCocina` };
  expect(noteTitle(note)).toBe('Plano');
  expect(noteExcerpt(note)).toBe('Cocina');
  expect(noteTitle({ title: '', content: image })).toBe('Nota vacía');
});
