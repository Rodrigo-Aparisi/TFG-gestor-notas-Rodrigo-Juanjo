import { PoolClient } from 'pg';
import {
  AskError,
  listFolders,
  listReminders,
  NoteSearch,
  readNote,
  searchNotes,
} from '../../mcp/queries';
import { KeyScope } from '../../noteAccess';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';

let f: ReadKeyFixture;
let db: PoolClient;
beforeEach(async () => {
  f = await readKeyFixture();
  db = await f.db.pool.connect();
});
afterEach(async () => {
  db.release();
  await f.close();
});

const search = async (key: KeyScope, ask: NoteSearch = {}) =>
  (await searchNotes(db, key, ask)).notes;
const titles = async (key: KeyScope, ask: NoteSearch = {}) =>
  (await search(key, ask)).map(n => n.title).sort();

it('una llave de todo ve solo las notas propias que no están en la papelera', async () => {
  await f.addNote('Mía');
  const trashed = await f.addNote('Tirada', { deleted: true });
  const foreign = await f.addNote('Ajena', { who: 'Stranger' });
  const key = await f.addKey();
  expect(await titles(key)).toEqual(['Mía', 'Sintética']);
  for (const id of [trashed, foreign, f.groupNote]) {
    await expect(readNote(db, key, id)).rejects.toThrow(AskError);
  }
  // La nota que Owner comparte con Reader no la ve la llave de Reader.
  const reader = await f.addKey({ who: 'Reader' });
  expect(await search(reader)).toEqual([]);
  await expect(readNote(db, reader, f.note)).rejects.toThrow(AskError);
  // La cuenta de otra persona con esta llave tampoco abre nada.
  expect(await search({ keyId: key.keyId, userId: f.ids.Stranger })).toEqual([]);
});

it('una llave de carpeta deja de ver lo que sale de ella, y no se amplía al borrarla', async () => {
  const inside = await f.addNote('Dentro');
  const outside = await f.addNote('Fuera');
  const work = await f.addFolder('Trabajo', [inside]);
  const home = await f.addFolder('Casa', [inside, outside]);
  const key = await f.addKey({ folders: [work] });
  expect(await search(key)).toEqual([
    expect.objectContaining({ title: 'Dentro', folders: ['Trabajo'] }),
  ]);
  expect(await listFolders(db, key)).toEqual([{ id: work, name: 'Trabajo', notes: 1 }]);
  await expect(readNote(db, key, outside)).rejects.toThrow(AskError);
  await expect(searchNotes(db, key, { folder: home })).rejects.toThrow('Esa carpeta no existe');

  await db.query('DELETE FROM note_group_items WHERE group_id=$1', [work]);
  expect(await search(key)).toEqual([]);
  await expect(readNote(db, key, inside)).rejects.toThrow(AskError);

  await db.query('DELETE FROM note_groups WHERE id=$1', [work]);
  expect(await search(key)).toEqual([]);
  expect(await listFolders(db, key)).toEqual([]);
});

it('una llave borrada no ve nada aunque la petición ya estuviera dentro', async () => {
  const key = await f.addKey();
  await f.addFolder('Trabajo', [f.note]);
  await db.query("INSERT INTO reminders(title,date_time,user_id) VALUES('Cita','2029-06-01',$1)", [
    f.ids.Owner,
  ]);
  expect((await listReminders(db, key, {})).reminders).toHaveLength(1);
  await db.query('DELETE FROM read_keys WHERE id=$1', [key.keyId]);
  expect(await search(key)).toEqual([]);
  expect(await listFolders(db, key)).toEqual([]);
  expect((await listReminders(db, key, {})).reminders).toEqual([]);
});

it('busca todas las palabras, sin tildes ni mayúsculas, y enseña el trozo donde están', async () => {
  const long = `${'relleno '.repeat(60)}Reunión con el PINGÜINO ${'final '.repeat(60)}`;
  await f.addNote('Año nuevo', { content: long });
  await f.addNote('Reunion suelta', { content: '100% de descuento_ya' });
  const key = await f.addKey();
  expect(await titles(key, { words: 'reunion' })).toEqual(['Año nuevo', 'Reunion suelta']);
  expect(await titles(key, { words: ' REUNIÓN  pinguino ano ' })).toEqual(['Año nuevo']);
  expect(await titles(key, { words: 'reunion inexistente' })).toEqual([]);
  // Los comodines de SQL son letras corrientes.
  expect(await titles(key, { words: '%' })).toEqual(['Reunion suelta']);
  expect(await titles(key, { words: 't_y' })).toEqual([]);
  const [hit] = await search(key, { words: 'pinguino' });
  expect(hit.fragment).toMatch(/^….*Reunión con el PINGÜINO.*…$/);
});

