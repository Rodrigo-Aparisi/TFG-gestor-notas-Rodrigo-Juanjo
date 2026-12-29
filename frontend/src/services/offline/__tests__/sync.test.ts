import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { photoUrl } from '../../../utils/localPhoto';
import { ask, destroyDb, type SavedPhoto } from '../db';
import { baseOf, PhoneStore } from '../store';
import { Sync, type SyncEvents } from '../sync';
import type { NoteBirth } from '../../../types';
import { FakeServer } from './fakeServer';

const NEW = { title: '', content: '', version: 0 };
let server: FakeServer;
let store: PhoneStore;
let sync: Sync;
let events: Required<SyncEvents>;

const start = async () => {
  store = await PhoneStore.open('ana');
  sync = new Sync(store, server, events);
};
/** La app se cierra de golpe y se vuelve a abrir: solo queda lo que hay en el disco. */
const restart = async () => {
  sync.stop();
  store.close();
  await start();
};
const up = () => sync.request();
const full = () => sync.request({ pull: true });
const write = (id: string, title: string, content = '') =>
  store.save(id, { title, content }, baseOf(store.note(id) ?? NEW));
const titles = () =>
  store
    .notes()
    .map(note => note.title)
    .sort();

beforeEach(async () => {
  server = new FakeServer();
  events = {
    moved: vi.fn(),
    shared: vi.fn(),
    folderFailed: vi.fn(),
    placed: vi.fn(),
    born: vi.fn(),
    inUse: vi.fn(() => false),
  };
  await start();
});
afterEach(async () => {
  sync.stop();
  store.close();
  await destroyDb('ana');
});

describe('cerrar a mitad de un guardado', () => {
  const KEY = 'olympus.phone-last.ana.';
  /** Lo que deja en el disco una app que muere sin acabar de guardar. */
  const dies = (id: string, fields: object, base: object) =>
    localStorage.setItem(KEY + id, JSON.stringify({ id, fields, base }));
  const left = () => Object.keys(localStorage).filter(key => key.startsWith(KEY));

  it('apunta lo escrito en el acto y lo borra cuando ya está guardado', async () => {
    const saving = write('n', 'Nueva', 'texto');
    expect(left()).toEqual([`${KEY}n`]);
    await saving;
    expect(left()).toEqual([]);
  });

  it('al abrir termina el guardado, de una nota nueva o de una que ya estaba', async () => {
    server.put('a', 'Compra', 'pan');
    await full();
    dies('n', { title: 'Nueva', content: 'texto' }, NEW);
    dies('a', { content: 'pan y leche' }, baseOf(store.note('a')!));
    await restart();
    expect(store.note('n')).toMatchObject({ title: 'Nueva', content: 'texto' });
    expect(store.note('a')).toMatchObject({ title: 'Compra', content: 'pan y leche' });
    expect(left()).toEqual([]);
    await up();
    expect(store.pending()).toEqual([]);
    expect(titles()).toEqual(['Compra', 'Nueva']);
  });

  it('un guardado que acaba no borra algo más nuevo que se apuntó mientras tanto', async () => {
    const saving = write('n', 'Nueva', '');
    dies('n', { title: 'Nueva', content: 'lo último' }, NEW);
    await saving;
    expect(left()).toEqual([`${KEY}n`]);
    await restart();
    expect(store.note('n')).toMatchObject({ title: 'Nueva', content: 'lo último' });
  });

  it('lo apuntado sobre una nota que ya subió no se toma por un alta al volver sin copia', async () => {
    await write('n', 'Nueva', 'primera');
    await up();
    // Seguía abierta con la base del alta: la sesión se cierra y la copia se vacía.
    const draft = { title: 'Nueva', content: 'primera', version: 0 };
    dies('n', { content: 'primera y más' }, store.knownBase('n', draft));
    await store.keepOnlyPending();
    await restart();
    expect(store.pending()).toMatchObject([{ content: 'primera y más' }]);
    expect(store.pending()[0].create).toBeUndefined();
    await up();
    expect(server.text('n')).toBe('Nueva|primera y más');
  });

  it('y si entre tanto la cambió otro aparato, se pregunta en vez de darla por subida', async () => {
    await write('n', 'Nueva', 'primera');
    await up();
    server.put('n', 'Nueva', 'allí');
    await full();
    const draft = { title: 'Nueva', content: 'primera', version: 0 };
    dies('n', { content: 'primera y más' }, store.knownBase('n', draft));
    await store.keepOnlyPending();
    await restart();
    await up();
    expect(server.text('n')).toBe('Nueva|allí');
    expect(store.pending()).toMatchObject([{ content: 'primera y más' }]);
    expect(store.pending()[0].other).toMatchObject({ content: 'allí' });
  });

  it('borrar la copia también borra lo apuntado', async () => {
    dies('n', { title: 'Nueva' }, NEW);
    store.close();
    await destroyDb('ana');
    expect(left()).toEqual([]);
  });
});

