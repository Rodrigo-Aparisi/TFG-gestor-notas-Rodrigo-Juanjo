import bcrypt from 'bcrypt';
import request from 'supertest';
import { createPushJobs } from '../../push/jobs';
import { runPushJob } from '../../push/worker';
import { createOwnedGroup } from '../helpers/ownedGroup';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>, group: string;
beforeAll(async () => {
  f = await openSharingFixture();
});
afterAll(async () => {
  await f?.close();
});
beforeEach(async () => {
  s = await seedSharing(f);
  for (const [name, id] of Object.entries(s.ids)) {
    await sql('INSERT INTO push_settings(user_id,shared_new) VALUES($1,false)', [id]);
    await sql(
      `INSERT INTO push_devices(user_id,kind,endpoint,p256dh,auth,name) VALUES($1,'web',$2,'p','a',$3)`,
      [id, 'https://fcm.googleapis.com/' + name, name]
    );
  }
  group = await createOwnedGroup(f.db.pool, s.ids.Owner);
  await join('Reader');
  await join('Editor');
  await sql("UPDATE user_groups SET name='Piso' WHERE id=$1", [group]);
});

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
const join = (name: string) =>
  sql("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'member')", [
    group,
    s.ids[name],
  ]);
const leave = (name: string) =>
  sql('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [group, s.ids[name]]);
const call = async (
  role: string,
  method: 'get' | 'post' | 'put' | 'delete',
  url: string,
  body: object = {},
  status = 200
) => {
  const response = await request(f.app)[method](url).set(s.headers[role]).send(body);
  expect({ status: response.status, body: response.body }).toMatchObject({ status });
  return response.body;
};
const to = (name: string, due?: string) => `[[@${s.ids[name]}${due ? `|${due}` : ''}]]`;
const url = (id: string) => `/api/user-groups/${group}/notes/${id}`;
/** Una nota del grupo escrita por Owner. */
const write = async (content: string, title = 'Cena'): Promise<string> =>
  (await call('Owner', 'post', `/api/user-groups/${group}/notes`, { title, content }, 201)).note.id;
const rewrite = async (id: string, content: string) =>
  call('Owner', 'put', url(id), { content, version: (await note(id)).version });
const note = async (id: string) =>
  (await sql('SELECT content,version FROM group_notes WHERE id=$1', [id]))[0];
const tasks = async (name: string) => (await call(name, 'get', '/api/tasks')).tasks;
const texts = async (name: string) =>
  (await tasks(name)).map((task: { text: string }) => task.text);
const check = (name: string, task: object, status = 200, done = true) => {
  const { groupNoteId, version, line, text, due } = task as Record<string, unknown>;
  return call(
    name,
    'post',
    '/api/tasks/check',
    { groupNoteId, version, line, text, due, done },
    status
  );
};
async function said(minutes = 2): Promise<string[]> {
  const out: string[] = [];
  const jobs = createPushJobs(f.db.pool, () => new Date(Date.now() + minutes * 60_000));
  while (
    await runPushJob({
      jobs,
      enabled: () => true,
      send: async ({ endpoint }, payload) => {
        const { title, body } = JSON.parse(payload);
        out.push(`${endpoint.split('/').pop()}: ${title} / ${body}`);
        return 'sent';
      },
    })
  ) {
    // hasta vaciar la cola
  }
  return out.sort();
}

describe('La lista de cada persona', () => {
  it('sale del texto, con la nota y el grupo, primero lo que antes toca', async () => {
    const id = await write(
      `Menú\n- [ ] Vino ${to('Reader')}\n- [ ] Pan ${to('Reader', '2027-01-02')}\n` +
        `- [x] Mesa ${to('Reader')}\n- [ ] Sillas ${to('Editor')}`
    );
    expect(await tasks('Reader')).toEqual([
      {
        groupNoteId: id,
        line: 2,
        text: 'Pan',
        due: '2027-01-02',
        version: 1,
        title: 'Cena',
        group: { id: group, name: 'Piso' },
      },
      expect.objectContaining({ line: 1, text: 'Vino', due: null }),
    ]);
    expect(await texts('Editor')).toEqual(['Sillas']);
    expect(await texts('Owner')).toEqual([]);
  });

  it('la nota manda: guardar y restaurar la rehacen', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    // Si no, los dos textos seguidos quedan en la misma versión.
    await sql(
      "UPDATE note_versions SET started_at=started_at-interval '1 day',saved_at=saved_at-interval '1 day'"
    );
    await rewrite(id, `- [ ] Vino ${to('Editor')}`);
    expect([await texts('Reader'), await texts('Editor')]).toEqual([[], ['Vino']]);

    const { versions } = await call('Owner', 'get', `${url(id)}/history`);
    await call('Owner', 'post', `${url(id)}/history/${versions[1].id}/restore`, {
      version: (await note(id)).version,
    });
    expect([await texts('Reader'), await texts('Editor')]).toEqual([['Pan'], []]);
  });

  it('solo la ve quien está en el grupo: al salir deja de verla y al volver la ve', async () => {
    await write(`- [ ] Pan ${to('Reader')}\n- [ ] Vino ${to('Stranger')}`);
    expect(await texts('Stranger')).toEqual([]);
    await leave('Reader');
    expect(await texts('Reader')).toEqual([]);
    await join('Reader');
    expect(await texts('Reader')).toEqual(['Pan']);
  });

  it('una marca de una cuenta que no existe no estorba al guardar', async () => {
    const nobody = '[[@99999999-9999-4999-8999-999999999999]]';
    await write(`- [ ] Pan ${nobody}\n- [ ] Vino ${to('Reader')}`);
    expect(await texts('Reader')).toEqual(['Vino']);
    expect(await sql('SELECT 1 FROM group_tasks')).toHaveLength(1);
  });

  it('borrar la nota, el grupo o la cuenta no deja tareas', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    await call('Owner', 'delete', url(id));
    expect(await sql('SELECT 1 FROM group_tasks')).toEqual([]);

    await write(`- [ ] Pan ${to('Reader')}\n- [ ] Vino ${to('Editor')}`);
    await sql('UPDATE users SET password=$2 WHERE id=$1', [
      s.ids.Reader,
      await bcrypt.hash('Clave-sintetica-1', 4),
    ]);
    const { deleteAccountSafely } = await import('../../services/accountDeletion');
    await deleteAccountSafely(s.ids.Reader, 'Clave-sintetica-1');
    expect(await sql('SELECT text FROM group_tasks')).toEqual([{ text: 'Vino' }]);
    await sql('DELETE FROM user_groups WHERE id=$1', [group]);
    expect(await sql('SELECT 1 FROM group_tasks')).toEqual([]);
  });

  it('sin sesión no se entra', async () => {
    expect((await request(f.app).get('/api/tasks')).status).toBe(401);
    const { Authorization: _, ...anonymous } = s.headers.Reader;
    const check = await request(f.app).post('/api/tasks/check').set(anonymous).send({});
    expect(check.status).toBe(401);
  });
});

