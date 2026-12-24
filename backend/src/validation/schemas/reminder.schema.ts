import { z } from 'zod';

/**
 * Esquemas de validación para recordatorios
 */

const stepIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Paso inválido');

// Schema de título de recordatorio
const titleSchema = z
  .string()
  .trim()
  .min(1, 'El título es requerido')
  .max(200, 'El título no puede exceder 200 caracteres');

// Schema de descripción
const descriptionSchema = z
  .string()
  .max(1000, 'La descripción no puede exceder 1000 caracteres')
  .optional();

// Schema de fecha/hora
export const dateTimeFormatSchema = z
  .string()
  .datetime({ message: 'Formato de fecha inválido (debe ser ISO 8601)' })
  .or(z.date());

// Lo que comparten crear y editar. Lo que depende de más de un campo (qué avisos valen con hora o
// todo el día, si la repetición cabe) lo comprueba el servicio con la fila completa delante.
const extrasSchema = {
  // Con hora: minutos antes. Todo el día: días antes.
  noticeBefore: z.literal([0, 1, 7, 15, 60, 1440], 'Aviso inválido').nullable().optional(),
  folderId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  noteId: z.string().uuid().nullable().optional(),
  steps: z
    .array(
      z
        .object({
          id: stepIdSchema,
          text: z
            .string()
            .trim()
            .min(1, 'Escribe el paso')
            .max(200, 'Un paso no puede exceder 200 caracteres'),
          done: z.boolean(),
        })
        .strict()
    )
    .max(50, 'No caben más de 50 pasos')
    .refine(steps => new Set(steps.map(step => step.id)).size === steps.length, 'Pasos repetidos')
    .optional(),
  repeat: z
    .object({
      freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
      every: z.number().int().min(1).max(99, 'Como mucho, cada 99'),
      days: z
        .array(z.number().int().min(1).max(7))
        .min(1, 'Elige al menos un día')
        .max(7)
        .refine(days => new Set(days).size === days.length, 'Días repetidos')
        .nullable()
        .optional(),
      until: z.iso.date('Fecha de fin inválida').nullable().optional(),
    })
    .strict()
    .nullable()
    .optional(),
};

/** El que nace con una nota. Puede llegar pasada su hora: el alta esperaba a tener conexión. */
export const noteReminderSchema = z
  .object({
    title: titleSchema,
    dateTime: dateTimeFormatSchema,
    hasTime: z.boolean(),
    sendEmail: z.boolean().default(false),
    sendPush: z.boolean().default(false),
    noticeBefore: extrasSchema.noticeBefore,
  })
  .strict();

/**
 * CREAR RECORDATORIO
 */
export const createReminderSchema = z
  .object({
    title: titleSchema,
    description: descriptionSchema,
    dateTime: dateTimeFormatSchema,
    hasTime: z.boolean().default(true),
    sendEmail: z.boolean().default(false),
    sendPush: z.boolean().default(false),
    statusId: z.number().int().min(1).max(3).optional(),
    // Deshacer un borrado: vuelve tal cual, también si su hora ya ha pasado.
    restore: z
      .object({ emailSent: z.boolean(), snoozedUntil: dateTimeFormatSchema.nullable().optional() })
      .strict()
      .optional(),
    ...extrasSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.restore) {
      return;
    }
    const date = new Date(data.dateTime),
      now = new Date();
    const day = (value: Date) =>
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/Madrid',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(value);
    if (data.hasTime ? date <= now : day(date) < day(now)) {
      ctx.addIssue({
        code: 'custom',
        path: ['dateTime'],
        message: 'Esa hora ya ha pasado',
        params: { code: 'REMINDER_IN_PAST' },
      });
    }
  });

/**
 * ACTUALIZAR RECORDATORIO
 */
export const updateReminderSchema = z
  .object({
    title: titleSchema.optional(),
    description: descriptionSchema,
    // Sin exigir fecha futura: completar o editar un recordatorio ya pasado reenvía su fecha
    dateTime: dateTimeFormatSchema.optional(),
    hasTime: z.boolean().optional(),
    sendEmail: z.boolean().optional(),
    sendPush: z.boolean().optional(),
    statusId: z.number().int().min(1).max(3).optional(), // 1=pendiente, 2=completado, 3=cancelado
    ...extrasSchema,
    /** En la que toca de una serie: el cambio es solo de esta vez y las siguientes no se mueven. */
    scope: z.literal('one').optional(),
  })
  .strict()
  .refine(data => !data.scope || data.repeat === undefined, {
    path: ['scope'],
    message: 'La repetición no se puede cambiar solo esta vez',
  });

/** POSPONER: vuelve a avisar a esa hora sin mover la fecha; null lo deshace. */
export const snoozeReminderSchema = z.object({ until: dateTimeFormatSchema.nullable() }).strict();

// Sin exigir fecha futura: deshacer los devuelve a su día.
const whenSchema = {
  dateTime: dateTimeFormatSchema,
  hasTime: z.boolean(),
  noticeBefore: extrasSchema.noticeBefore,
};

/**
 * VARIOS A LA VEZ: a cada uno se le cambia el estado o la fecha
 */
export const batchRemindersSchema = z
  .object({
    items: z
      .array(
        z.union([
          z.object({ id: z.string().uuid(), statusId: z.number().int().min(1).max(3) }).strict(),
          z
            .object({
              id: z.string().uuid(),
              ...whenSchema,
              /** Solo si sigue teniendo esta fecha: deshacer no pisa un cambio posterior. */
              expected: z.object(whenSchema).strict().optional(),
            })
            .strict(),
        ])
      )
      .min(1)
      .max(1000)
      .refine(
        items => new Set(items.map(item => item.id.toLowerCase())).size === items.length,
        'Recordatorios repetidos'
      ),
  })
  .strict();

/**
 * ACTUALIZAR ESTADO
 */
export const updateReminderStatusSchema = z
  .object({
    statusId: z
      .number()
      .int()
      .min(1, 'Status ID debe ser 1, 2 o 3')
      .max(3, 'Status ID debe ser 1, 2 o 3'),
  })
  .strict();

/**
 * MARCAR UN PASO
 */
export const reminderStepParams = z
  .object({ id: z.string().uuid(), stepId: stepIdSchema })
  .strict();
export const reminderNoteParams = z.object({ noteId: z.string().uuid() }).strict();
export const updateReminderStepSchema = z.object({ done: z.boolean() }).strict();

/**
 * CONSULTAS
 */
/** En una serie dice qué se borra: solo esta vez, o todas las que quedan. */
export const deleteReminderQuery = z.object({ scope: z.enum(['one', 'all']).optional() }).strict();
/** `cursor` es el `next` de la página anterior: la fecha con microsegundos y el id. */
export const doneRemindersQuery = z
  .object({
    cursor: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}_[0-9a-f-]{36}$/, 'Página inválida')
      .refine(value => {
        const [at, id] = value.split('_');
        return Number.isFinite(Date.parse(`${at}Z`)) && z.string().uuid().safeParse(id).success;
      }, 'Página inválida')
      .optional(),
  })
  .strict();

// Types inferidos
export type CreateReminderInput = z.infer<typeof createReminderSchema>;
export type UpdateReminderInput = z.infer<typeof updateReminderSchema>;
export type UpdateReminderStatusInput = z.infer<typeof updateReminderStatusSchema>;
