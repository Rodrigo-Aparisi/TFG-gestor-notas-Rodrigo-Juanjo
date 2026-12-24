import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { templateService } from '../../services/api';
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
