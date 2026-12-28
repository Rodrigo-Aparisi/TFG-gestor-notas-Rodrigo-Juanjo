import { z } from 'zod';

export const MAX_TITLE = 200;
export const MAX_CONTENT = 50_000;
export const MAX_DESCRIPTION = 1000;
export const MAX_REASON = 300;

const NO_NUL = /^[^\0]*$/;
const invalid = 'El texto tiene un carácter que no se puede guardar';

const title = z
  .string()
  .max(MAX_TITLE, 'El título no puede exceder 200 caracteres')
  .regex(NO_NUL, invalid);
const content = z
  .string()
  .max(MAX_CONTENT, 'El contenido no puede exceder 50000 caracteres')
  .regex(NO_NUL, invalid);

/**
 * Lo que la persona tiene delante al aceptar. Sin textos se guarda lo propuesto; con ellos, lo que
 * haya dejado escrito. En un cambio, `version` es la de la nota que está viendo; en una nota nueva,
 * `folderId` es la carpeta que ve, o null si no ve ninguna.
 */
export const acceptProposalBody = z
  .object({
    version: z.number().int().positive().optional(),
    title: title.optional(),
    content: content.optional(),
    folderId: z.number().int().positive().nullable().optional(),
    dateTime: z.iso.datetime({ offset: true, message: 'Formato de fecha inválido' }).optional(),
    hasTime: z.boolean().optional(),
  })
  .strict()
  .refine(
    data => (data.dateTime === undefined) === (data.hasTime === undefined),
    'La fecha y si lleva hora van juntas'
  );

export type AcceptProposal = z.infer<typeof acceptProposalBody>;

/** Cómo dejaría la nota quien solo puede leerla, y la versión que tenía delante. */
export const personProposalBody = z
  .object({
    version: z.number().int().positive(),
    title,
    content,
    reason: z
      .string()
      .max(MAX_REASON, `El motivo no puede exceder ${MAX_REASON} caracteres`)
      .regex(NO_NUL, invalid)
      .optional(),
  })
  .strict();
export const sharedProposalParams = z.object({ noteId: z.uuid() }).strict();

export type PersonProposal = z.infer<typeof personProposalBody>;
