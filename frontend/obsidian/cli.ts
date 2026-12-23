import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { openApi, serverUrl, Stop } from './api';
import { Config, readConfig, stateFolder, Store, writeConfig } from './state';
import { Options, summary, syncOnce } from './sync';
import { codeOf, MARK, Vault } from './vault';

const HELP = `Olympus Scribe en Obsidian: mantiene iguales una carpeta de archivos y tus notas.

  preparar [carpeta]     Elige la carpeta (nueva o vacía), la dirección y la llave
  sincronizar            Una pasada en los dos sentidos
    --cada 60            Sigue en marcha, con una pasada cada tantos segundos
    --simular            Dice qué haría, sin cambiar nada
    --confirmar-borrados Acepta que hayan desaparecido más de cinco notas de golpe
    --reconciliar        Tras restaurar una copia: no borra nada y, ante la duda, guarda las dos
  estado                 Cómo fue la última pasada y qué se quedó sin sincronizar`;

const say = (text: string) => process.stdout.write(text + '\n');

/** Preguntas por teclado. La llave no se ve al escribirla. */
function keyboard() {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) {
        process.stdout.write(chunk as Buffer);
      }
      done();
    },
  });
  const terminal = !!process.stdin.isTTY;
  const reader = createInterface({ input: process.stdin, output, terminal });
  reader.on('SIGINT', () => process.exit(130));
  const lines = reader[Symbol.asyncIterator]();
  return {
    async ask(question: string, secret = false): Promise<string> {
      process.stdout.write(question);
      hidden = secret;
      const { value, done } = await lines.next();
      hidden = false;
      if (secret || !terminal) {
        process.stdout.write('\n');
      }
      if (done) {
        throw new Stop('Faltan datos: no se ha preparado nada.');
      }
      return value.trim();
    },
    close: () => reader.close(),
  };
}

/** Una carpeta que ya es de otra bóveda no se mezcla nunca con esta. */
async function assertUsable(folder: string): Promise<void> {
  for (let at = folder; ; at = path.dirname(at)) {
    const inside = at !== folder;
    const other = inside && (await new Vault(at).exists('.obsidian'));
    if (other || (inside && (await new Vault(at).exists(MARK)))) {
      throw new Stop('Esa carpeta está dentro de otra bóveda. Elige una aparte.');
    }
    if (at === path.dirname(at)) {
      break;
    }
  }
  const names = await fs.readdir(folder);
  if (names.some(name => name !== '.obsidian')) {
    throw new Stop('Esa carpeta no está vacía. Elige una nueva: así no se mezcla con nada.');
  }
}

async function prepare(argument: string | undefined): Promise<void> {
  const keys = keyboard();
  try {
    const typed = argument ?? (await keys.ask('Carpeta de la bóveda (nueva o vacía): '));
    if (!typed) {
      throw new Stop('Falta la carpeta.');
    }
    const home = process.env.HOME ?? process.env.USERPROFILE ?? '~';
    const wanted = path.resolve(typed.replace(/^~(?=$|[\\/])/, home));
    const server = serverUrl(await keys.ask('Dirección de Olympus (https://...): '));
    const key = await keys.ask('Llave de Obsidian (no se ve al escribirla): ', true);
    if (!/^olk_[\w-]+$/.test(key)) {
      throw new Stop('Eso no parece una llave. Se crea en Ajustes, en Conectar otros programas.');
    }
    const listing = await openApi(server, key).list();

    await fs.mkdir(wanted, { recursive: true });
    const folder = await fs.realpath(wanted);
    const vault = new Vault(folder);
    let mark = await vault.readMark();
    if (!mark) {
      await assertUsable(folder);
      mark = { id: randomUUID(), counter: 0 };
      await Store.create(stateFolder(mark.id), fresh(mark.id, 0, listing.account));
      await vault.writeMark(mark);
    } else if (!(await Store.open(stateFolder(mark.id)))) {
      // Una bóveda que venía de otro equipo: la primera pasada tiene que ser --reconciliar.
      await Store.create(stateFolder(mark.id), fresh(mark.id, -1, undefined));
    }
    await writeConfig({ server, key, folder, vault: mark.id });
    const notes = listing.notes.length;
    const folders = listing.folders.length;
    say(
      `Preparada. La llave ve ${notes} ${notes === 1 ? 'nota' : 'notas'} y ${folders} ${folders === 1 ? 'carpeta' : 'carpetas'}.`
    );
    say('Para ver qué hará:  sincronizar --simular');
  } finally {
    keys.close();
  }
}

