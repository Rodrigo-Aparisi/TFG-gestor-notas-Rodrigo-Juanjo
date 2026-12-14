import { beforeEach, expect, it } from '@jest/globals';
import { AxiosAdapter } from 'axios';
import api, { noteService } from '../api';
const sent: { method: unknown; url: unknown; body: unknown; signal: unknown }[] = [];
const adapter: AxiosAdapter = async config => {
  sent.push({
    method: config.method,
    url: config.url,
    body: config.data ? JSON.parse(config.data) : undefined,
    signal: config.signal,
  });
  return { data: { permissions: [] }, status: 200, statusText: 'OK', headers: {}, config };
};
beforeEach(() => {
  sent.length = 0;
  api.defaults.adapter = adapter;
  api.defaults.baseURL = 'http://api.test/api';
});
it('lista, modifica, revoca y abandona mediante ids', async () => {
  const c = new AbortController();
  await noteService.listNotePermissions('n', c.signal);
  await noteService.setNotePermission('n', 'u', { canEdit: false, includeImages: false });
  await noteService.revokeNotePermission('n', 'u');
  await noteService.leaveSharedNote('n');
  expect(sent.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
    { method: 'get', url: 'notes/n/permissions', body: undefined },
    {
      method: 'patch',
      url: 'notes/n/permissions/u',
      body: { canEdit: false, includeImages: false },
    },
    { method: 'delete', url: 'notes/n/permissions/u', body: undefined },
    { method: 'delete', url: 'notes/shared-notes/n/permission', body: undefined },
  ]);
  expect(sent[0].signal).toBe(c.signal);
});
it('una lista cancelada no se convierte en éxito vacío', async () => {
  const c = new AbortController();
  c.abort();
  await expect(noteService.listNotePermissions('n', c.signal)).rejects.toMatchObject({
    code: 'ERR_CANCELED',
  });
  expect(sent).toHaveLength(0);
});

it('el lote es un único POST y vaciar conserva DELETE trash/empty', async () => {
  await noteService.deleteMultipleNotes(['a', 'b']);
  await noteService.emptyTrash();
  expect(sent.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
    { method: 'post', url: 'notes/bulk-delete', body: { noteIds: ['a', 'b'] } },
    { method: 'delete', url: 'notes/trash/empty', body: undefined },
  ]);
});
