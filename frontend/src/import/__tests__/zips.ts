import { zipSync, strToU8, Zippable } from 'fflate';

/** Un zip de verdad con estos archivos: texto o bytes. */
export function zip(files: Record<string, string | Uint8Array>, level: 0 | 6 = 6): Blob {
  return new Blob([zipBytes(files, level)]);
}

export function zipBytes(
  files: Record<string, string | Uint8Array>,
  level: 0 | 6 = 6
): Uint8Array<ArrayBuffer> {
  const all: Zippable = {};
  for (const [name, data] of Object.entries(files))
    all[name] = typeof data === 'string' ? strToU8(data) : data;
  return zipSync(all, { level }) as Uint8Array<ArrayBuffer>;
}

/** Cambia lo que el índice y la cabecera dicen que ocupa el único archivo del zip. */
export function lieAboutSize(bytes: Uint8Array<ArrayBuffer>, claimed: number) {
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < bytes.length - 4; i++) {
    const mark = view.getUint32(i, true);
    if (mark === 0x02014b50) view.setUint32(i + 24, claimed, true);
    if (mark === 0x04034b50) view.setUint32(i + 22, claimed, true);
  }
  return bytes;
}

export const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  ),
  c => c.charCodeAt(0)
);
