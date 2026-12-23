import { expect, it } from 'vitest';
import { buildPrintDocument } from '../printDocument';
import { filterNotes, initialNoteFilters } from '../../components/Notes/NoteSort';
import type { Note } from '../../types';
import { noteExcerpt, noteTitle } from '../noteTitle';

it.each([
  ['el título, si lo hay', { title: ' Compra ', content: 'leche' }, 'Compra'],
  [
    'la primera línea con texto',
    { title: '', content: '\n  \nLlamar al taller\nel lunes' },
    'Llamar al taller',
  ],
  ['la línea sin su marca de lista', { title: ' ', content: '• leche\n• pan' }, 'leche'],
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
