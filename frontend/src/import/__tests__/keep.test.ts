import { describe, expect, it } from 'vitest';
import { readImportFile } from '..';
import links from './samples/keep-links.json?raw';
import list from './samples/keep-list.json?raw';
import rich from './samples/keep-rich.json?raw';
import { PNG, zip } from './zips';

const DIR = 'Takeout/Notas de Keep/';
const note = (over: object = {}) =>
  JSON.stringify({
    title: 'Una',
    textContent: 'texto',
    isPinned: false,
    isArchived: false,
    isTrashed: false,
    color: 'DEFAULT',
    createdTimestampUsec: 1690514572858000,
    userEditedTimestampUsec: 1690866236591000,
    ...over,
  });
const read = (files: Record<string, string | Uint8Array>) => readImportFile(zip(files));

describe('Google Keep', () => {
  it('trae título, texto, fechas, etiquetas y si estaba fijada', async () => {
    const { source, notes, leftOut } = await read({
      [`${DIR}Una.json`]: note({ isPinned: true, labels: [{ name: 'casa' }, { name: 'viaje' }] }),
      [`${DIR}Una.html`]: '<p>texto</p>',
    });
    expect(source).toBe('keep');
    expect(notes[0].parts).toEqual([
      {
        key: '1690514572858000',
        title: 'Una',
        content: 'texto\n\nEtiquetas: casa, viaje',
        pinned: true,
        created: '2023-07-28T03:22:52.858Z',
        updated: '2023-08-01T05:03:56.591Z',
        images: [],
      },
    ]);
    expect(leftOut).toEqual([]);
  });

  it('entiende la negrita, las listas y los enlaces guardados', async () => {
    const { notes } = await read({ 'a.json': rich, 'b.json': list, 'c.json': links });
    const text = notes.map(n => n.parts[0].content);
    expect(text[0]).toBe('# Heading\n**Bold** and *italic* plus underline\n\nEtiquetas: Rich');
    expect(text[1]).toBe('- [ ] **rich item**\n- [x] *done item*\n\nEtiquetas: Rich');
    expect(text[2]).toContain('(https://www.icann.org/compliance/complaint)');
  });

  it('si el HTML no dice lo mismo que el texto, vale el texto', async () => {
    const { notes } = await read({
      'a.json': note({ textContentHtml: '<p><b>otra</b></p><img src=x onerror="alert(1)">' }),
    });
    expect(notes[0].parts[0].content).toBe('texto');
  });

  it('trae las imágenes aunque cambie su extensión, y nombra lo que no puede traer', async () => {
    const { notes, leftOut } = await read({
      [`${DIR}a.json`]: note({
        attachments: [
          { filePath: 'foto.jpeg', mimetype: 'image/jpeg' },
          { filePath: 'voz.3gp', mimetype: 'audio/3gp' },
          { filePath: '../../falta.png', mimetype: 'image/png' },
        ],
      }),
      [`${DIR}foto.jpg`]: PNG,
      [`${DIR}voz.3gp`]: 'x',
      [`${DIR}Etiquetas.txt`]: 'casa',
    });
    const [{ parts, leftOut: lost }] = notes;
    expect(parts[0].images.map(i => i.name)).toEqual(['foto.jpg']);
    expect(await parts[0].images[0].read()).toEqual(PNG);
    expect(lost).toEqual([
      { name: 'voz.3gp', reason: 'los audios no se traen' },
      { name: 'falta.png', reason: 'no viene en el archivo' },
    ]);
    expect(leftOut).toEqual([{ name: `${DIR}Etiquetas.txt`, reason: 'no es una nota' }]);
  });

  it('un JSON roto o enorme se salta con su nombre y el resto entra', async () => {
    const { notes, leftOut } = await read({
      'rota.json': '{"title": "x" "textContent": "y"}',
      'enorme.json': note({ textContent: 'a'.repeat(5 * 1024 * 1024) }),
      'buena.json': note(),
      'ajustes.json': '{"theme":1}',
    });
    expect(notes).toHaveLength(1);
    expect(leftOut).toEqual([
      { name: 'rota.json', reason: 'está dañada y no se puede leer' },
      { name: 'enorme.json', reason: 'es demasiado grande' },
      { name: 'ajustes.json', reason: 'no es una nota' },
    ]);
  });

  it('las de la papelera van marcadas; las archivadas entran como las demás', async () => {
    const { notes } = await read({
      'a.json': note({ isTrashed: true }),
      'b.json': note({ isArchived: true, createdTimestampUsec: 1 }),
    });
    expect(notes.map(n => n.trashed)).toEqual([true, false]);
  });

  it('una exportación más nueva con otras fotos no sigue la importación anterior', async () => {
    const other = Uint8Array.from([...PNG, 0]);
    const photo = (name: string) => ({ filePath: name, mimetype: 'image/png' });
    const old = {
      [`${DIR}Una.json`]: note({ attachments: [photo('a.png')] }),
      [`${DIR}a.png`]: PNG,
      [`${DIR}Dos.json`]: note({ title: 'Dos', createdTimestampUsec: 1690514572858001 }),
    };
    const first = await read(old);
    // El mismo contenido con los archivos en otro orden es el mismo archivo.
    const same = await read(Object.fromEntries(Object.entries(old).reverse()));
    expect(same.fingerprint).toBe(first.fingerprint);
    const newer = await read({
      ...old,
      [`${DIR}Una.json`]: note({ attachments: [photo('b.png'), photo('a.png')] }),
      [`${DIR}b.png`]: other,
    });
    expect(newer.fingerprint).not.toBe(first.fingerprint);
    expect(newer.notes[0].parts[0].key).toBe(first.notes[0].parts[0].key);
    // Con el mismo nombre pero otra foto dentro, tampoco.
    const changed = await read({ ...old, [`${DIR}a.png`]: other });
    expect(changed.fingerprint).not.toBe(first.fingerprint);
  });
});
