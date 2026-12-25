import { describe, expect, it } from 'vitest';
import { finish } from '../finish';
import { DraftNote } from '../types';

const draft = (over: Partial<DraftNote> = {}): DraftNote => ({
  key: 'k',
  title: 'Título',
  text: 'texto',
  tail: '',
  pinned: false,
  trashed: false,
  created: new Date('2024-01-02T03:04:05Z'),
  updated: new Date('2024-02-02T03:04:05Z'),
  images: [],
  leftOut: [],
  ...over,
});
const image = (n: number) => ({ name: `${n}.png`, read: async () => new Uint8Array() });

describe('finish', () => {
  it('una nota de 50.001 caracteres son dos, sin perder ninguno', async () => {
    const { notes } = await finish('keep', [draft({ text: 'a'.repeat(50_001) })], []);
    expect(notes).toHaveLength(1);
    const { parts } = notes[0];
    expect(parts.map(p => p.title)).toEqual(['Título (1 de 2)', 'Título (2 de 2)']);
    expect(parts.map(p => p.key)).toEqual(['k', 'k/2']);
    expect(parts.map(p => p.content).join('')).toBe('a'.repeat(50_001));
  });

  it('corta por una línea si puede y nunca parte un emoji', async () => {
    const lines = `${'a'.repeat(40_000)}\n${'b'.repeat(20_000)}`;
    const emoji = 'a'.repeat(49_999) + '😀';
    const { notes } = await finish(
      'keep',
      [draft({ text: lines }), draft({ key: 'e', text: emoji })],
      []
    );
    expect(notes[0].parts.map(p => p.content.length)).toEqual([40_001, 20_000]);
    expect(notes[1].parts[1].content).toBe('😀');
  });

  it('más de diez imágenes van a notas seguidas', async () => {
    const images = Array.from({ length: 23 }, (_, i) => image(i));
    const { notes } = await finish('keep', [draft({ images })], []);
    expect(notes[0].parts.map(p => p.images.length)).toEqual([10, 10, 3]);
    expect(notes[0].parts.map(p => p.content)).toEqual(['texto', '', '']);
  });

  it('un título largo o de varias líneas se acorta y queda entero en el texto', async () => {
    const title = 't'.repeat(250);
    const { notes } = await finish(
      'keep',
      [draft({ title, tail: 'Etiquetas: casa' }), draft({ key: 'b', title: 'Uno\ndos', text: '' })],
      []
    );
    expect(notes[0].parts[0].title).toHaveLength(200);
    expect(notes[0].parts[0].content).toBe(`${title}\n\ntexto\n\nEtiquetas: casa`);
    expect(notes[1].parts[0].title).toBe('Uno dos');
  });

  it('las vacías no entran y salen con su nombre; el carácter nulo se quita', async () => {
    const { notes, leftOut } = await finish(
      'keep',
      [draft({ title: '', text: ' ', file: 'x.json' }), draft({ key: 'b', text: 'a\0b' })],
      []
    );
    expect(notes[0].parts[0].content).toBe('ab');
    expect(leftOut).toEqual([{ name: 'x.json', reason: 'estaba vacía' }]);
  });

  it('dos notas con la misma clave no se pisan, y el orden del archivo da igual', async () => {
    const a = draft({ text: 'a' });
    const b = draft({ text: 'b' });
    const one = await finish('keep', [a, b], []);
    const two = await finish('keep', [b, a], []);
    const keys = (all: typeof one) =>
      Object.fromEntries(all.notes.map(n => [n.parts[0].content, n.parts[0].key]));
    expect(new Set(Object.values(keys(one))).size).toBe(2);
    expect(keys(one)).toEqual(keys(two));
    expect(one.fingerprint).toBe(two.fingerprint);
    // La misma nota dos veces en el archivo es una sola.
    expect((await finish('keep', [a, { ...a }], [])).notes).toHaveLength(1);
  });

  it('más de 5000 notas no se empiezan a traer', async () => {
    const many = Array.from({ length: 5001 }, (_, i) => draft({ key: `${i}` }));
    await expect(finish('keep', many, [])).rejects.toThrow('5000 notas');
  });
});
