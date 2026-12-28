import { describe, expect, it } from 'vitest';
import type { LinkReader } from '../../services/noteLinks';
import {
  clip,
  emphasis,
  imagesIn,
  linksIn,
  linkTo,
  nameImages,
  nameLinks,
  parseLine,
  peopleIn,
  personTo,
  plain,
  plainLine,
  segments,
  withoutImages,
} from '../noteMarkdown';
import taskMarks from './taskMarks.json';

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

describe('enlaces', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const link = linkTo(id);
  const read: LinkReader = asked => ({ id: asked, state: 'own', text: 'La *compra*' });

  it('se encuentran dentro del texto; lo que no lleva un id se queda como está', () => {
    expect(linksIn(`a ${link}${link.toUpperCase()}`)).toEqual([
      { from: 2, to: 42, id },
      { from: 42, to: 82, id },
    ]);
    expect(linksIn('[[Compra]] [[1111]] [[')).toEqual([]);
  });

  it('se leen con el nombre de la nota, y sus asteriscos no son formato', () => {
    expect(nameLinks(`Ver ${link} y [[x]]`, read)).toBe('Ver La *compra* y [[x]]');
    expect(plain(`Ver **${link}**`, read)).toBe('Ver La *compra*');
    expect(segments(`a **${link}** b`, read)).toMatchObject([
      { text: 'a ', bold: false },
      { text: 'La *compra*', bold: true, link: { id, state: 'own' } },
      { text: ' b', bold: false },
    ]);
  });

  it('recortar no deja un enlace a medias', () => {
    const text = `12345${link}678`;
    expect(clip(text, 5)).toBe('12345');
    expect(clip(text, 6)).toBe('12345');
    expect(clip(text, 44)).toBe('12345');
    expect(clip(text, 45)).toBe(`12345${link}`);
    expect(clip(text, 46)).toBe(`12345${link}6`);
    expect(clip(text, 100)).toBe(text);
  });
});

describe('imágenes', () => {
  const id = '22222222-2222-4222-8222-222222222222';
  const image = `![[img:${id}]]`;

  it('se encuentran por su marca y no se confunden con un enlace', () => {
    const text = `a ${image} ${linkTo(id)} ![[Pasted.png]]`;
    expect(imagesIn(text)).toEqual([{ from: 2, to: 2 + image.length, id }]);
    expect(linksIn(text)).toHaveLength(1);
    expect(imagesIn(image.toUpperCase())).toEqual([{ from: 0, to: image.length, id }]);
  });

  it('donde solo se lee texto se nombran o se quitan, sin dejar una línea vacía', () => {
    const text = `uno ${image}\n${image}\n\ndos`;
    expect(nameImages(text)).toBe('uno (imagen)\n(imagen)\n\ndos');
    expect(withoutImages(text)).toBe('uno \n\ndos');
    expect(plain(`**a**${image}`)).toBe('a');
  });

  it('en una línea con formato son un trozo aparte, en su orden', () => {
    expect(segments(`**a${image}** ${linkTo(id)}`)).toMatchObject([
      { text: 'a', bold: true },
      { text: 'Imagen', image: id },
      { text: ' ' },
      { link: { id } },
    ]);
  });

  it('recortar no deja una a medias', () => {
    const text = `12345${image}678`;
    for (let max = 5; max < 5 + image.length; max++) expect(clip(text, max)).toBe('12345');
    expect(clip(text, 5 + image.length)).toBe(`12345${image}`);
  });
});

describe('personas', () => {
  const id = '11111111-1111-4111-8111-aaaaaaaaaaaa';
  const read = (who: string) => ({ id: who, name: 'Marta', known: true });

  // Los mismos casos que lee el servidor en taskMarks.test.ts.
  it.each(taskMarks)('$name', ({ content, tasks }) => {
    const found = content.split('\n').flatMap((whole, line) => {
      const { kind, text, checked } = parseLine(whole);
      const [person] = peopleIn(text);
      return kind === 'task' && person
        ? [{ line, userId: person.id, due: person.due, done: checked }]
        : [];
    });
    expect(found).toEqual(
      tasks.map(({ line, userId, due, done }) => ({ line, userId, due, done }))
    );
  });

  it('la marca lleva el día solo si lo tiene', () => {
    expect(personTo(id)).toBe(`[[@${id}]]`);
    expect(personTo(id, '2027-01-02')).toBe(`[[@${id}|2027-01-02]]`);
  });

  it('en el texto es un trozo aparte, con su nombre y su día', () => {
    expect(segments(`**Pan** ${personTo(id, '2027-01-02')} ya`, undefined, read)).toMatchObject([
      { text: 'Pan', bold: true },
      { text: ' ' },
      { text: '@Marta', person: { id, name: 'Marta', known: true, due: '2027-01-02' } },
      { text: ' ya' },
    ]);
  });

  it('quien no está en el grupo no tiene nombre', () => {
    expect(plain(`Pan ${personTo(id)}`)).toBe('Pan @alguien');
    expect(nameLinks(`Pan ${personTo(id)}`)).toBe('Pan @alguien');
  });

  it('recortar no deja una a medias', () => {
    const mark = personTo(id, '2027-01-02');
    for (let max = 5; max < 5 + mark.length; max++)
      expect(clip(`12345${mark}6`, max)).toBe('12345');
  });
});
