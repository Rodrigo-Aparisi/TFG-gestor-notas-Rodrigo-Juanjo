import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api, Refused, Stop } from '../api';
import { Image } from '../file';
import { Store } from '../state';
import { Options, syncOnce } from '../sync';
import { Vault } from '../vault';
import { fakeOlympus } from './fake';

let base: string;
let root: string;
let olympus: ReturnType<typeof fakeOlympus>;

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'olympus-boveda-'));
  root = path.join(base, 'boveda');
  await fs.mkdir(root);
  const vault = randomUUID();
  await new Vault(root).writeMark({ id: vault, counter: 0 });
  await Store.create(path.join(base, 'estado'), {
    vault,
    counter: 0,
    raising: false,
    folders: [],
  });
  olympus = fakeOlympus();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(base, { recursive: true, force: true });
});

/** Una pasada como la del programa: lo que recuerda se lee del disco cada vez. */
async function pass(options: Options = {}, api: Api = olympus.api) {
  const store = (await Store.open(path.join(base, 'estado')))!;
  const now = () => new Date(Date.now() + 60_000);
  return syncOnce(new Vault(root), store, api, { now, ...options });
}
/** Una pasada, y otra que ya no tiene que encontrar nada. */
async function settle(options: Options = {}) {
  const report = await pass(options);
  const counter = (await new Vault(root).readMark())!.counter;
  const calls = olympus.writes.length;
  const second = await pass();
  expect(second.counts, 'la segunda pasada no hace nada').toEqual({});
  expect(second.later, 'ni deja nada para luego').toBe(0);
  expect((await new Vault(root).readMark())!.counter).toBe(counter);
  expect(olympus.writes).toHaveLength(calls);
  return report;
}
/** Lo bastante parecido a un PNG para quien solo mira el principio. */
const png = (text: string) => Buffer.from(`\x89PNG\r\n\x1a\n${text}`, 'latin1');
const at = (relative: string) => path.join(root, relative);
const readFile = (relative: string) => fs.readFile(at(relative), 'utf8');
async function write(relative: string, text: string | Buffer) {
  await fs.mkdir(path.dirname(at(relative)), { recursive: true });
  await fs.writeFile(at(relative), text);
}
/** Cambia el cuerpo como lo haría Obsidian: las propiedades se quedan. */
const edit = async (relative: string, from: string, to: string) =>
  write(relative, (await readFile(relative)).replace(from, to));
async function files(folder = ''): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fs.readdir(at(folder), { withFileTypes: true })) {
    const relative = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...(await files(relative)));
    } else if (entry.name !== '.olympus-boveda') {
      found.push(relative);
    }
  }
  return found.sort();
}

describe('de Olympus a la bóveda', () => {
  it('baja las notas en sus carpetas, con enlaces que Obsidian entiende e imágenes', async () => {
    const casa = olympus.folder('Casa');
    const image: Image = { id: randomUUID(), format: 'png' };
    const target = olympus.note({ title: 'Lista', content: 'pan', folderIds: [casa] });
    olympus.note({ title: 'Plan', content: `mira [[${target.id}]]`, images: [image] });
    expect((await settle()).counts).toEqual({ bajadas: 2 });
    expect(await files()).toEqual(['Casa/Lista.md', `Imágenes/${image.id}.png`, 'Plan.md']);
    expect(await readFile('Plan.md')).toContain('mira [[Casa/Lista|Lista]]');
  });

  it('dos notas con el mismo título son dos archivos', async () => {
    olympus.note({ title: 'Lista', content: 'a' });
    const second = olympus.note({ title: 'Lista', content: 'b' });
    await settle();
    expect(await files()).toEqual([`Lista (${second.id.slice(0, 8)}).md`, 'Lista.md']);
  });

  it('un título nuevo cambia el archivo y los enlaces hacia él', async () => {
    const target = olympus.note({ title: 'Lista', content: 'pan' });
    olympus.note({ title: 'Plan', content: `[[${target.id}]]` });
    await settle();
    olympus.change(target, { title: 'Compra' });
    await settle();
    expect(await files()).toEqual(['Compra.md', 'Plan.md']);
    expect(await readFile('Plan.md')).toMatch(/\[\[Compra\]\]$/);
  });

  it('una nota movida cambia de carpeta y no deja la vieja vacía', async () => {
    const note = olympus.note({ title: 'Lista', folderIds: [olympus.folder('Casa')] });
    await settle();
    olympus.change(note, { folderIds: [olympus.folder('Trabajo')] });
    await settle();
    expect(await files()).toEqual(['Trabajo/Lista.md']);
    await expect(fs.stat(at('Casa'))).rejects.toThrow();
  });

  it('una carpeta con otro nombre se lleva sus archivos', async () => {
    const casa = olympus.folder('Casa');
    olympus.note({ title: 'Lista', folderIds: [casa] });
    await settle();
    olympus.renameFolder(casa, 'Hogar');
    await settle();
    expect(await files()).toEqual(['Hogar/Lista.md']);
    expect(olympus.writes).toEqual([]);
  });

  it('una nota en la papelera va a la papelera de la bóveda', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { trashed: true });
    await settle();
    expect(await files()).toEqual(['.trash/Lista.md']);
  });

  it('si desaparecen muchas sin pasar por la papelera, pregunta antes', async () => {
    const notes = [1, 2, 3, 4, 5, 6].map(n => olympus.note({ title: `Nota ${n}` }));
    await settle();
    notes.forEach(note => olympus.notes.delete(note.id));
    expect((await pass()).problems).toHaveLength(6);
    expect((await files()).filter(f => f.startsWith('.trash'))).toEqual([]);
    await settle({ confirmDeletes: true });
    expect((await files()).every(f => f.startsWith('.trash/'))).toBe(true);
  });
});

