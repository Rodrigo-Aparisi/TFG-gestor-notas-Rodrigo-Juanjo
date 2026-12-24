import toast from 'react-hot-toast';
import type { Note } from '../../types';
import * as capture from '../capture';
import { shared } from '../shared';
import { fakeCaches, share } from './fakeCaches';

const receive = vi.spyOn(capture, 'receive');
const made = (id: string) => [{ id } as Note];
const ids = async () => (await shared.list()).map(record => record.id);
const failure = (status: number) => Object.assign(new Error('No'), { response: { status } });

beforeEach(() => {
  vi.stubGlobal('caches', fakeCaches());
  receive.mockReset().mockImplementation(async ({ id }) => made(id!));
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('lo que otra app comparte', () => {
  it('se guarda con su texto y sus fotos, y entonces deja de esperar', async () => {
    await share('a', { title: 'Pan', url: 'https://pan.es', photos: [new Blob(['f'])] });
    await share('ab', { text: 'otra' });
    expect(await shared.save('a', 'ana')).toEqual(made('a'));
    const [{ files, ...rest }] = receive.mock.calls[0];
    expect(rest).toEqual({ id: 'a', title: 'Pan', text: '', url: 'https://pan.es' });
    expect(files).toHaveLength(1);
    expect(await ids()).toEqual(['ab']);
    expect(await shared.save('a', 'ana')).toBeUndefined();
  });

  it('dos intentos a la vez son el mismo', async () => {
    await share('a', { text: 'pan' });
    await Promise.all([shared.save('a', 'ana'), shared.save('a', 'ana')]);
    expect(receive).toHaveBeenCalledTimes(1);
  });

  it('si falla sigue esperando, y solo para quien lo compartió', async () => {
    await share('a', { text: 'pan' });
    receive.mockRejectedValueOnce(failure(503));
    await expect(shared.save('a', 'ana')).rejects.toThrow();
    expect(await shared.save('a', 'luis')).toBeUndefined();
    expect(await shared.drain('luis')).toBe(0);
    expect(await shared.drain('ana')).toBe(1);
    expect(await ids()).toEqual([]);
  });

  it('lo que nadie aceptó no se guarda solo, y al día se borra', async () => {
    await share('nuevo', { text: 'pan' });
    await share('viejo', { text: 'pan', at: Date.now() - 25 * 60 * 60_000 });
    expect(await shared.drain('ana')).toBe(0);
    expect(await ids()).toEqual(['nuevo']);
    await shared.accept('nuevo');
    expect(await shared.drain('ana')).toBe(1);
  });

  it('compartido con la sesión caducada, espera a quien la tenía', async () => {
    shared.activate('ana');
    await share('a', { text: 'pan' });
    await shared.accept('a');
    expect(await shared.drain('luis')).toBe(0);
    expect(await shared.waiting('luis')).toEqual([]);
    expect(await shared.waiting('ana')).toHaveLength(1);
    expect(await shared.drain('ana')).toBe(1);
  });

  it('si la foto no sirve pero traía texto, el texto se guarda', async () => {
    const told = vi.spyOn(toast, 'error').mockReturnValue('');
    told.mockClear();
    await share('a', { text: 'pan', photos: [new Blob(['f'])], accepted: true });
    const bad = new capture.PhotoError('La foto pesa demasiado');
    // Sin red a mitad: sigue esperando, con su texto.
    receive.mockRejectedValueOnce(bad).mockRejectedValueOnce(failure(503));
    expect(await shared.drain('ana')).toBe(0);
    expect(await ids()).toEqual(['a']);
    expect(told).not.toHaveBeenCalled();
    receive.mockRejectedValueOnce(bad);
    expect(await shared.drain('ana')).toBe(1);
    expect(receive).toHaveBeenLastCalledWith({ id: 'a', title: '', text: 'pan', url: '' });
    expect(told.mock.calls).toEqual([[expect.stringMatching(/Se ha guardado lo demás/)]]);
    expect(await ids()).toEqual([]);
  });

  it('no toca lo que se está viendo en la pantalla', async () => {
    await share('a', { text: 'pan', accepted: true });
    window.history.replaceState(null, '', '/capture?id=a');
    expect(await shared.drain('ana')).toBe(0);
    expect(receive).not.toHaveBeenCalled();
  });

  it('una foto que no sirve se quita y se dice; otro rechazo se dice una vez y se conserva', async () => {
    const told = vi.spyOn(toast, 'error').mockReturnValue('');
    await share('foto', { accepted: true });
    receive.mockRejectedValueOnce(new capture.PhotoError('La foto pesa demasiado'));
    await shared.drain('ana');
    expect(told.mock.calls[0][0]).toMatch(/pesa demasiado.*sigue en tu galería/);
    expect(await ids()).toEqual([]);
    await share('mal', { accepted: true });
    receive.mockRejectedValue(failure(400));
    await shared.drain('ana');
    await shared.drain('ana');
    expect(told).toHaveBeenCalledTimes(2);
    expect(await ids()).toEqual(['mal']);
  });

  it('mirar si hay algo no deja una caché vacía en el teléfono', async () => {
    await shared.drain('ana');
    await shared.accept('x');
    await shared.drop('x');
    expect(await shared.read('x', 'ana')).toBeUndefined();
    expect(await caches.has('olympus-shared')).toBe(false);
  });
});
