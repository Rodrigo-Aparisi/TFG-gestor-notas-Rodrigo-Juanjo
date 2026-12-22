import { act, renderHook } from '@testing-library/react';
import { useNoteDrafts } from '../useNoteDrafts';
import { draftStore } from '../../services/draftStore';

const note = { id: 'n', title: 'Título', content: 'Texto', version: 1 };
beforeEach(() => {
  draftStore.clear();
  draftStore.activate('cuenta');
});
const mount = (
  save = vi.fn(async (_id: string, fields: Partial<typeof note>, version?: number) => ({
    ...note,
    ...fields,
    version: (version ?? 0) + 1,
  }))
) => ({ ...renderHook(() => useNoteDrafts(save)), save });

it('sin cambios no guarda y solo envía el campo cambiado con la versión de partida', async () => {
  const { result, save } = mount();
  await act(() => result.current.commit(note));
  expect(save).not.toHaveBeenCalled();
  act(() => result.current.setField(note, 'title', 'Nuevo'));
  await act(() => result.current.commit({ ...note, version: 8 }));
  expect(save).toHaveBeenCalledExactlyOnceWith('n', { title: 'Nuevo' }, 1);
});

it('dos guardados van en fila y escribir durante el primero no se pierde', async () => {
  let resolve!: (value: typeof note) => void;
  const save = vi.fn(async (_id: string, fields: Partial<typeof note>, version?: number) => ({
    ...note,
    ...fields,
    version: (version ?? 0) + 1,
  }));
  save.mockImplementationOnce(
    () =>
      new Promise(done => {
        resolve = done;
      })
  );
  const { result } = mount(save);
  act(() => result.current.setField(note, 'title', 'Nuevo'));
  let first!: Promise<void>, second!: Promise<void>;
  await act(async () => {
    first = result.current.commit(note);
    await Promise.resolve();
  });
  act(() => result.current.setField(note, 'content', 'Durante'));
  act(() => {
    second = result.current.commit(note);
  });
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => {
    resolve({ ...note, title: 'Nuevo', version: 2 });
    await first;
    await second;
  });
  expect(save).toHaveBeenLastCalledWith('n', { content: 'Durante' }, 2);
  expect(result.current.valueOf(note, 'content')).toBe('Durante');
});

it('un fallo conserva el texto, sobrevive al desmontaje y permite reintentar', async () => {
  const { result, save, unmount } = mount();
  save.mockRejectedValueOnce(new Error('Fallo'));
  act(() => result.current.setField(note, 'content', 'Sin perder'));
  await act(() => result.current.commit(note));
  expect(result.current.state(note.id)).toBe('error');
  unmount();
  const next = mount(save);
  expect(next.result.current.valueOf(note, 'content')).toBe('Sin perder');
  await act(() => next.result.current.retry(note));
  expect(next.result.current.state(note.id)).toBe('saved');
});

it('después de guardar se ve un cambio ajeno', async () => {
  const { result } = mount();
  act(() => result.current.setField(note, 'title', 'Mío'));
  await act(() => result.current.commit(note));
  expect(result.current.valueOf({ ...note, title: 'Ajeno', version: 3 }, 'title')).toBe('Ajeno');
});

it.each(['mía', 'otra'])('el conflicto conserva lo mío hasta elegir %s', async choice => {
  const { result, save } = mount();
  const other = { ...note, title: 'Ajena', version: 7 };
  save.mockRejectedValueOnce({
    response: { status: 409, data: { error: { code: 'NOTE_CONFLICT' }, note: other } },
  });
  act(() => result.current.setField(note, 'title', 'Mía'));
  await act(() => result.current.commit(note));
  expect(result.current.state(note.id)).toBe('conflict');
  expect(result.current.valueOf(note, 'title')).toBe('Mía');
  expect(result.current.other(note.id)).toEqual(other);
  if (choice === 'mía') {
    await act(() => result.current.useMine(note));
    expect(save).toHaveBeenLastCalledWith('n', { title: 'Mía' }, 7);
  } else {
    act(() => result.current.takeOther(note));
    expect(result.current.valueOf(note, 'title')).toBe('Ajena');
    expect(save).toHaveBeenCalledTimes(1);
  }
});

it('el título vacío permanece y el contenido sí se guarda', async () => {
  const { result, save } = mount();
  act(() => {
    result.current.setField(note, 'title', '');
    result.current.setField(note, 'content', 'Contenido');
  });
  await act(() => result.current.commit(note));
  expect(result.current.valueOf(note, 'title')).toBe('');
  expect(save).toHaveBeenCalledWith('n', { content: 'Contenido' }, 1);
  expect(result.current.message(note.id)).toBe('El título no puede estar vacío');
});

it('caducar y volver a entrar conserva la versión; otra cuenta nunca ve el texto', async () => {
  const { result, save } = mount();
  act(() => result.current.setField(note, 'content', 'Privado'));
  act(() => draftStore.suspend());
  expect(result.current.valueOf(note, 'content')).toBe('Texto');
  act(() => draftStore.activate('cuenta'));
  expect(result.current.state(note.id)).toBe('error');
  expect(result.current.valueOf(note, 'content')).toBe('Privado');
  await act(() => result.current.retry({ ...note, version: 9 }));
  expect(save).toHaveBeenCalledWith('n', { content: 'Privado' }, 1);
  act(() => {
    result.current.setField(note, 'content', 'Secreto');
    draftStore.activate('otra');
  });
  expect(result.current.valueOf(note, 'content')).toBe('Texto');
  expect(draftStore.hasPending()).toBe(false);
});

it('beforeunload solo avisa con texto pendiente y no persiste el texto', () => {
  const local = vi.spyOn(Storage.prototype, 'setItem');
  const { result } = mount();
  const before = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(before);
  expect(before.defaultPrevented).toBe(false);
  act(() => result.current.setField(note, 'content', 'Privado'));
  const pending = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(pending);
  expect(pending.defaultPrevented).toBe(true);
  expect(local).not.toHaveBeenCalled();
  local.mockRestore();
});

it('una respuesta de la sesión anterior no borra el borrador', async () => {
  let resolve!: (value: typeof note) => void;
  const { result } = mount(
    vi.fn(
      () =>
        new Promise<typeof note>(done => {
          resolve = done;
        })
    )
  );
  act(() => result.current.setField(note, 'content', 'Pendiente'));
  let flight!: Promise<void>;
  await act(async () => {
    flight = result.current.commit(note);
    await Promise.resolve();
  });
  act(() => {
    draftStore.suspend();
    draftStore.activate('cuenta');
  });
  await act(async () => {
    resolve({ ...note, content: 'Pendiente', version: 2 });
    await flight;
  });
  expect(result.current.state(note.id)).toBe('error');
  expect(draftStore.hasPending()).toBe(true);
});
