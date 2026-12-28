import fs from 'fs/promises';
import http from 'http';
import { AddressInfo } from 'net';
import path from 'path';
import request from 'supertest';
import { mediaFixture, MediaFixture, syntheticPng } from '../helpers/mediaFixture';
import { unzip } from '../helpers/unzip';

const URL = '/api/media/export';
const ROOT = 'Olympus 2030-01-01/';
let f: MediaFixture;
beforeEach(async () => {
  f = await mediaFixture();
});
afterEach(() => f.close());

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
const get = (who: string, url = URL) => request(f.app).get(url).set('Cookie', f.cookies[who]);
const binary: Parameters<request.Test['parse']>[0] = (res, done) => {
  const pieces: Buffer[] = [];
  res.on('data', piece => pieces.push(Buffer.from(piece)));
  res.on('end', () => done(null, Buffer.concat(pieces)));
  res.on('error', error => done(error, null));
};
async function download(who: string) {
  const r = await get(who).buffer(true).parse(binary);
  expect(r.status).toBe(200);
  expect(r.headers).toMatchObject({
    'cache-control': 'private, no-store',
    'content-type': 'application/zip',
    'content-disposition': 'attachment; filename="Olympus 2030-01-01.zip"',
    'x-content-type-options': 'nosniff',
  });
  const files = await unzip(r.body as Buffer);
  const text = (name: string) => files.get(ROOT + name)?.toString();
  return {
    files,
    text,
    names: [...files.keys()].map(name => name.slice(ROOT.length)).sort(),
    json: JSON.parse(text('olympus.json')!),
  };
}
const note = async (title: string, content: string, who = 'Owner'): Promise<string> =>
  (
    await sql('INSERT INTO notes(title,content,user_id) VALUES($1,$2,$3) RETURNING id', [
      title,
      content,
      f.ids[who],
    ])
  )[0].id;

it('lleva cada nota a su carpeta, con enlaces, imágenes, papelera, grupos y recordatorios', async () => {
  const [folder] = await sql(
    "INSERT INTO note_groups(name,user_id) VALUES('Casa / jardín',$1) RETURNING id",
    [f.ids.Owner]
  );
  const recipe = await note('Receta', `Sigue [[${f.note}]] y [[${f.groupNote}]]`);
  await sql('INSERT INTO note_group_items(group_id,note_id,owner_id) VALUES($1,$2,$3)', [
    folder.id,
    recipe,
    f.ids.Owner,
  ]);
  const trashed = await note('Receta', 'Vieja');
  await sql('UPDATE notes SET is_deleted=true,deleted_at=now() WHERE id=$1', [trashed]);
  const foreign = await note('Secreta', 'De otra persona', 'Stranger');
  await note('', `# Compra\nver [[${foreign}]]`);
  await sql(
    `INSERT INTO reminders(user_id,title,date_time,has_time,status_id,note_id,steps)
     VALUES($1,'Regar','2030-02-01 09:30',true,1,$2,'[{"text":"Llenar","done":true}]'),
           ($1,'Pagar','2030-01-15 00:00',false,2,null,'[]')`,
    [f.ids.Owner, recipe]
  );

  const zip = await download('Owner');
  expect(zip.names).toEqual(
    [
      'Grupos/Grupo/Sintética.md',
      `Imágenes/${f.groupNote}-1.png`,
      `Imágenes/${f.note}-1.png`,
      'LÉEME.md',
      'Notas/Casa jardín/Receta.md',
      'Notas/Compra.md',
      'Notas/Sintética.md',
      'Papelera/Receta.md',
      'Recordatorios.md',
      'olympus.json',
    ]
      .map(name =>
        name.startsWith('Grupos') ? zip.names.find(n => n.startsWith('Grupos'))! : name
      )
      .sort()
  );
  const group = zip.names.find(n => n.startsWith('Grupos'))!;
  expect(zip.files.get(`${ROOT}Imágenes/${f.note}-1.png`)).toEqual(syntheticPng);
  expect(zip.text('Notas/Casa jardín/Receta.md')).toContain(
    `---\nSigue [[Notas/Sintética|Sintética]] y [[${group.slice(0, -3)}|Sintética]]\n`
  );
  expect(zip.text('Notas/Casa jardín/Receta.md')).toContain('folders: ["Casa / jardín"]');
  expect(zip.text('Notas/Sintética.md')).toContain(`![](../Im%C3%A1genes/${f.note}-1.png)`);
  expect(zip.text('Notas/Compra.md')).toContain('ver nota que no está en esta copia');
  expect(zip.text('Recordatorios.md')).toBe(
    '# Recordatorios\n\n## Pendientes\n\n- [ ] 2030-02-01 09:30 **Regar** ' +
      '[[Notas/Casa jardín/Receta|Receta]]\n  - [x] Llenar\n' +
      '\n## Completados\n\n- [x] 2030-01-15 **Pagar**\n'
  );
  expect(zip.text('LÉEME.md')).toContain('Notas: 5. Imágenes: 2.');
  expect(zip.text('LÉEME.md')).not.toContain('Imágenes que faltan');

  const entry = zip.json.notes.find((n: { id: string }) => n.id === recipe);
  expect(entry).toMatchObject({
    path: 'Notas/Casa jardín/Receta.md',
    folderIds: [folder.id],
    content: `Sigue [[${f.note}]] y [[${f.groupNote}]]`,
  });
  expect(zip.json.notes).toHaveLength(5);
  expect(zip.json.notes.find((n: { id: string }) => n.id === f.note)).not.toHaveProperty('content');
  expect(zip.json.reminders.map((r: { title: string }) => r.title)).toEqual(['Regar', 'Pagar']);
  const everything = [...zip.files.values()].map(String).join('\n');
  expect(everything).not.toContain('Secreta');
  expect(everything).not.toContain('example.test');
  expect(everything).not.toContain(f.ids.Owner);

  expect((await get('Owner', URL + '/summary')).body).toEqual({
    notes: 5,
    imageCount: 2,
    imageBytes: 2 * syntheticPng.length,
  });
});