it('filtra por carpeta y por fecha de cambio en Madrid, y cuenta las imágenes', async () => {
  const old = await f.addNote('Vieja', { at: '2029-05-01 23:59' });
  const fresh = await f.addNote('Reciente', { at: '2029-05-02 00:00' });
  const work = await f.addFolder('Trabajo', [old, fresh]);
  await db.query("SET TIME ZONE 'Europe/Madrid'");
  const key = await f.addKey();
  expect(await search(key, { folder: work, changedSince: '2029-05-02' })).toEqual([
    {
      id: fresh,
      title: 'Reciente',
      fragment: '',
      folders: ['Trabajo'],
      images: 0,
      created: '2029-05-02 00:00',
      changed: '2029-05-02 00:00',
    },
  ]);
  expect((await readNote(db, key, f.note)).images).toBe(1);
});

it('pasa las páginas sin repetir ni saltarse notas creadas a la vez', async () => {
  await db.query(
    `INSERT INTO notes(title,content,user_id,created_at)
    SELECT 'Serie '||i,'serie',$1,'2029-01-01 10:00:00.123456' FROM generate_series(1,120) i`,
    [f.ids.Owner]
  );
  const key = await f.addKey();
  const seen: string[] = [];
  const sizes: number[] = [];
  let cursor: string | undefined;
  do {
    const r = await searchNotes(db, key, { words: 'serie', cursor });
    seen.push(...r.notes.map(n => n.id));
    sizes.push(r.notes.length);
    cursor = r.next ?? undefined;
  } while (cursor);
  expect(sizes).toEqual([50, 50, 20]);
  expect(new Set(seen).size).toBe(120);

  const { next } = await searchNotes(db, key, { words: 'serie' });
  await expect(listReminders(db, key, { cursor: next! })).rejects.toThrow('Ese cursor no vale');
  await expect(searchNotes(db, key, { cursor: 'basura' })).rejects.toThrow('Ese cursor no vale');
  // El alcance se mira en cada página, no solo en la primera.
  await db.query('UPDATE read_keys SET all_notes=false WHERE id=$1', [key.keyId]);
  expect(await search(key, { words: 'serie', cursor: next! })).toEqual([]);
});

it('de los enlaces de una nota solo nombra los que la llave ve', async () => {
  const visible = await f.addNote('Visible');
  const hidden = await f.addNote('Escondida');
  const trashed = await f.addNote('Tirada', { deleted: true });
  const source = await f.addNote('Origen', {
    content: `[[${visible}]] [[${hidden}]] [[${trashed}]] [[${visible}]]`,
  });
  const work = await f.addFolder('Trabajo', [visible, source, trashed]);
  const key = await f.addKey({ folders: [work] });
  const read = await readNote(db, key, source);
  expect(read.links).toEqual([{ id: visible, title: 'Visible' }]);
  const unseen = 'nota que esta llave no ve';
  expect(read.content).toBe(`[[${visible}]] ${unseen} ${unseen} [[${visible}]]`);
  expect(JSON.stringify(read)).not.toMatch(/Escondida|Tirada/);
});

it.each([
  ['un enlace', ''],
  ['una imagen', '!'],
])('el fragmento de una búsqueda no enseña el id de %s, ni cortado', async (_what, picture) => {
  const hidden = await f.addNote('Escondida');
  const mark = picture ? `![[img:${hidden}]]` : `[[${hidden}]]`;
  // La marca va pasando por los dos bordes del fragmento.
  for (let gap = 0; gap < 400; gap += 7) {
    const space = '. '.repeat(gap).slice(0, gap);
    await f.addNote(`Hueco ${gap}`, {
      content: `${'. '.repeat(200)}${mark}${space}aguja${space}${mark}${' .'.repeat(200)}`,
    });
  }
  const key = await f.addKey();
  let cursor: string | undefined;
  let seen = 0;
  do {
    const page = await searchNotes(db, key, { words: 'aguja', cursor });
    for (const { fragment } of page.notes) {
      seen++;
      expect(fragment).toContain('aguja');
      // Un corte justo detrás del `!` de una imagen lo deja suelto: no dice nada de ella.
      expect(fragment.replace(/aguja|\(enlace a otra nota\)|\(imagen\)/g, '')).toMatch(
        /^[. …]*!?…?$/
      );
    }
    cursor = page.next ?? undefined;
  } while (cursor);
  expect(seen).toBe(58);
});

it('una imagen del texto se nombra, sin enseñar su id', async () => {
  const image = '22222222-2222-4222-8222-222222222222';
  const id = await f.addNote(' ', { content: `Plano ![[img:${image}]] de la cocina` });
  const key = await f.addKey();
  const read = await readNote(db, key, id);
  expect(read.content).toBe('Plano (imagen) de la cocina');
  expect(read.title).toMatch(/^Plano +de la cocina$/);
  expect(JSON.stringify(read)).not.toContain(image);
});