describe('subir', () => {
  it('guarda sin conexión, sobrevive a cerrar la app y sube al volver', async () => {
    server.put('a', 'Compra');
    await full();
    server.online = false;
    await write('a', 'Compra', 'pan');
    await write('n', 'Nueva');
    await up();
    expect(sync.state.reachable).toBe(false);
    await restart();
    expect(titles()).toEqual(['Compra', 'Nueva']);
    expect(store.pending().map(entry => entry.id)).toEqual(['a', 'n']);
    server.online = true;
    await up();
    expect(sync.state.reachable).toBe(true);
    expect(store.pending()).toEqual([]);
    expect(server.text('a')).toBe('Compra|pan');
    expect(server.titles()).toEqual(['Compra', 'Nueva']);
  });

  it('una respuesta perdida no duplica la nota ni pregunta por un choque', async () => {
    await write('n', 'Uno');
    server.faults = ['after'];
    await up();
    await write('n', 'Dos');
    server.faults = [undefined, 'after'];
    await up();
    await write('n', 'Tres');
    await up();
    expect(store.pending()).toEqual([]);
    expect(server.titles()).toEqual(['Tres']);
    expect(server.rows.size).toBe(1);
  });

  it('una nota del día o con recordatorio nace entera, una sola vez, aunque se cierre la app', async () => {
    const reminder = { title: 'Viaje', dateTime: '2026-12-25T08:00:00Z', hasTime: true };
    const save = (id: string, content: string, born?: NoteBirth) =>
      store.save(id, { title: id, content }, NEW, undefined, born);
    await save('dia', 'uno', { diaryDay: '2026-12-24' });
    // Lo que se escribe después no tiene que volver a decirlo.
    await save('dia', 'dos');
    await save('viaje', 'maleta', { reminder });
    expect(store.note('dia')?.diary_day).toBe('2026-12-24');
    await restart();
    expect(store.note('dia')?.diary_day).toBe('2026-12-24');
    server.faults = ['after', undefined, 'after'];
    await up();
    await up();
    await up();
    expect(store.pending()).toEqual([]);
    expect(server.rows.get('dia')).toMatchObject({ content: 'dos', diary_day: '2026-12-24' });
    expect(server.reminders).toEqual([['viaje', reminder]]);
    expect(events.born).toHaveBeenCalledTimes(2);
    expect(store.note('dia')?.diary_day).toBe('2026-12-24');
  });

  it('el mismo día escrito en dos aparatos sin conexión no se pierde: se pregunta', async () => {
    await store.save('dia', { title: 'd', content: 'aquí' }, NEW, undefined, {
      diaryDay: '2026-12-24',
    });
    server.create({ id: 'dia', title: 'd', content: 'allí', diaryDay: '2026-12-24' });
    await up();
    expect(server.text('dia')).toBe('d|allí');
    expect(store.pending()[0]?.other).toMatchObject({ content: 'allí' });
  });

  it('también si la del otro aparato bajó antes del primer guardado', async () => {
    server.create({ id: 'dia', title: 'd', content: 'allí', diaryDay: '2026-12-24' });
    await full();
    await store.save('dia', { title: 'd', content: 'aquí' }, NEW, undefined, {
      diaryDay: '2026-12-24',
    });
    await up();
    expect(server.text('dia')).toBe('d|allí');
    expect(store.pending()[0]?.other).toMatchObject({ content: 'allí' });
  });

  /** Otro sitio cambia la nota, y la lista la trae, antes de que se lea la respuesta. */
  const overtaken = async (meanwhile?: () => Promise<unknown>) => {
    server.put('a', 'A');
    await full();
    await write('a', 'A', 'de aquí');
    const update = server.update;
    server.update = async (id, change) => {
      const note = await update(id, change);
      server.update = update;
      await meanwhile?.();
      server.put('a', 'A', 'de allí, después');
      await store.pull(() => server.list());
      return note;
    };
    await up();
  };

  it('si otro sitio la cambia justo después de subir, no se le pisa', async () => {
    await overtaken();
    expect(server.text('a')).toBe('A|de allí, después');
    expect(store.note('a')).toMatchObject({ content: 'de allí, después' });
    expect(store.pending()).toEqual([]);
  });

  it('y si además se seguía escribiendo aquí, se pregunta', async () => {
    await overtaken(() => write('a', 'A', 'de aquí y más'));
    expect(server.text('a')).toBe('A|de allí, después');
    expect(store.pending()[0]).toMatchObject({
      content: 'de aquí y más',
      other: { content: 'de allí, después' },
    });
  });

  it('lo escrito mientras sube sigue pendiente y sube después', async () => {
    server.put('a', 'A');
    await full();
    await write('a', 'A', '1');
    const update = server.update;
    server.update = async (id, change) => {
      const note = await update(id, change);
      server.update = update;
      await write('a', 'A', '12');
      return note;
    };
    await up();
    expect(server.text('a')).toBe('A|12');
    expect(server.rows.get('a')!.history.map(text => text.content)).toEqual(['', '1', '12']);
    expect(store.pending()).toEqual([]);
  });

  it('una nota que el servidor rechaza no frena a las demás', async () => {
    await write('x', 'Mal');
    await write('y', 'Bien');
    server.faults = [400];
    await up();
    expect(store.entry('x')?.error).toBeTruthy();
    expect(server.titles()).toEqual(['Bien']);
    await write('x', 'Arreglada');
    await up();
    expect(server.titles()).toEqual(['Arreglada', 'Bien']);
  });

  it('entra en su carpeta después de crearse, aunque se corte en medio', async () => {
    await store.save('n', { title: 'En carpeta' }, NEW, 'f1');
    server.faults = [undefined, 'before'];
    await up();
    expect(store.pending()).toHaveLength(1);
    await up();
    expect(server.folders).toEqual(['f1:n']);
    expect(store.pending()).toEqual([]);
  });

  it('avisa si no puede entrar en su carpeta, y la nota se queda', async () => {
    await store.save('n', { title: 'En carpeta' }, NEW, 'f1');
    server.faults = [undefined, 404];
    await up();
    expect(events.folderFailed).toHaveBeenCalledWith('n');
    expect(titles()).toEqual(['En carpeta']);
    expect(store.pending()).toEqual([]);
  });

  it('con la sesión cerrada se para y no pierde nada', async () => {
    await write('n', 'Nueva');
    server.faults = [401];
    await up();
    expect(server.calls).toEqual(['create']);
    expect(store.pending()).toHaveLength(1);
    expect(sync.state.running).toBe(false);
  });
});

