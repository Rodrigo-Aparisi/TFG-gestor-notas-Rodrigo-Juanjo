import { z } from 'zod';

const uuid = z.string().uuid();
const folderId = z.number().int().positive().max(2147483647);
const rev = z.string().regex(/^[0-9a-f]{32}$/);
/** Postgres no guarda el carácter nulo, y un archivo de la bóveda puede traer cualquier cosa. */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine(value => !value.includes('\0'), 'No se admite el carácter nulo');

export const MAX_READ = 20;
export const obsidianReadBody = z.object({ ids: z.array(uuid).min(1).max(MAX_READ) }).strict();
export const obsidianCreateBody = z
  .object({ title: text(200), content: text(50000), folderId: folderId.nullable() })
  .strict()
  .refine(note => note.title.trim() || note.content.trim(), 'La nota está vacía');
export const obsidianChangeBody = z
  .object({
    rev,
    title: text(200).optional(),
    content: text(50000).optional(),
    /** De qué carpeta sale y en cuál entra; nulo es ninguna. Sus otras carpetas no se tocan. */
    move: z.object({ from: folderId.nullable(), to: folderId.nullable() }).strict().optional(),
  })
  .strict()
  .refine(
    c => c.title !== undefined || c.content !== undefined || c.move !== undefined,
    'No hay nada que cambiar'
  );
export const obsidianTrashBody = z.object({ rev }).strict();
export const obsidianFolderBody = z
  .object({ name: text(100).refine(name => name.trim(), 'Falta el nombre') })
  .strict();
export type ObsidianCreate = z.output<typeof obsidianCreateBody>;
export type ObsidianChange = z.output<typeof obsidianChangeBody>;
