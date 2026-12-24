import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { templateService } from '../api';
import { templateEdits, type TemplateEdit } from '../templateEdits';
import type { NoteTemplate, TemplateText } from '../../types';

vi.mock('../api', () => ({ templateService: { list: vi.fn() } }));

const base: NoteTemplate = {
  id: 'viaje',
  name: 'Viaje',
  title: '',
  content: 'uno',
  folderId: null,
  reminder: null,
  repeat: null,
  isDiary: false,
  version: 1,
};
/** Lo que hay en el servidor. */
let server: NoteTemplate[];
const refuse = (status: number, code: string) =>
  Object.assign(new Error(code), {
    isAxiosError: true,
    response: { status, data: { error: { code } } },
  });
const store = async (template: NoteTemplate, text: TemplateText) => {
  const current = server.find(({ id }) => id === template.id);
  if (!current && template.version) throw refuse(404, 'TEMPLATE_GONE');
  if (current && current.version !== template.version) throw refuse(409, 'TEMPLATE_CHANGED');
  const saved = { ...template, ...text, version: template.version + 1 };
  server = [...server.filter(item => item !== current), saved];
  return saved;
};
let save: Mock<typeof store>;
let edit: TemplateEdit;
const open = (template = base) => {
  edit = templateEdits.get(template.id || 'diario', template, save);
  edit.open(save);
  return edit;
};

beforeEach(() => {
  vi.useFakeTimers();
  server = [base];
  save = vi.fn(store);
  (templateService.list as Mock).mockImplementation(async () => ({ templates: server }));
  vi.spyOn(toast, 'error').mockReturnValue('');
});
afterEach(() => {
  edit.forget();
  vi.useRealTimers();
});

describe('guardar solo', () => {
  it('espera a que se deje de escribir y guarda una vez', async () => {
    open().change({ content: 'dos' });
    edit.change({ content: 'tres' });
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(800);
    expect(save).toHaveBeenCalledTimes(1);
    expect(server[0]).toMatchObject({ content: 'tres', version: 2 });
    expect(edit.view.state).toBe('saved');
  });

  it('lo escrito mientras se guardaba va después, con la versión nueva', async () => {
    open().change({ content: 'dos' });
    const saving = edit.flush();
    edit.change({ content: 'tres' });
    await saving;
    expect(server[0]).toMatchObject({ content: 'tres', version: 3 });
    expect(edit.view.state).toBe('saved');
  });

  it('volver a lo que ya estaba no manda nada', async () => {
    open().change({ content: 'dos' });
    edit.change({ content: 'uno' });
    await edit.flush();
    expect(save).not.toHaveBeenCalled();
    expect(edit.view.state).toBe('saved');
  });

  it('la del día que viene con la app se crea una sola vez aunque haya que repetir', async () => {
    server = [];
    save.mockRejectedValueOnce(new Error('sin red'));
    open({ ...base, id: '', isDiary: true, version: 0 }).change({ content: 'dos' });
    await edit.flush();
    expect(edit.view.state).toBe('failed');
    await edit.flush();
    expect(server).toHaveLength(1);
    expect(save.mock.calls[0][0].id).toBe(save.mock.calls[1][0].id);
  });
});

describe('cambiada en otro sitio', () => {
  const elsewhere = () => (server = [{ ...base, content: 'del ordenador', version: 5 }]);

  it('no pisa lo del otro sitio hasta que se elige, y se puede quedar lo de aquí', async () => {
    open().change({ content: 'del teléfono' });
    elsewhere();
    await edit.flush();
    expect(edit.view).toMatchObject({ state: 'changed', text: { content: 'del teléfono' } });
    // Seguir escribiendo no lo decide.
    edit.change({ content: 'del teléfono, más' });
    await vi.advanceTimersByTimeAsync(800);
    expect(server[0].content).toBe('del ordenador');
    await edit.keepMine();
    expect(server[0]).toMatchObject({ content: 'del teléfono, más', version: 6 });
  });

  it('o quedarse con la otra', async () => {
    open().change({ content: 'del teléfono' });
    elsewhere();
    await edit.flush();
    edit.takeTheirs();
    expect(edit.view).toMatchObject({ state: 'saved', text: { content: 'del ordenador' } });
    await vi.advanceTimersByTimeAsync(800);
    expect(server[0].version).toBe(5);
  });

  it('si llegó y se perdió la respuesta, no es un cambio de otro', async () => {
    save.mockImplementationOnce(async (template, text) => {
      await store(template, text);
      throw new Error('sin red');
    });
    open().change({ content: 'dos' });
    await edit.flush();
    edit.change({ content: 'tres' });
    await edit.flush();
    expect(edit.view.state).toBe('saved');
    expect(server[0]).toMatchObject({ content: 'tres', version: 3 });
  });

  it('quitada en otro sitio: se avisa y se puede volver a guardar', async () => {
    open().change({ content: 'dos' });
    server = [];
    await edit.flush();
    expect(edit.view.state).toBe('gone');
    await edit.keepMine();
    expect(server).toEqual([{ ...base, content: 'dos' }]);
  });

  it('una más nueva solo entra si aquí no hay nada sin guardar', () => {
    const newer = { ...base, content: 'nueva', version: 2 };
    open().offer(newer);
    expect(edit.view.text.content).toBe('nueva');
    edit.change({ content: 'mía' });
    edit.offer({ ...newer, content: 'otra', version: 3 });
    expect(edit.view.text.content).toBe('mía');
  });
});

describe('al cerrar', () => {
  it('guarda lo que falte sin esperar', async () => {
    open().change({ content: 'dos' });
    edit.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(server[0].content).toBe('dos');
    expect(templateEdits.unsaved('viaje')).toBeUndefined();
  });

  it('si no se puede, lo dice y al volver sigue ahí', async () => {
    save.mockRejectedValue(new Error('sin red'));
    open().change({ content: 'dos' });
    edit.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Viaje'));
    expect(open().view.text.content).toBe('dos');
  });
});
