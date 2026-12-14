import { act, renderHook, waitFor } from '@testing-library/react';
import { useUserGroups } from '../../hooks/useUserGroups';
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
  return {
    data:
      config.url === '/user-groups'
        ? { groups: [] }
        : config.method === 'post' && config.url?.endsWith('/members')
          ? { member: { id: 'm', user_id: 'u', username: 'Ana', role: 'member' } }
          : { users: [] },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  };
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

it('el hook de grupos envía id y rol hasta Axios', async () => {
  const { result } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => {
    expect(await result.current.addGroupMember({ groupId: 'g', recipientUserId: 'u' })).toBe(true);
  });
  expect(sent.find(r => r.url.endsWith('/members'))?.body).toEqual({
    recipientUserId: 'u',
    role: 'member',
  });
});
