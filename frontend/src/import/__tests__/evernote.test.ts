import { describe, expect, it, vi } from 'vitest';
import { readImportFile } from '..';
import checklist from './samples/test-checklist.enex?raw';
import encryption from './samples/test-encryption.enex?raw';
import tasks from './samples/task-groups.enex?raw';
import { PNG } from './zips';

const b64 = btoa(String.fromCharCode(...PNG));
const enex = (...notes: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<en-export application="Evernote">${notes.join('')}</en-export>`;
const note = (content: string, more = '', title = 'Una') =>
  `<note><title>${title}</title><created>20130730T205204Z</created><updated>20130731T205204Z</updated>` +
  `<tag>casa</tag><content><![CDATA[<?xml version="1.0"?><en-note>${content}</en-note>]]></content>${more}</note>`;
const resource = (mime: string, name: string, data = b64) =>
  `<resource><data encoding="base64">\n${data}\n</data><mime>${mime}</mime>` +
  `<resource-attributes><file-name>${name}</file-name></resource-attributes></resource>`;
const read = (text: string) => readImportFile(new Blob([text]));

describe('Evernote', () => {
  it('trae texto, fechas y etiquetas, con acentos y entidades', async () => {
    const { source, notes } = await read(
      enex(note('<div>Año&nbsp;1 &amp; 😀</div>', '', 'A &amp; ñ'))
    );
    expect(source).toBe('evernote');
    expect(notes[0].parts[0]).toMatchObject({
      title: 'A & ñ',
      content: 'Año 1 & 😀\n\nEtiquetas: casa',
      created: '2013-07-30T20:52:04.000Z',
      updated: '2013-07-31T20:52:04.000Z',
    });
  });

  it('entiende las casillas y las tareas de sus muestras', async () => {
    const one = (await read(checklist)).notes[0].parts[0].content;
    expect(one).toContain(
      '- [ ] Checklist item 1\n  - [ ] Nested item 1a\n  - [x] Nested checked item'
    );
    expect(one).toContain('- [ ] Checklist **bold** and & link (https://example.com/?a=1&b=2)');
    const [loose, group] = (await read(tasks)).notes.map(n => n.parts[0].content);
    // Sin su sitio en el texto, la tarea va al final: no se pierde.
    expect(loose).toMatch(/- \[ \] Check paper \(vence el .*2026\)$/);
    expect(group).toContain('Before\n- [ ] Sorted first\n- [ ] First of two\n- [ ] Second of two');
  });

  it('trae las imágenes y nombra audios, documentos y lo cifrado', async () => {
    const { notes } = await read(
      enex(
        note(
          '<div>a<en-media type="image/png" hash="x"/>b</div><en-media type="image/png" hash="y"/>',
          resource('image/png', 'foto.png') + resource('application/pdf', 'doc.pdf')
        )
      )
    );
    expect(notes[0].parts[0].content).toBe('ab\n\nEtiquetas: casa');
    expect(await notes[0].parts[0].images[0].read()).toEqual(PNG);
    expect(notes[0].leftOut).toEqual([
      { name: 'doc.pdf', reason: 'los archivos adjuntos no se traen' },
      { name: 'Imagen', reason: 'no viene en el archivo' },
    ]);
    const secret = (await read(encryption)).notes[0];
    expect(secret.parts[0].content).toBe(
      'This is NOT an encrypted test\n[Texto cifrado en Evernote]\nThis is NOT an encrypted test again'
    );
    expect(secret.leftOut).toEqual([
      { name: 'Un texto cifrado', reason: 'solo se puede abrir en Evernote' },
    ]);
  });

  it('una nota que escribe </note> o <data> en su texto no se corta', async () => {
    const { notes } = await read(
      enex(note('<div>&lt;/note&gt;</div><!-- </note><data> -->'), note('b', '', 'Dos'))
    );
    expect(notes.map(n => n.name)).toEqual(['Una', 'Dos']);
    expect(notes[0].parts[0].content).toContain('</note>');
  });

  it('dos notas del mismo segundo no comparten clave, ni en dos archivos ni con otra imagen', async () => {
    const media = (hash: string) => `Foto<en-media type="image/png" hash="${hash}"/>`;
    const keys = await Promise.all(
      [note('uno'), note('dos'), note('uno', '', 'Otra'), note(media('a')), note(media('b'))].map(
        async one => (await read(enex(one))).notes[0].parts[0].key
      )
    );
    expect(new Set(keys).size).toBe(5);
    expect((await read(enex(note('uno'), note('dos')))).notes.map(n => n.parts[0].key)).toEqual(
      keys.slice(0, 2)
    );
  });

  it('un elemento que se cierra solo no se lleva lo que le sigue', async () => {
    const task =
      '<task><title>Comprar</title><taskStatus>open</taskStatus>' +
      '<taskGroupNoteLevelID>g1</taskGroupNoteLevelID></task>';
    const group = '<div style="--en-task-group:true; --en-id:g1;"/>';
    const { notes } = await read(
      enex(note(`<div>Antes</div>${group}<div>Uno<br/>Dos</div><hr/><div>Fin</div>`, task))
    );
    expect(notes[0].parts[0].content).toBe(
      'Antes\n- [ ] Comprar\nUno\nDos\n---\nFin\n\nEtiquetas: casa'
    );
  });

  it('una nota dañada o cortada a medias sale con su nombre y el resto entra', async () => {
    const whole = enex(note('a'), note('b', '<mal>', 'Mala'), note('c', '', 'Corta'));
    const { notes, leftOut } = await read(whole.slice(0, whole.lastIndexOf('</content>')));
    expect(notes.map(n => n.name)).toEqual(['Una']);
    expect(leftOut).toEqual([
      { name: 'Mala', reason: 'está dañada y no se puede leer' },
      { name: 'Corta', reason: 'el archivo termina a mitad de esta nota' },
    ]);
  });

  it('nada del contenido se ejecuta', async () => {
    const alarm = vi.fn();
    vi.stubGlobal('alarm', alarm);
    const { notes } = await read(
      enex(note('<script>alarm()</script><img src="x" onerror="alarm()"/>ya'))
    );
    expect(notes[0].parts[0].content).toBe('ya\n\nEtiquetas: casa');
    expect(alarm).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('readImportFile', () => {
  it('rechaza lo que no es de ninguna de las tres', async () => {
    await expect(read('hola')).rejects.toThrow('No reconozco');
    const huge = new Blob(['x']);
    Object.defineProperty(huge, 'size', { value: 200 * 1024 * 1024 + 1 });
    await expect(readImportFile(huge)).rejects.toThrow('200 MB');
  });

  it('las mismas imágenes en otro orden no siguen la importación anterior', async () => {
    const one = resource('image/png', 'foto.png');
    const two = resource('image/png', 'foto.png', btoa(String.fromCharCode(...PNG, 0)));
    const prints = [one + two, one + two, two + one].map(
      async more => (await read(enex(note('a', more)))).fingerprint
    );
    const [first, same, swapped] = await Promise.all(prints);
    expect(same).toBe(first);
    expect(swapped).not.toBe(first);
  });
});
