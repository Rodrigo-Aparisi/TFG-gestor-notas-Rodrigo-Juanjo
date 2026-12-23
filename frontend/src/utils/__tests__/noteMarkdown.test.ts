import { describe, expect, it } from 'vitest';
import { emphasis, parseLine, plain, plainLine, segments } from '../noteMarkdown';

const shown = (text: string) =>
  segments(text)
    .map(({ text: part, bold, italic }) =>
      bold && italic
        ? `<bi>${part}</bi>`
        : bold
          ? `<b>${part}</b>`
          : italic
            ? `<i>${part}</i>`
            : part
    )
    .join('');

describe('líneas', () => {
  it.each([
    ['# Compra', 'heading', 'Compra'],
    ['### Fruta', 'heading', 'Fruta'],
    ['- pan', 'bullet', 'pan'],
    ['* pan', 'bullet', 'pan'],
    ['• pan', 'bullet', 'pan'],
    ['  - pan', 'bullet', 'pan'],
    ['12. pan', 'number', 'pan'],
    ['- [ ] pan', 'task', 'pan'],
    ['- [x] pan', 'task', 'pan'],
    ['- [ ]', 'task', ''],
  ])('%s es %s', (line, kind, text) => {
    const parsed = parseLine(line);
    expect(parsed).toMatchObject({ kind, text });
    expect(parsed.prefix + parsed.text).toBe(line);
  });

  it.each([
    '#etiqueta',
    '#### Cuarto',
    '# ',
    '-5 grados',
    '3.14',
    '---',
    '**hola**',
    '> cita',
    '[ ] suelto',
    '',
  ])('«%s» se queda como texto', line =>
    expect(parseLine(line)).toMatchObject({ kind: 'text', prefix: '', text: line })
  );

  it('sabe si la casilla está marcada y cuánto sangra', () => {
    expect(parseLine('\t- [X] pan')).toMatchObject({ checked: true, indent: '\t' });
    expect(parseLine('- [ ] pan')).toMatchObject({ checked: false, indent: '' });
  });
});

describe('negrita y cursiva', () => {
  it.each([
    ['un **pan** de *ayer*', 'un <b>pan</b> de <i>ayer</i>'],
    ['***todo***', '<bi>todo</bi>'],
    ['**a *b* c**', '<b>a </b><bi>b</bi><b> c</b>'],
    ['*a **b** c*', '<i>a </i><bi>b</bi><i> c</i>'],
    ['**a*', '*<i>a</i>'],
  ])('%s', (text, expected) => expect(shown(text)).toBe(expected));

  it.each(['2 * 3 * 4', '** a **', '*suelto', 'nota\\*uno\\*', '****', '_sub_ __raya__'])(
    '«%s» se queda literal',
    text => expect(shown(text)).toBe(text)
  );

  it('las posiciones incluyen las marcas', () =>
    expect(emphasis('un **pan**')).toEqual([{ from: 3, to: 10, size: 2 }]));

  it('una línea enorme llena de asteriscos no bloquea la página', () => {
    const start = performance.now();
    emphasis('*a **b '.repeat(30_000));
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

it('lo que se lee: sin marcas, pero con el número de la lista', () => {
  expect(plain('un **pan**')).toBe('un pan');
  expect(plainLine('## **Hoy**')).toBe('Hoy');
  expect(plainLine('- [x] pan')).toBe('pan');
  expect(plainLine('2. *pan*')).toBe('2. pan');
});
