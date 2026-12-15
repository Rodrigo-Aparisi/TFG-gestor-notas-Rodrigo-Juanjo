import { z } from 'zod';
import { getBaseServerUrl, getAppUrl2 } from '../../utils/urlHelpers';
const uuid = z.string().uuid();
const positiveId = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine(value => Number.isSafeInteger(Number(value)));
const personalId = z.union([
  z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  positiveId.transform(Number),
]);
const title = z.string().min(1).max(200);
const content = z.string().max(50000);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const noteIds = z
  .array(uuid)
  .max(1000)
  .refine(ids => new Set(ids).size === ids.length, 'Ids duplicados');
const image = z
  .string()
  .max(500)
  .refine(value => {
    try {
      if (/[\\%"'<>\s]/.test(value) || value.includes('..') || value.startsWith('//')) {
        throw new Error();
      }
      const base = new URL(getBaseServerUrl());
      const url = new URL(value, base);
      const origins = new Set([base.origin, new URL(getAppUrl2()).origin]);
      if (
        !origins.has(url.origin) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !/^\/(?:note-images|uploads\/note-images|uploads\/group-note-images)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(
          url.pathname
        )
      ) {
        throw new Error();
      }
      return true;
    } catch {
      return false;
    }
  }, 'Imagen no permitida');
const images = z.array(image).max(10);
const nonempty = (data: object) => Object.keys(data).length > 0;
export const emptyBody = z.object({}).strict();
export const idParams = z.object({ id: uuid }).strict();
export const personalIdParams = z.object({ id: positiveId }).strict();
export const memberParams = z.object({ id: uuid, userId: uuid }).strict();
export const groupNoteParams = z.object({ id: uuid, noteId: uuid }).strict();
export const imageParams = z
  .object({ noteId: uuid, imageIndex: z.string().regex(/^[0-9]$/) })
  .strict();
export const personalNoteParams = z.object({ groupId: positiveId, noteId: uuid }).strict();
export const sharedEditBody = z
  .object({ title: title.optional(), content: content.optional() })
  .strict()
  .refine(nonempty, 'No hay campos para actualizar');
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
  .object({ title, content: content.optional(), images: images.default([]) })
  .strict();
export const groupNoteUpdateBody = z
  .object({
    title: title.optional(),
    content: content.optional(),
    color: color.optional(),
    images: images.optional(),
  })
  .strict()
  .refine(nonempty, 'No hay campos para actualizar');
export const personalCreateBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    color: color.default('#ffc600'),
    noteIds: noteIds.default([]),
  })
  .strict();
export const personalUpdateBody = z
  .object({ name: z.string().trim().min(1).max(100), color })
  .strict();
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
  .object({ sortType: z.enum(['date', 'title', 'pinned']), sortDirection: z.enum(['asc', 'desc']) })
  .strict();
export const contactBody = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.string().email().max(200),
    message: z.string().min(1).max(2000),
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
  .object({ canEdit: z.boolean().optional(), includeImages: z.boolean().optional() })
  .strict()
  .refine(
    data => data.canEdit !== undefined || data.includeImages !== undefined,
    'Faltan permisos'
  );

export const bulkDeleteBody = z
  .object({ noteIds: noteIds.refine(ids => ids.length > 0, 'Faltan notas') })
  .strict();
