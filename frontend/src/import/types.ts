export type ImportSource = 'keep' | 'notion' | 'evernote';

/** Algo que no entra, con el nombre que tenía y por qué. */
export interface LeftOut {
  name: string;
  reason: string;
}

/** Una imagen del archivo elegido. No se descifra ni se descomprime hasta que toca enviarla. */
export interface SourceImage {
  name: string;
  /** Lo que la distingue de otra: sale de su contenido, no de su nombre. */
  identity(): Promise<string>;
  read(): Promise<Uint8Array>;
}

/** Una nota tal como la entiende su lector, antes de ajustarla a lo que cabe en Olympus. */
export interface DraftNote {
  /** Lo que la distingue en su aplicación. */
  key: string;
  title: string;
  text: string;
  /** La última línea: etiquetas o sitio que tenía. */
  tail: string;
  labels?: string[];
  pinned: boolean;
  trashed: boolean;
  created: Date | undefined;
  updated: Date | undefined;
  images: SourceImage[];
  /** Lo que esta nota pierde por el camino. */
  leftOut: LeftOut[];
  /** Su archivo, para nombrarla si no tiene título. */
  file?: string;
}

/** Una nota lista para enviar. */
export interface NotePart {
  key: string;
  title: string;
  content: string;
  pinned: boolean;
  created: string;
  updated: string;
  images: SourceImage[];
}

/** Una nota de la otra aplicación: aquí pueden ser varias seguidas si no cabe en una. */
export interface ReadyNote {
  name: string;
  trashed: boolean;
  labels: string[];
  parts: NotePart[];
  leftOut: LeftOut[];
}

export interface ReadFile {
  source: ImportSource;
  /** Dice si es el mismo archivo de antes, para seguir donde se cortó. */
  fingerprint: string;
  notes: ReadyNote[];
  leftOut: LeftOut[];
}

/** Un fallo con el archivo entero. El mensaje se enseña tal cual. */
export class ImportFileError extends Error {}
/** Un archivo de dentro que no se puede leer. El mensaje es el motivo del resumen. */
export class EntryError extends Error {}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** El texto de una sola nota, con todo lo que su aplicación escribe alrededor. */
export const MAX_NOTE_BYTES = 5 * 1024 * 1024;
export const MAX_NOTES = 5000;
