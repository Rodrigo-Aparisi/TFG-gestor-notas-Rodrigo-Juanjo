import { Inflate } from 'fflate';
import { EntryError, ImportFileError, LeftOut } from './types';

const MAX_ENTRIES = 20_000;
const MAX_TOTAL = 500 * 1024 * 1024;
/** Lo que se descomprime de una vez: un trozo puede crecer mil veces. */
const STEP = 16 * 1024;
const READ = 1024 * 1024;

export interface ZipEntry {
  /** La ruta dentro del zip. Solo es un nombre: aquí no se escribe nada en ningún disco. */
  path: string;
  /** El zip que lo lleva: Notion parte lo que exporta, y dos partes pueden repetir una ruta. */
  part: Blob;
  time: Date | undefined;
  /** La suma de control y el tamaño que apunta el zip: cambian si cambia el contenido. */
  identity: string;
  /** Su contenido. Falla si de verdad ocupa más de `max`, diga lo que diga el zip. */
  read(max: number): Promise<Uint8Array<ArrayBuffer>>;
}

interface Limits {
  total?: number;
  entries?: number;
}
interface Budget {
  bytes: number;
  entries: number;
}

/** La ruta sin `..`, sin barras de Windows y sin nada que salga de la raíz. */
export function cleanPath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

const broken = () => new ImportFileError('El archivo no es un zip o está incompleto.');
const view = async (file: Blob, from: number, to: number) =>
  new DataView(await file.slice(from, to).arrayBuffer());

/** La fecha de un archivo en un zip no lleva zona horaria: se toma la de este aparato. */
function zipTime(date: number, time: number): Date | undefined {
  const [year, month, day] = [(date >> 9) + 1980, (date >> 5) & 15, date & 31];
  // 1980 es lo que ponen los programas que no saben la fecha.
  if (year === 1980 || !month || !day) return undefined;
  return new Date(year, month - 1, day, time >> 11, (time >> 5) & 63, (time & 31) * 2);
}

interface Record {
  path: string;
  flags: number;
  method: number;
  packed: number;
  at: number;
  time: Date | undefined;
  identity: string;
}

/** El índice del zip, que está al final. */
async function readIndex(file: Blob, budget: Budget): Promise<Record[]> {
  const from = Math.max(0, file.size - 65_557);
  const end = await view(file, from, file.size);
  let at = end.byteLength - 22;
  while (at >= 0 && end.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) throw broken();
  const count = end.getUint16(at + 10, true);
  const size = end.getUint32(at + 12, true);
  const start = end.getUint32(at + 16, true);
  if (count === 0xffff || start === 0xffffffff || size === 0xffffffff)
    throw new ImportFileError('Este tipo de zip (zip64) no se puede abrir aquí.');
  if (start + size > from + at) throw broken();
  budget.entries -= count;
  if (budget.entries < 0) throw new ImportFileError('El zip trae demasiados archivos.');

  const index = await view(file, start, start + size);
  const records: Record[] = [];
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > index.byteLength || index.getUint32(p, true) !== 0x02014b50) throw broken();
    const name = index.getUint16(p + 28, true);
    const next = p + 46 + name + index.getUint16(p + 30, true) + index.getUint16(p + 32, true);
    if (next > index.byteLength) throw broken();
    const path = new TextDecoder().decode(new Uint8Array(index.buffer, p + 46, name));
    if (!/[\\/]$/.test(path))
      records.push({
        path: cleanPath(path),
        flags: index.getUint16(p + 8, true),
        method: index.getUint16(p + 10, true),
        packed: index.getUint32(p + 20, true),
        at: index.getUint32(p + 42, true),
        time: zipTime(index.getUint16(p + 14, true), index.getUint16(p + 12, true)),
        identity: `${index.getUint32(p + 16, true)}:${index.getUint32(p + 24, true)}`,
      });
    p = next;
  }
  return records;
}

