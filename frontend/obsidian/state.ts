import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Stop } from './api';
import { Image, isId } from './file';
import { codeOf, writeWhole } from './vault';

/** Una imagen de la persona que ha subido a esta nota, o que está subiendo. */
export interface Upload {
  hash: string;
  id: string;
  /** Se apunta antes de mandarla, para repetir con el mismo id. `placed`: el texto ya la lleva. */
  step: 'sending' | 'done' | 'placed';
}
/** Una que no ha podido subir: no se vuelve a probar hasta que cambie o pase un rato. */
export interface Rejected {
  stamp: string;
  why: string;
  until: number;
}

/** Lo último que se supo de una nota cuando el archivo y Olympus decían lo mismo. */
export interface Entry {
  id: string;
  rev: string;
  /** Se apunta antes de crearla en Olympus: si se corta ahí, no saldrán dos. */
  born?: true;
  /** A medio crear: el id que aún lleva su archivo, el de la nota borrada a la que sustituye. */
  was?: string;
  path: string;
  title: string;
  content: string;
  color: string | null;
  created: string;
  images: Image[];
  folderIds: number[];
  /** La carpeta de Olympus en la que vive el archivo. */
  folder: number | null;
  /** La propiedad `title` que tenía el archivo. */
  titleProperty?: string;
  links: [string, string][];
  open: string[];
  /** Cómo está escrita en el archivo cada imagen del texto, por orden. */
  pictures?: [string, string][];
  /** Las del texto que todavía no han subido. */
  waiting?: string[];
  uploads?: Upload[];
  rejected?: Rejected[];
  /** Propiedades con un nombre nuestro que ya había puesto la persona. */
  keep: string[];
  /** Con qué enlaces, imágenes, color y carpetas se escribió el archivo. */
  shown: string;
  /** El archivo tal como quedó en la última pasada: si sigue igual, nadie lo está escribiendo. */
  hash?: string;
  /** Un conflicto a medias: dónde se guarda lo de Obsidian. */
  copy?: { path: string; hash: string };
}
export interface Problem {
  path: string;
  why: string;
  /** La nota va bien; es una de sus imágenes la que no sube. */
  picture?: true;
}
export interface State {
  vault: string;
  counter: number;
  /** El contador de la bóveda puede ir uno por detrás: se cortó justo al subirlo. */
  raising: boolean;
  account?: string;
  /** El nombre que tenía cada carpeta en la bóveda. */
  folders: [number, string][];
  last?: { at: string; summary: string; problems: Problem[] };
}
export interface Config {
  server: string;
  key: string;
  folder: string;
  vault: string;
}

const home = (variable: string, fallback: string) =>
  path.join(process.env[variable] || path.join(os.homedir(), fallback), 'olympus-obsidian');
const configFile = () => path.join(home('XDG_CONFIG_HOME', '.config'), 'config.json');
export const stateFolder = (vault: string) =>
  path.join(home('XDG_STATE_HOME', path.join('.local', 'state')), vault);

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

export const readConfig = () => readJson<Config>(configFile());
export async function writeConfig(config: Config): Promise<void> {
  await fs.mkdir(path.dirname(configFile()), { recursive: true, mode: 0o700 });
  await writeWhole(configFile(), JSON.stringify(config, null, 2) + '\n', 0o600);
}

/** El estado de una bóveda: un archivo por nota, para no reescribirlo todo con cada una. */
export class Store {
  readonly entries = new Map<string, Entry>();
  private readonly saved = new Map<string, string>();
  private constructor(
    private readonly folder: string,
    public state: State
  ) {}

  static async create(folder: string, state: State): Promise<Store> {
    await fs.rm(path.join(folder, 'notas'), { recursive: true, force: true });
    await fs.mkdir(path.join(folder, 'notas'), { recursive: true, mode: 0o700 });
    const store = new Store(folder, state);
    await store.saveState();
    return store;
  }

  static async open(folder: string): Promise<Store | undefined> {
    const state = await readJson<State>(path.join(folder, 'estado.json'));
    if (!state) {
      return undefined;
    }
    const store = new Store(folder, state);
    for (const name of await fs.readdir(path.join(folder, 'notas'))) {
      const id = name.replace(/\.json$/, '');
      if (isId(id)) {
        const text = await fs.readFile(path.join(folder, 'notas', name), 'utf8');
        store.entries.set(id, JSON.parse(text) as Entry);
        store.saved.set(id, text);
      }
    }
    return store;
  }

  saveState(): Promise<void> {
    return writeWhole(path.join(this.folder, 'estado.json'), JSON.stringify(this.state), 0o600);
  }

  async save(entry: Entry): Promise<void> {
    this.entries.set(entry.id, entry);
    const text = JSON.stringify(entry);
    if (this.saved.get(entry.id) !== text) {
      await writeWhole(path.join(this.folder, 'notas', `${entry.id}.json`), text, 0o600);
      this.saved.set(entry.id, text);
    }
  }

  async forget(id: string): Promise<void> {
    this.entries.delete(id);
    this.saved.delete(id);
    await fs.rm(path.join(this.folder, 'notas', `${id}.json`), { force: true });
  }

  /** Una sola pasada a la vez. Devuelve cómo soltar el cerrojo. */
  static async lock(folder: string): Promise<() => Promise<void>> {
    const file = path.join(folder, 'cerrojo');
    // Tras reiniciar el equipo, ese número puede ser ya de otro programa.
    const boot = await fs.readFile('/proc/sys/kernel/random/boot_id', 'utf8').catch(() => '');
    const mine = `${process.pid} ${boot.trim()}`;
    for (let attempt = 1; ; attempt++) {
      try {
        await fs.writeFile(file, mine, { flag: 'wx', mode: 0o600 });
        return () => fs.rm(file, { force: true });
      } catch (error) {
        if (codeOf(error) !== 'EEXIST') {
          throw error;
        }
        const [pid, itsBoot] = (await fs.readFile(file, 'utf8').catch(() => '')).split(' ');
        if (attempt > 2 || (Number(pid) && itsBoot === boot.trim() && alive(Number(pid)))) {
          throw new Stop('Ya hay otra sincronización en marcha con esta bóveda.');
        }
        await fs.rm(file, { force: true });
      }
    }
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return codeOf(error) === 'EPERM';
  }
}
