import { z } from 'zod';

/** La de un asistente solo lee. La de Obsidian también cambia notas y las manda a la papelera. */
export const KEY_PURPOSES = ['asistente', 'obsidian'] as const;
export type KeyPurpose = (typeof KEY_PURPOSES)[number];

export const readKeyBody = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Ponle un nombre a la llave')
      .max(60, 'El nombre no puede exceder 60 caracteres'),
    purpose: z.enum(KEY_PURPOSES).default('asistente'),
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
  })
  .refine(key => key.purpose !== 'obsidian' || !key.reminders, {
    message: 'La llave de Obsidian no lleva recordatorios',
    path: ['reminders'],
  });
export type ReadKeyInput = z.output<typeof readKeyBody>;