describe('cambió en dos sitios', () => {
  beforeEach(async () => {
    server.put('a', 'Base');
    await full();
    server.put('a', 'Ordenador');
    await write('a', 'Teléfono');
    await up();
  });
  const history = () => server.rows.get('a')!.history.map(text => text.title);

  it('no pisa nada y espera a que se elija', async () => {
    expect(server.text('a')).toBe('Ordenador|');
    expect(store.entry('a')?.other?.title).toBe('Ordenador');
    expect(titles()).toEqual(['Teléfono']);
    await up();
    expect(server.calls.filter(call => call === 'update')).toHaveLength(1);
  });

  it('guardar las dos', async () => {
    await store.choose('a', 'both', 'b');
    expect(titles()).toEqual(['Ordenador', 'Teléfono']);
    await up();
    expect(server.titles()).toEqual(['Ordenador', 'Teléfono']);
    expect(store.pending()).toEqual([]);
  });

  it('usar la de este teléfono deja la otra en el historial', async () => {
    await store.choose('a', 'mine');
    await up();
    expect(history()).toEqual(['Base', 'Ordenador', 'Teléfono']);
    expect(store.pending()).toEqual([]);
  });

  it('usar la del ordenador deja la del teléfono en el historial', async () => {
    await store.choose('a', 'other');
    expect(titles()).toEqual(['Ordenador']);
    server.faults = [undefined, 'after'];
    await up();
    await up();
    expect(history()).toEqual(['Base', 'Ordenador', 'Teléfono', 'Ordenador']);
    expect(store.pending()).toEqual([]);
  });

  it('si vuelve a cambiar después de elegir, se mantiene lo elegido', async () => {
    await store.choose('a', 'mine');
    server.put('a', 'Ordenador 2');
    await up();
    expect(history()).toEqual(['Base', 'Ordenador', 'Ordenador 2', 'Teléfono']);
  });

  it('a la papelera sin elegir: lo de aquí queda en el historial', async () => {
    await store.trash(['a']);
    await up();
    expect(server.rows.get('a')!.is_deleted).toBe(true);
    expect(history()).toEqual(['Base', 'Ordenador', 'Teléfono']);
    expect(store.pending()).toEqual([]);
  });
});

describe('dos ventanas sin conexión', () => {
  let second: PhoneStore;
  const history = (id: string) => server.rows.get(id)!.history.map(text => text.content);
  const settle = async () => {
    await store.reload();
    await up();
  };
  beforeEach(async () => {
    server.joins = true;
    server.put('a', 'A', 'uno');
    await full();
    second = await PhoneStore.open('ana');
  });
  afterEach(() => second.close());

  it('lo de la primera sube antes y queda en el historial', async () => {
    const base = baseOf(store.note('a')!);
    await store.save('a', { content: 'uno y dos' }, base);
    await second.save('a', { content: 'uno y tres' }, base);
    await second.save('a', { content: 'uno y tres más' }, base);
    await store.save('a', { content: 'uno y cuatro' }, base);
    expect(store.note('a')!.content).toBe('uno y cuatro');
    await restart();
    await settle();
    expect(history('a')).toEqual(['uno', 'uno y dos', 'uno y tres más', 'uno y cuatro']);
    expect(store.pending()).toEqual([]);
  });

  it('también con una nota nueva, y con una que ya no está en el servidor', async () => {
    await store.save('n', { title: 'N', content: 'uno' }, NEW);
    await second.save('n', { title: 'N', content: 'dos' }, NEW);
    const base = baseOf(store.note('a')!);
    await store.save('a', { content: 'mío' }, base);
    await second.save('a', { content: 'suyo' }, base);
    server.rows.delete('a');
    await settle();
    expect(history('n')).toEqual(['uno', 'dos']);
    const [, moved] = vi.mocked(events.moved).mock.calls[0];
    expect(history(moved)).toEqual(['mío', 'suyo']);
    expect(store.pending()).toEqual([]);
  });

  it('si lo de la primera ya había subido, no se junta con lo de la segunda', async () => {
    const base = baseOf(store.note('a')!);
    await store.save('a', { content: 'uno y dos' }, base);
    await up();
    await second.save('a', { content: 'uno y tres' }, base);
    await settle();
    expect(history('a')).toEqual(['uno', 'uno y dos', 'uno y tres']);
  });

  it.each([
    ['both', ['uno', 'ordenador'], 'ordenador'],
    ['mine', ['uno', 'ordenador', 'uno y dos', 'uno y tres'], 'uno y tres'],
    ['other', ['uno', 'ordenador', 'uno y dos', 'uno y tres', 'ordenador'], 'ordenador'],
  ] as const)(
    'si además cambió en el ordenador, elegir %s conserva todo',
    async (choice, all, now) => {
      const base = baseOf(store.note('a')!);
      await store.save('a', { content: 'uno y dos' }, base);
      await second.save('a', { content: 'uno y tres' }, base);
      server.put('a', 'A', 'ordenador');
      await settle();
      expect(store.entry('a')?.other?.content).toBe('ordenador');
      await store.choose('a', choice, 'b');
      await up();
      expect(history('a')).toEqual(all);
      expect(store.note('a')!.content).toBe(now);
      if (choice === 'both') expect(history('b')).toEqual(['uno y dos', 'uno y tres']);
      expect(store.pending()).toEqual([]);
    }
  );

  it('una sola ventana que guarda muchas veces no llena el historial', async () => {
    const base = baseOf(store.note('a')!);
    for (const content of ['uno y', 'uno y d', 'uno y do'])
      await store.save('a', { content }, base);
    await up();
    await store.save('a', { content: 'uno y dos' }, base);
    await up();
    expect(history('a')).toEqual(['uno', 'uno y dos']);
    expect(store.pending()).toEqual([]);
  });
});

