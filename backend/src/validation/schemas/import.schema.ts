import { z } from 'zod';
import { emptyNoteMessage } from './operations.schema';

export const MAX_IMPORT_BATCH = 50;

/** Postgres no admite el carácter nulo dentro de un texto. */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine(value => !value.includes('\0'), 'Hay un carácter que no se puede guardar');
const date = z.iso.datetime();

export const openImportSchema = z
  .object({
    source: z.enum(['keep', 'notion', 'evernote']),
    folder: text(60).refine(value => value.trim(), 'Falta el nombre de la carpeta'),
    fingerprint: text(64).min(1),
  })
  .strict();

const importedNote = z
  .object({
    /** Lo que distingue a la nota en su aplicación. De aquí sale su id: repetir no la duplica. */
    key: text(200).min(1),
    title: text(200),
    content: text(50_000),
    pinned: z.boolean(),
    created: date,
    updated: date,
    /** Trae imágenes, que se mandan después: puede llegar sin texto. */
    withImages: z.boolean().default(false),
  })
  .strict()
  .refine(n => n.title.trim() || n.content.trim() || n.withImages, emptyNoteMessage);

export const importNotesSchema = z
  .object({
    notes: z
      .array(importedNote)
      .min(1)
      .max(MAX_IMPORT_BATCH)
      .refine(all => new Set(all.map(n => n.key)).size === all.length, 'Notas repetidas'),
  })
  .strict();

export const importImageParams = z
  .object({ id: z.uuid(), noteId: z.uuid(), place: z.string().regex(/^\d$/) })
  .strict();

export type OpenImport = z.infer<typeof openImportSchema>;
export type ImportedNote = z.infer<typeof importedNote>;
