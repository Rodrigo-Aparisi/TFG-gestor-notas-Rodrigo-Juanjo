import { z } from 'zod';

export const readKeyBody = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Ponle un nombre a la llave')
      .max(60, 'El nombre no puede exceder 60 caracteres'),
    days: z.union([z.literal(30), z.literal(90), z.literal(365)]).default(90),
    allNotes: z.boolean(),
    folderIds: z
      .array(z.number().int().positive().max(2147483647))
      .max(200)
      .refine(ids => new Set(ids).size === ids.length, 'Carpetas repetidas')
      .default([]),
    reminders: z.boolean().default(false),
    password: z.string().min(1, 'La contraseña actual es obligatoria'),
  })
  .strict()
  .refine(key => key.allNotes === (key.folderIds.length === 0), {
    message: 'Elige todas las notas o al menos una carpeta',
    path: ['folderIds'],
  });
export type ReadKeyInput = z.output<typeof readKeyBody>;
