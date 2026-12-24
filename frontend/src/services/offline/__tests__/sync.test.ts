import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { destroyDb } from '../db';
import { baseOf, PhoneStore } from '../store';
import { Sync, type SyncEvents } from '../sync';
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
  events = { moved: vi.fn(), shared: vi.fn(), folderFailed: vi.fn(), placed: vi.fn() };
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
