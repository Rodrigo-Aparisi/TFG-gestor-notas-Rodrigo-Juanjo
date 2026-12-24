import request from 'supertest';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';
const rows: Record<string, string[]> = {
  post: [
    'auth/register',
    'auth/login',
    'auth/refresh',
    'auth/logout',
    'password/request-reset',
    'password/validate-token',
    'password/reset',
    'contact',
    'notes',
    'notes/trash',
    'notes/bulk-delete',
    'notes/:id/permissions',
    'notes/share',
    'notes/unmark-all',
    'notes/trash/:id/restore',
    'notes/:id/history/:versionId/restore',
    'notes/sort-preferences',
    'groups',
    'groups/add-note',
    'user-groups',
    'user-groups/invitations/:invitationId/accept',
    'user-groups/invitations/:invitationId/reject',
    'user-groups/:id/invitations/:invitationId/revoke',
    'user-groups/:id/members',
    'user-groups/:id/notes',
    'user-groups/:id/notes/:noteId/history/:versionId/restore',
    'user-groups/:id/leave',
    'user-groups/:id/transfer-ownership',
    'account/deletion-preview',
    'reminders',
    'reminders/batch',
    'notes/upload-image',
    'account/upload-profile-image',
    'user-groups/:groupId/notes/upload-image',
    'notes/:noteId/attachments',
    'user-groups/:groupId/notes/:noteId/attachments',
    'account/attachments',
    'push/act',
    'push/devices',
    'push/test',
  ],
  put: [
    'notes/:id',
    'notes/:id/share-permissions',
    'notes/shared-notes/:id',
    'groups/reorder',
    'groups/:id',
    'user-groups/:id',
    'user-groups/:id/rename',
    'user-groups/:id/description',
    'user-groups/:id/members/:userId/role',
    'user-groups/:id/notes/:noteId',
    'account/update',
    'account/settings',
    'reminders/:id',
    'push/settings',
    'templates/:id',
  ],
  patch: [
    'notes/:id/permissions/:recipientUserId',
    'notes/:id/pin',
    'notes/:id/mark',
    'notes/:id/inbox',
    'user-groups/:id/notes/:noteId/pin',
    'reminders/:id/status',
    'reminders/:id/snooze',
    'reminders/:id/steps/:stepId',
  ],
  delete: [
    'notes/:id/permissions/:recipientUserId',
    'notes/shared-notes/:id/permission',
    'notes/:id',
    'notes/trash/empty',
    'groups/:id',
    'groups/:groupId/notes/:noteId',
    'user-groups/:id',
    'user-groups/:id/members/:userId',
    'user-groups/:id/notes/:noteId',
    'account/delete',
    'reminders/:id',
    'notes/:noteId/attachments/:attachmentId',
    'user-groups/:groupId/notes/:noteId/attachments/:attachmentId',
    'account/attachments/:attachmentId',
    'attachments/pending/:attachmentId',
    'push/devices/:id',
    'templates/:id',
  ],
};
let f: SharingFixture;
beforeAll(async () => {
  f = await openSharingFixture();
});
afterAll(async () => {
  await f.close();
});
const url = (p: string) =>
  '/api/' + p.replace(/:[A-Za-z]+/g, '11111111-1111-4111-8111-111111111111');
it('cada mutación inventariada exige Origin exacto y X-Requested-With', async () => {
  for (const [method, paths] of Object.entries(rows)) {
    for (const p of paths) {
      for (const headers of [
        { 'X-Requested-With': 'XMLHttpRequest' },
        { Origin: 'null', 'X-Requested-With': 'XMLHttpRequest' },
        { Origin: 'http://localhost:3000.evil.test', 'X-Requested-With': 'XMLHttpRequest' },
        { Origin: 'http://localhost:3000/path', 'X-Requested-With': 'XMLHttpRequest' },
        { Origin: 'http://localhost:3000' },
        { Origin: 'http://localhost:3000', 'X-Requested-With': 'fetch' },
      ]) {
        const call = request(f.app)[method as 'post' | 'put' | 'patch' | 'delete'](url(p));
        const r = await call.set(headers as Record<string, string>).send({});
        expect(r.status).toBe(403);
      }
      const r = await request(f.app)
        [method as 'post' | 'put' | 'patch' | 'delete'](url(p))
        .set({ Origin: 'http://localhost:3000', 'X-Requested-With': 'XMLHttpRequest' })
        .send({});
      expect(JSON.stringify(r.body)).not.toMatch(/CSRF_|ORIGIN_DENIED/);
    }
  }
});
it('el inventario coincide con todos los métodos mutantes de los routers montados', async () => {
  const paths: Record<string, string> = {
    auth: 'auth',
    passwordRoutes: 'password',
    contact: 'contact',
    noteRoutes: 'notes',
    noteGroupRoutes: 'groups',
    userGroupsRoutes: 'user-groups',
    accountRoutes: 'account',
    reminderRoutes: 'reminders',
    pushRoutes: 'push',
    templateRoutes: 'templates',
    attachments: '',
  };
  const actual: string[] = [];
  for (const [file, prefix] of Object.entries(paths)) {
    const router = (await import('../../routes/' + file)).default;
    for (const layer of router.stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          if (['post', 'put', 'patch', 'delete'].includes(method)) {
            for (const route of [layer.route.path].flat()) {
              actual.push(
                method +
                  ' ' +
                  [prefix, String(route).replace(/^\//, '')]
                    .filter(Boolean)
                    .join('/')
                    .replace(/\/$/, '')
              );
            }
          }
        }
      }
    }
  }
  const expected = Object.entries(rows).flatMap(([method, paths]) =>
    paths.map(p => method + ' ' + p)
  );
  expect(actual.sort()).toEqual(expected.sort());
});