describe('papelera', () => {
  it('se tira sin conexión y se deshace sin que el servidor lo note', async () => {
    server.put('a', 'A');
    await full();
    server.online = false;
    await store.trash(['a']);
    expect(titles()).toEqual([]);
    expect(await store.untrash(['a'])).toEqual([]);
    expect(titles()).toEqual(['A']);
    expect(store.pending()).toEqual([]);
  });

  it('se deshace cuando no se sabe si llegó', async () => {
    server.put('a', 'A');
    await full();
    await store.trash(['a']);
    server.faults = ['after'];
    await up();
    expect(server.titles()).toEqual([]);
    await store.untrash(['a']);
    await up();
    expect(server.titles()).toEqual(['A']);
    expect(titles()).toEqual(['A']);
    expect(store.pending()).toEqual([]);
  });

  it('lo escrito mientras se tiraba también llega a la papelera', async () => {
    server.put('a', 'A', 'uno');
    await full();
    await store.trash(['a']);
    const trash = server.trash;
    server.trash = async (id, confirmed) => {
      await trash(id, confirmed);
      server.trash = trash;
      await store.save('a', { content: 'uno y dos' }, baseOf({ title: 'A', content: 'uno' }));
    };
    await up();
    await up();
    const texts = Array.from(server.rows.values()).map(row => row.content);
    expect(texts).toContain('uno y dos');
    expect(server.titles()).toEqual([]);
    expect(store.pending()).toEqual([]);
  });

  it('lo que otro aparato cambió mientras se tiraba queda en el historial', async () => {
    server.joins = true;
    server.put('a', 'Base');
    await full();
    await write('a', 'Teléfono');
    const update = server.update;
    server.update = async (id, change) => {
      server.update = update;
      const note = await update(id, change);
      await write('a', 'Teléfono 2');
      await store.learn({ ...server.put('a', 'Ordenador') });
      await store.trash(['a']);
      return note;
    };
    await up();
    const { history, is_deleted } = server.rows.get('a')!;
    expect(is_deleted).toBe(true);
    expect(history.map(text => text.title)).toEqual([
      'Base',
      'Teléfono',
      'Ordenador',
      'Teléfono 2',
    ]);
  });

  it('una nueva que el servidor no acepta se puede tirar', async () => {
    await write('n', 'Rechazada');
    server.faults = [400];
    await up();
    expect(store.pending()[0]?.error).toBeTruthy();
    await store.trash(['n']);
    server.faults = [400];
    await up();
    expect(store.pending()).toEqual([]);
  });

  it('una nota nueva y vacía no llega al servidor', async () => {
    await write('n', '');
    await store.trash(['n']);
    await up();
    expect(server.calls).toEqual([]);
  });

  it('una nota compartida vuelve y se pregunta', async () => {
    server.put('a', 'A');
    server.shared.add('a');
    await full();
    await store.trash(['a']);
    await up();
    expect(events.shared).toHaveBeenCalledWith('a');
    expect(titles()).toEqual(['A']);
    await store.trash(['a'], true);
    await up();
    expect(server.titles()).toEqual([]);
  });

  it('borrada en otro sitio con cambios aquí: sigue en una nota nueva', async () => {
    server.put('a', 'A');
    await full();
    server.rows.get('a')!.is_deleted = true;
    await write('a', 'A', 'mío');
    await full();
    expect(events.moved).toHaveBeenCalledWith('a', expect.any(String));
    expect(server.titles()).toEqual(['A']);
    expect(store.notes().map(note => note.content)).toEqual(['mío']);
    expect(store.pending()).toEqual([]);
  });
});