describe('Marcar una tarea', () => {
  it('cambia solo la casilla, la puede marcar quien no escribió la nota y queda en el historial', async () => {
    const id = await write(`Menú\r\n  * [ ] **Pan** ${to('Reader', '2027-01-02')}  \r\nfin`);
    const [task] = await tasks('Reader');
    expect(await check('Reader', task)).toEqual({
      version: 2,
      line: 1,
      done: true,
      current: true,
    });
    expect((await note(id)).content).toBe(
      `Menú\r\n  * [x] **Pan** ${to('Reader', '2027-01-02')}  \r\nfin`
    );
    expect(await texts('Reader')).toEqual([]);
    const [last] = (await call('Owner', 'get', `${url(id)}/history`)).versions;
    expect(JSON.stringify(last)).toContain('Reader');

    await check('Reader', { ...task, version: 2 }, 200, false);
    expect(await texts('Reader')).toEqual(['**Pan**']);
  });

  it('si la nota ha cambiado, la busca por su texto', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    const [task] = await tasks('Reader');
    await rewrite(id, `Título\n- [ ] Vino ${to('Reader')}\n- [ ] Pan ${to('Reader')}`);
    expect(await check('Reader', task)).toMatchObject({ line: 2, current: false });
    expect((await note(id)).content).toBe(
      `Título\n- [ ] Vino ${to('Reader')}\n- [x] Pan ${to('Reader')}`
    );
  });

  it('si no sabe cuál es, no toca nada', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    const [task] = await tasks('Reader');
    for (const content of [
      `Dos\n- [ ] Pan ${to('Reader')}\n- [ ] Pan ${to('Reader')}`,
      `- [ ] Pan integral ${to('Reader')}`,
      `- [ ] Pan ${to('Editor')}`,
    ]) {
      await rewrite(id, content);
      await check('Reader', task, 409);
      expect((await note(id)).content).toBe(content);
    }
  });

  it('dos líneas iguales: con la nota sin cambiar marca la suya', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}\n- [ ] Pan ${to('Reader')}`);
    await check('Reader', (await tasks('Reader'))[1]);
    expect((await note(id)).content).toBe(`- [ ] Pan ${to('Reader')}\n- [x] Pan ${to('Reader')}`);
  });

  it('una muy larga con un emoji donde se corta también se marca', async () => {
    const id = await write(`- [ ] ${'a'.repeat(499)}😀 ${to('Reader')}`);
    await check('Reader', (await tasks('Reader'))[0]);
    expect((await note(id)).content).toMatch(/^- \[x\] a/);
  });

  it('una muy larga que ha cambiado por el final no se toma por la misma', async () => {
    const long = 'a'.repeat(510);
    const id = await write(`- [ ] ${long} ${to('Reader')}`);
    const [task] = await tasks('Reader');
    const content = `- [ ] ${long} y otra cosa ${to('Reader')}`;
    await rewrite(id, content);
    await check('Reader', task, 409);
    expect((await note(id)).content).toBe(content);
    await check('Reader', (await tasks('Reader'))[0]);
  });

  it('marcar dos veces a la vez la marca una', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    const [task] = await tasks('Reader');
    await Promise.all([check('Reader', task), check('Reader', task)]);
    expect(await note(id)).toEqual({ content: `- [x] Pan ${to('Reader')}`, version: 2 });
  });

  it('nadie marca la de otra persona, y desde fuera la nota no existe', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}\n- [ ] Vino ${to('Stranger')}`);
    const [task] = await tasks('Reader');
    await check('Editor', task, 409);
    const outside = await check('Stranger', { ...task, line: 1, text: 'Vino' }, 404);
    const missing = await check(
      'Stranger',
      { ...task, groupNoteId: '99999999-9999-4999-8999-999999999999' },
      404
    );
    expect(outside).toEqual(missing);
    await leave('Reader');
    await check('Reader', task, 404);
    expect((await note(id)).version).toBe(1);
  });

  it('rechaza lo que no entiende', async () => {
    await call('Reader', 'post', '/api/tasks/check', { groupNoteId: 'x', done: true }, 400);
  });
});

