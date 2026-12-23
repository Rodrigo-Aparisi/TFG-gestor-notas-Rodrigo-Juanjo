import { randomUUID } from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';
import { storageEnv } from '../helpers/storageFixture';
import { synthetic } from '../helpers/syntheticImages';

let f: ReadKeyFixture;
let png: Buffer;
let previous: NodeJS.ProcessEnv;
beforeEach(async () => {
  previous = { ...process.env };
  Object.assign(process.env, storageEnv);
  f = await readKeyFixture();
  png = await synthetic('png');
});
afterEach(async () => {
  await f.close();
  process.env = previous;
});

const key = async (folders?: number[], who = 'Owner') =>
  (await f.addKey({ purpose: 'obsidian', folders, who })).token;
const put = (token: string, note: string, image: string, body: Buffer = png, type = 'image/png') =>
  request(f.app)
    .put(`/api/obsidian/notes/${note}/images/${image}`)
    .set('Authorization', 'Bearer ' + token)
    .set('Content-Type', type)
    .send(body);
const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
const imagesOf = async (note: string) =>
  (
    await sql('SELECT attachment_id AS id FROM note_attachments WHERE note_id=$1 ORDER BY 1', [
      note,
    ])
  ).map(r => r.id);
const stored = async () => Number((await sql('SELECT count(*) AS n FROM attachments'))[0].n);

it('guarda la imagen en su nota con el id elegido, y repetir la petición no guarda otra', async () => {
  const token = await key();
  const note = await f.addNote('Con foto');
  const image = randomUUID();
  const first = await put(token, note, image).expect(200);
  expect(first.body).toEqual({ id: image, state: 'attached' });
  const before = await stored();
  // La segunda vez ni se mira el cuerpo: vale aunque no sea una imagen.
  const again = await put(token, note, image, Buffer.from('nada'), 'text/plain').expect(200);
  expect(again.body).toEqual({ id: image, state: 'attached' });
  expect(await imagesOf(note)).toEqual([image]);
  expect(await stored()).toBe(before);
  await request(f.app)
    .get('/api/obsidian/images/' + image)
    .set('Authorization', 'Bearer ' + token)
    .expect(200)
    .expect('Content-Type', /image\/png/);
});