describe('de la bóveda a Olympus', () => {
  it('sube un archivo nuevo y le pone su id', async () => {
    await write('Casa/Ideas.md', 'una idea');
    expect((await settle()).counts).toEqual({ subidas: 1 });
    const [note] = olympus.notes.values();
    expect(note).toMatchObject({ title: 'Ideas', content: 'una idea' });
    expect(note.folderIds).toEqual([olympus.folder('Casa')]);
    expect(await readFile('Casa/Ideas.md')).toContain(`olympus_id: "${note.id}"`);
  });

  it('sube texto, título y carpeta sin tocar las propiedades de la persona', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await edit('Lista.md', '---\npan', 'tags:\n  - super\n---\npan y sal');
    await fs.mkdir(at('Casa'));
    await fs.rename(at('Lista.md'), at('Casa/Compra.md'));
    await settle();
    expect(olympus.notes.get(note.id)).toMatchObject({ title: 'Compra', content: 'pan y sal' });
    expect(olympus.notes.get(note.id)!.folderIds).toEqual([olympus.folder('Casa')]);
    expect(await readFile('Casa/Compra.md')).toContain('tags:\n  - super\n');
  });

  it('un enlace escrito en Obsidian apunta a su nota, también si las dos son nuevas', async () => {
    await write('Uno.md', 'ver [[Dos]] y [[Tres]]');
    await write('Dos.md', 'ver [[Uno]]');
    await pass();
    await settle();
    const by = (title: string) => [...olympus.notes.values()].find(n => n.title === title)!;
    expect(by('Uno').content).toBe(`ver [[${by('Dos').id}]] y [[Tres]]`);
    expect(by('Dos').content).toBe(`ver [[${by('Uno').id}]]`);
    expect(await readFile('Uno.md')).toMatch(/ver \[\[Dos\]\] y \[\[Tres\]\]$/);
    await write('Tres.md', 'por fin');
    await pass();
    await settle();
    expect(by('Uno').content).toBe(`ver [[${by('Dos').id}]] y [[${by('Tres').id}]]`);
  });

  it('un archivo borrado manda su nota a la papelera; más de cinco, solo si se confirma', async () => {
    const notes = [1, 2, 3, 4, 5, 6, 7].map(n => olympus.note({ title: `Nota ${n}` }));
    await settle();
    await fs.rm(at('Nota 7.md'));
    await settle();
    expect(notes.map(n => olympus.notes.get(n.id)!.trashed)).toEqual([
      ...Array(6).fill(false),
      true,
    ]);
    for (let n = 1; n <= 6; n++) {
      await fs.rm(at(`Nota ${n}.md`));
    }
    expect((await pass()).problems).toHaveLength(6);
    expect(notes.filter(n => olympus.notes.get(n.id)!.trashed)).toHaveLength(1);
    await settle({ confirmDeletes: true });
    expect(notes.every(n => olympus.notes.get(n.id)!.trashed)).toBe(true);
  });

  it('borrar una y darle su nombre a otra borra solo la primera', async () => {
    const one = olympus.note({ title: 'Uno', content: 'a' });
    const two = olympus.note({ title: 'Dos', content: 'b' });
    await settle();
    await fs.rename(at('Dos.md'), at('Uno.md'));
    await settle();
    expect(olympus.notes.get(one.id)!.trashed).toBe(true);
    expect(olympus.notes.get(two.id)).toMatchObject({ title: 'Uno', content: 'b', trashed: false });
  });

  it('una nota que otra persona ve no se borra: su archivo vuelve', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan', shared: true });
    await settle();
    await fs.rm(at('Lista.md'));
    expect((await settle()).problems).toHaveLength(1);
    expect(olympus.notes.get(note.id)!.trashed).toBe(false);
    expect(await readFile('Lista.md')).toContain('pan');
  });

  it('una copia de un archivo es otra nota', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await fs.copyFile(at('Lista.md'), at('Lista 1.md'));
    await settle();
    expect(olympus.notes.size).toBe(2);
    expect(olympus.notes.get(note.id)!.title).toBe('Lista');
    expect([...olympus.notes.values()][1]).toMatchObject({ title: 'Lista 1', content: 'pan' });
  });

  it('lo que Olympus no admite se queda en la bóveda, con su motivo', async () => {
    await write('Larga.md', 'x'.repeat(50_001));
    expect((await settle()).problems).toEqual([
      { path: 'Larga.md', why: expect.stringContaining('50.000') },
    ]);
    expect(await readFile('Larga.md')).toHaveLength(50_001);
  });

  it('un archivo recién tocado espera a la siguiente pasada', async () => {
    await write('Ideas.md', 'a med');
    expect(await pass({ now: () => new Date() })).toMatchObject({ later: 1, counts: {} });
    expect(olympus.notes.size).toBe(0);
  });

  it('lo que acaba de escribir el programa no cuenta como recién tocado', async () => {
    const live = { now: () => new Date() };
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await pass(live);
    expect(await pass(live)).toMatchObject({ later: 0, counts: {} });
    olympus.change(note, { content: 'pan y té' });
    expect((await pass(live)).counts).toEqual({ 'cambiadas en la bóveda': 1 });
    expect(await readFile('Lista.md')).toMatch(/pan y té$/);
  });
});

