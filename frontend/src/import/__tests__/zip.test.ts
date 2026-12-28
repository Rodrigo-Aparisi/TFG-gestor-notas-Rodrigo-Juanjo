import { describe, expect, it } from 'vitest';
import { openZip } from '../zip';
import { lieAboutSize, zip, zipBytes } from './zips';

const text = async (entry: { read(max: number): Promise<Uint8Array> }, max = 1000) =>
  new TextDecoder().decode(await entry.read(max));

describe('openZip', () => {
  it('lee los archivos, comprimidos o no, y los del zip que lleva dentro', async () => {
    for (const level of [0, 6] as const) {
      const inner = zipBytes({ 'Export-1/a.md': 'hola' });
      const { entries, leftOut } = await openZip(zip({ 'Parte 1.zip': inner, 'b.md': 'ñ' }, level));
      expect(entries.map(e => e.path)).toEqual(['Export-1/a.md', 'b.md']);
      expect(await text(entries[0])).toBe('hola');
      expect(await text(entries[1])).toBe('ñ');
      expect(leftOut).toEqual([]);
    }
  });

  it('no abre un zip más allá del primer nivel, y lo dice', async () => {
    const deep = zipBytes({ 'c.zip': zipBytes({ 'x.md': 'x' }), 'a.md': 'a' });
    const { entries, leftOut } = await openZip(
      zip({ 'b.zip': deep, 'carpeta/d.zip': zipBytes({ 'y.md': 'y' }) })
    );
    expect(entries.map(e => e.path)).toEqual(['a.md']);
    expect(leftOut.map(l => l.name)).toEqual(['c.zip', 'carpeta/d.zip']);
  });

  it('una ruta con ../ no sale de la raíz', async () => {
    const { entries } = await openZip(zip({ '../../etc/a.md': 'a', 'b\\..\\..\\c.md': 'c' }));
    expect(entries.map(e => e.path)).toEqual(['etc/a.md', 'c.md']);
  });

  it('cuenta lo que ocupa de verdad, no lo que dice el zip', async () => {
    const big = 'a'.repeat(300_000);
    const small = lieAboutSize(zipBytes({ 'a.md': big }), 10);
    const { entries } = await openZip(new Blob([small]));
    await expect(entries[0].read(200_000)).rejects.toThrow('demasiado grande');
    // Y uno que dice ocupar 4 GB no los pide.
    const huge = lieAboutSize(zipBytes({ 'a.md': 'corto' }), 0xfffffff0);
    expect(await text((await openZip(new Blob([huge]))).entries[0])).toBe('corto');
  });

  it('para al pasar del total, contando cada archivo una vez', async () => {
    const file = zip({ 'a.md': 'a'.repeat(600), 'b.md': 'b'.repeat(600) });
    const { entries } = await openZip(file, { total: 1000 });
    await entries[0].read(1000);
    await entries[0].read(1000);
    await expect(entries[1].read(1000)).rejects.toThrow('ocupa demasiado');
  });

  it('lo que ocupan los zips de dentro gasta del mismo total', async () => {
    const part = (letter: string) => zipBytes({ [`${letter}.md`]: letter.repeat(600) }, 0);
    const file = zip({ 'Parte 1.zip': part('a'), 'Parte 2.zip': part('b') });
    await expect(openZip(file, { total: 1000 })).rejects.toThrow('ocupa demasiado');
    // Una exportación en partes que cabe se abre y se lee entera.
    const { entries, leftOut } = await openZip(file, { total: 3000 });
    expect(await Promise.all(entries.map(e => text(e)))).toEqual([
      'a'.repeat(600),
      'b'.repeat(600),
    ]);
    expect(leftOut).toEqual([]);
  });

  it('rechaza lo que no es un zip, el que está cortado y el que trae demasiados archivos', async () => {
    await expect(openZip(new Blob(['hola']))).rejects.toThrow('no es un zip');
    const cut = zipBytes({ 'a.md': 'hola' }).slice(0, -30);
    await expect(openZip(new Blob([cut]))).rejects.toThrow('no es un zip');
    await expect(openZip(zip({ a: '1', b: '2' }), { entries: 1 })).rejects.toThrow('demasiados');
  });
});
