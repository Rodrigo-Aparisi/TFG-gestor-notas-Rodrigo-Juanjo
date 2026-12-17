import request from 'supertest';
import { ownershipFixture } from '../helpers/ownershipFixture';
let f: Awaited<ReturnType<typeof ownershipFixture>>;
beforeEach(async () => {
  f = await ownershipFixture();
});
afterEach(async () => {
  await f.close();
});
const create = () =>
  request(f.app)
    .post(f.base + '/members')
    .set(f.headers.Owner)
    .send({ recipientUserId: f.ids.Stranger });
const answer = (id: string, action: string, body: object = {}) =>
  request(f.app)
    .post('/api/user-groups/invitations/' + id + '/' + action)
    .set(f.headers.Stranger)
    .send(body);
it.each(['grupo', 'notas', 'miembros', 'imagen', 'perfil'])('pendiente no abre %s', async kind => {
  const r = await create();
  expect(r.status).toBe(201);
  expect(r.body.invitation.state).toBe('pendiente');
  const paths: Record<string, string> = {
    grupo: f.base,
    notas: f.base + '/notes',
    miembros: f.base + '/members',
    imagen: f.urls.group,
    perfil: f.urls.profile,
  };
  const media = ['imagen', 'perfil'].includes(kind);
  const response = await request(f.app)
    .get(paths[kind])
    .set(media ? { Cookie: f.cookies.Stranger } : f.headers.Stranger);
  expect(response.status).toBe(media ? 404 : 403);
  if (media) {
    expect(
      (await request(f.app).head(paths[kind]).set({ Cookie: f.cookies.Stranger })).status
    ).toBe(404);
  }
  if (kind === 'notas') {
    expect(
      (
        await request(f.app)
          .get(f.base + '/notes/' + f.groupNote)
          .set(f.headers.Stranger)
      ).status
    ).toBe(403);
  }
});
it.each(['email', 'username', 'admin', 'member', 'vacío'])('rechaza selección %s', async mode => {
  const bodies: Record<string, object> = {
    email: { email: 'stranger@example.test' },
    username: { username: 'Stranger' },
    admin: { recipientUserId: f.ids.Stranger, role: 'admin' },
    member: { recipientUserId: f.ids.Stranger, role: 'member' },
    vacío: {},
  };
  expect(
    (
      await request(f.app)
        .post(f.base + '/members')
        .set(f.headers.Owner)
        .send(bodies[mode])
    ).status
  ).toBe(400);
});
it('valida antes de exigir membresía y antes de SQL de grupo', async () => {
  expect(
    (
      await request(f.app)
        .post(f.base + '/members')
        .set(f.headers.Stranger)
        .send({ email: 'x@example.test' })
    ).status
  ).toBe(400);
  expect(
    (
      await request(f.app)
        .post('/api/user-groups/inválido/members')
        .set(f.headers.Owner)
        .send({ recipientUserId: f.ids.Stranger })
    ).status
  ).toBe(400);
});
it('la lista entrante se limita a su sesión y rechaza query ajena', async () => {
  await create();
  const r = await request(f.app).get('/api/user-groups/invitations').set(f.headers.Stranger);
  expect(r.status).toBe(200);
  expect(r.body.invitations).toHaveLength(1);
  expect(
    (await request(f.app).get('/api/user-groups/invitations').set(f.headers.Reader)).body
      .invitations
  ).toEqual([]);
  expect(
    (
      await request(f.app)
        .get('/api/user-groups/invitations?recipientUserId=' + f.ids.Stranger)
        .set(f.headers.Reader)
    ).status
  ).toBe(400);
});
it('acepta sin ser miembro y no admite elevar rol', async () => {
  const r = await create(),
    id = r.body.invitation.id;
  expect((await answer(id, 'accept', { role: 'admin' })).status).toBe(400);
  expect((await answer(id, 'accept')).status).toBe(200);
  expect((await request(f.app).get(f.base).set(f.headers.Stranger)).status).toBe(200);
  expect(
    (
      await f.db.pool.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [
        f.group,
        f.ids.Stranger,
      ])
    ).rows[0].role
  ).toBe('member');
});
it('destinatario rechaza dentro de la aplicación', async () => {
  const r = await create();
  expect((await answer(r.body.invitation.id, 'reject')).status).toBe(200);
  expect((await request(f.app).get(f.base).set(f.headers.Stranger)).status).toBe(403);
});
it('gestores listan y revocan, miembros ordinarios no', async () => {
  const r = await create();
  expect(
    (
      await request(f.app)
        .get(f.base + '/invitations')
        .set(f.headers.Editor)
    ).body.invitations
  ).toHaveLength(1);
  expect(
    (
      await request(f.app)
        .get(f.base + '/invitations')
        .set(f.headers.Reader)
    ).status
  ).toBe(403);
  expect(
    (
      await request(f.app)
        .post(f.base + '/invitations/' + r.body.invitation.id + '/revoke')
        .set(f.headers.Editor)
        .send({})
    ).status
  ).toBe(200);
  expect((await answer(r.body.invitation.id, 'accept')).body.error.code).toBe('INVITATION_REVOKED');
});
it('el alias retirado no crea por email ni por id', async () => {
  for (const body of [{ email: 'stranger@example.test' }, { recipientUserId: f.ids.Stranger }]) {
    expect(
      (
        await request(f.app)
          .post(f.base + '/invite')
          .set(f.headers.Owner)
          .send(body)
      ).status
    ).toBe(404);
  }
  expect((await f.db.pool.query('SELECT * FROM group_invitations')).rows).toEqual([]);
});
it('solo owner promueve y degrada; admin no actúa sobre admin ni owner', async () => {
  const role = (who: string, target: string, value: string) =>
    request(f.app)
      .put(f.base + '/members/' + f.ids[target] + '/role')
      .set(f.headers[who])
      .send({ role: value });
  expect((await role('Owner', 'Reader', 'admin')).status).toBe(200);
  expect((await role('Owner', 'Reader', 'member')).status).toBe(200);
  expect((await role('Editor', 'Revoked', 'member')).status).toBe(403);
  expect(
    (
      await request(f.app)
        .delete(f.base + '/members/' + f.ids.Owner)
        .set(f.headers.Editor)
        .send({})
    ).status
  ).toBe(403);
});
it('la guarda final no intercepta la bandeja y protege subpaths UUID', async () => {
  expect(
    (await request(f.app).get('/api/user-groups/invitations').set(f.headers.Stranger)).status
  ).toBe(200);
  expect(
    (
      await request(f.app)
        .get(f.base + '/desconocido')
        .set(f.headers.Stranger)
    ).status
  ).toBe(403);
});
