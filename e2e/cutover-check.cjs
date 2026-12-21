'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { request } = require('@playwright/test');
const origin = process.env.E2E_BASE_URL || 'https://localhost:18443';
const XRW = { Origin: new URL(origin).origin, 'X-Requested-With': 'XMLHttpRequest' };
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=',
  'base64'
);
async function syntheticCheck(ownerApi) {
  const other = await request.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  let owner, recipient, group, pending;
  const headers = t => ({ ...XRW, Authorization: 'Bearer ' + t });
  async function actor(api) {
    const username = 'e2e_' + randomUUID().replaceAll('-', '').slice(0, 16),
      password = 'Clave-corte-1A',
      email = username + '@example.test';
    const r = await api.post('/api/auth/register', {
      headers: XRW,
      data: { username, email, password },
    });
    assert.equal(r.status(), 201);
    const u = { ...(await r.json()).user, email, password };
    await enter(api, u);
    return u;
  }
  async function enter(api, u) {
    const r = await api.post('/api/auth/login', {
      headers: XRW,
      data: { email: u.email, password: u.password },
    });
    assert.equal(r.status(), 200);
    u.token = (await r.json()).token;
  }
  try {
    owner = await actor(ownerApi);
    recipient = await actor(other);
    let r = await ownerApi.post('/api/notes/upload-image', {
      headers: headers(owner.token),
      multipart: { image: { name: 'sintetica.png', mimeType: 'image/png', buffer: png } },
    });
    assert.equal(r.status(), 201);
    pending = (await r.json()).attachment.id;
    r = await ownerApi.post('/api/notes', {
      headers: headers(owner.token),
      data: {
        title: 'Comprobación sintética',
        content: 'Contenido sintético',
        attachmentIds: [pending],
      },
    });
    assert.equal(r.status(), 201);
    const note = (await r.json()).note;
    pending = undefined;
    const media = note.attachments[0].url;
    assert.equal((await ownerApi.get(media)).status(), 200);
    assert.equal((await other.get(media)).status(), 404);
    assert.equal(
      (
        await ownerApi.post('/api/notes/' + note.id + '/permissions', {
          headers: headers(owner.token),
          data: { recipientUserId: recipient.id, canEdit: false, includeImages: true },
        })
      ).status(),
      200
    );
    assert.equal((await other.get(media)).status(), 200);
    assert.equal(
      (
        await ownerApi.delete('/api/notes/' + note.id + '/permissions/' + recipient.id, {
          headers: headers(owner.token),
          data: {},
        })
      ).status(),
      204
    );
    assert.equal((await other.get(media)).status(), 404);
    r = await ownerApi.post('/api/user-groups', {
      headers: headers(owner.token),
      data: { name: 'Comprobación de grupo' },
    });
    assert.equal(r.status(), 201);
    group = (await r.json()).group.id;
    r = await ownerApi.post('/api/user-groups/' + group + '/members', {
      headers: headers(owner.token),
      data: { recipientUserId: recipient.id },
    });
    assert.equal(r.status(), 201);
    const invitation = (await r.json()).invitation.id;
    assert.equal(
      (
        await other.post('/api/user-groups/invitations/' + invitation + '/accept', {
          headers: headers(recipient.token),
          data: {},
        })
      ).status(),
      200
    );
    assert.equal(
      (
        await other.get('/api/user-groups/' + group, { headers: headers(recipient.token) })
      ).status(),
      200
    );
    assert.equal(
      (
        await other.post('/api/password/request-reset', {
          headers: XRW,
          data: { email: recipient.email },
        })
      ).status(),
      200
    );
    const mail = await request.newContext({
      baseURL: (process.env.MAILPIT_API || 'http://127.0.0.1:18026/api/v1') + '/',
    });
    let token;
    try {
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline && !token) {
        const found = await (
          await mail.get('search', { params: { query: 'to:"' + recipient.email + '"' } })
        ).json();
        if (found.messages?.[0]) {
          const message = await (await mail.get('message/' + found.messages[0].ID)).json();
          token = (message.Text || message.HTML).match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
        }
        if (!token) await new Promise(r => setTimeout(r, 50));
      }
    } finally {
      await mail.dispose();
    }
    assert.equal(typeof token, 'string');
    fs.appendFileSync(
      path.join(__dirname, '.reset-digests'),
      createHash('sha256').update(token).digest('hex') + '\n',
      { mode: 0o600 }
    );
    const old = recipient.token,
      newPassword = 'Nueva-corte-2B';
    assert.equal(
      (
        await other.post('/api/password/reset', { headers: XRW, data: { token, newPassword } })
      ).status(),
      200
    );
    recipient.password = newPassword;
    assert.equal(
      (await other.get('/api/account/profile', { headers: headers(old) })).status(),
      401
    );
    await enter(other, recipient);
  } finally {
    try {
      if (group && owner)
        assert.equal(
          (
            await ownerApi.delete('/api/user-groups/' + group, {
              headers: headers(owner.token),
              data: { password: owner.password, confirmAllContent: true },
            })
          ).status(),
          200
        );
      if (pending && owner)
        assert.equal(
          (
            await ownerApi.delete('/api/attachments/pending/' + pending, {
              headers: headers(owner.token),
              data: {},
            })
          ).status(),
          204
        );
      for (const [api, u] of [
        [ownerApi, owner],
        [other, recipient],
      ])
        if (u)
          assert.equal(
            (
              await api.delete('/api/account/delete', {
                headers: headers(u.token),
                data: { password: u.password },
              })
            ).status(),
            200
          );
    } finally {
      await other.dispose();
    }
  }
}
module.exports = { syntheticCheck };
if (require.main === module)
  void (async () => {
    let api;
    try {
      if (origin !== 'https://localhost:18443') throw Error('destino_no_sintetico');
      api = await request.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
      await syntheticCheck(api);
      process.stdout.write('comprobacion_sintetica_completada\n');
    } catch {
      process.stderr.write('comprobacion_sintetica_bloqueada\n');
      process.exitCode = 1;
    } finally {
      await api?.dispose();
    }
  })();
