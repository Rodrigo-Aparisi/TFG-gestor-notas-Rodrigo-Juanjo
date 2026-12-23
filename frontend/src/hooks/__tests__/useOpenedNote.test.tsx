import { renderHook } from '@testing-library/react';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newNoteId } from '../../services/draftStore';
import { useOpenedNote } from '../useOpenedNote';

const close = vi.fn();
const rename = vi.fn();
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  close.mockReset();
  rename.mockReset();
  error = vi.spyOn(toast, 'error').mockReturnValue('');
});
afterEach(() => vi.restoreAllMocks());

const setup = (id: string | null, first: { ids: string[]; ready: boolean }, real = id) =>
  renderHook(
    ({ ids, ready }) =>
      useOpenedNote({
        openNote: { id, key: id, open: vi.fn(), create: vi.fn(), close, rename },
        idOf: () => real!,
        notes: ids.map(row => ({ id: row })),
        blank: row => ({ id: row }),
        ready,
        elsewhere: row => row === 'ajena',
      }),
    { initialProps: first }
  );

it('un enlace a una nota que ya no está avisa y se cierra, pero espera a las listas', () => {
  const { rerender } = setup('n', { ids: [], ready: false });
  expect(close).not.toHaveBeenCalled();
  rerender({ ids: [], ready: true });
  expect(error).toHaveBeenCalledExactlyOnceWith('Esta nota ya no está disponible');
  expect(close).toHaveBeenCalled();
});

it('si se borra estando abierta, se cierra sin avisar', () => {
  const { result, rerender } = setup('n', { ids: ['n'], ready: true });
  expect(result.current).toEqual({ id: 'n' });
  rerender({ ids: [], ready: true });
  expect(close).toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});

it('una nota de otra lista no se da por perdida', () => {
  const { result } = setup('ajena', { ids: [], ready: true });
  expect(result.current).toBeUndefined();
  expect(close).not.toHaveBeenCalled();
});

it('una nota nueva empieza en blanco y al crearse la dirección toma su id', () => {
  const fresh = newNoteId();
  expect(setup(fresh, { ids: [], ready: true }).result.current).toEqual({ id: fresh });
  setup(fresh, { ids: ['n'], ready: true }, 'n');
  expect(rename).toHaveBeenCalledExactlyOnceWith(fresh, 'n');
  expect(close).not.toHaveBeenCalled();
});

it('la nota recién creada sigue abierta aunque la lista tarde en traerla', () => {
  const fresh = newNoteId();
  const { result, rerender } = setup(fresh, { ids: [], ready: true }, 'n');
  expect(result.current).toEqual({ id: fresh });
  expect(close).not.toHaveBeenCalled();
  expect(rename).not.toHaveBeenCalled();
  rerender({ ids: ['n'], ready: true });
  expect(result.current).toEqual({ id: 'n' });
  expect(rename).toHaveBeenCalledExactlyOnceWith(fresh, 'n');
});
