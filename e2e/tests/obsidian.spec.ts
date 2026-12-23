import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import * as http from 'node:http';
import * as https from 'node:https';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { expectInsideOf, lowContrastTexts, offStyle } from '../helpers/layout';
import { png } from '../helpers/images';
import { openNote } from '../helpers/notes';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';

/** Entre el programa y Olympus: deja pasar todo y puede perder la respuesta de una subida. */
async function relay(target: string) {
  const state = { lose: null as RegExp | null };
  const server = http.createServer((incoming, outgoing) => {
    const upstream = https.request(
      new URL(incoming.url!, target),
      {
        method: incoming.method,
        headers: { ...incoming.headers, host: new URL(target).host },
        rejectUnauthorized: false,
      },
      answer => {
        if (incoming.method === 'PUT' && state.lose?.test(incoming.url!)) {
          state.lose = null;
          answer.resume();
          answer.on('end', () => outgoing.destroy());
          return;
        }
        outgoing.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(outgoing);
      }
    );
    upstream.on('error', () => outgoing.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { state, server, url: `http://127.0.0.1:${port}` };
}

for (const [name, viewport] of Object.entries({
  ancho: { width: 1280, height: 800 },
  móvil: { width: 390, height: 844 },
})) {
  test(`crear la llave de Obsidian en ${name}`, async ({ page, request }) => {
    await page.setViewportSize(viewport);
    const user = await createUser(request);
    await loginUI(page, user);
    await page.goto('/settings');
    const section = page.locator('#cuenta-asistente');
    await section.getByRole('button', { name: 'Crear una llave' }).click();
    const dialog = page.getByRole('dialog', { name: 'Crear una llave' });
    await dialog.getByLabel(/^Obsidian/).check();
    await dialog.getByLabel('Nombre').fill('Obsidian en el PC');
    await dialog.getByLabel('Tu contraseña de Olympus').fill(user.password);
    await page.screenshot({ path: `test-results/obsidian-formulario-${name}.png` });
    await expectInsideOf(page, '.read-key-form button', '[role="dialog"]');
    expect(await lowContrastTexts(page, '.read-key-form')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Crear llave' }).click();

    await expect(section.getByLabel('La llave', { exact: true })).toHaveValue(/^olk_/);
    // Los pasos no caben en una pantalla: para verlos juntos, la captura usa una más alta.
    await page.setViewportSize({ ...viewport, height: 2400 });
    await page.screenshot({ path: `test-results/obsidian-pasos-${name}.png` });
    await page.setViewportSize(viewport);
    for (const inside of ['button', 'textarea', 'a']) {
      await expectInsideOf(page, `#cuenta-asistente ${inside}`, '#cuenta-asistente');
    }
    expect(await lowContrastTexts(page, '#cuenta-asistente')).toEqual([]);
    expect(await offStyle(page)).toEqual([]);
    await expect(section.getByRole('listitem').last()).toContainText(
      'Para Obsidian: lee y cambia. Todas tus notas.'
    );
  });
}

test('la bóveda y las notas se mantienen iguales en los dos sentidos', async ({
  page,
  request,
  baseURL,
}) => {
  const user = await createUser(request);
  const headers = auth(await apiToken(request, user));
  const add = async (title: string, content: string) => {
    const created = await request.post('/api/notes', { headers, data: { title, content } });
    return (await created.json()).note.id as string;
  };
  const notes = async (from = '/api/notes') => {
    const answer = await request.get(from, { headers });
    expect(answer.status()).toBe(200);
    return ((await answer.json()).notes as { id: string; title: string; content: string }[])
      .map(({ title, content }) => [title, content])
      .sort((a, b) => a[0].localeCompare(b[0]));
  };
  const roma = await add('Viaje a Roma', 'Llevar libro');
  await add('Diario', `Ver [[${roma}]]`);
  const folder = await request.post('/api/groups', {
    headers,
    data: { name: 'Viajes', noteIds: [roma] },
  });
  expect(folder.ok()).toBe(true);

  // El programa y la llave salen de la web, como los tendría cualquiera.
  await loginUI(page, user);
  await page.goto('/settings');
  const section = page.locator('#cuenta-asistente');
  const arriving = page.waitForEvent('download');
  await section.getByRole('link', { name: 'Descargar el programa' }).click();
  const download = await arriving;
  expect(download.suggestedFilename()).toBe('olympus-obsidian.mjs');
  const key = await request.post('/api/account/read-keys', {
    headers,
    data: {
      name: 'PC',
      purpose: 'obsidian',
      days: 30,
      allNotes: true,
      folderIds: [],
      reminders: false,
      password: user.password,
    },
  });
  expect(key.status(), await key.text()).toBe(201);
  const { token } = await key.json();

  const home = await mkdtemp(join(tmpdir(), 'olympus-obsidian-'));
  const vault = join(home, 'Olympus');
  const program = join(home, 'olympus-obsidian.mjs');
  await download.saveAs(program);
  const { state, server, url } = await relay(baseURL!);

  const run = (order: string[], input = '') =>
    new Promise<{ code: number | null; text: string }>(done => {
      const child = spawn(process.execPath, [program, ...order], {
        env: {
          PATH: process.env.PATH,
          HOME: home,
          XDG_CONFIG_HOME: join(home, 'config'),
          XDG_STATE_HOME: join(home, 'state'),
        },
      });
      let text = '';
      child.stdout.on('data', part => (text += part));
      child.stderr.on('data', part => (text += part));
      child.on('close', code => done({ code, text }));
      child.stdin.end(input);
    });
  const sync = async (...options: string[]) => {
    const { code, text } = await run(['sincronizar', ...options]);
    expect(code, text).toBe(0);
    return text;
  };
  /** Escribe como lo haría Obsidian hace un minuto: lo recién tocado espera a la pasada siguiente. */
  const write = async (file: string, text: string | Buffer) => {
    await writeFile(join(vault, file), text);
    const before = new Date(Date.now() - 60_000);
    await utimes(join(vault, file), before, before);
  };
  const read = (file: string) => readFile(join(vault, file), 'utf8');
  const files = async () =>
    (await readdir(vault, { recursive: true })).filter(f => /^[^.].*\.md$/.test(f)).sort();

  try {
    const prepared = await run(['preparar', vault], `${url}\n${token}\n`);
    expect(prepared.code, prepared.text).toBe(0);
    expect(prepared.text).toContain('La llave ve 2 notas y 1 carpeta.');
    expect(prepared.text).not.toContain(token);

    // De Olympus a la bóveda
    await sync();
    expect(await files()).toEqual(['Diario.md', 'Viajes/Viaje a Roma.md']);
    expect(await read('Diario.md')).toContain('Ver [[Viajes/Viaje a Roma|Viaje a Roma]]');
    expect(await sync()).toContain('Todo al día');

    // De la bóveda a Olympus: cambiar, crear y renombrar
    await write('Diario.md', (await read('Diario.md')).replace('Ver ', 'Hoy: '));
    await write('Idea.md', 'Escrita en Obsidian');
    await rename(join(vault, 'Viajes/Viaje a Roma.md'), join(vault, 'Viajes/Roma en mayo.md'));
    await sync();
    expect(await notes()).toEqual([
      ['Diario', `Hoy: [[${roma}]]`],
      ['Idea', 'Escrita en Obsidian'],
      ['Roma en mayo', 'Llevar libro'],
    ]);

    // Los dos lados a la vez: se guardan las dos versiones
    await write('Idea.md', (await read('Idea.md')).replace('Escrita en', 'Mejorada en'));
    const all = (await (await request.get('/api/notes', { headers })).json()).notes;
    const idea = all.find((n: { title: string }) => n.title === 'Idea');
    const edited = await request.put(`/api/notes/${idea.id}`, {
      headers,
      data: { title: 'Idea', content: 'Mejorada en Olympus', version: idea.version },
    });
    expect(edited.status(), await edited.text()).toBe(200);
    expect(await sync()).toContain('1 con dos versiones');
    const copy = (await files()).find(f => f.startsWith('Idea (tu versión '))!;
    await write(copy, await read(copy));
    await sync();
    const both = (await notes()).filter(([title]) => title.startsWith('Idea'));
    expect(both).toEqual([
      ['Idea', 'Mejorada en Olympus'],
      [expect.stringMatching(/^Idea \(tu versión /), 'Mejorada en Obsidian'],
    ]);

    // Borrar en un lado manda a la papelera del otro
    await rm(join(vault, 'Diario.md'));
    expect((await request.delete(`/api/notes/${roma}`, { headers })).ok()).toBe(true);
    await sync();
    expect((await notes('/api/notes/trash')).map(([title]) => title)).toEqual([
      'Diario',
      'Roma en mayo',
    ]);
    expect((await files()).filter(f => !f.startsWith('Idea'))).toEqual([]);

    // La nota llega a Olympus y su respuesta se pierde: la pasada siguiente no la repite
    await write('Cortada.md', 'Una sola vez');
    state.lose = /\/notes\/[^/]+$/;
    await run(['sincronizar']);
    expect(state.lose).toBeNull();
    await sync();
    expect((await notes()).filter(([title]) => title === 'Cortada')).toHaveLength(1);

    // Una imagen pegada en medio del texto sube, aunque se pierda la respuesta, y queda en su sitio
    await write('foto.png', png('azul').buffer);
    const written = 'Antes\n\n![[foto.png|300]]\n\nDespués';
    await write('Con foto.md', written);
    state.lose = /\/images\/[^/]+$/;
    await run(['sincronizar']);
    expect(state.lose).toBeNull();
    expect((await run(['estado'])).text).toContain('la imagen foto.png no se ha podido enviar');
    // Tras un corte espera diez minutos, salvo que se vuelva a guardar la foto
    await utimes(join(vault, 'foto.png'), new Date(), new Date(Date.now() - 30_000));
    await sync();
    expect(await sync()).toContain('Todo al día');
    expect(await read('Con foto.md')).toContain(written);
    const illustrated = (await (await request.get('/api/notes', { headers })).json()).notes.find(
      (n: { title: string }) => n.title === 'Con foto'
    );
    expect(illustrated.attachments).toHaveLength(1);
    expect(illustrated.content).toBe(
      `Antes\n\n![[img:${illustrated.attachments[0].id}]]\n\nDespués`
    );
    await page.goto('/notes');
    const editor = await openNote(page, illustrated.id);
    await expect(editor.locator('.note-picture img')).toHaveJSProperty('naturalWidth', 16);
    await expectInsideOf(page, '.note-picture-remove', '.note-picture');
    await page.screenshot({ path: 'test-results/obsidian-imagen.png' });

    // Un disco sin montar parece una bóveda vacía: no se borra nada
    const before = await notes();
    await rename(vault, `${vault}-fuera`);
    const missing = await run(['sincronizar']);
    expect(missing.code).toBe(1);
    expect(missing.text).toContain('no es la bóveda de Olympus');
    expect(await notes()).toEqual(before);
  } finally {
    server.close();
    await rm(home, { recursive: true, force: true });
  }
});
