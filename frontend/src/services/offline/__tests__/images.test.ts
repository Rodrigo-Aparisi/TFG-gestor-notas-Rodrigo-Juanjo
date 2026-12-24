import 'fake-indexeddb/auto';
import { Blob as DiskBlob } from 'node:buffer';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Note } from '../../../types';
import { destroyDb } from '../db';
import { ImageKeeper } from '../images';
import { PhoneStore } from '../store';

vi.mock('../../mediaRecovery', () => ({ recoverMedia: vi.fn().mockResolvedValue(false) }));

const DAY = 24 * 60 * 60 * 1000;
const url = (name: string) => `/api/media/notes/${name}`;
const note = (id: string, days: number, images: string[]) =>
  ({
    id,
    user_id: 'ana',
    title: id,
    content: '',
    version: 1,
    images: images.map(url),
    updated_at: new Date(Date.now() - days * DAY).toISOString(),
  }) as unknown as Note;

let store: PhoneStore;
let online: boolean;
const asked = vi.fn();
const kept = async () => Array.from((await store.images()).keys()).sort();

beforeEach(async () => {
  online = true;
  vi.stubGlobal('fetch', async (address: string) => {
    asked(address);
    if (!online) throw new TypeError('sin red');
    return {
      ok: true,
      status: 200,
      blob: async () => new DiskBlob(['x'.repeat(10)], { type: 'image/png' }),
    };
  });
  store = await PhoneStore.open('ana');
});
afterEach(async () => {
  store.close();
  vi.unstubAllGlobals();
  await destroyDb('ana');
});

test('guarda las de las notas recientes o abiertas, y quita las que ya no hacen falta', async () => {
  const keeper = new ImageKeeper(store, () => true);
  await store.pull(async () => [
    note('hoy', 0, ['a']),
    note('vieja', 90, ['b']),
    note('otra', 90, ['c']),
  ]);
  await keeper.opened('vieja');
  await keeper.run();
  expect(await kept()).toEqual([url('a'), url('b')]);
  await keeper.run();
  expect(asked).toHaveBeenCalledTimes(2);

  await store.pull(async () => [note('vieja', 90, ['b'])]);
  await keeper.run();
  expect(await kept()).toEqual([url('b')]);
});

test('si no caben todas, se quedan las de las notas más recientes', async () => {
  const keeper = new ImageKeeper(store, () => true, 25);
  await store.pull(async () => [
    note('uno', 1, ['a']),
    note('dos', 2, ['b']),
    note('tres', 3, ['c']),
  ]);
  await keeper.run();
  expect(await kept()).toEqual([url('a'), url('b')]);
  await store.pull(async () => [
    note('cero', 0, ['z']),
    note('uno', 1, ['a']),
    note('dos', 2, ['b']),
  ]);
  await keeper.run();
  expect(await kept()).toEqual([url('a'), url('z')]);
});

test('sin conexión no borra nada de lo guardado, y apagado lo quita todo', async () => {
  let wanted = true;
  const keeper = new ImageKeeper(store, () => wanted);
  await store.pull(async () => [note('uno', 1, ['a'])]);
  await keeper.run();
  online = false;
  await store.pull(async () => [note('nueva', 0, ['n']), note('uno', 1, ['a'])]);
  await keeper.run();
  expect(await kept()).toEqual([url('a')]);
  wanted = false;
  await keeper.run();
  expect(await kept()).toEqual([]);
});
