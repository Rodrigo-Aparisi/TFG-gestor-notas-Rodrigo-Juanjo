import { AxiosError } from 'axios';
import api, { noteService } from '../api';
import { NoteConflictError, toApiError } from '../../utils/apiError';

afterEach(() => vi.restoreAllMocks());
it.each(['updateNote', 'updateSharedNote'] as const)(
  '%s mantiene la nota del conflicto y envía la versión',
  async method => {
    const note = { id: 'n', title: 'Ajena', content: '', version: 2, images: [] };
    const error = Object.assign(new AxiosError('Conflict'), {
      response: {
        status: 409,
        data: { error: { message: 'Cambió', code: 'NOTE_CONFLICT' }, note },
      },
    });
    const put = vi.spyOn(api, 'put').mockRejectedValue(error);
    const caught = await noteService[method]('n', { title: 'Mía', version: 1 }).catch(e => e);
    expect(caught).toBeInstanceOf(NoteConflictError);
    expect(caught.note).toEqual(note);
    expect(put).toHaveBeenCalledWith(expect.any(String), { title: 'Mía', version: 1 });
    expect(toApiError(caught)).toMatchObject({ status: 409, code: 'NOTE_CONFLICT' });
  }
);
it('otro error conserva estado y código', async () => {
  vi.spyOn(api, 'put').mockRejectedValue(
    Object.assign(new AxiosError('Denied'), {
      response: { status: 403, data: { error: { code: 'DENIED', message: 'Sin permiso' } } },
    })
  );
  const error = await noteService.updateNote('n', { content: 'Texto', version: 1 }).catch(e => e);
  expect(toApiError(error)).toMatchObject({ status: 403, code: 'DENIED', message: 'Sin permiso' });
});
it('pide todas las notas', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { notes: [] } });
  await noteService.getNotes();
  expect(get).toHaveBeenCalledWith('notes', { params: { paginate: false } });
});