it('una imagen con sitio en el texto sale en él y no se repite al final', async () => {
  const [{ attachment_id: image }] = await sql(
    'SELECT attachment_id FROM note_attachments WHERE note_id=$1',
    [f.note]
  );
  const content = `Antes ![[img:${image}]] después`;
  await sql('UPDATE notes SET content=$2 WHERE id=$1', [f.note, content]);
  const zip = await download('Owner');
  const picture = `![](../Im%C3%A1genes/${f.note}-1.png)`;
  const file = zip.text('Notas/Sintética.md')!;
  expect(file).toContain(`Antes ${picture} después`);
  expect(file.split(picture)).toHaveLength(2);
  expect(zip.json.notes.find((n: { id: string }) => n.id === f.note)).toMatchObject({
    content,
    images: [`Imágenes/${f.note}-1.png`],
    imageIds: [image],
  });
});

it('quien recibe una nota no se lleva los datos que la web no le enseña', async () => {
  const [folder] = await sql(
    "INSERT INTO note_groups(name,user_id) VALUES('Carpeta privada',$1) RETURNING id",
    [f.ids.Owner]
  );
  await sql('INSERT INTO note_group_items(group_id,note_id,owner_id) VALUES($1,$2,$3)', [
    folder.id,
    f.note,
    f.ids.Owner,
  ]);
  const reader = await download('Reader');
  const shared = reader.text('Compartidas conmigo/Sintética.md')!;
  expect(shared).toContain('author: "Owner"');
  expect(shared).toMatch(/^shared: "/m);
  expect(shared).not.toMatch(/^(folders|pinned|created|updated):/m);
  expect(shared).toContain(`${f.note}-1.png`);
  expect([...reader.files.values()].map(String).join('\n')).not.toContain('Carpeta privada');

  // A Editor se la comparten sin imágenes; Stranger y Revoked no reciben nada.
  await sql('UPDATE shared_notes SET include_images=false WHERE shared_with_id=$1', [f.ids.Editor]);
  expect((await download('Editor')).names).toEqual([
    'Compartidas conmigo/Sintética.md',
    'LÉEME.md',
    'Recordatorios.md',
    'olympus.json',
  ]);
  for (const who of ['Stranger', 'Revoked']) {
    expect((await download(who)).names).toEqual(['LÉEME.md', 'Recordatorios.md', 'olympus.json']);
  }
});

it('una imagen perdida o cambiada se apunta y las demás siguen', async () => {
  const second = await f.object(f.personal);
  await sql('INSERT INTO note_attachments VALUES($1,$2,1)', [f.note, second.id]);
  await fs.writeFile(path.join(f.root, 'objects', f.noteImage.key), 'otro tamaño');
  const zip = await download('Owner');
  expect(zip.files.has(`${ROOT}Imágenes/${f.note}-1.png`)).toBe(false);
  expect(zip.files.has(`${ROOT}Imágenes/${f.note}-2.png`)).toBe(true);
  expect(zip.text('LÉEME.md')).toContain(`- \`Imágenes/${f.note}-1.png\``);
  expect(zip.text('LÉEME.md')).toContain('Notas: 2. Imágenes: 2.');
});

it.each(['permiso', 'sesión', 'disco'])(
  'si cambia %s mientras se envía, se respeta',
  async change => {
    const files = await import('../../media/files');
    const open = files.openCanonical;
    const spy = jest.spyOn(files, 'openCanonical').mockImplementationOnce(async (root, key) => {
      if (change === 'disco') {
        throw Object.assign(new Error('EIO'), { code: 'EIO' });
      }
      await sql(
        change === 'permiso'
          ? 'DELETE FROM group_members WHERE user_id=$1'
          : 'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1',
        [f.ids.Reader]
      );
      return open(root, key);
    });
    try {
      if (change === 'permiso') {
        const zip = await download('Reader');
        expect(zip.files.has(`${ROOT}Imágenes/${f.groupNote}-1.png`)).toBe(false);
        expect(zip.text('LÉEME.md')).toContain(`${f.groupNote}-1.png`);
      } else {
        // La conexión se corta: el navegador lo da por descarga fallida.
        await expect(get('Reader').buffer(true).parse(binary)).rejects.toThrow();
      }
    } finally {
      spy.mockRestore();
    }
  }
);

it('una copia por cuenta, y quien se va a medias deja el sitio libre', async () => {
  // Más de lo que cabe en los búferes de la conexión, y que no se pueda comprimir.
  const { randomBytes } = await import('crypto');
  for (let n = 0; n < 200; n++) {
    await note(`Grande ${n}`, randomBytes(24_000).toString('base64'));
  }
  const server = http.createServer(f.app).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const paused = await new Promise<http.IncomingMessage>((resolve, reject) => {
      http
        .get({ port, path: URL, headers: { Cookie: f.cookies.Owner } }, resolve)
        .on('error', reject);
    });
    expect(paused.statusCode).toBe(200);
    const busy = await get('Owner');
    expect(busy.status).toBe(409);
    expect(busy.body.code).toBe('EXPORT_BUSY');
    expect((await get('Owner', URL + '/summary')).status).toBe(409);
    expect((await get('Reader', URL + '/summary')).status).toBe(200);

    paused.on('error', () => undefined);
    paused.destroy();
    let status = 409;
    for (let n = 0; n < 50 && status === 409; n++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      status = (await get('Owner', URL + '/summary')).status;
      if (status === 429) {
        break;
      }
    }
    expect([200, 429]).toContain(status);
    expect((await download('Owner')).names.length).toBeGreaterThan(200);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

it('si la sesión se cierra mientras salen las notas, la copia no se termina', async () => {
  const { randomBytes } = await import('crypto');
  for (let n = 0; n < 200; n++) {
    await note(`Grande ${n}`, randomBytes(24_000).toString('base64'));
  }
  const { Spool } = await import('../../export/spool');
  const read = Spool.prototype.read;
  let sent = 0;
  const spy = jest.spyOn(Spool.prototype, 'read').mockImplementation(function (this: never, part) {
    sent++;
    return read.call(this, part);
  });
  const server = http.createServer(f.app).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const paused = await new Promise<http.IncomingMessage>((resolve, reject) => {
      http
        .get({ port, path: URL, headers: { Cookie: f.cookies.Owner } }, resolve)
        .on('error', reject);
    });
    await sql('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1', [f.ids.Owner]);
    const complete = await new Promise(resolve => {
      paused.on('error', () => undefined);
      paused.on('close', () => resolve(paused.complete));
      paused.resume();
    });
    expect(complete).toBe(false);
    expect(sent).toBeLessThan(200);
  } finally {
    spy.mockRestore();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

it('quien se va mientras se recogen las notas detiene la recogida', async () => {
  for (let n = 0; n < 250; n++) {
    await note(`Nota ${n}`, 'texto');
  }
  const { Spool } = await import('../../export/spool');
  const write = Spool.prototype.write;
  const close = jest.spyOn(Spool.prototype, 'close');
  const server = http.createServer(f.app).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const asked = http.get({ port, path: URL, headers: { Cookie: f.cookies.Owner } });
  asked.on('error', () => undefined);
  let written = 0;
  const spy = jest.spyOn(Spool.prototype, 'write').mockImplementation(async function (
    this: never,
    text
  ) {
    if (++written === 1) {
      asked.destroy();
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return write.call(this, text);
  });
  try {
    for (let n = 0; n < 100 && close.mock.calls.length < 2; n++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    // Los dos temporales cerrados sin haber pasado de la primera página de notas.
    expect(close).toHaveBeenCalledTimes(2);
    expect(written).toBeGreaterThan(0);
    expect(written).toBeLessThan(250);
    expect((await get('Owner', URL + '/summary')).status).toBe(200);
  } finally {
    spy.mockRestore();
    close.mockRestore();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

it('sin cookie de medios no hay copia, y la undécima de la hora espera', async () => {
  expect((await request(f.app).get(URL)).status).toBe(401);
  for (let n = 0; n < 10; n++) {
    expect((await get('Stranger', URL + '/summary')).status).toBe(200);
  }
  expect((await get('Stranger', URL + '/summary')).status).toBe(429);
  expect((await get('Reader', URL + '/summary')).status).toBe(200);
});

it('quien se va mientras se hace el índice no espera a las consultas que quedan', async () => {
  const { collect } = await import('../../export/collect');
  const gone = new AbortController();
  const asked: string[] = [];
  const pool = f.db.pool;
  const client = await pool.connect();
  const query = client.query.bind(client) as (...args: unknown[]) => unknown;
  const spy = jest.spyOn(client, 'query').mockImplementation(((...args: unknown[]) => {
    asked.push(String(args[0]));
    if (asked[asked.length - 1].includes('FROM note_groups WHERE')) {
      gone.abort();
    }
    return query(...args);
  }) as never);
  client.release();
  try {
    await expect(collect(pool, f.ids.Owner, new Date(), gone.signal)).rejects.toThrow();
  } finally {
    spy.mockRestore();
  }
  const selects = asked.filter(text => /^\s*(SELECT|WITH)/i.test(text));
  expect(selects).toHaveLength(1);
});

it('lleva las plantillas aparte, con sus huecos y lo que rellenan', async () => {
  const [folder] = await sql(
    "INSERT INTO note_groups(name,user_id) VALUES('Viajes',$1) RETURNING id",
    [f.ids.Owner]
  );
  const add = `INSERT INTO note_templates(id,user_id,name,title,content,folder_id,reminder_days,reminder_time)
     VALUES(gen_random_uuid(),$1,$2,'Viaje a {{?Destino}}','- [ ] Billetes',$3,1,'09:00')`;
  await sql(add, [f.ids.Owner, 'Viaje', folder.id]);
  await sql(add, [f.ids.Owner, 'viaje', null]);
  await sql(add, [f.ids.Stranger, 'Secreta', null]);

  const zip = await download('Owner');
  const paths = zip.names.filter(name => name.startsWith('Plantillas/'));
  expect(paths).toHaveLength(2);
  expect(paths).toContain('Plantillas/Viaje.md');
  const file = zip.text('Plantillas/Viaje.md');
  expect(file).toContain('title: "Viaje a {{?Destino}}"');
  expect(file).toContain('folder: "Viajes"');
  expect(file).toMatch(/---\n- \[ \] Billetes\n$/);
  expect(zip.json.templates).toHaveLength(2);
  expect(zip.json.templates[0]).toMatchObject({
    name: 'Viaje',
    path: 'Plantillas/Viaje.md',
    reminder: { days: 1, time: '09:00' },
  });
  expect(JSON.stringify(zip.json)).not.toContain('Secreta');
});

it('en las notas de grupo, las tareas llevan el nombre de quien sigue en el grupo', async () => {
  const content = `- [ ] Pan [[@${f.ids.Owner}]]\n- [ ] Vino [[@${f.ids.Stranger}]]`;
  await sql('UPDATE group_notes SET content=$2 WHERE id=$1', [f.groupNote, content]);
  const zip = await download('Owner');
  const text = zip.text('Grupos/Grupo sintético/Sintética.md');
  const [{ username }] = await sql('SELECT username FROM users WHERE id=$1', [f.ids.Owner]);
  expect(text).toContain(`- [ ] Pan @${username}\n- [ ] Vino @alguien`);
  expect(text).not.toContain(f.ids.Stranger);
  // En el manifiesto queda como estaba, para poder volver a traerla.
  expect(zip.json.notes.find((n: { id: string }) => n.id === f.groupNote).content).toBe(content);
});
