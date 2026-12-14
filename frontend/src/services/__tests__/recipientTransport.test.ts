import { AxiosAdapter } from 'axios';
import { beforeEach, expect, it } from '@jest/globals';
import api, { noteService } from '../api';
const sent: { url: string; body: unknown; signal: unknown }[] = [];
const adapter: AxiosAdapter = async config => {
  sent.push({
    url: api.getUri(config),
    body: config.data ? JSON.parse(config.data) : undefined,
    signal: config.signal,
  });
  return { data: { users: [] }, status: 200, statusText: 'OK', headers: {}, config };
};
beforeEach(() => {
  sent.length = 0;
  api.defaults.baseURL = 'http://api.test/api';
  api.defaults.adapter = adapter;
});
it('ambas búsquedas transmiten señal y rutas de user-groups', async () => {
  const controller = new AbortController();
  await noteService.searchUsers('A_B', controller.signal);
  await noteService.searchGroupUsers('g', 'Ana', controller.signal);
  expect(sent.map(r => r.url)).toEqual([
    'http://api.test/api/notes/users?query=A_B',
    'http://api.test/api/user-groups/g/search-users?q=Ana',
  ]);
  expect(sent.every(r => r.signal === controller.signal)).toBe(true);
});
it('compartir y editar permisos envían únicamente recipientUserId', async () => {
  await noteService.shareNote('n', 'u', { canEdit: false, includeImages: false });
  await noteService.updateSharedNotePermissions('n', 'u', { canEdit: true });
  expect(sent.map(r => r.body)).toEqual([
    { noteId: 'n', recipientUserId: 'u', canEdit: false, includeImages: false },
    { recipientUserId: 'u', canEdit: true },
  ]);
});
it('la cancelación se propaga al consumidor sin ocultarla como lista vacía', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(noteService.searchUsers('Ana', controller.signal)).rejects.toMatchObject({
    code: 'ERR_CANCELED',
  });
  expect(sent).toHaveLength(0);
});