/** Dónde empieza lo guardado: la cabecera de delante puede medir distinto que en el índice. */
async function packed(file: Blob, record: Record): Promise<Blob> {
  if (record.flags & 1) throw new EntryError('tiene contraseña');
  if (record.method !== 0 && record.method !== 8)
    throw new EntryError('está comprimido de una forma que no se puede leer');
  const head = await view(file, record.at, record.at + 30);
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50)
    throw new EntryError('está dañado');
  const from = record.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  if (from + record.packed > file.size) throw new EntryError('está dañado');
  return file.slice(from, from + record.packed);
}

/** Lo descomprimido, a trozos y contando lo que ocupa de verdad. */
async function unpack(data: Blob, method: number, spend: (bytes: number) => void) {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const keep = (chunk: Uint8Array) => {
    spend(chunk.length);
    chunks.push(chunk as Uint8Array<ArrayBuffer>);
  };
  const inflate = new Inflate(keep);
  for (let at = 0; at < data.size; at += READ) {
    const bytes = new Uint8Array(await data.slice(at, at + READ).arrayBuffer());
    if (method === 0) {
      keep(bytes);
      continue;
    }
    for (let i = 0; i < bytes.length; i += STEP) {
      try {
        inflate.push(bytes.subarray(i, i + STEP), at + i + STEP >= data.size);
      } catch (e) {
        throw e instanceof EntryError || e instanceof ImportFileError
          ? e
          : new EntryError('está dañado');
      }
    }
  }
  return chunks;
}

const tooBig = () => new EntryError('es demasiado grande');
/** Gasta del total, que es uno para todo el archivo. */
function spend(budget: Budget, bytes: number) {
  budget.bytes -= bytes;
  if (budget.bytes < 0) throw new ImportFileError('Lo que lleva dentro el zip ocupa demasiado.');
}

function entryOf(file: Blob, record: Record, budget: Budget): ZipEntry {
  // Releer un archivo (para reintentar un envío) no vuelve a gastar del total.
  let counted = 0;
  return {
    path: record.path,
    part: file,
    time: record.time,
    identity: record.identity,
    async read(max) {
      const data = await packed(file, record);
      if (record.method === 0 && data.size > max) throw tooBig();
      let size = 0;
      const chunks = await unpack(data, record.method, bytes => {
        size += bytes;
        if (size > max) throw tooBig();
        if (size > counted) {
          const more = size - counted;
          counted = size;
          spend(budget, more);
        }
      });
      const whole = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        whole.set(chunk, at);
        at += chunk.length;
      }
      return whole;
    },
  };
}

/**
 * Los archivos de un zip, sin cargarlo entero en memoria. Si en la raíz hay otros zips (Notion
 * parte así lo que exporta), también los suyos; más adentro no se mira.
 */
export async function openZip(
  file: Blob,
  { total = MAX_TOTAL, entries = MAX_ENTRIES }: Limits = {}
): Promise<{ entries: ZipEntry[]; leftOut: LeftOut[] }> {
  const budget = { bytes: total, entries };
  const found: ZipEntry[] = [];
  const leftOut: LeftOut[] = [];
  const add = async (from: Blob, root: boolean) => {
    for (const record of await readIndex(from, budget)) {
      if (!/\.zip$/i.test(record.path)) {
        found.push(entryOf(from, record, budget));
      } else if (!root || record.path.includes('/')) {
        leftOut.push({ name: record.path, reason: 'es un zip dentro de otro' });
      } else {
        try {
          const data = await packed(from, record);
          const inner =
            record.method === 0
              ? data
              : new Blob(await unpack(data, record.method, bytes => spend(budget, bytes)));
          await add(inner, false);
        } catch (e) {
          if (!(e instanceof EntryError)) throw e;
          leftOut.push({ name: record.path, reason: e.message });
        }
      }
    }
  };
  await add(file, true);
  return { entries: found, leftOut };
}