describe('bandeja', () => {
  const inbox = () =>
    store
      .notes()
      .filter(note => note.inbox)
      .map(note => note.title);

  it('lo recibido sin conexión se queda en la bandeja y sube a la del servidor', async () => {
    server.online = false;
    await store.capture('n', { title: 'Enlace', content: 'https://example.test' });
    // La misma captura entregada otra vez no la repite ni pisa lo que se haya escrito.
    await write('n', 'Enlace', 'https://example.test\nleer');
    await store.capture('n', { title: 'Enlace', content: 'https://example.test' });
    await restart();
    expect(inbox()).toEqual(['Enlace']);
    server.online = true;
    await up();
    expect(server.rows.get('n')).toMatchObject({ inbox: true });
    expect(server.text('n')).toBe('Enlace|https://example.test\nleer');
    expect(inbox()).toEqual(['Enlace']);
    expect(store.pending()).toEqual([]);
  });

  it('se ordena sin conexión, y la carpeta y la bandeja suben juntas', async () => {
    await store.capture('n', { title: 'Idea', content: '' });
    await up();
    server.online = false;
    await store.place(['n'], { inbox: false, folder: 'casa' });
    expect(inbox()).toEqual([]);
    await restart();
    server.online = true;
    await up();
    expect(server.folders).toEqual(['casa:n']);
    expect(server.rows.get('n')!.inbox).toBe(false);
    expect(store.pending()).toEqual([]);
  });

  it('ordenada antes de saber si se creó: el servidor también la saca', async () => {
    server.faults = ['after'];
    await store.capture('n', { title: 'Idea', content: '' });
    await up();
    await store.place(['n'], { inbox: false });
    await up();
    expect(server.rows.get('n')!.inbox).toBe(false);
    expect(inbox()).toEqual([]);
    expect(store.pending()).toEqual([]);
  });

  it.each([false, true])(
    'repetir la creación no deshace que otro aparato ya la ordenara (y la escribiera: %s)',
    async wrote => {
      server.faults = ['after'];
      await store.capture('n', { title: 'Idea', content: '' });
      await up();
      if (wrote) server.put('n', 'Idea', 'desde el ordenador');
      server.rows.get('n')!.inbox = false;
      await up();
      await full();
      expect(server.rows.get('n')!.inbox).toBe(false);
      expect(inbox()).toEqual([]);
      expect(store.pending()).toEqual([]);
    }
  );

  it('tampoco si la primera vez la mandó la versión anterior de la app', async () => {
    server.faults = ['after'];
    await store.capture('n', { title: 'Idea', content: '' });
    await up();
    // Aquella no apuntaba que ya había dicho lo de la bandeja.
    await store.update('n', ({ inboxSent: _, ...entry }) => entry);
    server.rows.get('n')!.inbox = false;
    await up();
    expect(server.rows.get('n')!.inbox).toBe(false);
    expect(store.pending()).toEqual([]);
  });

  it('una nota rápida a medio guardar vuelve a la bandeja', async () => {
    localStorage.setItem(
      'olympus.phone-last.ana.n',
      JSON.stringify({ id: 'n', fields: { title: '', content: 'pan' }, base: NEW, inbox: true })
    );
    await restart();
    expect(inbox()).toEqual(['']);
    await up();
    expect(server.rows.get('n')).toMatchObject({ content: 'pan', inbox: true });
    expect(server.calls).not.toContain('inbox');
  });

  it('deshacer mientras sube gana al cambio que va de camino', async () => {
    await store.capture('n', { title: 'Idea', content: '' });
    await up();
    await store.place(['n'], { inbox: false });
    const patch = server.inbox;
    let undone = false;
    server.inbox = async (id, value) => {
      const note = await patch(id, value);
      if (!undone) {
        undone = true;
        await store.place(['n'], { inbox: true });
      }
      return note;
    };
    await up();
    expect(server.rows.get('n')!.inbox).toBe(true);
    expect(inbox()).toEqual(['Idea']);
    expect(store.pending()).toEqual([]);
  });
});

