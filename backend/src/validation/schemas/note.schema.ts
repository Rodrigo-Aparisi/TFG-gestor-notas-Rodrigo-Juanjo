import { z } from 'zod';
import { diaryDaySchema } from '../../utils/diary';
import { emptyNoteMessage, hasNoteBody } from './operations.schema';
import { noteReminderSchema } from './reminder.schema';
const attachmentIds = z
  .array(z.string().uuid())
  .max(10)
  .refine(ids => new Set(ids).size === ids.length, 'Adjuntos repetidos')
  .default([]);

/**
 * Esquemas de validación para operaciones de notas
 *
 * Conserva el texto literal; los destinos de presentación evitan interpretar HTML.
 */

// Schema de título (puede quedar vacío: la web enseña entonces la primera línea)
const titleSchema = z.string().max(200, 'El título no puede exceder 200 caracteres');

// Schema de contenido
const contentSchema = z
  .string()
  .max(50000, 'El contenido no puede exceder 50000 caracteres')
  .optional();

// Schema de color
const colorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Formato de color inválido (debe ser hex: #RRGGBB)')
  .optional();

/**
 * CREAR NOTA
 */
export const createNoteSchema = z
  .object({
    /** Lo pone el teléfono al escribir sin conexión, para que repetir el envío no cree dos notas. */
    id: z.string().uuid('ID de nota inválido').optional(),
    title: titleSchema.default(''),
    content: contentSchema,
    color: colorSchema,
    attachmentIds,
    /** Guardada deprisa: espera en la bandeja hasta que se ordene. */
    inbox: z.boolean().optional(),
    /** La nota de ese día: nace dentro de Diario. */
    diaryDay: diaryDaySchema.optional(),
    /** El recordatorio que pide su plantilla: o nacen los dos o ninguno. */
    reminder: noteReminderSchema.optional(),
  })
  .strict()
  .refine(hasNoteBody, emptyNoteMessage);

/**
 * ACTUALIZAR NOTA
 */
export const updateNoteSchema = z
  .object({
    title: titleSchema.optional(),
    content: contentSchema,
    color: colorSchema,
    is_pinned: z.boolean().optional(),
    version: z.number().int().positive().optional(),
    /** Al elegir entre dos textos: el guardado va en una versión aparte del historial. */
    separate: z.boolean().optional(),
  })
  .strict();

/**
 * MOVER NOTA A GRUPO
 */
export const moveNoteToGroupSchema = z
  .object({
    groupId: z.string().uuid('ID de grupo inválido'),
  })
  .strict();

/**
 * COMPARTIR NOTA
 */
export { shareBody as shareNoteSchema } from './operations.schema';

/**
 * BANDEJA: se dice cómo queda, no que cambie, para que repetir el envío no la devuelva a su sitio.
 */
export const inboxSchema = z.object({ inbox: z.boolean() }).strict();

// Types inferidos
export type CreateNoteInput = z.infer<typeof createNoteSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;
export type MoveNoteToGroupInput = z.infer<typeof moveNoteToGroupSchema>;
export type ShareNoteInput = z.output<typeof import('./operations.schema').shareBody>;
