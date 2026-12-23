import { PoolClient } from 'pg';
import { NotFoundError } from '../errors/AppError';
export async function lockNote(client: PoolClient, id: string): Promise<void> {
  await client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE /* b6-note */', [id]);
}

/**
 * Apuntar una versión o compartir cita cuentas, y eso las bloquea. Se piden antes que la nota, en el
 * mismo orden que el borrado de cuentas y la papelera, para que ninguno espere al otro.
 */
export async function lockAccounts(client: PoolClient, ...ids: string[]): Promise<void> {
  await client.query('SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR KEY SHARE', [
    ids,
  ]);
}

/** Bloquea una nota propia. Con 'active' no vale si está en la papelera. */
export async function lockOwnNote(
  client: PoolClient,
  owner: string,
  id: string,
  state: 'any' | 'active' = 'any'
): Promise<void> {
  await lockAccounts(client, owner);
  const found = await client.query(
    `SELECT id FROM notes WHERE id=$1 AND user_id=$2
      ${state === 'active' ? 'AND is_deleted IS NOT TRUE' : ''} FOR UPDATE`,
    [id, owner]
  );
  if (!found.rows.length) {
    throw new NotFoundError('Nota no encontrada');
  }
}
