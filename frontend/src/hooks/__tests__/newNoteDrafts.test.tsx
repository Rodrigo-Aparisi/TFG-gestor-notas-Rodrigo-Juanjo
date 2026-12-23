import { act, renderHook } from '@testing-library/react';
import { useNoteDrafts } from '../useNoteDrafts';
import { draftStore, newNoteId } from '../../services/draftStore';

type Row = { id: string; title: string; content: string; version?: number };
let blank: Row;
beforeEach(() => {
  draftStore.clear();
  draftStore.activate('cuenta');
  blank = { id: newNoteId(), title: '', content: '' };
});

/** Un servidor de mentira: crear queda en espera hasta llamar a `answer`. */
const mount = ({ wait = false } = {}) => {
  let answer = () => {};
  let fail = (_error: Error) => {};
  const save = vi.fn(async (id: string, fields: Partial<Row>, version?: number): Promise<Row> => {
    if (id !== blank.id) return { ...blank, ...fields, id, version: (version ?? 0) + 1 };
    if (wait)
      await new Promise<void>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
    return { ...blank, ...fields, id: 'real', version: 1 };
  });
  const trash = vi.fn(async (_id: string) => {});
  const hasImages = vi.fn((_id: string) => false);
  const view = renderHook(() => useNoteDrafts(save));
  const type = (content: string) =>
    act(() => view.result.current.setField(blank, 'content', content));
  const close = () => view.result.current.close(blank, { trash, hasImages });
  return {
    ...view,
    save,
    trash,
    hasImages,
    type,
    close,
    answer: () => answer(),
    fail: () => fail(new Error('Fallo')),
  };
};
const start = async (run: () => Promise<unknown>) => {
  let flight!: Promise<unknown>;
  await act(async () => {
    flight = run();
    await Promise.resolve();
    await Promise.resolve();
  });
  return { done: flight };
};

it('el primer guardado crea la nota y los siguientes la actualizan con su id', async () => {
  const { result, save, type } = mount();
  type('Uno');
  await act(() => result.current.commit(blank));
  expect(save).toHaveBeenLastCalledWith(blank.id, { content: 'Uno' }, undefined);
  expect(result.current.idOf(blank.id)).toBe('real');
  type('Uno y dos');
  await act(() => result.current.commit(blank));
  expect(save).toHaveBeenLastCalledWith('real', { content: 'Uno y dos' }, 1);
  expect(save).toHaveBeenCalledTimes(2);
});

it('lo escrito mientras se crea no se pierde ni crea otra nota', async () => {
  const { result, save, type, answer } = mount({ wait: true });
  type('Uno');
  const first = await start(() => result.current.commit(blank));
  type('Uno y dos');
  const second = await start(() => result.current.commit(blank));
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => {
    answer();
    await first.done;
    await second.done;
  });
  expect(save).toHaveBeenLastCalledWith('real', { content: 'Uno y dos' }, 1);
  expect(save).toHaveBeenCalledTimes(2);
  expect(draftStore.get('notes:real')?.base.content).toBe('Uno y dos');
  expect(result.current.valueOf(blank, 'content')).toBe('Uno y dos');
});

it('al pasar al id real la nota abierta sigue contando como a la vista', async () => {
  const { result, type } = mount();
  const unmount = draftStore.mountCard(`notes:${blank.id}`);
  type('Uno');
  await act(() => result.current.commit(blank));
  expect(draftStore.isCardMounted('notes:real')).toBe(true);
  act(() => unmount());
  expect(draftStore.isCardMounted('notes:real')).toBe(false);
});

it('cerrar una nota nueva sin escribir nada no llama al servidor', async () => {
  const { save, trash, type, close } = mount();
  type('   ');
  await act(close);
  expect(save).not.toHaveBeenCalled();
  expect(trash).not.toHaveBeenCalled();
  expect(draftStore.hasPending()).toBe(false);
});

