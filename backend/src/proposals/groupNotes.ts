/**
 * Las notas de grupo que una persona puede editar ahora: las que creó, si sigue dentro, y todas si
 * administra el grupo. Es la regla de `GroupNoteController`; se mira en cada consulta.
 */
export const editableBy = (user: string) => `SELECT e.id FROM group_notes e
  JOIN group_members em ON em.group_id=e.group_id AND em.user_id=${user}
  WHERE e.user_id=em.user_id OR em.role IN ('owner','admin')`;

/** Las propuestas (`p`) que decide una persona: las de su cuenta y las de esas notas, nunca la suya. */
export const decidedBy = (user: string) =>
  `(p.user_id=${user} OR (p.author_id<>${user} AND p.group_note_id IN (${editableBy(user)})))`;
