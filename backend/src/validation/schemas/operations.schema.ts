import { z } from 'zod';
const attachmentIds = z
  .array(z.string().uuid())
  .max(10)
  .refine(ids => new Set(ids).size === ids.length, 'Adjuntos repetidos')
  .default([]);

const uuid = z.string().uuid();
const positiveId = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine(value => Number.isSafeInteger(Number(value)));
const personalId = z.union([
  z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  positiveId.transform(Number),
]);
// El título de una nota puede quedar vacío: la web enseña entonces su primera línea.
const title = z.string().max(200, 'El título no puede exceder 200 caracteres');
const content = z.string().max(50000, 'El contenido no puede exceder 50000 caracteres');
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Formato de color inválido (debe ser #RRGGBB)');
const folderName = z
  .string()
  .trim()
  .min(1, 'El nombre de la carpeta es requerido')
  .max(100, 'El nombre de la carpeta no puede exceder 100 caracteres');

const noteIds = z
  .array(uuid)
  .max(1000)
  .refine(ids => new Set(ids).size === ids.length, 'Ids duplicados');
const nonempty = (data: object) => Object.keys(data).length > 0;
/** La versión solo dice sobre qué texto se escribe: por sí sola no cambia nada. */
const changesNote = (data: object) => Object.keys(data).some(key => key !== 'version');
/** Una nota nueva necesita título, texto o una imagen: con uno basta. */
export const hasNoteBody = (note: { title: string; content?: string; attachmentIds: string[] }) =>
  Boolean(note.title.trim() || note.content?.trim() || note.attachmentIds.length);
export const emptyNoteMessage = 'Escribe algo o añade una imagen';
export const emptyBody = z.object({}).strict();
export const idParams = z.object({ id: uuid }).strict();
export const personalIdParams = z.object({ id: positiveId }).strict();
export const memberParams = z.object({ id: uuid, userId: uuid }).strict();
export const groupNoteParams = z.object({ id: uuid, noteId: uuid }).strict();
export const vaultImageParams = z.object({ id: uuid, imageId: uuid }).strict();
export const versionParams = z.object({ id: uuid, versionId: positiveId }).strict();
export const groupVersionParams = z
  .object({ id: uuid, noteId: uuid, versionId: positiveId })
  .strict();
export const restoreVersionBody = z.object({ version: z.number().int().positive() }).strict();
export const imageParams = z
  .object({ noteId: uuid, imageIndex: z.string().regex(/^[0-9]$/) })
  .strict();
export const personalNoteParams = z.object({ groupId: positiveId, noteId: uuid }).strict();
export const sharedEditBody = z
  .object({
    title: title.optional(),
    content: content.optional(),
    version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(changesNote, 'No hay campos para actualizar');
export const shareBody = z
  .object({
    noteId: uuid,
    recipientUserId: uuid,
    canEdit: z.boolean().default(false),
    includeImages: z.boolean().default(true),
  })
  .strict();
export const sharePermissionsBody = z
  .object({
    recipientUserId: uuid,
    canEdit: z.boolean().optional(),
    includeImages: z.boolean().optional(),
  })
  .strict()
  .refine(
    data => data.canEdit !== undefined || data.includeImages !== undefined,
    'Faltan permisos'
  );
export const groupNoteCreateBody = z
  .object({ title: title.default(''), content: content.optional(), attachmentIds })
  .strict()
  .refine(hasNoteBody, emptyNoteMessage);
export const groupNoteUpdateBody = z
  .object({
    title: title.optional(),
    content: content.optional(),
    color: color.optional(),
    version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(changesNote, 'No hay campos para actualizar');
export const personalCreateBody = z
  .object({
    name: folderName,
    color: color.default('#ffc600'),
    noteIds: noteIds.default([]),
  })
  .strict();
export const personalUpdateBody = z.object({ name: folderName, color }).strict();
export const personalAddBody = z.object({ groupId: personalId, noteId: uuid }).strict();
export const personalReorderBody = z
  .object({
    groupIds: z
      .array(personalId)
      .min(1)
      .max(1000)
      .refine(ids => new Set(ids).size === ids.length, 'Ids duplicados'),
  })
  .strict();
export const settingsBody = z
  .object({
    theme: z.enum(['light', 'dark']).optional(),
    notifications_enabled: z.boolean().optional(),
    language: z.enum(['es', 'en']).optional(),
  })
  .strict()
  .refine(nonempty, 'No hay ajustes');
export const deleteAccountBody = z.object({ password: z.string().min(1) }).strict();
export const sortBody = z
  .object({
    sortType: z.enum(['date', 'title', 'pinned']),
    sortDirection: z.enum(['asc', 'desc']),
  })
  .strict();
export const contactBody = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Escribe tu nombre')
      .max(100, 'El nombre no puede exceder 100 caracteres'),
    email: z
      .string()
      .email('El email no es válido')
      .max(200, 'El email no puede exceder 200 caracteres'),
    message: z
      .string()
      .min(1, 'Escribe el mensaje')
      .max(2000, 'El mensaje no puede exceder 2000 caracteres'),
  })
  .strict();
const queryInteger = (fallback: number, maximum: number) =>
  z
    .string()
    .regex(/^-?\d+$/)
    .default(String(fallback))
    .transform(value => Math.min(maximum, Math.max(1, Number.parseInt(value, 10) || fallback)));
export const notesQuery = z
  .object({
    page: queryInteger(1, 1000000),
    limit: queryInteger(50, 100),
    paginate: z
      .enum(['true', 'false'])
      .default('true')
      .transform(value => value === 'true'),
  })
  .strict();
const exactUsername = z
  .string()
  .max(100)
  .transform(value => value.replace(/^ +| +$/g, ''))
  .pipe(
    z
      .string()
      .min(3)
      .max(50)
      .regex(/^[A-Za-z0-9_-]+$/)
  );
export const searchUsersQuery = z.object({ query: exactUsername }).strict();
export const searchGroupUsersQuery = z.object({ q: exactUsername }).strict();
const dateString = z.string().refine(value => Number.isFinite(Date.parse(value)), 'Fecha inválida');
export const reminderRangeQuery = z
  .object({ startDate: dateString, endDate: dateString })
  .strict()
  .refine(value => Date.parse(value.endDate) > Date.parse(value.startDate), 'Rango inválido');
export const reminderSearchQuery = z
  .object({
    query: z.string().trim().min(1).max(200),
    startDate: dateString.optional(),
    endDate: dateString.optional(),
  })
  .strict();
export type SharedEditInput = z.output<typeof sharedEditBody>;
export type GroupNoteInput = z.output<typeof groupNoteCreateBody>;
export type PersonalCreateInput = z.output<typeof personalCreateBody>;

export const permissionParams = z.object({ id: uuid, recipientUserId: uuid }).strict();
export const permissionGrantBody = shareBody.omit({ noteId: true });
export const permissionPatchBody = z
  .object({
    canEdit: z.boolean().optional(),
    includeImages: z.boolean().optional(),
  })
  .strict()
  .refine(
    data => data.canEdit !== undefined || data.includeImages !== undefined,
    'Faltan permisos'
  );

/** `confirmShared`: quien la manda ya ha dicho que sí a que se deje de compartir. */
export const trashBody = z
  .object({
    noteIds: noteIds.refine(ids => ids.length > 0, 'Faltan notas'),
    confirmShared: z.boolean().default(false),
  })
  .strict();
export const bulkDeleteBody = z
  .object({ noteIds: noteIds.refine(ids => ids.length > 0, 'Faltan notas') })
  .strict();
