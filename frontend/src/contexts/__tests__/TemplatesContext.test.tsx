import 'fake-indexeddb/auto';
import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { templateService } from '../../services/api';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import type { NoteTemplate } from '../../types';
import { TemplatesProvider, useTemplates } from '../TemplatesContext';

vi.mock('../../services/api', () => ({
  templateService: { list: vi.fn(), save: vi.fn(), remove: vi.fn() },
  pushApi: {},
}));

const list = templateService.list as Mock;
const save = templateService.save as Mock;
const template = (id: string, name: string, more: Partial<NoteTemplate> = {}): NoteTemplate => ({
  id,
  name,
  title: '',
  content: '',
  folderId: null,
  reminder: null,
  repeat: null,
  isDiary: false,
  version: 1,
  ...more,
});

let now: ReturnType<typeof useTemplates>;
const Probe = () => {
  now = useTemplates();
  return null;
};
const app = (account: string | null) => (
  <TemplatesProvider account={account}>
    <Probe />
  </TemplatesProvider>
);
const names = () => now.templates?.map(({ name }) => name);

beforeEach(() => {
  list.mockResolvedValue({ templates: [template('v', 'Viaje')] });
});

it('no pide nada sin cuenta y no enseña las de otra', async () => {
  const view = render(app(null));
  await act(async () => {});
  expect(list).not.toHaveBeenCalled();
  view.rerender(app('ana'));
  await act(async () => {});
  expect(names()).toEqual(['Viaje']);
  list.mockReturnValue(new Promise(() => {}));
  view.rerender(app('eva'));
  expect(names()).toBeUndefined();
});

it('dice que no se han podido cargar y lo vuelve a intentar', async () => {
  list.mockRejectedValueOnce({ response: { status: 500 } });
  render(app('ana'));
  await act(async () => {});
  expect(now.failed).toBe(true);
  await act(() => now.reload());
  expect(now.failed).toBe(false);
  expect(names()).toEqual(['Viaje']);
});

it('la primera vez que se cambia la del día se crea, y queda la primera', async () => {
  render(app('ana'));
  await act(async () => {});
  save.mockImplementation(async (id: string, body: object) => ({ ...template(id, ''), ...body }));
  const { id, isDiary, version, ...text } = template('', 'Diario', { isDiary: true, version: 0 });
  await act(async () => void (await now.save({ id, isDiary, version, ...text }, text)));
  expect(save).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f-]{36}$/), {
    ...text,
    isDiary: true,
  });
  expect(names()).toEqual(['Diario', 'Viaje']);
});

it('una lista pedida antes de un cambio no lo deshace', async () => {
  render(app('ana'));
  await act(async () => {});
  let answer!: (value: unknown) => void;
  list.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
  list.mockResolvedValue({ templates: [] });
  const loading = now.reload();
  (templateService.remove as Mock).mockResolvedValue(undefined);
  await act(() => now.remove('v'));
  expect(names()).toEqual([]);
  answer({ templates: [template('v', 'Viaje')] });
  await act(() => loading);
  expect(names()).toEqual([]);
});

describe('con copia en el teléfono', () => {
  const kept = async () =>
    (await phone.state().store!.get<{ templates: NoteTemplate[] }>('templates'))?.templates.map(
      ({ name }) => name
    );
  beforeEach(async () => {
    localStorage.setItem('olympus.phone.ana', 'on');
    phone.activate('ana');
    await phone.ready();
    render(app('ana'));
    await waitFor(async () => expect(await kept()).toEqual(['Viaje']));
  });
  afterEach(async () => {
    await phone.logout();
    await destroyDb('ana');
    localStorage.clear();
  });

  it('lo cambiado queda en ella sin esperar a pedir otra vez la lista', async () => {
    save.mockImplementation(async (id: string, body: object) => ({ ...template(id, ''), ...body }));
    const { id, isDiary, version, ...text } = template('v', 'Viaje largo');
    await act(async () => void (await now.save({ id, isDiary, version, ...text }, text)));
    expect(await kept()).toEqual(['Viaje largo']);
    (templateService.remove as Mock).mockResolvedValue(undefined);
    await act(() => now.remove('v'));
    expect(await kept()).toEqual([]);
  });

  it('una lista pedida antes no la deshace, aunque después no haya conexión', async () => {
    let answer!: (value: unknown) => void;
    list.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    list.mockRejectedValue(new Error('Network Error'));
    const before = list.mock.calls.length;
    const loading = now.reload();
    await waitFor(() => expect(list.mock.calls.length).toBe(before + 1));
    (templateService.remove as Mock).mockResolvedValue(undefined);
    await act(() => now.remove('v'));
    answer({ templates: [template('v', 'Viaje')] });
    await act(() => loading);
    expect(await kept()).toEqual([]);
    expect(names()).toEqual([]);
  });

  it('dos cambios a la vez quedan los dos en ella', async () => {
    save.mockImplementation(async (id: string, body: object) => ({ ...template(id, ''), ...body }));
    const add = (id: string, name: string) => {
      const fresh = template(id, name, { version: 0 });
      return now.save(fresh, fresh);
    };
    await act(async () => void (await Promise.all([add('c', 'Cena'), add('d', 'Deporte')])));
    expect(await kept()).toEqual(['Cena', 'Deporte', 'Viaje']);
  });

  it('una lista pedida por otro lado antes del cambio no lo pisa', async () => {
    const store = phone.state().store!;
    const keepOld = store.keeper('templates');
    (templateService.remove as Mock).mockResolvedValue(undefined);
    await act(() => now.remove('v'));
    await keepOld({ templates: [template('v', 'Viaje')] });
    expect(await kept()).toEqual([]);
    await store.keeper('templates')({ templates: [template('x', 'Nueva')] });
    expect(await kept()).toEqual(['Nueva']);
  });
});