describe('cambios en los dos lados', () => {
  it('distintos: queda la de Olympus y la de Obsidian se guarda como otra nota', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { content: 'pan y té' });
    await edit('Lista.md', 'pan', 'pan y sal');
    expect((await pass()).counts).toEqual({ 'con dos versiones': 1 });
    expect((await settle()).counts).toEqual({ subidas: 1 });
    expect(olympus.notes.get(note.id)!.content).toBe('pan y té');
    expect(await readFile('Lista.md')).toMatch(/pan y té$/);
    const mine = [...olympus.notes.values()].find(n => n.id !== note.id)!;
    expect(mine).toMatchObject({ content: 'pan y sal' });
    expect(mine.title).toMatch(/^Lista \(tu versión /);
  });

  it('el título puesto a mano en las propiedades se queda en tu versión', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { content: 'pan y té' });
    await edit('Lista.md', '---\n', '---\ntitle: "Compra: mía"\n');
    await edit('Lista.md', '\npan', '\npan y sal');
    await pass();
    await settle();
    expect(olympus.notes.get(note.id)).toMatchObject({ title: 'Lista', content: 'pan y té' });
    const mine = [...olympus.notes.values()].find(n => n.id !== note.id)!;
    expect(mine).toMatchObject({ title: 'Compra: mía', content: 'pan y sal' });
  });

  it('también si en Olympus le han puesto ese mismo título', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { title: 'Compra', content: 'pan y té' });
    await edit('Lista.md', '---\n', '---\ntitle: Compra\n');
    await edit('Lista.md', '\npan', '\npan y sal');
    await pass();
    await settle();
    expect(olympus.notes.get(note.id)).toMatchObject({ title: 'Compra', content: 'pan y té' });
    const mine = [...olympus.notes.values()].find(n => n.id !== note.id)!;
    expect(mine).toMatchObject({ title: 'Compra', content: 'pan y sal' });
  });

  it('título en uno y texto en otro: se juntan', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { title: 'Compra' });
    await edit('Lista.md', 'pan', 'pan y sal');
    await settle();
    expect(olympus.notes.get(note.id)).toMatchObject({ title: 'Compra', content: 'pan y sal' });
    expect(await files()).toEqual(['Compra.md']);
  });

  it('editada en uno y borrada en otro: gana lo editado', async () => {
    const one = olympus.note({ title: 'Uno', content: 'a' });
    const two = olympus.note({ title: 'Dos', content: 'b' });
    await settle();
    olympus.change(one, { content: 'a2' });
    await fs.rm(at('Uno.md'));
    olympus.change(two, { trashed: true });
    await edit('Dos.md', '\nb', '\nb2');
    await settle();
    expect(await readFile('Uno.md')).toMatch(/a2$/);
    expect([...olympus.notes.values()].filter(n => !n.trashed).map(n => n.content)).toEqual([
      'a2',
      'b2',
    ]);
  });

  it('si Olympus cambia entre la lista y el envío, no se pisa', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await edit('Lista.md', 'pan', 'pan y sal');
    const api: Api = {
      ...olympus.api,
      change: (id, change) => {
        olympus.change(note, { content: 'té' });
        return olympus.api.change(id, change);
      },
    };
    expect(await pass({}, api)).toMatchObject({ later: 1, counts: {} });
    expect(olympus.notes.get(note.id)!.content).toBe('té');
    expect(await readFile('Lista.md')).toMatch(/pan y sal$/);
  });
});