it('cerrar mientras se crea guarda lo último', async () => {
  const { result, save, trash, type, close, answer } = mount({ wait: true });
  type('Uno');
  await start(() => result.current.commit(blank));
  type('Uno y dos');
  const closing = await start(close);
  expect(draftStore.hasPending()).toBe(true);
  await act(async () => {
    answer();
    await closing.done;
  });
  expect(save).toHaveBeenLastCalledWith('real', { content: 'Uno y dos' }, 1);
  expect(trash).not.toHaveBeenCalled();
  expect(draftStore.hasPending()).toBe(false);
});

it('vaciar y cerrar mientras se crea manda la nota creada a la papelera', async () => {
  const { result, save, trash, type, close, answer } = mount({ wait: true });
  type('Uno');
  await start(() => result.current.commit(blank));
  type('');
  const closing = await start(close);
  await act(async () => {
    answer();
    await closing.done;
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(trash).toHaveBeenCalledExactlyOnceWith('real');
  expect(draftStore.hasPending()).toBe(false);
});

it('una nota vaciada que tiene una imagen no va a la papelera', async () => {
  const { result, save, trash, hasImages, type, close } = mount();
  type('Uno');
  await act(() => result.current.commit(blank));
  hasImages.mockReturnValue(true);
  type('');
  await act(close);
  expect(trash).not.toHaveBeenCalled();
  expect(save).toHaveBeenLastCalledWith('real', { content: '' }, 1);
});

it('una nota nueva vaciada y recuperada desde el historial no va a la papelera', async () => {
  const { result, trash, hasImages, type } = mount();
  type('Uno');
  await act(() => result.current.commit(blank));
  type('');
  await act(() => result.current.commit(blank));
  const recovered = { id: 'real', title: '', content: 'Uno', version: 3 };
  await act(() => result.current.close(recovered, { trash, hasImages }));
  expect(trash).not.toHaveBeenCalled();
});

it('tras recuperarla deja de contar como recién creada, aunque se vuelva a vaciar', async () => {
  const { result, save, trash, hasImages, type } = mount();
  type('Uno');
  await act(() => result.current.commit(blank));
  type('');
  await act(() => result.current.commit(blank));
  const recovered = { id: 'real', title: '', content: 'Uno', version: 3 };
  act(() => result.current.setField(recovered, 'content', ''));
  await act(() => result.current.close(recovered, { trash, hasImages }));
  expect(save).toHaveBeenLastCalledWith('real', { content: '' }, 3);
  expect(trash).not.toHaveBeenCalled();
});

it.each(['takeOther', 'useMine'] as const)(
  'una nota nueva recuperada con un conflicto por medio no va a la papelera (%s)',
  async choice => {
    const { result, save, trash, hasImages, type } = mount();
    type('Uno');
    await act(() => result.current.commit(blank));
    type('');
    await act(() => result.current.commit(blank));
    type('Otra cosa');
    const recovered = { id: 'real', title: '', content: 'Uno', version: 3 };
    save.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'NOTE_CONFLICT', note: recovered } },
    });
    await act(() => result.current.commit(blank));
    expect(draftStore.get('notes:real')?.state).toBe('conflict');
    await act(async () => result.current[choice](recovered));
    act(() => result.current.setField(recovered, 'content', ''));
    await act(() => result.current.close(recovered, { trash, hasImages }));
    expect(trash).not.toHaveBeenCalled();
    expect(save).toHaveBeenLastCalledWith('real', { content: '' }, expect.any(Number));
  }
);

it('vaciar una nota que ya existía la guarda vacía, sin papelera', async () => {
  const { result, save, trash, hasImages } = mount();
  const old = { id: 'vieja', title: '', content: 'Texto', version: 4 };
  act(() => result.current.setField(old, 'content', ''));
  await act(() => result.current.close(old, { trash, hasImages }));
  expect(save).toHaveBeenCalledExactlyOnceWith('vieja', { content: '' }, 4);
  expect(trash).not.toHaveBeenCalled();
});

