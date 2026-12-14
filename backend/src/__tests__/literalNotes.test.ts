import { createNoteSchema, updateNoteSchema } from '../validation/schemas/note.schema';
it.each([
  'contador = 0',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  'onclick = ejemplo',
  '**texto**',
])('conserva %s como texto', content => {
  expect(createNoteSchema.parse({ title: 'Ejemplo', content }).content).toBe(content);
  expect(updateNoteSchema.parse({ content }).content).toBe(content);
});
it('conserva límites de longitud y rutas de imágenes', () => {
  expect(createNoteSchema.safeParse({ title: 'x'.repeat(201) }).success).toBe(false);
  expect(createNoteSchema.safeParse({ title: 'x', content: 'x'.repeat(50001) }).success).toBe(
    false
  );
  expect(createNoteSchema.safeParse({ title: 'x', images: ['javascript:alert(1)'] }).success).toBe(
    false
  );
});
