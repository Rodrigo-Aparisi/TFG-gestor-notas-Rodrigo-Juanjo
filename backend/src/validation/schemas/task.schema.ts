import { z } from 'zod';

/** La tarea tal como la tiene delante quien la marca. */
export const checkTaskBody = z
  .object({
    groupNoteId: z.string().uuid(),
    version: z.number().int().positive(),
    line: z.number().int().min(0),
    text: z.string().max(500),
    due: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    done: z.boolean(),
  })
  .strict();
