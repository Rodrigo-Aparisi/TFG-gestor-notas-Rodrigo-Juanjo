import { describe, expect, it } from 'vitest';
import {
  copyFile,
  fromVaultBody,
  pictureTarget,
  readParts,
  toVaultBody,
  withoutImages,
  writeFile,
} from '../file';

const ids = [1, 2, 3].map(n => `0000000${n}-0000-4000-8000-000000000000`);
const image = { id: ids[2], format: 'jpeg' };
const note = { id: ids[0], color: null, created: '2026-12-01T10:00:00.000Z', images: [image] };
const pathOf = new Map([
  [ids[0], 'Casa/Lista|Lista'],
  [ids[1], 'Otra'],
]);

/** De Olympus al disco y otra vez a Olympus, sin que nadie toque el archivo. */
function roundTrip(
  content: string,
  title?: string,
  images = [image],
  old: [string, string][] = []
) {
  const { body, links, pictures } = toVaultBody(content, id => pathOf.get(id), images, old);
  const loose = images.filter(i => !pictures.some(([, id]) => id === i.id));
  const parts = readParts(writeFile({ ...note, images: loose }, title, [], [], body));
  const back = fromVaultBody(
    withoutImages(parts.body),
    { content, links, open: [], images, pictures, waiting: [] },
    () => true,
    target => [...pathOf].find(([, path]) => path.split('|')[0] === target.split('|')[0])?.[0]
  );
  return { ...back, title: parts.title, id: parts.id };
}

describe('una nota en un archivo', () => {
  it('vuelve igual con cualquier texto', () => {
    const pieces = [
      ...ids.map(id => `[[${id}]]`),
      `[[${ids[0].toUpperCase()}]]`,
      `![[${ids[0]}]]`,
      '[[Otra]]',
      '[[Casa/Lista|Lista]]',
      '[[Nada]]',
      `![[img:${ids[2]}]]`,
      `![[img:${ids[1]}]]`,
      `![[Imágenes/${ids[2]}.jpg]]`,
      '![[foto.png|300]]',
      '![a](foto%201.png "b")',
      '![[',
      '![',
      '](',
      ')',
      '[[',
      ']]',
      '---',
      '---\n',
      'title: hola\n',
      '%% olympus-imagenes %%',
      '%% fin %%',
      '\n',
      '\n\n',
      '\r\n',
      ' ',
      'á😀',
      '\uFEFF',
    ];
    const old: [string, string][] = [
      ['![[foto.png|300]]', ids[2]],
      ['![a](foto%201.png "b")', ids[1]],
      ['![[otra.png]]', ids[2]],
    ];
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let i = 0; i < 20_000; i++) {
      const content = Array.from({ length: random(9) }, () => pieces[random(pieces.length)]).join(
        ''
      );
      const back = roundTrip(content, undefined, random(2) ? [image] : [], random(2) ? old : []);
      expect(back.content, JSON.stringify(content)).toBe(content);
    }
  });

  it.each([
    '12',
    'true',
    'a: b # c',
    '"comillas"',
    "l'été",
    '\u2028x\u0085',
    ' con espacios ',
    'null',
  ])('el título %j vuelve igual', title => expect(roundTrip('x', title).title).toBe(title));

  it('entiende las propiedades escritas a mano y conserva las demás tal cual', () => {
    const extras = 'tags:\n  - a\n  - "b: c"\naliases: [x, y] # nota\n';
    const text = `---\r\nolympus_id: ${ids[0].toUpperCase()}\r\n${extras}title: 'l''été'\n---\ntexto`;
    const parts = readParts(text);
    expect(parts).toMatchObject({ id: ids[0], title: "l'été", body: 'texto' });
    expect(parts.extras.map(b => b.text).join('')).toBe(extras);
  });

  it('no confunde una raya horizontal con propiedades', () => {
    const text = '---\nhola, esto es texto\n---\nmás';
    expect(readParts(text)).toEqual({ extras: [], body: text });
  });

  it('un enlace nuevo hacia una nota que existe pasa a su id; el que no, se recuerda', () => {
    const back = fromVaultBody(
      '[[Otra]] [[Aún no]] ![[foto.png]]',
      { content: '', links: new Map(), open: [], images: [], pictures: [], waiting: [] },
      () => true,
      target => (target === 'Otra' ? ids[1] : undefined)
    );
    expect(back.content).toBe(`[[${ids[1]}]] [[Aún no]] ![[foto.png]]`);
    expect(back.open).toEqual(['Aún no']);
    expect(back.waiting).toEqual(['![[foto.png]]']);
  });

  it.each([
    ['![[foto.png]]', 'foto.png'],
    ['![[a/foto 1.PNG|300x200]]', 'a/foto 1.PNG'],
    ['![[foto.png\\|300]]', 'foto.png'],
    ['![x](a/foto%201.jpg "título")', 'a/foto 1.jpg'],
    ['![x](<a/foto 1.jpg>)', 'a/foto 1.jpg'],
    ['![x](foto(1).webp)', 'foto(1).webp'],
    ['![x](https://sitio.test/foto.png)', undefined],
    ['![x](//sitio.test/foto.png)', undefined],
    ['![x](data:image/png;base64,AA.png)', undefined],
    ['![x](%E0%A4%A.png)', undefined],
    ['![[Otra nota]]', undefined],
  ])('%s enseña %s', (written, target) => expect(pictureTarget(written)).toBe(target));

  it('una copia pierde la identidad y las imágenes, no lo de la persona', () => {
    const text = writeFile(note, 'Título', [], [{ key: 'tags', text: 'tags: [a]\n' }], 'cuerpo');
    expect(copyFile(readParts(text), [])).toBe('---\ntags: [a]\n---\ncuerpo');
    expect(readParts(copyFile(readParts('---\nx: 1\n---\n---\ny: 2\n---\n'), [])).body).toBe(
      '---\ny: 2\n---\n'
    );
  });
});
