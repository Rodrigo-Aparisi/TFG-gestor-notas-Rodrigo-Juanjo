import { act, renderHook } from '@testing-library/react';
import { useNoteView } from '../useNoteView';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('empieza en tablero y el aparato recuerda la lista', () => {
  const { result } = renderHook(() => useNoteView());
  expect(result.current[0]).toBe('board');
  act(() => result.current[1]('list'));
  expect(result.current[0]).toBe('list');
  expect(renderHook(() => useNoteView()).result.current[0]).toBe('list');
});

it('un valor guardado que no conoce es tablero', () => {
  localStorage.setItem('notesView', 'mosaico');
  expect(renderHook(() => useNoteView()).result.current[0]).toBe('board');
});

it('con el almacenamiento bloqueado también se puede cambiar', () => {
  const blocked = () => {
    throw new Error('bloqueado');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  const { result } = renderHook(() => useNoteView());
  expect(result.current[0]).toBe('board');
  act(() => result.current[1]('list'));
  expect(result.current[0]).toBe('list');
});