it('si crear falla conserva el texto y solo Reintentar vuelve a intentarlo', async () => {
  const { result, save, type, close, answer, fail } = mount({ wait: true });
  type('Uno');
  const first = await start(() => result.current.commit(blank));
  await act(async () => {
    fail();
    await first.done;
  });
  expect(result.current.message(blank.id)).toBe('No se ha guardado');
  await act(close);
  expect(save).toHaveBeenCalledTimes(1);
  expect(result.current.valueOf(blank, 'content')).toBe('Uno');
  const retry = await start(() => result.current.retry(blank));
  await act(async () => {
    answer();
    await retry.done;
  });
  expect(save).toHaveBeenCalledTimes(2);
  expect(result.current.idOf(blank.id)).toBe('real');
});

it('seguir escribiendo tras un fallo al crear no manda otra creación', async () => {
  const { result, save, type, answer, fail } = mount({ wait: true });
  type('Uno');
  const first = await start(() => result.current.commit(blank));
  await act(async () => {
    fail();
    await first.done;
  });
  // La respuesta pudo perderse con la nota ya creada: otra petición la duplicaría.
  type('Uno y dos');
  expect(result.current.state(blank.id)).toBe('error');
  await act(() => result.current.commit(blank));
  expect(save).toHaveBeenCalledTimes(1);
  const retry = await start(() => result.current.retry(blank));
  await act(async () => {
    answer();
    await retry.done;
  });
  expect(save).toHaveBeenLastCalledWith(blank.id, { content: 'Uno y dos' }, undefined);
  expect(result.current.idOf(blank.id)).toBe('real');
});

it('borrar el texto y volver a escribir tras un fallo al crear tampoco crea otra nota', async () => {
  const { result, save, type, answer, fail } = mount({ wait: true });
  type('Uno');
  const first = await start(() => result.current.commit(blank));
  await act(async () => {
    fail();
    await first.done;
  });
  type('');
  await act(() => result.current.commit(blank));
  type('Uno');
  expect(result.current.state(blank.id)).toBe('error');
  await act(() => result.current.commit(blank));
  expect(save).toHaveBeenCalledTimes(1);
  const retry = await start(() => result.current.retry(blank));
  await act(async () => {
    answer();
    await retry.done;
  });
  expect(save).toHaveBeenCalledTimes(2);
  expect(result.current.idOf(blank.id)).toBe('real');
});

it('cerrar antes del autoguardado deja Reintentar si no se puede crear', async () => {
  const { result, save, type, close, answer, fail } = mount({ wait: true });
  type('Uno');
  const closing = await start(close);
  await act(async () => {
    fail();
    await closing.done;
  });
  const [entry] = draftStore.pending();
  expect(entry).toMatchObject({ state: 'error', closing: false });
  const retry = await start(() => entry.again!());
  await act(async () => {
    answer();
    await retry.done;
  });
  expect(save).toHaveBeenCalledTimes(2);
  expect(result.current.idOf(blank.id)).toBe('real');
  expect(draftStore.hasPending()).toBe(false);
});

it('una imagen crea la nota aunque no haya texto, y solo una vez', async () => {
  const { result, save } = mount();
  let ids: (string | undefined)[] = [];
  await act(async () => {
    ids = await Promise.all([result.current.create(blank), result.current.create(blank)]);
  });
  expect(save).toHaveBeenCalledExactlyOnceWith(blank.id, {}, undefined);
  expect(ids).toEqual(['real', 'real']);
});

it('la respuesta de crear en una sesión anterior no toca el borrador', async () => {
  const { result, type, answer } = mount({ wait: true });
  type('Privado');
  const flight = await start(() => result.current.commit(blank));
  act(() => {
    draftStore.suspend();
    draftStore.activate('cuenta');
  });
  await act(async () => {
    answer();
    await flight.done;
  });
  expect(result.current.idOf(blank.id)).toBe(blank.id);
  expect(result.current.state(blank.id)).toBe('error');
});
