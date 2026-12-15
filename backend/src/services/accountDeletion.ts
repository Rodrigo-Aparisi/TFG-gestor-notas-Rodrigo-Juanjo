import bcrypt from 'bcrypt';
import { withTransaction } from '../utils/db';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../errors/AppError';
export async function deleteAccountSafely(
  userId: string,
  password: unknown
): Promise<string | null> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new BadRequestError('La contraseña actual es obligatoria');
  }
  return withTransaction(async client => {
    const result = await client.query(
      'SELECT password, profile_image FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    if (!result.rows.length) {
      throw new NotFoundError('Usuario no encontrado');
    }
    if (!(await bcrypt.compare(password, result.rows[0].password))) {
      throw new UnauthorizedError('Contraseña incorrecta');
    }
    const dependencies = await client.query(
      `
      SELECT EXISTS(SELECT 1 FROM user_groups WHERE owner_id = $1)
        OR EXISTS(SELECT 1 FROM group_notes WHERE user_id = $1) AS blocked
    `,
      [userId]
    );
    if (dependencies.rows[0].blocked) {
      throw new ConflictError(
        'La baja está bloqueada mientras la cuenta tenga grupos propios o contribuciones de grupo',
        'COLLABORATION_DELETE_BLOCKED'
      );
    }
    await client.query('DELETE FROM users WHERE id = $1', [userId]);
    return result.rows[0].profile_image;
  });
}