describe('cortes y equivocaciones', () => {
  it('si se corta tras crear la nota, al volver no hay dos', async () => {
    await write('Ideas.md', 'una idea');
    const cut: Api = {
      ...olympus.api,
      create: async (id, note) => {
        await olympus.api.create(id, note);
        throw new Stop('corte');
      },
    };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    await settle();
    expect(olympus.notes.size).toBe(1);
    expect(await files()).toEqual(['Ideas.md']);
  });

  it('si se corta antes de llegar a Olympus, se vuelve a crear', async () => {
    await write('Ideas.md', 'una idea');
    const cut: Api = { ...olympus.api, create: () => Promise.reject(new Stop('corte')) };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    await settle();
    expect(olympus.notes.size).toBe(1);
  });

  it('si se corta al volver a crear una nota borrada, el archivo se puede mover', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { trashed: true });
    await edit('Lista.md', 'pan', 'pan y sal');
    const cut: Api = { ...olympus.api, create: () => Promise.reject(new Stop('corte')) };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    await fs.rename(at('Lista.md'), at('Otra.md'));
    expect((await settle()).problems).toEqual([]);
    expect([...olympus.notes.values()].map(n => [n.content, n.trashed])).toEqual([
      ['pan', true],
      ['pan y sal', false],
    ]);
  });

  it('si se corta tras mandar un cambio, no parece un conflicto', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await edit('Lista.md', 'pan', 'pan y sal');
    const cut: Api = {
      ...olympus.api,
      change: async (id, change) => {
        await olympus.api.change(id, change);
        throw new Stop('corte');
      },
    };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    expect((await settle()).counts['con dos versiones']).toBeUndefined();
    expect(olympus.notes.size).toBe(1);
    expect(olympus.notes.get(note.id)!.content).toBe('pan y sal');
  });

  it('si se corta entre mandar un cambio y apuntarlo, seguir escribiendo no es un conflicto', async () => {
    const image: Image = { id: randomUUID(), format: 'png' };
    olympus.note({ title: 'Lista', content: 'pan', images: [image] });
    await settle();
    await fs.rm(at(`Imágenes/${image.id}.png`));
    await edit('Lista.md', 'pan', 'pan y sal');
    const cut: Api = { ...olympus.api, image: () => Promise.reject(new Stop('corte')) };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    await edit('Lista.md', 'pan y sal', 'pan, sal y vino');
    expect((await settle()).counts['con dos versiones']).toBeUndefined();
    expect([...olympus.notes.values()].map(n => n.content)).toEqual(['pan, sal y vino']);
  });

  it('si se corta tras guardar tu versión, al volver no hay dos copias', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { content: 'pan de molde' });
    await edit('Lista.md', 'pan', 'pan y sal');
    vi.spyOn(Vault.prototype, 'replace').mockRejectedValueOnce(new Stop('corte'));
    await expect(pass()).rejects.toThrow('corte');
    await pass();
    await settle();
    expect(await files()).toHaveLength(2);
    expect([...olympus.notes.values()].map(n => n.content)).toEqual(['pan de molde', 'pan y sal']);
  });

  it('si se corta al subir el contador, no parece una copia restaurada', async () => {
    olympus.note({ title: 'Lista', content: 'pan' });
    const { writeMark } = Vault.prototype;
    vi.spyOn(Vault.prototype, 'writeMark').mockImplementationOnce(async function (
      this: Vault,
      mark
    ) {
      await writeMark.call(this, mark);
      throw new Stop('corte');
    });
    await expect(pass()).rejects.toThrow('corte');
    expect((await settle()).counts).toEqual({ bajadas: 1 });
  });

  it('cambiar solo mayúsculas no pisa otro archivo que ya se llama así', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { title: 'LISTA' });
    await write('LISTA.md', 'otra cosa');
    await settle();
    expect(await files()).toHaveLength(2);
    expect([...olympus.notes.values()].map(n => [n.title, n.content])).toEqual([
      ['LISTA', 'pan'],
      ['LISTA', 'otra cosa'],
    ]);
  });

  it('ni uno que aparece a mitad de la pasada', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { title: 'LISTA' });
    const { read } = olympus.api;
    const meanwhile: Api = {
      ...olympus.api,
      read: async ids => {
        await write('LISTA.md', 'otra cosa');
        return read(ids);
      },
    };
    expect((await pass({}, meanwhile)).later).toBe(1);
    expect(await readFile('LISTA.md')).toBe('otra cosa');
    expect(await readFile('Lista.md')).toContain('pan');
  });

  it('lo que se escribe a mitad de una pasada no se pisa', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    olympus.change(note, { content: 'pan de molde' });
    const typing: Api = {
      ...olympus.api,
      read: async ids => {
        await edit('Lista.md', 'pan', 'pan y sal');
        return olympus.api.read(ids);
      },
    };
    expect((await pass({}, typing)).later).toBe(1);
    expect(await readFile('Lista.md')).toContain('pan y sal');
    await pass();
    await settle();
    expect([...olympus.notes.values()].map(n => n.content)).toEqual(['pan de molde', 'pan y sal']);
  });

  it('sin la marca, o con otra, no se toca nada', async () => {
    const note = olympus.note({ title: 'Lista' });
    await settle();
    await fs.rename(root, `${root}-otra`);
    await fs.mkdir(root);
    await expect(pass({ reconcile: true })).rejects.toThrow('no es la bóveda');
    await new Vault(root).writeMark({ id: randomUUID(), counter: 1 });
    await expect(pass({ reconcile: true })).rejects.toThrow('no es la bóveda');
    expect(olympus.notes.get(note.id)!.trashed).toBe(false);
  });

  it('si el disco se va a mitad, no escribe en la carpeta vacía que queda', async () => {
    const unplug = async () => {
      await fs.rename(root, `${root}-disco`);
      await fs.mkdir(root);
    };
    const plug = async () => {
      expect(await files()).toEqual([]);
      await fs.rmdir(root);
      await fs.rename(`${root}-disco`, root);
    };
    olympus.note({ title: 'Uno' });
    olympus.note({ title: 'Dos' });
    const { read } = olympus.api;
    const beforeWriting: Api = {
      ...olympus.api,
      read: async ids => {
        await unplug();
        return read(ids);
      },
    };
    await expect(pass({}, beforeWriting)).rejects.toThrow('desaparecido');
    await plug();

    const { create } = Vault.prototype;
    vi.spyOn(Vault.prototype, 'create').mockImplementationOnce(async function (
      this: Vault,
      ...args
    ) {
      const done = await create.apply(this, args);
      await unplug();
      return done;
    });
    await expect(pass()).rejects.toThrow('desaparecido');
    await plug();
    await settle();
    expect(await files()).toEqual(['Dos.md', 'Uno.md']);
    expect(olympus.writes).toEqual([]);
  });

  it('si la bóveda cambia mientras se sube una nota, no se escribe en la que hay ahora', async () => {
    await settle();
    await write('Nueva.md', 'texto');
    const other = `${root}-otra`;
    const { read } = olympus.api;
    const swapped: Api = {
      ...olympus.api,
      read: async ids => {
        await fs.rename(root, `${root}-disco`);
        await fs.mkdir(other);
        await fs.writeFile(`${other}/Nueva.md`, 'texto');
        await fs.symlink(other, root);
        return read(ids);
      },
    };
    await expect(pass({}, swapped)).rejects.toThrow('desaparecido');
    expect(await fs.readFile(`${other}/Nueva.md`, 'utf8')).toBe('texto');
    await fs.rm(root);
    await fs.rename(`${root}-disco`, root);
    await settle();
    expect([...olympus.notes.values()].map(n => n.content)).toEqual(['texto']);
    expect(await files()).toEqual(['Nueva.md']);
  });

  it('una copia vieja restaurada para, y --reconciliar no borra ni pierde nada', async () => {
    const one = olympus.note({ title: 'Uno', content: 'a' });
    await settle();
    await fs.cp(root, `${root}-copia`, { recursive: true });
    olympus.change(one, { content: 'a2' });
    olympus.note({ title: 'Dos', content: 'b' });
    await settle();
    await fs.rm(root, { recursive: true });
    await fs.rename(`${root}-copia`, root);
    await expect(pass()).rejects.toThrow('--reconciliar');
    expect(olympus.writes).toEqual([]);

    await pass({ reconcile: true });
    await settle();
    expect([...olympus.notes.values()].map(n => n.content).sort()).toEqual(['a', 'a2', 'b']);
    expect([...olympus.notes.values()].some(n => n.trashed)).toBe(false);
    expect(await files()).toHaveLength(3);
  });

  it('--reconciliar con todo igual solo apunta', async () => {
    olympus.note({ title: 'Uno', content: 'a', folderIds: [olympus.folder('Casa')] });
    await settle();
    const vault = new Vault(root);
    await vault.writeMark({ ...(await vault.readMark())!, counter: 0 });
    await expect(pass()).rejects.toThrow('--reconciliar');
    await settle({ reconcile: true });
    expect(await files()).toEqual(['Casa/Uno.md']);
    expect(olympus.writes).toEqual([]);
  });

  it('la llave de otra cuenta no vale', async () => {
    await settle();
    olympus.reach.account = randomUUID();
    await expect(pass()).rejects.toThrow('otra cuenta');
  });

  it('un enlace simbólico no se lee ni se sigue', async () => {
    await fs.writeFile(path.join(base, 'fuera.md'), 'privado');
    await fs.symlink(path.join(base, 'fuera.md'), at('dentro.md'));
    expect((await settle()).problems).toHaveLength(1);
    expect(olympus.notes.size).toBe(0);
  });

  it('--simular no cambia nada en ningún sitio', async () => {
    olympus.note({ title: 'Lista' });
    await write('Ideas.md', 'una idea');
    const { counts } = await pass({ simulate: true });
    expect(counts).toEqual({ bajadas: 1, subidas: 1 });
    expect(await files()).toEqual(['Ideas.md']);
    expect(await readFile('Ideas.md')).toBe('una idea');
    expect(olympus.writes).toEqual([]);
    expect((await Store.open(path.join(base, 'estado')))!.entries.size).toBe(0);
  });

  it('un rechazo de una nota no para las demás', async () => {
    await write('A.md', 'a');
    await write('B.md', 'b');
    const api: Api = {
      ...olympus.api,
      create: (id, note) =>
        note.title === 'A'
          ? Promise.reject(new Refused(400, 'VALIDATION', 'no vale'))
          : olympus.api.create(id, note),
    };
    expect((await pass({}, api)).problems).toEqual([{ path: 'A.md', why: 'no vale' }]);
    expect([...olympus.notes.values()].map(n => n.title)).toEqual(['B']);
  });
});

