import { describe, expect, it } from 'vitest';
import {
  assignTask,
  continueList,
  leaveList,
  nextHeading,
  personOfLine,
  TextEdit,
  toggleList,
  toggleMark,
  toggleTask,
} from '../noteList';

/** «|» marca el cursor, o los dos extremos de lo elegido. */
const run = (marked: string, edit: (text: string, from: number, to: number) => TextEdit | null) => {
  const from = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  const text = marked.replaceAll('|', '');
  const done = edit(text, from, last > from ? last - 1 : from);
  if (!done) return null;
  const next = text.slice(0, done.from) + done.insert + text.slice(done.to);
  const [start, end] = done.select;
  return start === end
    ? `${next.slice(0, start)}|${next.slice(start)}`
    : `${next.slice(0, start)}|${next.slice(start, end)}|${next.slice(end)}`;
};

describe('Enter', () => {
  it.each([
    ['- pan|', '- pan\n- |'],
    ['* pan|', '* pan\n* |'],
    ['• pan|', '• pan\n- |'],
    ['  - pan|', '  - pan\n  - |'],
    ['9. pan|', '9. pan\n10. |'],
    ['- [x] pan|', '- [x] pan\n- [ ] |'],
    ['- pan| y leche', '- pan\n- | y leche'],
    ['- pan\n- |', '- pan\n|'],
    ['- [ ] |', '|'],
  ])('%j', (before, after) => expect(run(before, continueList)).toBe(after));

  it.each(['pan|', '-| pan', '# Compra|', '|'])('%j es un salto normal', text =>
    expect(run(text, continueList)).toBeNull()
  );
});

it('Retroceso detrás de la marca la quita entera', () => {
  expect(run('- [ ] |pan', leaveList)).toBe('|pan');
  expect(run('uno\n  2. |pan', leaveList)).toBe('uno\n  |pan');
  expect(run('- p|an', leaveList)).toBeNull();
  expect(run('|pan', leaveList)).toBeNull();
});

describe('botones de lista', () => {
  const list = (kind: 'bullet' | 'number' | 'task') => (text: string, from: number, to: number) =>
    toggleList(text, from, to, kind);
  it.each([
    ['bullet', 'pa|n', '- pa|n'],
    ['bullet', '- pa|n', 'pa|n'],
    ['bullet', '|', '- |'],
    ['task', '- pa|n', '- [ ] pa|n'],
    ['task', '- [x] pa|n', 'pa|n'],
    ['bullet', '- [x] pa|n', '- pa|n'],
    ['number', '3. uno\ndo|s', '3. uno\n4. do|s'],
    ['number', '|uno\n\ndos|', '|1. uno\n\n2. dos|'],
    ['number', '|1. uno\n2. dos|', '|uno\ndos|'],
    ['task', '|- uno\ndos|', '|- [ ] uno\n- [ ] dos|'],
  ] as const)('%s en %j', (kind, before, after) => expect(run(before, list(kind))).toBe(after));
});

it('el botón de título pasa por los tres tamaños y vuelve a texto', () => {
  expect(run('Com|pra', nextHeading)).toBe('# Com|pra');
  expect(run('# Com|pra', nextHeading)).toBe('## Com|pra');
  expect(run('### Com|pra', nextHeading)).toBe('Com|pra');
  expect(run('- Com|pra', nextHeading)).toBe('# Com|pra');
});

it('la casilla cambia sola, sin mover el cursor', () => {
  expect(run('- [ ] pa|n', toggleTask)).toBe('- [x] pa|n');
  expect(run('- [X] pa|n', toggleTask)).toBe('- [ ] pa|n');
  expect(run('- pa|n', toggleTask)).toBeNull();
});

