import { PathBook, safeName } from '../export/names';
import { linkedBody, noteFile, noteName, placedImages } from '../export/noteFile';
import { ExportReminder, reminderLines } from '../export/reminderList';

const id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

it.each([
  ['../../etc/passwd', 'etc passwd'],
  ['C:\\Windows\\a|b?', 'C Windows a b'],
  ['..', 'Nota'],
  ['.oculta', 'oculta'],
  [' \n\t', 'Nota'],
  ['CON', '_CON'],
  ['nul.txt', '_nul.txt'],
  ['Consejos', 'Consejos'],
  ['a\u202egnp.exe', 'a gnp.exe'],
  ['cafe\u0301 #1 [borrador]^', 'café 1 borrador'],
  ['punto final.', 'punto final'],
])('el nombre de archivo de %j es %j', (title, name) => {
  expect(safeName(title, 'Nota')).toBe(name);
});

it('un nombre largo se corta por bytes sin partir una letra', () => {
  const name = safeName('ñ👍'.repeat(100), 'Nota');
  expect(Buffer.byteLength(name)).toBeLessThanOrEqual(100);
  expect(Buffer.from(name).toString()).toBe(name);
  expect(name).toMatch(/^(ñ👍)+ñ?$/u);
});

it('no repite rutas aunque solo cambien las mayúsculas o el número ya exista', () => {
  const book = new PathBook();
  const take = (name: string) => book.take('Notas', name, '.md');
  expect(['Casa (2)', 'Casa', 'casa', 'CASA'].map(take)).toEqual([
    'Notas/Casa (2).md',
    'Notas/Casa.md',
    'Notas/casa (3).md',
    'Notas/CASA (4).md',
  ]);
  expect(book.take('Papelera', 'Casa', '.md')).toBe('Papelera/Casa.md');
  // Windows también junta las dos sigmas minúsculas.
  expect(['λόγοσ', 'λόγος'].map(take)).toEqual(['Notas/λόγοσ.md', 'Notas/λόγος (2).md']);
});

it('una nota sin título se llama como su primera línea con texto', () => {
  const name = (content: string) => noteName({ title: ' ', content }, () => 'Receta');
  expect(name('\n- [ ] \n## **Pan** de molde\nharina')).toBe('Pan de molde');
  expect(name(`Ver [[${id}]]`)).toBe('Ver Receta');
  expect(name(`![[img:${id}]]\nPlano ![[img:${id}]]`)).toBe('Plano');
  expect(name(' \n')).toBe('Nota vacía');
  expect(name(`- [ ] Pan [[@${id}|2027-01-02]]`)).toBe('Pan @alguien');
});

it('los enlaces van por ruta y los que apuntan fuera de la copia se dicen', () => {
  const link = { path: 'Notas/Casa/Pan.md', name: 'Pan | [rápido]' };
  expect(linkedBody(`a [[${id.toUpperCase()}]] b`, key => (key === id ? link : undefined))).toBe(
    'a [[Notas/Casa/Pan|Pan rápido]] b'
  );
  expect(linkedBody(`[[${id}]] y [[otra cosa]]`, () => undefined)).toBe(
    'nota que no está en esta copia y [[otra cosa]]'
  );
});

it('de una tarea se dice de quién es y para cuándo, y de quien no se sabe el nombre, nada', () => {
  const other = id.replace('a', 'b');
  const text = `- [ ] Pan [[@${id.toUpperCase()}|2027-01-02]]\n- [ ] Vino [[@${other}]]`;
  const nameOf = (key: string) => (key === id ? 'marta' : undefined);
  expect(linkedBody(text, () => undefined, nameOf)).toBe(
    '- [ ] Pan @marta (2027-01-02)\n- [ ] Vino @alguien'
  );
});

it('una imagen con sitio en el texto se enlaza en él y las demás quedan para el final', () => {
  const other = id.replace('a', 'b');
  const images = new Map([
    [id, `Imágenes/${id}.jpg`],
    [other, 'Imágenes/otra.png'],
  ]);
  const text = `a ![[img:${id.toUpperCase()}]] b ![[img:${id.replace('a', 'c')}]]`;
  expect(placedImages(text, 'Notas/Casa/x.md', images)).toEqual({
    body: `a ![](../../Im%C3%A1genes/${id}.jpg) b (imagen quitada)`,
    rest: ['Imágenes/otra.png'],
  });
});

it('un título no puede añadir propiedades y las imágenes se enlazan desde su carpeta', () => {
  const title = 'x"\n---\npinned: true\u2028y';
  const file = noteFile(
    { id, title, color: null, pinned: false, folders: ['Casa'] },
    'Notas/Casa/x.md',
    '# Hola',
    [`Imágenes/${id}-1.jpg`]
  );
  const [open, ...rest] = file.split('\n');
  const head = rest.slice(0, rest.indexOf('---'));
  expect(open).toBe('---');
  expect(head).toHaveLength(4);
  expect(JSON.parse(head[1].slice('title: '.length))).toBe(title);
  expect(head[1]).not.toContain('\u2028');
  expect(head).not.toContain('color: null');
  expect(file.endsWith(`---\n# Hola\n\n![](../../Im%C3%A1genes/${id}-1.jpg)\n`)).toBe(true);
});

it('un recordatorio es una casilla con su hora de Madrid, su repetición y sus pasos', () => {
  const reminder = {
    title: 'Regar\nlas plantas',
    description: 'Las del patio\n\nsin mojar hojas',
    dateTime: new Date('2027-01-04T08:30:00Z'),
    hasTime: true,
    statusId: 2,
    steps: [
      { text: 'Llenar', done: true },
      { text: 'Echar', done: false },
    ],
    repeat: { freq: 'weekly', every: 2, days: [1, 4], until: '2027-03-01', anchorDay: 4 },
  } as unknown as ExportReminder;
  expect(reminderLines(reminder, '[[Notas/Patio|Patio]]')).toBe(
    [
      '- [x] 2027-01-04 09:30 **Regar las plantas** ' +
        '(cada 2 semanas: lunes, jueves, hasta el 2027-03-01) [[Notas/Patio|Patio]]',
      '  Las del patio',
      '  sin mojar hojas',
      '  - [x] Llenar',
      '  - [ ] Echar',
      '',
    ].join('\n')
  );
  expect(
    reminderLines({ ...reminder, hasTime: false, repeat: null, steps: [], statusId: 1 }, undefined)
  ).toContain('- [ ] 2027-01-04 **Regar las plantas**\n');
});