describe('con una llave de algunas carpetas', () => {
  it('fuera de ellas no sube ni borra nada', async () => {
    const casa = olympus.folder('Casa');
    const note = olympus.note({ title: 'Lista', content: 'pan', folderIds: [casa] });
    olympus.note({ title: 'Secreta' });
    olympus.reach.scope = [casa];
    await settle();
    expect(await files()).toEqual(['Casa/Lista.md']);

    await write('Suelta.md', 'x');
    await fs.mkdir(at('Otra'));
    await fs.rename(at('Casa/Lista.md'), at('Otra/Lista.md'));
    expect((await settle()).problems).toHaveLength(2);
    expect(olympus.notes.get(note.id)!.folderIds).toEqual([casa]);

    olympus.change(note, { folderIds: [] });
    expect((await settle()).problems).toHaveLength(2);
    expect(await files()).toEqual(['Otra/Lista.md', 'Suelta.md']);
  });
});

describe('imágenes puestas en Obsidian', () => {
  const only = () => [...olympus.notes.values()].find(n => !n.trashed)!;
  const mark = (n = 0) => `![[img:${only().images[n].id}]]`;
  const entryOf = async (id: string) =>
    (await Store.open(path.join(base, 'estado')))!.entries.get(id)!;
  const uploads = () => olympus.writes.filter(w => w === 'upload').length;

  it('una nota nueva sube con sus imágenes en su sitio, y el archivo no cambia', async () => {
    await write('Adjuntos/mi foto.png', png('a'));
    const text = 'antes ![[mi foto.png|300]] y ![x](Adjuntos/mi%20foto.png) después';
    await write('Lista.md', text);
    const report = await settle();
    expect(report.counts).toEqual({ subidas: 1, 'imágenes subidas': 1, 'cambiadas en Olympus': 1 });
    expect(report.localImages).toBe(0);
    expect(only().images).toHaveLength(1);
    expect(only().content).toBe(`antes ${mark()} y ${mark()} después`);
    expect((await readFile('Lista.md')).endsWith(text)).toBe(true);
    expect(await files()).toEqual(['Adjuntos/mi foto.png', 'Lista.md']);
  });

  it('pegada en una nota conocida sube, y el texto nuevo de Olympus llega sin perderla', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('foto.png', png('a'));
    await edit('Lista.md', 'pan', 'pan ![[foto.png]]');
    await settle();
    expect(note.content).toBe(`pan ${mark()}`);
    olympus.change(note, { content: `${mark()} arriba` });
    await settle();
    expect(await readFile('Lista.md')).toMatch(/!\[\[foto\.png\]\] arriba$/);
    expect(await files()).toEqual(['Lista.md', 'foto.png']);
  });

  it('las de Olympus van en su sitio del texto, y las demás al final', async () => {
    const [inside, below] = [1, 2].map((): Image => ({ id: randomUUID(), format: 'png' }));
    const note = olympus.note({
      title: 'Lista',
      content: `a ![[img:${inside.id}]] b`,
      images: [inside, below],
    });
    await settle();
    const text = await readFile('Lista.md');
    expect(text).toContain(`a ![[Imágenes/${inside.id}.png]] b`);
    expect(text.split(inside.id)).toHaveLength(2);
    expect(text.split(below.id)).toHaveLength(2);
    await edit('Lista.md', ' b', ' c');
    await settle();
    expect(note.content).toBe(`a ![[img:${inside.id}]] c`);
  });

  it('quitada en Olympus no vuelve a subir, ni al mover la nota', async () => {
    await write('foto.png', png('a'));
    await write('Lista.md', '![[foto.png]]');
    await settle();
    olympus.change(only(), { images: [] });
    await settle();
    await edit('Lista.md', '![[', 'x ![[');
    await fs.mkdir(at('Casa'));
    await fs.rename(at('Lista.md'), at('Casa/Lista.md'));
    await settle();
    expect(uploads()).toBe(1);
    expect(only().images).toEqual([]);
    expect(await readFile('Casa/Lista.md')).toContain('![[foto.png]]');
  });

  it.each([false, true])('un corte al subir no la repite (había llegado: %s)', async arrived => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('foto.png', png('a'));
    await edit('Lista.md', 'pan', 'pan ![[foto.png]]');
    const cut: Api = {
      ...olympus.api,
      async upload(...args) {
        if (arrived) {
          await olympus.api.upload(...args);
        }
        throw new Stop('corte');
      },
    };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    if (arrived) {
      // Y mientras tanto la han quitado: tampoco vuelve.
      olympus.change(note, { images: [] });
    }
    await settle();
    expect(uploads()).toBe(1);
    expect(note.images).toHaveLength(arrived ? 0 : 1);
    expect(note.content).toMatch(/^pan !\[\[img:[0-9a-f-]{36}\]\]$/);
  });

  it('si Olympus cambia el texto mientras sube, no hay conflicto', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('foto.png', png('a'));
    await edit('Lista.md', 'pan', 'pan ![[foto.png]]');
    const cut: Api = { ...olympus.api, change: () => Promise.reject(new Stop('corte')) };
    await expect(pass({}, cut)).rejects.toThrow('corte');
    expect(note.images).toHaveLength(1);
    olympus.change(note, { color: 'red' });
    expect((await settle()).counts['con dos versiones']).toBeUndefined();
    expect(note.content).toBe(`pan ${mark()}`);
    expect(uploads()).toBe(1);
  });

  it('en un conflicto quedan los dos textos y la imagen', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('foto.png', png('a'));
    await edit('Lista.md', 'pan', 'mío ![[foto.png]]');
    olympus.change(note, { content: 'suyo' });
    await pass();
    await pass();
    await settle();
    const contents = [...olympus.notes.values()].map(n => n.content);
    expect(contents).toContain('suyo');
    expect(contents.find(c => c.startsWith('mío'))).toMatch(/^mío !\[\[img:/);
    expect(await fs.readFile(at('foto.png'))).toEqual(png('a'));
  });

  it('una que no se puede subir no para el texto, y se reintenta más tarde', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('foto.png', 'esto no es una imagen');
    await write('grande.png', png('a'.repeat(10 * 1024 * 1024)));
    await edit('Lista.md', 'pan', 'leche ![[foto.png]] ![[grande.png]] ![[no está.png]]');
    const report = await settle();
    expect(note.content).toBe('leche ![[foto.png]] ![[grande.png]] ![[no está.png]]');
    expect(report.problems.map(p => p.picture)).toEqual([true, true, true]);
    expect(report.localImages).toBe(1);
    expect(uploads()).toBe(0);
    await write('foto.png', png('b'));
    await settle();
    expect(note.content).toBe(`leche ${mark()} ![[grande.png]] ![[no está.png]]`);
  });

  it('con diez en la nota se dice, y sube cuando hay sitio', async () => {
    const images = Array.from({ length: 10 }, (): Image => ({ id: randomUUID(), format: 'png' }));
    const note = olympus.note({ title: 'Lista', content: 'pan', images });
    await settle();
    await write('foto.png', png('a'));
    await edit('Lista.md', 'pan', 'pan ![[foto.png]]');
    expect((await settle()).problems[0].why).toContain('ya tiene 10');
    olympus.change(note, { images: images.slice(1) });
    await settle();
    expect(uploads()).toBe(0);
    await settle({ now: () => new Date(Date.now() + 15 * 60_000) });
    expect(note.images).toHaveLength(10);
    expect(note.content).toBe(`pan ${mark(9)}`);
  });

  it('sin red deja de intentarlo, y el resto de la pasada sigue', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('a.png', png('a'));
    await write('b.png', png('b'));
    await edit('Lista.md', 'pan', 'leche ![[a.png]] ![[b.png]]');
    const upload = vi.fn(() => Promise.reject(new Refused(503, 'ATTACHMENT_TEMPORARY', 'luego')));
    expect((await pass({}, { ...olympus.api, upload })).later).toBe(1);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(note.content).toBe('leche ![[a.png]] ![[b.png]]');
    await settle();
    expect(note.content).toBe(`leche ${mark(0)} ${mark(1)}`);
  });

  it('no sube nada de fuera de la bóveda', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await fs.writeFile(path.join(base, 'fuera.png'), png('a'));
    await fs.symlink(path.join(base, 'fuera.png'), at('enlace.png'));
    await edit('Lista.md', 'pan', '![[../fuera.png]] ![[enlace.png]] ![x](/etc/x.png)');
    await settle();
    expect(uploads()).toBe(0);
    expect(note.images).toEqual([]);
  });

  it('una copia de la nota lleva sus propias imágenes', async () => {
    await write('foto.png', png('a'));
    await write('Lista.md', '![[foto.png]]');
    await settle();
    await fs.copyFile(at('Lista.md'), at('Copia.md'));
    await settle();
    const all = [...olympus.notes.values()];
    expect(all.map(n => n.images.length)).toEqual([1, 1]);
    for (const { content, images } of all) {
      expect(content).toBe(`![[img:${images[0].id}]]`);
    }
    expect(all[0].images[0].id).not.toBe(all[1].images[0].id);
  });

  it('simular lo cuenta sin subir ni apuntar nada', async () => {
    const note = olympus.note({ title: 'Lista', content: 'pan' });
    await settle();
    await write('foto.png', png('a'));
    await write('Nueva.md', '![[foto.png]]');
    await edit('Lista.md', 'pan', 'pan ![[foto.png]]');
    const report = await pass({ simulate: true });
    expect(report.counts).toEqual({ 'imágenes subidas': 2, 'cambiadas en Olympus': 1, subidas: 1 });
    expect(report.localImages).toBe(0);
    expect(olympus.writes).toEqual([]);
    expect(await entryOf(note.id)).not.toHaveProperty('uploads.0');
  });

  it('sin nada apuntado, adopta la nota sin repetir sus imágenes', async () => {
    await write('foto.png', png('a'));
    await write('Lista.md', 'x ![[foto.png]]');
    await settle();
    const { id } = only();
    await (await Store.open(path.join(base, 'estado')))!.forget(id);
    await pass({ reconcile: true });
    await settle();
    expect(uploads()).toBe(1);
    expect(only().content).toBe(`x ${mark()}`);
    expect(await files()).toEqual(['Lista.md', 'foto.png']);
  });

  /** La bóveda y lo apuntado dejan de ser del mismo momento, como con una copia restaurada. */
  const restored = async () => {
    const vault = new Vault(root);
    await vault.writeMark({ ...(await vault.readMark())!, counter: 0 });
  };

  it('--reconciliar no toma una imagen por otra: quedan las dos versiones', async () => {
    await write('a.png', png('a'));
    await write('Lista.md', 'x ![[a.png]]');
    await settle();
    const note = only();
    const before = note.content;
    await write('b.png', png('b'));
    await edit('Lista.md', 'a.png', 'b.png');
    await restored();
    expect((await pass({ reconcile: true })).counts['con dos versiones']).toBe(1);
    await settle();
    expect(note.content).toBe(before);
    const other = [...olympus.notes.values()].find(n => n.id !== note.id)!;
    expect(other.content).toBe(`x ![[img:${other.images[0].id}]]`);
    expect(olympus.uploads.get(other.images[0].id)!.bytes).toBe(png('b').toString());
  });

  it('--reconciliar ve que en Olympus las han cambiado de orden', async () => {
    await write('a.png', png('a'));
    await write('b.png', png('b'));
    await write('Lista.md', '![[a.png]] ![[b.png]]');
    await settle();
    const note = only();
    olympus.change(note, { content: `${mark(1)} ${mark(0)}` });
    await restored();
    expect((await pass({ reconcile: true })).counts['con dos versiones']).toBe(1);
    expect(await readFile('Lista.md')).toMatch(/!\[\[b\.png\]\] !\[\[a\.png\]\]$/);
  });

  it('sin nada apuntado, las copias de Olympus se reconocen por su nombre, no por el orden', async () => {
    const images = [1, 2].map((): Image => ({ id: randomUUID(), format: 'png' }));
    const [one, two] = images.map(({ id }) => `![[img:${id}]]`);
    const note = olympus.note({ title: 'Lista', content: `${one} ${two}`, images });
    await settle();
    await (await Store.open(path.join(base, 'estado')))!.forget(note.id);
    olympus.change(note, { content: `${two} ${one}` });
    expect((await pass({ reconcile: true })).counts['con dos versiones']).toBe(1);
  });

  it('al mover la nota junto a otra imagen con el mismo nombre, sube la que se ve ahora', async () => {
    await write('Casa/foto.png', png('a'));
    await write('Trabajo/foto.png', png('b'));
    await write('Casa/Lista.md', 'x ![[./foto.png]]');
    await settle();
    await fs.rename(at('Casa/Lista.md'), at('Trabajo/Lista.md'));
    await settle();
    const shown = /img:([0-9a-f-]+)/.exec(only().content)![1];
    expect(olympus.uploads.get(shown)!.bytes).toBe(png('b').toString());
    expect(uploads()).toBe(2);
  });

  it('si además hay dos versiones, la de Olympus sigue enseñando su imagen', async () => {
    await write('Casa/foto.png', png('a'));
    await write('Trabajo/foto.png', png('b'));
    await write('Casa/Lista.md', 'x ![[./foto.png]]');
    await settle();
    const note = only();
    const [image] = note.images;
    olympus.change(note, { content: `${note.content} y té` });
    await fs.rename(at('Casa/Lista.md'), at('Trabajo/Lista.md'));
    expect((await pass()).counts['con dos versiones']).toBe(1);
    expect(note.content).toBe(`x ![[img:${image.id}]] y té`);
    const file = (await files()).find(name => /\/Lista\.md$/.test(name))!;
    expect(await readFile(file)).toContain(`x ![[Imágenes/${image.id}.png]] y té`);
    await pass();
    await settle();
  });

  it('la misma imagen escrita de otra forma no es otra imagen', async () => {
    await write('foto.png', png('a'));
    await write('Lista.md', 'x ![[foto.png]]');
    await settle();
    await edit('Lista.md', '![[foto', '![[./foto');
    await settle();
    expect(uploads()).toBe(1);
    await edit('Lista.md', '![[./foto', '![[foto');
    await restored();
    expect((await settle({ reconcile: true })).counts['con dos versiones']).toBeUndefined();
    expect(uploads()).toBe(1);
    expect(only().content).toBe(`x ${mark()}`);
  });

  it('al mover la nota con su imagen no se repite', async () => {
    await write('Casa/foto.png', png('a'));
    await write('Casa/Lista.md', 'x ![[./foto.png]]');
    await settle();
    await fs.mkdir(at('Trabajo'));
    await fs.rename(at('Casa/Lista.md'), at('Trabajo/Lista.md'));
    await fs.rename(at('Casa/foto.png'), at('Trabajo/foto.png'));
    await settle();
    expect(uploads()).toBe(1);
    expect(only().content).toBe(`x ${mark()}`);
  });

  it('la copia que baja de Olympus no vuelve a subir, se escriba como se escriba su ruta', async () => {
    const image: Image = { id: randomUUID(), format: 'png' };
    const folderIds = [olympus.folder('Casa')];
    const note = olympus.note({ title: 'Lista', content: 'pan', images: [image], folderIds });
    await settle();
    await edit('Casa/Lista.md', 'pan', `pan ![[../Imágenes/${image.id}.png]]`);
    await settle();
    expect(uploads()).toBe(0);
    expect(note.content).toBe(`pan ${mark()}`);
    await restored();
    expect((await settle({ reconcile: true })).counts['con dos versiones']).toBeUndefined();
  });
});