describe('juntar', () => {
  const seen = (id: string) => ({
    title: store.note(id)!.title,
    content: store.note(id)!.content!,
  });
  const photo = (id: string) => ({ id, blob: new Blob(['foto'], { type: 'image/png' }) });
  beforeEach(async () => {
    server.put('a', 'Compra', 'pan');
    server.put('x', 'Tienda', 'abre pronto');
    await full();
  });

  it('el origen va a la papelera después que el texto y las fotos', async () => {
    expect(await store.join('x', 'a', seen('a'), '\nabre pronto', [photo('f')])).toBe(true);
    expect(store.note('x')).toBeUndefined();
    await restart();
    await up();
    expect(server.text('a')).toBe('Compra|pan\nabre pronto');
    expect(server.rows.get('a')!.images).toHaveLength(1);
    expect(server.rows.get('x')!.is_deleted).toBe(true);
    expect(server.calls.at(-1)).toBe('trash');
    expect(store.pending()).toEqual([]);
  });

  it.each([
    ['el texto', ['before']],
    ['la foto', [undefined, 422]],
  ] as const)('si no llega %s, el origen no se tira', async (_, faults) => {
    server.faults = [...faults];
    await store.join('x', 'a', seen('a'), '\nabre pronto', [photo('f')]);
    await up();
    expect(server.rows.get('x')!.is_deleted).toBe(false);
    expect(server.calls).not.toContain('trash');
  });

  it('si el destino ha cambiado, no se toca ninguna', async () => {
    const before = seen('a');
    await write('a', 'Compra', 'pan y leche');
    expect(await store.join('x', 'a', before, '\nabre pronto')).toBe(false);
    expect(store.note('x')).toBeDefined();
    expect(store.note('a')!.content).toBe('pan y leche');
  });

  it('si el destino se borró en otro sitio, lo suyo sube igual antes de tirar el origen', async () => {
    await store.join('x', 'a', seen('a'), '\nabre pronto');
    server.rows.delete('a');
    await up();
    await full();
    const texts = Array.from(server.rows.values()).filter(row => !row.is_deleted);
    expect(texts.map(row => row.content)).toEqual(['pan\nabre pronto']);
    expect(store.pending()).toEqual([]);
  });

  it.each(['borrarse', 'cambiar'] as const)(
    'juntada en otra ventana, sigue esperando al destino que acaba de %s en otro sitio',
    async what => {
      await write('a', 'Compra', 'leche');
      if (what === 'cambiar') await store.clash('a', server.put('a', 'Compra', 'huevos'));
      const other = await PhoneStore.open('ana');
      // Esta ventana aún no ha leído lo que acaba de hacer la otra.
      const reload = vi.spyOn(store, 'reload').mockResolvedValue();
      expect(await other.join('x', 'a', seen('a'), '\nabre pronto')).toBe(true);
      if (what === 'borrarse') await store.renew('a', 'b');
      else await store.choose('a', 'both', 'b');
      reload.mockRestore();
      expect(store.entry('x')).toMatchObject({
        trash: true,
        after: what === 'borrarse' ? ['b'] : ['a', 'b'],
      });
      other.close();
    }
  );

  it('al deshacer, el origen ya no espera a nadie', async () => {
    server.online = false;
    await store.join('x', 'a', seen('a'), '\nabre pronto');
    await store.untrash(['x']);
    expect(store.note('x')).toBeDefined();
    expect(store.entry('x')?.after).toBeUndefined();
  });
});

it('cerrar la app al saber que la nota ya existía no pierde lo escrito después', async () => {
  server.faults = ['after'];
  await write('n', 'Uno');
  await up();
  server.put('n', 'Ordenador');
  await write('n', 'Dos');
  vi.spyOn(store, 'clash').mockRejectedValueOnce(new Error('cerrada'));
  await up();
  await restart();
  await up();
  expect(titles()).toEqual(['Dos']);
  expect(store.entry('n')?.other?.title).toBe('Ordenador');
});

