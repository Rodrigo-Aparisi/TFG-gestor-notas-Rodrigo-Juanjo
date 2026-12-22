import * as s from '../validation/schemas/operations.schema';
import { requestResetSchema, loginSchema } from '../validation/schemas/user.schema';
import { createGroupSchema } from '../validation/schemas/group.schema';
import {
  createReminderSchema,
  updateReminderStatusSchema,
} from '../validation/schemas/reminder.schema';
import { moveNoteToGroupSchema } from '../validation/schemas/note.schema';
import { getGroupNoteImageUrl } from '../utils/urlHelpers';
const id = '550e8400-e29b-41d4-a716-446655440000';
it.each([
  [s.sharedEditBody, { images: [] }],
  [s.sharedEditBody, { title: 'x', user_id: id }],
  [s.shareBody, { noteId: id, recipientUserId: id, canEdit: 'false' }],
  [s.settingsBody, { notifications_enabled: 'false' }],
  [s.personalCreateBody, { name: 'x', noteIds: [id, id] }],
  [s.personalIdParams, { id }],
  [s.imageParams, { noteId: id, imageIndex: '-1' }],
  [s.notesQuery, { page: ['1', '2'] }],
  [s.notesQuery, { page: 'abc' }],
  [s.notesQuery, { limit: 'abc' }],
  [s.notesQuery, { page: '1.5' }],
  [s.notesQuery, { limit: '1.5' }],
  [s.notesQuery, { page: '' }],
  [s.notesQuery, { limit: '' }],
  [s.notesQuery, { page: '5abc' }],
  [s.notesQuery, { limit: '5abc' }],
  [s.notesQuery, { page: ' 5' }],
  [s.notesQuery, { limit: ' 5' }],
  [s.notesQuery, { limit: ['1', '2'] }],
  [s.notesQuery, { unknown: '1' }],
  [s.notesQuery, { paginate: 'yes' }],
  [s.notesQuery, { paginate: ['true', 'false'] }],
  [s.searchUsersQuery, { query: ['ana', 'bea'] }],
] as const)('rechaza entrada fuera de contrato %#', (schema, input) => {
  expect(schema.safeParse(input).success).toBe(false);
});
it.each([
  [
    { page: '0', limit: '0' },
    { page: 1, limit: 50, paginate: true },
  ],
  [
    { page: '1000001', limit: '500' },
    { page: 1000000, limit: 100, paginate: true },
  ],
  [
    { page: '-2', limit: '-5' },
    { page: 1, limit: 1, paginate: true },
  ],
])('conserva el recorte de paginación PB-20 %#', (input, expected) => {
  expect(s.notesQuery.parse(input)).toEqual(expected);
});
it('aplica defaults, trim y falsos explícitos', () => {
  expect(s.shareBody.parse({ noteId: id, recipientUserId: id })).toMatchObject({
    canEdit: false,
    includeImages: true,
  });
  expect(s.personalCreateBody.parse({ name: ' Grupo ' })).toMatchObject({
    name: 'Grupo',
    noteIds: [],
  });
  expect(s.settingsBody.parse({ notifications_enabled: false })).toEqual({
    notifications_enabled: false,
  });
  expect(s.notesQuery.parse({})).toEqual({ page: 1, limit: 50, paginate: true });
});
it('rechaza grupo vacío después del trim y conserva contraseña antigua', () => {
  expect(createGroupSchema.safeParse({ name: '   ' }).success).toBe(false);
  expect(loginSchema.parse({ email: 'a@example.test', password: ' abc ' }).password).toBe(' abc ');
});
it('valida una imagen absoluta sin alterar lo que se guarda', () => {
  const image = getGroupNoteImageUrl('persistida.png');
  expect(s.groupNoteCreateBody.safeParse({ title: 'Nota', images: [image] }).success).toBe(false);
  expect(s.groupNoteUpdateBody.safeParse({ images: [image] }).success).toBe(false);
  expect(
    s.groupNoteCreateBody.safeParse({
      title: 'Nota',
      images: ['https://origen-antiguo.test/uploads/group-note-images/persistida.png'],
    }).success
  ).toBe(false);
});
it('trim precede al mínimo y los tres contratos restantes rechazan claves extras', () => {
  expect(
    createReminderSchema.safeParse({ title: '   ', dateTime: '2099-01-01T10:00:00Z' }).success
  ).toBe(false);
  expect(requestResetSchema.safeParse({ email: 'a@example.test', admin: true }).success).toBe(
    false
  );
  expect(updateReminderStatusSchema.safeParse({ statusId: 2, admin: true }).success).toBe(false);
  expect(moveNoteToGroupSchema.safeParse({ groupId: id, admin: true }).success).toBe(false);
});

it.each([1, 23])('acepta versión positiva %s en ambas ediciones', async version => {
  const { updateNoteSchema } = await import('../validation/schemas/note.schema');
  for (const schema of [s.sharedEditBody, updateNoteSchema]) {
    expect(schema.parse({ title: 'Nueva', version })).toEqual({ title: 'Nueva', version });
  }
});
it.each([0, -1, 1.5, '2'])('rechaza versión inválida %s', async version => {
  const { updateNoteSchema } = await import('../validation/schemas/note.schema');
  for (const schema of [s.sharedEditBody, updateNoteSchema]) {
    expect(schema.safeParse({ title: 'Nueva', version }).success).toBe(false);
  }
});

it('permite hoy sin hora y explica una hora pasada', () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-22T18:00:00Z'));
  try {
    expect(
      createReminderSchema.safeParse({
        title: 'Hoy',
        dateTime: '2026-12-22T12:00:00Z',
        hasTime: false,
      }).success
    ).toBe(true);
    const result = createReminderSchema.safeParse({
      title: 'Pasado',
      dateTime: '2026-12-22T17:00:00Z',
      hasTime: true,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('Esa hora ya ha pasado');
    }
  } finally {
    jest.useRealTimers();
  }
});
