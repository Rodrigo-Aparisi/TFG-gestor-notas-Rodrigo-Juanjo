export const sharedNoteColumns = `
  n.id, n.title, n.content, n.color, n.version,
  CASE WHEN sn.include_images IS TRUE THEN n.images ELSE ARRAY[]::text[] END AS images,
  u.username AS shared_by, sn.can_edit, sn.include_images, sn.created_at
`;
export function projectSharedNote(row: Record<string, unknown>) {
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    content: row.content,
    color: row.color,
    images: row.include_images === true && Array.isArray(row.images) ? row.images : [],
    shared_by: row.shared_by,
    can_edit: row.can_edit === true,
    include_images: row.include_images === true,
    created_at: row.created_at,
  };
}
