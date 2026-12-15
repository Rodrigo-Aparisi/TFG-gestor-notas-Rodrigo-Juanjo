import { PoolClient } from 'pg';
import { BadRequestError } from '../errors/AppError';
export async function assertOwnedNotes(
  client: PoolClient,
  userId: string,
  ids: string[]
): Promise<void> {
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length) {
    throw new BadRequestError('Los ids de notas deben ser únicos');
  }
  if (!ids.length) {
    return;
  }
  const notes = await client.query(
    'SELECT id FROM notes WHERE id = ANY($1::uuid[]) AND user_id = $2 ORDER BY id FOR UPDATE',
    [ids, userId]
  );
  if (notes.rows.length !== ids.length) {
    throw new BadRequestError('Una o más notas no pertenecen a la cuenta');
  }
}
