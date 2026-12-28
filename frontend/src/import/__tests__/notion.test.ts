import { describe, expect, it } from 'vitest';
import { readImportFile } from '..';
import { PNG, zip, zipBytes } from './zips';

const id = (n: number) => `${n}`.padStart(32, 'a');
const ROOT = 'Export-d2b14fbf-86de-4508-a1b2-6515ff8d7aab/';
const read = (files: Record<string, string | Uint8Array>) =>
  readImportFile(zip({ 'Export-d2b14fbf-Part-1.zip': zipBytes(files) }));

describe('Notion', () => {
  it('cada página es una nota, con su sitio al final y los enlaces como texto', async () => {
    const { source, notes, leftOut } = await read({
      [`${ROOT}Casa ${id(1)}.md`]:
        '# Casa: ideas\n\n- [x]  Pintar\n    \n[Sub página](Casa%20' +
        `${id(1)}/Sub%20${id(2)}.md) y [web](https://x.es)\n\n<aside>\n💡 Ojo\n\n</aside>\n`,
      [`${ROOT}Casa ${id(1)}/Sub ${id(2)}.md`]: '# Sub\n\nFecha: hoy',
      [`${ROOT}Tabla ${id(3)}.csv`]: 'a,b',
    });
    expect(source).toBe('notion');
    expect(notes.map(n => n.parts[0]).map(p => [p.key, p.title, p.content])).toEqual([
      [id(1), 'Casa: ideas', '- [x]  Pintar\n    \nSub página y [web](https://x.es)\n\n💡 Ojo'],
      [id(2), 'Sub', 'Fecha: hoy\n\nEstaba en: Casa'],
    ]);
    expect(leftOut).toEqual([
      { name: `${ROOT}Tabla ${id(3)}.csv`, reason: 'sus filas ya vienen como páginas' },
    ]);
  });

  it('trae las imágenes de la página y nombra los demás archivos', async () => {
    const { notes, leftOut } = await read({
      [`${ROOT}A ${id(1)}.md`]:
        `# A\n\n![foto](A%20${id(1)}/mi%20foto%20(1).png)\n\n[doc.pdf](A%20${id(1)}/doc.pdf)\n` +
        '![otra](../../../fuera.png)\n![red](https://x.es/a.png)',
      [`${ROOT}A ${id(1)}/mi foto (1).png`]: PNG,
      [`${ROOT}A ${id(1)}/doc.pdf`]: 'pdf',
      [`${ROOT}A ${id(1)}/suelta.png`]: PNG,
    });
    const [{ parts, leftOut: lost }] = notes;
    expect(parts[0].images.map(i => i.name)).toEqual(['mi foto (1).png']);
    expect(parts[0].content).toBe('doc.pdf\n![red](https://x.es/a.png)');
    expect(lost).toEqual([
      { name: 'doc.pdf', reason: 'los archivos adjuntos no se traen' },
      { name: 'fuera.png', reason: 'no viene en el archivo' },
    ]);
    expect(leftOut).toEqual([
      { name: `${ROOT}A ${id(1)}/suelta.png`, reason: 'ninguna nota la usa' },
    ]);
  });

  it('un nombre con espacios que está en dos partes no se cambia por otro escrito casi igual', async () => {
    const other = Uint8Array.from([...PNG, 0]);
    const { notes } = await readImportFile(
      zip({
        'Part-1.zip': zipBytes({ [`${ROOT}A ${id(1)}.md`]: '# A\n\n![foto](my%20photo.png)' }),
        'Part-2.zip': zipBytes({ [`${ROOT}my photo.png`]: PNG, [`${ROOT}my%20photo.png`]: PNG }),
        'Part-3.zip': zipBytes({ [`${ROOT}my photo.png`]: other }),
      })
    );
    expect(notes[0].parts[0].images).toEqual([]);
    expect(notes[0].leftOut).toEqual([
      { name: 'my photo.png', reason: 'está repetido en varias partes y no se sabe cuál es' },
    ]);
  });

  it('con la misma ruta en dos partes, cada página trae la foto de la suya', async () => {
    const other = Uint8Array.from([...PNG, 0]);
    const page = (n: number, name = 'foto') => `# ${n}\n\n![foto](${name}.png)`;
    const { notes } = await readImportFile(
      zip({
        'Part-1.zip': zipBytes({
          [`${ROOT}A ${id(1)}.md`]: page(1),
          [`${ROOT}foto.png`]: PNG,
          [`${ROOT}sola.png`]: PNG,
        }),
        'Part-2.zip': zipBytes({
          [`${ROOT}B ${id(2)}.md`]: page(2),
          [`${ROOT}foto.png`]: other,
        }),
        // Su foto está en otra parte: vale si solo hay una con esa ruta, y si no, no se adivina.
        'Part-3.zip': zipBytes({
          [`${ROOT}C ${id(3)}.md`]: page(3),
          [`${ROOT}D ${id(4)}.md`]: page(4, 'sola'),
        }),
      })
    );
    const sizes = notes.map(({ parts }) =>
      Promise.all(parts[0].images.map(async image => (await image.read()).byteLength))
    );
    expect(await Promise.all(sizes)).toEqual([[PNG.length], [other.length], [], [PNG.length]]);
    expect(notes[2].leftOut).toEqual([
      { name: 'foto.png', reason: 'está repetido en varias partes y no se sabe cuál es' },
    ]);
  });

  it('una exportación en HTML explica cómo pedir la buena', async () => {
    await expect(read({ [`${ROOT}A ${id(1)}.html`]: '<p>a</p>' })).rejects.toThrow('Markdown');
  });
});