describe('fotos', () => {
  const ONE = '11111111-1111-4111-8111-111111111111';
  const TWO = '22222222-2222-4222-8222-222222222222';
  const photo = (id: string): SavedPhoto => ({ id, blob: new Blob([id], { type: 'image/png' }) });
  const saved = async () =>
    (await Promise.all([ONE, TWO].map(id => store.photo(id)))).filter(Boolean);
  const capture = (...ids: string[]) =>
    store.capture('n', { title: 'Foto', content: '' }, ids.map(photo));

  it('se ve antes de subir, sube en orden y deja de ocupar sitio aquí', async () => {
    server.online = false;
    await capture(ONE, TWO);
    await up();
    await restart();
    expect(store.note('n')!.images).toEqual([photoUrl(ONE), photoUrl(TWO)]);
    server.online = true;
    await up();
    const { images } = server.rows.get('n')!;
    expect(images).toHaveLength(2);
    expect(store.note('n')!.images).toEqual(images);
    expect(await saved()).toEqual([]);
    expect(store.pending()).toEqual([]);
  });

  it('una respuesta perdida al ponerla no la repite', async () => {
    server.faults = [undefined, undefined, 'after'];
    await capture(ONE);
    await up();
    expect(store.pending()).toHaveLength(1);
    await restart();
    await up();
    expect(server.calls.filter(call => call === 'upload')).toHaveLength(1);
    expect(server.rows.get('n')!.images).toHaveLength(1);
    expect(store.pending()).toEqual([]);
  });

  it('si caducó antes de ponerla, se sube otra vez', async () => {
    server.faults = [undefined, undefined, 'before'];
    await capture(ONE);
    await up();
    server.uploads.clear();
    await up();
    expect(server.rows.get('n')!.images).toHaveLength(1);
    expect(store.pending()).toEqual([]);
  });

  it('una que no llega a subir deja pasar lo escrito y la lista', async () => {
    await capture(ONE);
    await store.capture('m', { title: 'Texto', content: '' });
    server.put('otra', 'Del ordenador');
    const upload = server.uploadPhoto;
    server.uploadPhoto = () => Promise.reject(new Error('timeout'));
    await up();
    expect(server.titles()).toEqual(['Del ordenador', 'Foto', 'Texto']);
    expect(titles()).toEqual(['Del ordenador', 'Foto', 'Texto']);
    expect(sync.state.reachable).toBe(true);
    expect(store.pending()).toHaveLength(1);
    server.uploadPhoto = upload;
    await up();
    expect(store.pending()).toEqual([]);
  });

  it('con el almacén de imágenes caído no se da por perdida la conexión', async () => {
    server.faults = [undefined, { status: 503, code: 'ATTACHMENT_TEMPORARY' }];
    await capture(ONE);
    await up();
    expect(sync.state.reachable).toBe(true);
    expect(store.entry('n')).toMatchObject({ photos: [ONE] });
    expect(store.entry('n')!.error).toBeUndefined();
  });

  it('si el servidor no la acepta, se dice y la foto sigue aquí', async () => {
    server.faults = [undefined, { status: 415, code: 'ATTACHMENT_TYPE' }];
    await capture(ONE);
    await up();
    expect(store.entry('n')!.error).toBeTruthy();
    expect(await saved()).toHaveLength(1);
    // Al quitarla ya no queda nada que decir.
    await store.photoDone('n', ONE);
    await up();
    expect(store.pending()).toEqual([]);
    expect(await saved()).toEqual([]);
  });

  it('una nota tirada con su foto llega entera a la papelera', async () => {
    server.online = false;
    await capture(ONE);
    await store.trash(['n']);
    server.online = true;
    await up();
    expect(server.rows.get('n')).toMatchObject({ is_deleted: true });
    expect(server.rows.get('n')!.images).toHaveLength(1);
    expect(store.pending()).toEqual([]);
    expect(await saved()).toEqual([]);
  });

  it('si la nota se borró en otro sitio, la foto sigue en una nota nueva', async () => {
    server.put('n', 'Base');
    await full();
    server.online = false;
    await store.addPhotos('n', [photo(ONE)]);
    server.rows.delete('n');
    server.online = true;
    await up();
    expect(events.moved).toHaveBeenCalledTimes(1);
    const [row] = Array.from(server.rows.values());
    expect(row).toMatchObject({ title: 'Base' });
    expect(row.images).toHaveLength(1);
    expect(store.pending()).toEqual([]);
  });

  it('la copia de la versión anterior de la app conserva lo que había', async () => {
    sync.stop();
    store.close();
    await destroyDb('ana');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('olympus-ana', 1);
      request.onupgradeneeded = () =>
        ['notes', 'queue', 'kv', 'images'].forEach(name =>
          request.result.createObjectStore(name, name === 'kv' ? undefined : { keyPath: 'id' })
        );
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const at = Date.now();
    const base = { title: '', content: '', version: 0 };
    const entry = { id: 'v', title: 'Vieja', content: '', create: true, base, sent: [] };
    await ask(
      db
        .transaction('queue', 'readwrite')
        .objectStore('queue')
        .put({ ...entry, since: at, changed: at })
    );
    db.close();
    await start();
    expect(titles()).toEqual(['Vieja']);
    await capture(ONE);
    await up();
    expect(server.titles()).toEqual(['Foto', 'Vieja']);
    expect(server.rows.get('n')!.images).toHaveLength(1);
  });
});

describe('bajar', () => {
  it('trae lo nuevo y quita lo borrado', async () => {
    server.put('a', 'A');
    server.put('b', 'B');
    await full();
    server.put('a', 'A2');
    server.rows.delete('b');
    await full();
    expect(titles()).toEqual(['A2']);
  });

  it('no pisa lo que cambia aquí mientras llega la lista', async () => {
    server.put('a', 'A');
    await full();
    const list = server.list;
    server.list = async () => {
      const notes = await list();
      await write('a', 'Mío');
      await write('n', 'Nueva');
      return notes;
    };
    await store.pull(server.list);
    expect(titles()).toEqual(['Mío', 'Nueva']);
  });

  it('tirada en otro sitio con ella abierta: sigue hasta cerrarla y lo escrito no se pierde', async () => {
    server.put('a', 'Abierta');
    server.put('b', 'Leída');
    await full();
    vi.mocked(events.inUse).mockReturnValue(true);
    server.rows.get('a')!.is_deleted = true;
    server.rows.get('b')!.is_deleted = true;
    await full();
    expect(titles()).toEqual(['Abierta', 'Leída']);
    await write('a', 'Abierta', 'escrito después');
    await up();
    expect(events.moved).toHaveBeenCalledWith('a', expect.any(String));
    vi.mocked(events.inUse).mockReturnValue(false);
    await full();
    expect(store.notes()).toMatchObject([{ title: 'Abierta', content: 'escrito después' }]);
  });

  describe('con otra ventana', () => {
    let second: PhoneStore;
    beforeEach(async () => {
      server.put('a', 'A');
      server.put('b', 'B');
      await full();
      second = await PhoneStore.open('ana');
    });
    afterEach(() => second.close());

    it('no pisa lo que guarda la otra mientras llega la lista', async () => {
      await store.pull(async () => {
        const notes = await server.list();
        await second.learn({ id: 'a', is_pinned: true });
        await second.forget(['b']);
        return notes;
      });
      expect(store.notes()).toMatchObject([{ id: 'a', is_pinned: true }]);
      await second.reload();
      expect(second.notes()).toMatchObject([{ id: 'a', is_pinned: true }]);
    });

    it('si la otra quita una nota abierta aquí, sigue hasta cerrarla', async () => {
      vi.mocked(events.inUse).mockImplementation(id => id === 'a');
      const without = async () => [];
      await second.pull(without);
      expect(second.notes()).toEqual([]);
      await store.reload();
      expect(titles()).toEqual(['A']);
      await store.pull(without);
      expect(titles()).toEqual(['A']);
      vi.mocked(events.inUse).mockReturnValue(false);
      await store.pull(without);
      expect(titles()).toEqual([]);
    });

    it('si se tira en la otra, aquí se cierra aunque esté abierta', async () => {
      vi.mocked(events.inUse).mockReturnValue(true);
      await second.trash(['a']);
      await store.reload();
      expect(titles()).toEqual(['B']);
    });
  });
});