it('un enlace escrito en un título o en un recordatorio tampoco enseña su id', async () => {
  const hidden = await f.addNote('Escondida');
  const title = `Ver [[${hidden}]]`;
  const linked = await f.addNote(title);
  const source = await f.addNote(title, { content: `[[${linked}]]` });
  await db.query(
    `INSERT INTO reminders(title,description,date_time,user_id,status_id,note_id,steps)
    VALUES($1::text,$1::text,'2029-06-01',$2,1,$3,$4)`,
    [title, f.ids.Owner, linked, JSON.stringify([{ id: 'a', text: title, done: false }])]
  );
  const work = await f.addFolder('Trabajo', [linked, source]);
  const key = await f.addKey({ folders: [work] });
  const { notes } = await searchNotes(db, key, { words: 'ver' });
  expect(notes.map(n => n.title)).toEqual(['Ver Nota enlazada', 'Ver Nota enlazada']);
  const read = await readNote(db, key, source);
  expect(read.title).toBe('Ver Nota enlazada');
  expect(read.links).toEqual([{ id: linked, title: 'Ver Nota enlazada' }]);
  const { reminders } = await listReminders(db, key, {});
  expect(reminders).toEqual([
    expect.objectContaining({
      title: 'Ver (enlace a otra nota)',
      description: 'Ver (enlace a otra nota)',
      steps: [{ text: 'Ver (enlace a otra nota)', done: false }],
      note: { id: linked, title: 'Ver Nota enlazada' },
    }),
  ]);
  expect(JSON.stringify([notes, read, reminders])).not.toContain(hidden);
});

it('una nota sin título no enseña el id del enlace que el corte deja a medias', async () => {
  const hidden = await f.addNote('Escondida');
  const link = `[[${hidden}]]`;
  // El nombre sale de los primeros 1.000 caracteres de la línea, y la línea de los primeros 2.000.
  const first = await f.addNote(' ', { content: `${'x'.repeat(962)}${link}` });
  const second = await f.addNote(' ', { content: `${link.repeat(49)}yy${link}` });
  const both = `[[${first}]] [[${second}]]`;
  const source = await f.addNote('Índice', { content: both });
  const work = await f.addFolder('Trabajo', [first, second, source]);
  const key = await f.addKey({ folders: [work] });
  const { notes } = await searchNotes(db, key, {});
  expect(notes).toHaveLength(3);
  const read = await Promise.all([first, second, source].map(id => readNote(db, key, id)));
  expect(JSON.stringify([notes, read])).not.toContain(hidden);
});

it('lista recordatorios por fecha y estado sin nombrar la nota o carpeta que no ve', async () => {
  const hidden = await f.addNote('Escondida');
  const work = await f.addFolder('Trabajo', [f.note]);
  const secret = await f.addFolder('Secreta', [hidden]);
  const add = async (title: string, at: string, state: number, folder: number, note: string) =>
    (
      await db.query(
        `INSERT INTO reminders(title,date_time,has_time,user_id,status_id,folder_id,note_id,steps)
        VALUES($1,$2,true,$3,$4,$5,$6,'[{"id":"a","text":"Paso","done":true}]') RETURNING id`,
        [title, at, f.ids.Owner, state, folder, note]
      )
    ).rows[0].id;
  const first = await add('Primero', '2029-06-01 09:30', 1, work, f.note);
  await add('Segundo', '2029-06-02 23:59', 1, secret, hidden);
  await add('Hecho', '2029-06-02 10:00', 2, work, f.note);
  await db.query(
    `INSERT INTO reminder_recurrence(reminder_id,frequency,interval_value,weekdays,anchor_day,end_date)
    VALUES($1,'weekly',2,'{1,3}',1,'2029-12-31')`,
    [first]
  );
  const key = await f.addKey({ folders: [work] });
  const { reminders } = await listReminders(db, key, { state: 'pendiente' });
  expect(reminders).toEqual([
    {
      id: first,
      title: 'Primero',
      description: null,
      day: '2029-06-01',
      time: '09:30',
      state: 'pendiente',
      folder: 'Trabajo',
      note: { id: f.note, title: 'Sintética' },
      steps: [{ text: 'Paso', done: true }],
      repeat: { freq: 'weekly', every: 2, days: [1, 3], until: '2029-12-31' },
    },
    expect.objectContaining({ title: 'Segundo', folder: null, note: null }),
  ]);
  const day = await listReminders(db, key, { from: '2029-06-02', to: '2029-06-02' });
  expect(day.reminders.map(r => r.title)).toEqual(['Hecho', 'Segundo']);

  const blind = await f.addKey({ reminders: false });
  expect((await listReminders(db, blind, {})).reminders).toEqual([]);
  const other = await f.addKey({ who: 'Stranger' });
  expect((await listReminders(db, other, {})).reminders).toEqual([]);
});
