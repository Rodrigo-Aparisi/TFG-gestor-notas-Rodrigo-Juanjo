import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida');
const repeat = z.discriminatedUnion('every', [
  z.object({ every: z.literal('daily'), day: z.null(), time }).strict(),
  z.object({ every: z.literal('weekly'), day: z.number().int().min(1).max(7), time }).strict(),
  z.object({ every: z.literal('monthly'), day: z.number().int().min(1).max(31), time }).strict(),
]);

/** Se manda entera. Sin `version` es nueva; con ella, la que se estaba cambiando. */
export const saveTemplateSchema = z
  .object({
    version: z.number().int().positive().optional(),
    name: z.string().trim().min(1, 'La plantilla necesita un nombre').max(60),
    title: z.string().max(200),
    content: z.string().max(50000, 'El contenido no puede exceder 50000 caracteres'),
    folderId: z.number().int().positive().max(2147483647).nullable(),
    reminder: z
      .object({ days: z.number().int().min(0).max(365), time })
      .strict()
      .nullable(),
    repeat: repeat.nullable(),
    isDiary: z.boolean().default(false),
  })
  .strict()
  .refine(
    t => !t.isDiary || (t.folderId === null && t.reminder === null && t.repeat === null),
    'La plantilla del día solo lleva texto'
  );
export type SaveTemplate = z.infer<typeof saveTemplateSchema>;