it('la que alguien quitó desde la web no vuelve, tampoco cuando ya se ha borrado del disco', async () => {
  const token = await key();
  const note = await f.addNote('Con foto');
  const image = randomUUID();
  await put(token, note, image).expect(200);
  await sql('DELETE FROM note_attachments WHERE note_id=$1', [note]);
  expect((await put(token, note, image).expect(200)).body.state).toBe('removed');
  await sql("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [image]);
  expect((await put(token, note, image).expect(200)).body.state).toBe('removed');
  expect(await imagesOf(note)).toEqual([]);
  // En otra nota ese id no sirve: hay que elegir uno nuevo.
  const other = await f.addNote('Otra');
  expect((await put(token, other, image).expect(409)).body.error.code).toBe('IMAGE_ID_TAKEN');
});

it('una que ya está guardada solo se pone: la pendiente propia y la de otra nota que ve la llave', async () => {
  const folder = await f.addFolder('Trabajo', [f.note]);
  const note = await f.addNote('Copia');
  await sql('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [folder, note]);
  await sql(
    "UPDATE attachments SET pending_expires_at=$2::timestamptz+interval '1 hour' WHERE id=$1",
    [f.pending.id, f.now()]
  );
  const token = await key([folder]);
  const before = await stored();
  await put(token, note, f.pending.id).expect(200);
  await put(token, note, f.noteImage.id).expect(200);
  expect(await imagesOf(note)).toEqual([f.pending.id, f.noteImage.id].sort());
  expect(await stored()).toBe(before);

  // Una llave que no ve la nota donde está la imagen no puede llevársela.
  const apart = await f.addFolder('Aparte');
  const alone = await f.addNote('Sola');
  await sql('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [apart, alone]);
  const refused = await put(await key([apart]), alone, f.noteImage.id).expect(409);
  expect(refused.body.error.code).toBe('IMAGE_ID_TAKEN');
});

it('no llega a notas ajenas, de fuera de sus carpetas o de la papelera, ni con ids de otra cuenta', async () => {
  const folder = await f.addFolder('Trabajo');
  const outside = await f.addNote('Fuera');
  const trashed = await f.addNote('Tirada', { deleted: true });
  const foreign = await f.addNote('Ajena', { who: 'Stranger' });
  const before = await stored();
  await put(await key([folder]), outside, randomUUID()).expect(404);
  const token = await key();
  await put(token, trashed, randomUUID()).expect(404);
  await put(token, foreign, randomUUID()).expect(404);
  await put('olk_nada', outside, randomUUID()).expect(401);
  expect(await stored()).toBe(before);
  const theirs = await put(await key(undefined, 'Stranger'), foreign, f.noteImage.id).expect(409);
  expect(theirs.body.error.code).toBe('IMAGE_ID_TAKEN');
});

it('rechaza lo que no es una imagen, lo que pesa de más y la número once, sin dejar nada', async () => {
  const token = await key();
  const note = await f.addNote('Con foto');
  const refused = async (body: Buffer, type: string, status: number, code: string) => {
    const answer = await put(token, note, randomUUID(), body, type).expect(status);
    expect(answer.body.error.code).toBe(code);
  };
  await refused(png, 'application/pdf', 400, 'ATTACHMENT_FORMAT');
  await refused(Buffer.from('no soy una imagen'), 'image/png', 400, 'ATTACHMENT_FORMAT');
  await refused(Buffer.alloc(10_485_761), 'image/png', 413, 'ATTACHMENT_LIMIT');
  expect(await imagesOf(note)).toEqual([]);
  expect(await sql("SELECT 1 FROM attachment_reservations WHERE state='held'")).toEqual([]);

  for (let position = 0; position < 10; position++) {
    const { id } = await f.object(f.personal);
    await sql('INSERT INTO note_attachments VALUES($1,$2,$3)', [note, id, position]);
  }
  const before = await stored();
  await refused(png, 'image/png', 409, 'ATTACHMENT_LIMIT');
  expect(await stored()).toBe(before);
});

it('una llave borrada mientras llega la imagen no la pone, y un envío cortado suelta el sitio', async () => {
  const { token, keyId } = await f.addKey({ purpose: 'obsidian' });
  const note = await f.addNote('Con foto');
  const server = http.createServer(f.app).listen(0);
  try {
    const open = (image: string) => {
      const sent = http.request({
        port: (server.address() as AddressInfo).port,
        method: 'PUT',
        path: `/api/obsidian/notes/${note}/images/${image}`,
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'image/png',
          'Content-Length': png.length,
        },
      });
      sent.on('error', () => undefined);
      sent.write(png.subarray(0, 10));
      return sent;
    };
    const reservation = async (image: string, state: string) => {
      for (let i = 0; i < 100; i++) {
        const now = await sql('SELECT state FROM attachment_reservations WHERE attachment_id=$1', [
          image,
        ]);
        if (now[0]?.state === state) {
          return;
        }
        await new Promise(done => setTimeout(done, 30));
      }
      throw new Error('La reserva no llegó a ' + state);
    };
    const cut = randomUUID();
    const first = open(cut);
    await reservation(cut, 'held');
    first.destroy();
    await reservation(cut, 'reclaiming');

    const late = randomUUID();
    const second = open(late);
    await reservation(late, 'held');
    // Mientras llega, la cuenta puede seguir pidiendo su lista.
    await request(f.app)
      .get('/api/obsidian/notes')
      .set('Authorization', 'Bearer ' + token)
      .expect(200);
    await sql('DELETE FROM read_keys WHERE id=$1', [keyId]);
    const status = new Promise(done => second.on('response', r => done(r.statusCode)));
    second.end(png.subarray(10));
    expect(await status).toBe(401);
    expect(await imagesOf(note)).toEqual([]);
  } finally {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  }
});

it('si la quitan de la otra nota entre medias, ya no se puede llevar', async () => {
  const note = await f.addNote('Copia');
  const { startVaultImage, placeVaultImage } = await import('../../obsidian/images');
  const scope = await f.addKey({ purpose: 'obsidian' });
  expect(await startVaultImage(scope, note, f.noteImage.id)).toBe('stored');
  await sql('DELETE FROM note_attachments WHERE attachment_id=$1', [f.noteImage.id]);
  await expect(placeVaultImage(scope, note, f.noteImage.id)).rejects.toMatchObject({
    code: 'IMAGE_ID_TAKEN',
  });
  expect(await imagesOf(note)).toEqual([]);
});
