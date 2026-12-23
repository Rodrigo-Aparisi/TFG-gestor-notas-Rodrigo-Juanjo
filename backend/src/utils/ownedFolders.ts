import { PoolClient } from 'pg';
import { ConflictError } from '../errors/AppError';

/**
 * La carpeta de esa persona que ya lleva ese nombre, sin mirar mayúsculas. Bloquea su fila de
 * usuario: dos peticiones a la vez no pueden pasar las dos la comprobación.
 */
export async function folderNamed(
  client: PoolClient,
  userId: string,
  name: string,
  exceptId: string | null = null
): Promise<number | undefined> {
  await client.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
  const found = await client.query<{ id: number }>(
    `SELECT id FROM note_groups
     WHERE user_id = $1 AND lower(btrim(name)) = lower(btrim($2)) AND id IS DISTINCT FROM $3
     ORDER BY id LIMIT 1`,
    [userId, name, exceptId]
  );
  return found.rows[0]?.id;
}

export async function assertFolderNameFree(
  client: PoolClient,
  userId: string,
  name: string,
  exceptId: string | null = null
): Promise<void> {
  if ((await folderNamed(client, userId, name, exceptId)) !== undefined) {
    throw new ConflictError('Ya tienes una carpeta con ese nombre', 'FOLDER_NAME_TAKEN');
  }
}

/** Crea la carpeta detrás de las demás. El nombre ya tiene que estar comprobado. */
export async function addFolder(client: PoolClient, userId: string, name: string, color: string) {
  const added = await client.query(
    `INSERT INTO note_groups (name, color, user_id, position)
     VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position), -1) + 1 FROM note_groups WHERE user_id = $3))
     RETURNING *`,
    [name, color, userId]
  );
  return added.rows[0];
}