describe('Aviso al asignar', () => {
  it('llega uno por nota al cabo de un minuto, sin el texto de la tarea', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}\n- [ ] Yo ${to('Owner')}`);
    await rewrite(id, `- [ ] Pan ${to('Reader')}\n- [ ] Vino ${to('Reader')}`);
    expect(await said(0)).toEqual([]);
    expect(await said()).toEqual(['Reader: Owner te ha asignado tareas en Piso / Cena']);
    // Lo que ya se avisó no se repite al retocar la nota ni al marcar.
    await rewrite(id, `- [ ] Pan duro ${to('Reader')}\n- [x] Vino ${to('Reader')}`);
    expect(await said()).toEqual([]);
    await rewrite(
      id,
      `- [ ] Pan ${to('Reader')}\n- [x] Vino ${to('Reader')}\n- [ ] Té ${to('Reader')}`
    );
    expect(await said()).toEqual(['Reader: Owner te ha asignado tareas en Piso / Cena']);
  });

  it('cortar una tarea ya avisada y pegarla en otro sitio no la avisa otra vez', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}\n- [ ] Vino ${to('Reader')}`);
    expect(await said()).toHaveLength(1);
    await rewrite(id, `- [ ] Vino ${to('Reader')}`);
    await rewrite(id, `- [ ] Vino ${to('Reader')}\n- [ ] Pan ${to('Reader')}`);
    expect(await said()).toEqual([]);

    // Pasado un día ya no es moverla: es pedirla otra vez.
    await rewrite(id, `- [ ] Vino ${to('Reader')}`);
    await sql("UPDATE group_tasks_gone SET gone_at=gone_at-interval '25 hours'");
    await rewrite(id, `- [ ] Vino ${to('Reader')}\n- [ ] Pan ${to('Reader')}`);
    expect(await said()).toHaveLength(1);
  });

  it('si se cortó antes de salir el aviso, al pegarla sí llega', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    await rewrite(id, 'Nada');
    expect(await said()).toEqual([]);
    await rewrite(id, `- [ ] Pan ${to('Reader')}`);
    expect(await said()).toHaveLength(1);
  });

  it('añadir una ya hecha no avisa; una nueva sí, aunque a la vez se marque otra', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}`);
    expect(await said()).toHaveLength(1);
    await rewrite(id, `- [ ] Pan ${to('Reader')}\n- [x] Sal ${to('Reader')}`);
    expect(await said()).toEqual([]);
    await rewrite(
      id,
      `- [x] Pan ${to('Reader')}\n- [x] Sal ${to('Reader')}\n- [ ] Vino ${to('Reader')}`
    );
    expect(await said()).toHaveLength(1);
  });

  it('no llega si se quitó a tiempo, si salió del grupo, si no es del grupo o si lo apagó', async () => {
    const id = await write(`- [ ] Pan ${to('Reader')}\n- [ ] Vino ${to('Stranger')}`);
    await rewrite(id, 'Nada');
    expect(await said()).toEqual([]);

    await rewrite(id, `- [ ] Pan ${to('Reader')}`);
    await leave('Reader');
    expect(await said()).toEqual([]);

    await sql('UPDATE push_settings SET tasks=false WHERE user_id=$1', [s.ids.Editor]);
    await rewrite(id, `- [ ] Pan ${to('Editor')}`);
    expect(
      await sql("SELECT 1 FROM push_jobs WHERE kind='task_assigned' AND sent_at IS NULL")
    ).toEqual([]);
  });

  it('con el título escondido no dice de qué nota es', async () => {
    await sql('UPDATE push_settings SET show_title=false');
    await write(`- [ ] Pan ${to('Reader')}`);
    expect(await said()).toEqual(['Reader: Tienes una tarea nueva / Desbloquea para verlo']);
  });
});
