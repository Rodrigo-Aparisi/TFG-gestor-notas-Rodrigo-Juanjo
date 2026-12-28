import { z } from 'zod';

/** La de un asistente lee, y según su nivel propone o escribe. La de Obsidian también cambia notas y las manda a la papelera. */
export const KEY_PURPOSES = ['asistente', 'obsidian'] as const;
export type KeyPurpose = (typeof KEY_PURPOSES)[number];

/** De menos a más: leer, proponer, crear lo nuevo sin preguntar, y cambiar también las notas. */
export const KEY_AUTONOMY = ['lee', 'propone', 'apunta', 'escribe'] as const;
export type KeyAutonomy = (typeof KEY_AUTONOMY)[number];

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
    autonomy: z.enum(KEY_AUTONOMY).default('lee'),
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
  })
  .refine(key => key.purpose !== 'obsidian' || key.autonomy === 'lee', {
    message: 'La llave de Obsidian no tiene niveles de permiso',
    path: ['autonomy'],
  });
export type ReadKeyInput = z.output<typeof readKeyBody>;

/** La contraseña solo hace falta para subir el nivel. */
export const keyAutonomyBody = z
  .object({ autonomy: z.enum(KEY_AUTONOMY), password: z.string().min(1).optional() })
  .strict();
export type KeyAutonomyInput = z.output<typeof keyAutonomyBody>;