const fresh = (vault: string, counter: number, account: string | undefined) => ({
  vault,
  counter,
  raising: false,
  account,
  folders: [],
});

async function load(): Promise<{ config: Config; folder: string }> {
  const config = await readConfig();
  if (!config) {
    throw new Stop('Falta preparar la bóveda:  preparar');
  }
  return { config, folder: stateFolder(config.vault) };
}

async function pass(options: Options, api: ReturnType<typeof openApi>, config: Config) {
  const folder = stateFolder(config.vault);
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const unlock = await Store.lock(folder);
  try {
    const store = await Store.open(folder);
    if (!store) {
      throw new Stop('Falta lo que el programa recordaba de la bóveda. Vuelve a prepararla.');
    }
    return await syncOnce(new Vault(config.folder), store, api, options);
  } finally {
    await unlock();
  }
}

async function synchronize(options: Options, every: number | undefined): Promise<void> {
  const { config } = await load();
  const api = openApi(serverUrl(config.server), config.key);
  if (every === undefined) {
    const report = await pass(options, api, config);
    say((options.simulate ? 'Se haría: ' : '') + summary(report));
    if (options.simulate) {
      report.problems.forEach(p => say(`  ${p.path}: ${p.why}`));
    }
    return;
  }
  let stop = false;
  let wake = () => {};
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      stop = true;
      wake();
    });
  }
  let last = '';
  while (!stop) {
    let text: string;
    try {
      text = summary(await pass(options, api, config));
    } catch (error) {
      text = explain(error);
    }
    if (text !== last) {
      say(text);
      last = text;
    }
    if (!stop) {
      await new Promise<void>(done => {
        const timer = setTimeout(done, every * 1000);
        wake = () => {
          clearTimeout(timer);
          done();
        };
      });
    }
  }
}

async function status(): Promise<void> {
  const { config, folder } = await load();
  const store = await Store.open(folder);
  say(`Bóveda: ${config.folder}`);
  say(`Olympus: ${config.server}`);
  if (!store?.state.last) {
    say('Todavía no se ha sincronizado.');
    return;
  }
  const { at, summary: text, problems } = store.state.last;
  say(`Notas: ${store.entries.size}`);
  say(`Última pasada: ${new Date(at).toLocaleString('es-ES')}. ${text}`);
  problems.forEach(p => say(`  ${p.path}: ${p.why}`));
}

/** Sin rutas: un error del sistema las lleva dentro, y son títulos. */
const explain = (error: unknown): string =>
  error instanceof Stop
    ? error.message
    : `Ha fallado algo inesperado (${codeOf(error) ?? (error as Error).name}). No se ha perdido nada; se puede repetir.`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      cada: { type: 'string' },
      simular: { type: 'boolean' },
      'confirmar-borrados': { type: 'boolean' },
      reconciliar: { type: 'boolean' },
      ayuda: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  const [command, argument] = positionals;
  if (values.ayuda || values.help || !command) {
    say(HELP);
    return;
  }
  const options: Options = {
    simulate: values.simular,
    confirmDeletes: values['confirmar-borrados'],
    reconcile: values.reconciliar,
  };
  const every = values.cada === undefined ? undefined : Number(values.cada);
  if (every !== undefined && !(every >= 10 && every <= 86_400)) {
    throw new Stop('--cada va en segundos, de 10 a 86400.');
  }
  if (every !== undefined && Object.values(options).some(Boolean)) {
    throw new Stop('--cada no se puede juntar con las demás opciones.');
  }
  if (command === 'preparar') {
    await prepare(argument);
  } else if (command === 'sincronizar') {
    await synchronize(options, every);
  } else if (command === 'estado') {
    await status();
  } else {
    throw new Stop(`No conozco «${command}».\n\n${HELP}`);
  }
}

main().catch((error: unknown) => {
  const wrongOption = codeOf(error)?.startsWith('ERR_PARSE_ARGS');
  process.stderr.write((wrongOption ? HELP : explain(error)) + '\n');
  process.exitCode = 1;
});
