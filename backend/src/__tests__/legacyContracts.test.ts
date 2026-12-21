import fs from 'fs';
import path from 'path';
import { createNoteSchema, updateNoteSchema } from '../validation/schemas/note.schema';
import { groupNoteCreateBody, groupNoteUpdateBody } from '../validation/schemas/operations.schema';
it('los cuatro contratos de nota rechazan incluso images vacío', () => {
  for (const schema of [
    createNoteSchema,
    updateNoteSchema,
    groupNoteCreateBody,
    groupNoteUpdateBody,
  ]) {
    expect(schema.safeParse({ title: 'Nota', images: [] }).success).toBe(false);
  }
  expect(createNoteSchema.safeParse({ title: 'Nota', attachmentIds: [] }).success).toBe(true);
  expect(groupNoteCreateBody.safeParse({ title: 'Nota', attachmentIds: [] }).success).toBe(true);
});
it('no queda un segundo hook de identidad ni métodos de credenciales históricas', () => {
  const root = path.resolve(__dirname, '../../../frontend/src');
  expect(fs.existsSync(path.join(root, 'hooks/useAuth.ts'))).toBe(false);
  const auth = fs.readFileSync(path.join(root, 'services/auth.ts'), 'utf8');
  expect(auth).not.toMatch(
    /getCurrentUser:|getRefreshToken:|initializeAuth:|updateUserProfile:|updateUser:/
  );
  expect(fs.readFileSync(path.join(root, 'utils/printDocument.ts'), 'utf8')).not.toContain(
    'imageBaseUrl'
  );
});
