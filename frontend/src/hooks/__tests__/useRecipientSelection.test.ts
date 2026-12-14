import { act, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, jest } from '@jest/globals';
import { useRecipientSelection } from '../useRecipientSelection';
type Answer = { users: { id: string; username: string }[] };
const ana = { id: 'a', username: 'Ana' };
const mockSearch = jest.fn(
  async (_q: string, _signal?: AbortSignal): Promise<Answer> => ({ users: [ana] })
);
const mockGroup = jest.fn(async (_g: string, q: string, signal?: AbortSignal) =>
  mockSearch(q, signal)
);
jest.mock('../../services/api', () => ({
  noteService: {
    searchUsers: (q: string, s?: AbortSignal) => mockSearch(q, s),
    searchGroupUsers: (g: string, q: string, s?: AbortSignal) => mockGroup(g, q, s),
  },
}));
beforeEach(() => {
  jest.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue({ users: [ana] });
  mockGroup
    .mockReset()
    .mockImplementation(async (_g: string, q: string, signal?: AbortSignal) =>
      mockSearch(q, signal)
    );
});
afterEach(() => {
  jest.useRealTimers();
});
const tick = async (ms = 350) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};
it('espera entrada válida y 350 ms antes de buscar', async () => {
  const { result } = renderHook(() => useRecipientSelection());
  act(() => result.current.change('Ana'));
  await tick(349);
  expect(mockSearch).not.toHaveBeenCalled();
  await tick(1);
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(result.current.selected).toBeNull();
  expect(result.current.candidate).toEqual(ana);
});
it('no consulta entradas cortas, comodines o correo', async () => {
  const { result } = renderHook(() => useRecipientSelection());
  for (const text of ['a', 'ab', '%', 'a@example.test']) {
    act(() => result.current.change(text));
    await tick();
  }
  expect(mockSearch).not.toHaveBeenCalled();
});
it('seleccionar confirma id y editar lo invalida inmediatamente', async () => {
  const { result } = renderHook(() => useRecipientSelection());
  act(() => result.current.change('Ana'));
  await tick();
  act(() => result.current.select());
  expect(result.current.selected).toEqual(ana);
  act(() => result.current.change('Bea'));
  expect(result.current.selected).toBeNull();
});
it('aborta la anterior y descarta su éxito tardío', async () => {
  let finish: (value: Answer) => void = () => {};
  mockSearch.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const { result } = renderHook(() => useRecipientSelection());
  act(() => result.current.change('Ana'));
  await tick();
  const signal = mockSearch.mock.calls[0][1]!;
  act(() => result.current.change('Bea'));
  expect(signal.aborted).toBe(true);
  mockSearch.mockResolvedValueOnce({ users: [{ id: 'b', username: 'Bea' }] });
  await tick();
  await act(async () => finish({ users: [ana] }));
  expect(result.current.candidate?.id).toBe('b');
});
it('desmontar aborta y no consume una respuesta tardía', async () => {
  let finish: (value: Answer) => void = () => {};
  mockSearch.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const { result, unmount } = renderHook(() => useRecipientSelection());
  act(() => result.current.change('Ana'));
  await tick();
  const signal = mockSearch.mock.calls[0][1]!;
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ users: [ana] }));
  expect(result.current.selected).toBeNull();
});
it('cambiar de grupo borra selección y cambia el ámbito de búsqueda', async () => {
  const { result, rerender } = renderHook(({ group }) => useRecipientSelection(group), {
    initialProps: { group: 'g1' },
  });
  act(() => result.current.change('Ana'));
  await tick();
  act(() => result.current.select());
  rerender({ group: 'g2' });
  expect(result.current.selected).toBeNull();
  act(() => result.current.change('Ana'));
  await tick();
  expect(mockGroup.mock.calls.map(c => c[0])).toEqual(['g1', 'g2']);
});
it('repetir el texto exacto reutiliza solo la última respuesta del ámbito', async () => {
  const { result } = renderHook(() => useRecipientSelection());
  act(() => result.current.change('Ana'));
  await tick();
  act(() => result.current.change(''));
  await tick();
  act(() => result.current.change('Ana'));
  await tick();
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(result.current.selected).toBeNull();
});
it('un fallo o 429 no reintenta ni confirma destinatario', async () => {
  mockSearch.mockRejectedValueOnce({ response: { status: 429 }, message: 'SEÑUELO' });
  const { result } = renderHook(() => useRecipientSelection());
  act(() => result.current.change('Ana'));
  await tick();
  await tick(10000);
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(result.current.selected).toBeNull();
  expect(result.current.error).toBe('No se pudo buscar. Inténtalo más tarde.');
});