describe('negrita y cursiva', () => {
  const bold = (text: string, from: number, to: number) => toggleMark(text, from, to, '**');
  const italic = (text: string, from: number, to: number) => toggleMark(text, from, to, '*');
  it.each([
    ['un |pan| hoy', 'un **|pan|** hoy'],
    ['un **|pan|** hoy', 'un |pan| hoy'],
    ['un| pan |hoy', 'un **|pan|** hoy'],
    ['un |', 'un **|**'],
    ['un **|**', 'un |'],
    ['- |uno\n- dos|', '- |**uno**\n- **dos**|'],
    ['- |**uno**\n- **dos**|', '- |uno\n- dos|'],
    ['|- [ ] uno|', '- [ ] **|uno|**'],
    ['|- **uno**|', '- |uno|'],
    ['|a  \nb|', '|**a**  \n**b**|'],
    ['|a\n\nb|', '|**a**\n\n**b**|'],
    ['**x|**', '**x**|'],
    ['**x |**', '**x** |'],
    ['un **pa|n** hoy', 'un pa|n hoy'],
    ['**pan y |leche|**', 'pan y |leche|'],
    ['**pan |y** leche|', '**pan |y leche|**'],
    ['|un **pan** hoy|', '**|un pan hoy|**'],
    ['|a|**b**c', '**|a|b**c'],
  ])('negrita: %j', (before, after) => expect(run(before, bold)).toBe(after));
  it('la cursiva no se confunde con la negrita', () => {
    expect(run('**|pan|**', italic)).toBe('***|pan|***');
    expect(run('***|pan|***', italic)).toBe('**|pan|**');
    expect(run('***pan|***', italic)).toBe('***pan***|');
  });
  it('un tramo elegido con sus marcas también se quita', () => {
    expect(run('|***a***|', bold)).toBe('*|a|*');
    expect(run('|***a***|', italic)).toBe('**|a|**');
  });
  it('una negrita que corta una cursiva la abarca entera', () => {
    expect(run('*a|b* c|d', bold)).toBe('***a|b* c|**d');
  });
});

describe('la persona de una tarea', () => {
  const ana = '11111111-1111-4111-8111-111111111111';
  const luis = '22222222-2222-4222-8222-222222222222';
  const give = (marked: string, id: string | null, due: string | null = null) =>
    run(marked, (text, from) => assignTask(text, from, id, due));

  it('ocupa el sitio de la @ recién escrita, o el final de la línea', () => {
    expect(give('- [ ] Pan @|', ana)).toBe(`- [ ] Pan [[@${ana}]]|`);
    expect(give('- [ ] @| pan', ana)).toBe(`- [ ] [[@${ana}]]| pan`);
    expect(give('- [ ] P|an\n- [ ] Sal', ana, '2027-01-02')).toBe(
      `- [ ] Pan [[@${ana}|2027-01-02]]|\n- [ ] Sal`
    );
    expect(give('- [ ] a@|', ana)).toBe(`- [ ] a@ [[@${ana}]]|`);
  });

  it('es una sola: la nueva sustituye a la que hubiera, y nadie la quita', () => {
    expect(give(`- [x] Pan [[@${ana}]] y sal @|`, luis)).toBe(`- [x] Pan [[@${luis}]]| y sal`);
    expect(give(`- [ ] Pan [[@${ana}]] y sal|`, null)).toBe('- [ ] Pan| y sal');
    expect(give('- [ ] Pan|', null)).toBe('- [ ] Pan|');
  });

  it('una línea que no es una casilla pasa a serlo', () => {
    expect(give('  Pan|', ana)).toBe(`  - [ ] Pan [[@${ana}]]|`);
    expect(give('- Pan|', ana)).toBe(`- [ ] Pan [[@${ana}]]|`);
    // También con el cursor al principio, o en medio de la viñeta.
    for (const line of ['|- Pan', '-| Pan', '|# Pan', '|1. Pan', '|Pan']) {
      expect(give(line, ana)).toBe(`- [ ] Pan [[@${ana}]]|`);
    }
    expect(give('|  Pan', ana)).toBe(`  - [ ] Pan [[@${ana}]]|`);
  });

  it('se sabe de quién es la línea del cursor', () => {
    const text = `- [ ] Pan [[@${ana}|2027-01-02]]\nLuego [[@${luis}]]`;
    expect(personOfLine(text, 3)).toEqual({ id: ana, due: '2027-01-02' });
    expect(personOfLine(text, text.length)).toBeNull();
  });
});
