import { z } from 'zod';

const password = z.string().min(1, 'La contraseña actual es obligatoria');
/** Seis cifras de la aplicación o un código de rescate, con o sin espacios y guiones. */
export const secondStepCode = z
  .string()
  .trim()
  .min(6, 'Escribe el código entero')
  .max(40, 'Ese código es demasiado largo');

export const secondStepEnterBody = z
  .object({
    ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Vuelve a entrar con tu contraseña'),
    code: secondStepCode,
  })
  .strict();
export const secondStepStartBody = z.object({ password }).strict();
export const secondStepConfirmBody = z
  .object({ code: secondStepCode, rescueCode: secondStepCode })
  .strict();
export const secondStepGuardedBody = z.object({ password, code: secondStepCode }).strict();
