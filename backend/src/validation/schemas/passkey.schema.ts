import { z } from 'zod';
import { secondStepCode } from './secondStep.schema';

const name = z
  .string()
  .trim()
  .min(1, 'Ponle un nombre a la passkey')
  .max(60, 'El nombre no puede exceder 60 caracteres');
const encoded = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/, 'Respuesta de passkey no válida');
/** Lo común de lo que manda el navegador. Lo que no se usa se descarta en vez de rechazarse. */
const credential = {
  // Un identificador de credencial tiene hasta 1023 bytes.
  id: encoded(1364),
  rawId: encoded(1364),
  type: z.literal('public-key'),
  clientExtensionResults: z.object({}).default({}),
};

export const passkeyPasswordBody = z
  .object({ password: z.string().min(1, 'La contraseña actual es obligatoria') })
  .strict();
/** Añadir una pide además el código si la cuenta tiene encendido el segundo paso. */
export const passkeyOptionsBody = passkeyPasswordBody.extend({ code: secondStepCode.optional() });
export const passkeyNameBody = z.object({ name }).strict();
export const passkeyAddBody = z
  .object({
    name,
    response: z.object({
      ...credential,
      response: z.object({
        clientDataJSON: encoded(4096),
        attestationObject: encoded(32768),
        transports: z.array(z.string().max(32)).max(10).optional(),
      }),
    }),
  })
  .strict();
export const passkeyEnterBody = z.object({
  ...credential,
  response: z.object({
    clientDataJSON: encoded(4096),
    authenticatorData: encoded(4096),
    signature: encoded(4096),
    userHandle: encoded(128).optional(),
  }),
});