describe('al azar', () => {
  /** Un reparto repetible: con la misma semilla, los mismos pasos. */
  const dice = (seed: number) => {
    let at = seed * 7919 + 1;
    return (n: number) => (at = (at * 48_271) % 2_147_483_647) % n;
  };
  const token = /t\d+/g;

  it.each(Array.from({ length: Number(process.env.SEMILLAS ?? 25) }, (_, i) => i + 1))(
    'con cambios y cortes en los dos lados no se pierde ningún texto (%i)',
    async seed => {
      const random = dice(seed);
      const pick = <T>(list: T[]): T => list[random(list.length)];
      let count = 0;
      /** Lo que nadie ha sustituido a propósito, viéndolo. */
      const alive = new Set<string>();
      const wrote = (before: string) => {
        (before.match(token) ?? []).forEach(t => alive.delete(t));
        const text = `t${++count}`;
        alive.add(text);
        return text;
      };
      const names = ['Uno', 'Dos', 'Tres', 'uno'];
      const places = ['', 'Casa/', 'Trabajo/'];
      const live = () => [...olympus.notes.values()].filter(n => !n.trashed);
      const mine = async () => (await files()).filter(f => f.endsWith('.md') && f[0] !== '.');

      const steps: (() => Promise<unknown> | void)[] = [
        () => {
          const folderIds = random(2) ? [olympus.folder('Casa')] : [];
          const link = live().length && random(2) ? ` [[${pick(live()).id}]]` : '';
          olympus.note({ title: pick(names), content: wrote('') + link, folderIds });
        },
        () => {
          const note = live().length && pick(live());
          if (note) {
            olympus.change(note, { content: wrote(note.content) });
          }
        },
        () => {
          const note = live().length && pick(live());
          if (note) {
            olympus.change(note, pick([{ title: pick(names) }, { trashed: true }]));
          }
        },
        () => {
          const note = live().length && pick(live());
          if (note) {
            olympus.change(note, { folderIds: [olympus.folder(pick(['Casa', 'Trabajo']))] });
          }
        },
        async () => {
          const wanted = `${pick(places)}Nueva ${count}.md`;
          await write(wanted, `${wrote('')} [[${pick(names)}]]`);
        },
        async () => {
          const file = pick(await mine());
          if (file) {
            const text = await readFile(file);
            const old = text.match(token)?.[0];
            // Una copia puede llevar el mismo texto: sigue vivo en la otra.
            await write(file, old ? text.replace(old, wrote(old)) : text);
          }
        },
        async () => {
          const file = pick(await mine());
          if (file) {
            const picture = `foto${random(3)}.png`;
            await write(picture, png(picture));
            await write(file, `${await readFile(file)} ![[${picture}|${1 + random(2)}00]]`);
          }
        },
        () => {
          const note = live().length && pick(live());
          if (note) {
            olympus.change(note, { images: note.images.slice(1) });
          }
        },
        async () => {
          const file = pick(await mine());
          const to = `${pick(places)}${pick(names)} ${random(3)}.md`;
          if (file && !(await new Vault(root).exists(to))) {
            await fs.mkdir(path.dirname(at(to)), { recursive: true });
            await fs.rename(at(file), at(to));
          }
        },
        async () => {
          const file = pick(await mine());
          if (file) {
            const trash = at(`.trash/${count++}.md`);
            await fs.mkdir(at('.trash'), { recursive: true });
            await fs.rename(at(file), trash);
          }
        },
      ];
      /** Se corta en la petición número `left`, antes o después de que llegue. */
      const cutting = (left: number, after: boolean): Api => {
        const cut = <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
          async function (...args: A): Promise<R> {
            if (--left > 0) {
              return call(...args);
            }
            if (after) {
              await call(...args);
            }
            throw new Stop('corte');
          };
        const { list, read, create, change, trash, folder, upload, image } = olympus.api;
        return {
          list,
          read: cut(read),
          create: cut(create),
          change: cut(change),
          trash: cut(trash),
          folder: cut(folder),
          upload: cut(upload),
          image,
        };
      };

      for (let round = 0; round < 12; round++) {
        for (let n = random(5); n >= 0; n--) {
          await pick(steps)();
        }
        const api = random(3) ? olympus.api : cutting(1 + random(6), !!random(2));
        await pass({ confirmDeletes: true }, api).catch(error => {
          expect(error).toBeInstanceOf(Stop);
        });
      }
      for (let n = 0; n < 5; n++) {
        await pass({ confirmDeletes: true });
      }
      await settle({ confirmDeletes: true });

      const inFiles = await Promise.all((await files()).map(readFile));
      const everything = [...inFiles, ...[...olympus.notes.values()].map(n => n.content)].join(' ');
      const left = new Set(everything.match(token));
      expect([...alive].filter(t => !left.has(t))).toEqual([]);

      // Y los dos lados dicen lo mismo.
      const known = (await Store.open(path.join(base, 'estado')))!.entries;
      expect([...known.keys()].sort()).toEqual(
        live()
          .map(n => n.id)
          .sort()
      );
      expect([...known.values()].map(e => e.path).sort()).toEqual((await mine()).sort());
      for (const { id, title, content, folderIds, images } of live()) {
        const entry = known.get(id)!;
        expect(entry).toMatchObject({ title, content });
        expect((await readFile(entry.path)).match(token)).toEqual(content.match(token));
        const folder = entry.path.includes('/') ? [olympus.folder(entry.path.split('/')[0])] : [];
        expect(folderIds).toEqual(folder);
        expect(content, 'todas han subido').not.toContain('foto');
        const bytes = images.map(i => olympus.uploads.get(i.id)!.bytes);
        expect(new Set(bytes).size, 'y ninguna dos veces').toBe(bytes.length);
      }
    }
  );
});
