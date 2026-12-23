import { describe, expect, it } from 'vitest';
import { asBullet, continueList, toggleList } from '../noteList';

/** `|` marca el cursor. */
const at = (marked: string) => ({
  text: marked.replace('|', ''),
  cursor: marked.indexOf('|'),
});
const enter = (marked: string) => {
  const { text, cursor } = at(marked);
  const edit = continueList(text, cursor);
  return edit && `${edit.text.slice(0, edit.cursor)}|${edit.text.slice(edit.cursor)}`;
};
const toggle = (marked: string, type: 'bullet' | 'number') => {
  const { text, cursor } = at(marked);
  const edit = toggleList(text, cursor, cursor, type);
  return `${edit.text.slice(0, edit.cursor)}|${edit.text.slice(edit.cursor)}`;
};

describe('listas en el texto de una nota', () => {
  it.each([
    ['• pan|', '• pan\n• |'],
    ['1. pan|', '1. pan\n2. |'],
    ['• pan|\nfin', '• pan\n• |\nfin'],
    ['  - pa|n', '  - pa\n  • |n'],
    ['• pan\n• |', '• pan\n|'],
    ['• pan\n• |\nfin', '• pan\n|\nfin'],
    ['9. |x', '9. \n10. |x'],
  ])('Enter en %j deja %j', (before, after) => expect(enter(before)).toBe(after));

  it.each(['pan|', '|• pan', 'a-b|', '1.5 kg|'])('Enter en %j no toca nada', text =>
    expect(enter(text)).toBeNull()
  );

  it('un guion al principio de la línea se vuelve viñeta, en otro sitio no', () => {
    expect(asBullet('- ', 2)).toBe('• ');
    expect(asBullet('a\n* pan', 4)).toBe('a\n• pan');
    expect(asBullet('a - ', 4)).toBe('a - ');
  });

  it('el botón pone y quita la marca sin mover el cursor de su letra', () => {
    expect(toggle('pa|n', 'bullet')).toBe('• pa|n');
    expect(toggle('• pa|n', 'bullet')).toBe('pa|n');
    expect(toggle('• pa|n', 'number')).toBe('1. pa|n');
    expect(toggle('1. pan\n|', 'number')).toBe('1. pan\n2. |');
    expect(toggle('|', 'bullet')).toBe('• |');
  });

  it('con varias líneas elegidas las numera todas', () => {
    expect(toggleList('a\nb\nc', 0, 3, 'number').text).toBe('1. a\n2. b\nc');
  });
});
