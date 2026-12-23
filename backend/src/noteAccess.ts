/**
 * Qué notas y carpetas alcanza una llave. $1 es siempre la llave y $2 su cuenta, y se comprueba
 * dentro de cada consulta: una llave borrada a mitad deja de ver en la siguiente.
 */
export interface KeyScope {
  keyId: string;
  userId: string;
}

/** Notas propias, y de una carpeta elegida que siga siendo suya. */
const REACH = `n.user_id=$2 AND EXISTS (
  SELECT 1 FROM read_keys k WHERE k.id=$1 AND k.user_id=n.user_id AND (k.all_notes OR EXISTS (
    SELECT 1 FROM note_group_items i
    JOIN read_key_folders f ON f.key_id=k.id AND f.folder_id=i.group_id
    JOIN note_groups g ON g.id=i.group_id AND g.user_id=k.user_id
    WHERE i.note_id=n.id)))`;
export const NOTE_SEEN = `n.is_deleted IS FALSE AND ${REACH}`;
/** Las mismas, pero en la papelera. */
export const TRASH_SEEN = `n.is_deleted IS TRUE AND ${REACH}`;
export const FOLDER_SEEN = `g.user_id=$2 AND EXISTS (
  SELECT 1 FROM read_keys k WHERE k.id=$1 AND k.user_id=g.user_id AND (k.all_notes OR EXISTS (
    SELECT 1 FROM read_key_folders f WHERE f.key_id=k.id AND f.folder_id=g.id)))`;