/** Números al azar pero siempre los mismos: un fallo se puede repetir. */
function dice(seed: number) {
  let state = seed;
  return (sides: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * sides);
  };
}

describe('con la red fallando al azar', () => {
  it.each(Array.from({ length: 200 }, (_, seed) => seed + 1))(
    'no pierde ni duplica nada (%i)',
    async seed => {
      const roll = dice(seed * 7919);
      // Lo último escrito aquí en cada nota: lo anterior lo ha sustituido la propia persona.
      const last = new Map<string, string>();
      const ids = ['a', 'b'];
      ids.forEach(id => server.put(id, id));
      await full();
      for (let turn = 0; turn < 30; turn += 1) {
        const id = ids[roll(ids.length)];
        const text = 't' + turn;
        const action = roll(9);
        if (action <= 2) {
          if (store.note(id)) {
            await write(id, text);
            last.set(id, text);
          }
        } else if (action === 3) {
          ids.push('n' + turn);
          await write('n' + turn, text);
          last.set('n' + turn, text);
        } else if (action === 4) {
          if (server.rows.get(id) && !server.rows.get(id)!.is_deleted) {
            if (roll(4)) server.put(id, text);
            else server.rows.get(id)!.is_deleted = true;
          }
        } else if (action === 5) {
          await store.trash([id]);
          if (roll(2)) await store.untrash([id]);
        } else if (action === 6) await restart();
        else {
          server.faults = Array.from(
            { length: 4 },
            () => [undefined, undefined, 'before' as const, 'after' as const, 503][roll(5)]
          );
          await sync.request({ pull: !!roll(2) });
        }
        const clash = store.pending().find(entry => entry.other);
        if (clash && roll(2))
          await store.choose(clash.id, (['both', 'mine', 'other'] as const)[roll(3)]);
      }
      server.faults = [];
      for (let round = 0; round < 4; round += 1) {
        await full();
        for (const entry of store.pending()) if (entry.other) await store.choose(entry.id, 'both');
      }
      expect(store.pending()).toEqual([]);
      const rows = Array.from(server.rows.values());
      expect(titles()).toEqual(server.titles());
      expect(new Set(server.titles()).size).toBe(server.titles().length);
      const kept = new Set(rows.flatMap(row => row.history.map(text => text.title)));
      expect(Array.from(last.values()).filter(text => !kept.has(text))).toEqual([]);
    }
  );
});

it('vuelve a haber conexión con la primera respuesta, y recuerda de cuándo es la copia', async () => {
  server.put('a', 'Base');
  await full();
  expect(store.pulledAt).toBeGreaterThan(0);
  const pulled = store.pulledAt;
  await restart();
  expect(store.pulledAt).toBe(pulled);
  server.online = false;
  await write('a', 'Uno');
  await up();
  expect(sync.state.reachable).toBe(false);
  server.online = true;
  const seen: string[] = [];
  sync.subscribe(() => seen.push(`${sync.state.reachable} ${store.pending().length}`));
  await up();
  // Lo dice antes de haber terminado de subir.
  expect(seen).toContain('true 1');
  expect(store.pending()).toHaveLength(0);
});

it('si el iPhone no deja usar la sesión, no lo confunde con quedarse sin conexión', async () => {
  const locked = Object.assign(new Error('No'), { code: 'KEYCHAIN' });
  const read = vi.spyOn(server, 'list').mockRejectedValue(locked);
  await full();
  expect(sync.state).toMatchObject({ reachable: false, locked: true });
  read.mockRejectedValue(new Error('Network Error'));
  await full();
  expect(sync.state).toMatchObject({ reachable: false, locked: false });
  // También si se sabe por otra petición mientras tanto.
  sync.lost(true);
  expect(sync.state).toMatchObject({ reachable: false, locked: true });
  // Si el servidor contesta, aunque sea que ha fallado, la sesión ya se pudo usar.
  read.mockRejectedValue(Object.assign(new Error('No'), { response: { status: 500, data: {} } }));
  await full();
  expect(sync.state.locked).toBe(false);
  read.mockRestore();
  await full();
  expect(sync.state).toMatchObject({ reachable: true, locked: false });
});
