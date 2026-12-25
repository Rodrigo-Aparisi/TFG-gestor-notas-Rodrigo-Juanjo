import { z } from 'zod';
import { isPushService } from '../../push/transport';
import { dateTimeFormatSchema } from './reminder.schema';

// Una llave en base64url de tantos bytes. El navegador da la pública sin comprimir (65) y un
// secreto de 16; con otra medida el cifrado del aviso fallaría en cada envío.
const key = (bytes: number) =>
  z
    .string()
    .max(200)
    .regex(/^[A-Za-z0-9_-]+$/, 'Llave inválida')
    .refine(text => Buffer.from(text, 'base64url').length === bytes, 'Llave inválida');

export const pushDeviceSchema = z
  .object({
    endpoint: z
      .string()
      .max(2000)
      .refine(isPushService, 'Este navegador usa un servicio de avisos que no conocemos'),
    p256dh: key(65),
    auth: key(16),
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export const pushSettingsSchema = z
  .object({
    reminders: z.boolean(),
    digest: z.boolean(),
    sharedNew: z.boolean(),
    sharedChanged: z.boolean(),
    tasks: z.boolean(),
    showTitle: z.boolean(),
  })
  .partial()
  .strict()
  .refine(change => Object.keys(change).length > 0, 'No hay nada que cambiar');

export const pushTestSchema = z.object({ deviceId: z.string().uuid() }).strict();

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Aviso inválido');
export const pushActSchema = z.discriminatedUnion('action', [
  z.object({ token, action: z.literal('done') }).strict(),
  z.object({ token, action: z.literal('snooze'), until: dateTimeFormatSchema }).strict(),
]);
