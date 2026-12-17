import { beforeEach, expect, it, vi } from 'vitest';
import api from '../api';
import { attachments, attachmentMessage } from '../attachments';
vi.mock('../api', () => ({ default: { post: vi.fn(), delete: vi.fn() } }));
const id = '11111111-1111-4111-8111-111111111111';
const item = {
  id,
  width: 2,
  height: 3,
  type: 'image/png',
  url: `/api/media/pending/${id}/attachments/${id}`,
};
beforeEach(() => {
  vi.mocked(api.post).mockResolvedValue({ data: { attachment: item, items: [item] } });
  vi.mocked(api.delete).mockResolvedValue({ status: 204 });
});
it.each([
  ['ATTACHMENT_FORMAT', 'Formato de imagen inválido'],
  ['ATTACHMENT_LIMIT', 'Límite de imagen o adjuntos alcanzado'],
  ['ATTACHMENT_QUOTA', 'Cuota de almacenamiento agotada'],
  ['ATTACHMENT_TEMPORARY', 'Fallo temporal. Inténtalo de nuevo'],
])('mensaje cerrado %s', (code, message) => {
  expect(attachmentMessage({ response: { data: { code } } })).toBe(message);
});
it.each([
  [{ kind: 'personal' as const, id }, '/notes/' + id + '/attachments'],
  [
    { kind: 'group' as const, id, groupId: id },
    '/user-groups/' + id + '/notes/' + id + '/attachments',
  ],
  [{ kind: 'profile' as const }, '/account/attachments'],
])('asocia y borra con id en %s', async (t, url) => {
  await attachments.add(t, id);
  await attachments.remove(t, id);
  expect(api.post).toHaveBeenCalledWith(url, { attachmentId: id });
  expect(api.delete).toHaveBeenCalledWith(url + '/' + id);
});
it('subida sin nombre físico devuelto y borrador descartable', async () => {
  const result = await attachments.upload(
    { kind: 'personal' },
    new File(['synthetic'], 'synthetic.png', { type: 'image/png' })
  );
  expect(result).toEqual(item);
  expect(api.post).toHaveBeenCalledWith('/notes/upload-image', expect.any(FormData), {
    headers: { 'Content-Type': undefined },
  });
  await attachments.discard(id);
  expect(api.delete).toHaveBeenCalledWith('/attachments/pending/' + id);
});
it('grupo usa contexto y jamás el alias muerto', async () => {
  await attachments.upload(
    { kind: 'group', id, groupId: id },
    new File(['synthetic'], 'synthetic.png')
  );
  expect(api.post).toHaveBeenCalledWith(
    `/user-groups/${id}/notes/upload-image?noteId=${id}`,
    expect.any(FormData),
    { headers: { 'Content-Type': undefined } }
  );
});
it('caducidad y error desconocido no divulgan mensajes del servidor', () => {
  expect(attachmentMessage({ response: { data: { code: 'ATTACHMENT_EXPIRED' } } })).toBe(
    'La imagen pendiente ha caducado. Vuelve a subirla'
  );
  expect(attachmentMessage(new Error('/ruta/privada'))).toBe('Fallo temporal. Inténtalo de nuevo');
  for (const code of ['__proto__', 'constructor', { toString: null }]) {
    expect(attachmentMessage({ response: { data: { code } } })).toBe(
      'Fallo temporal. Inténtalo de nuevo'
    );
  }
});
