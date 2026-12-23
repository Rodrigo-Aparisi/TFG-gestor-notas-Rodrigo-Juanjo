import { Pool, PoolClient } from 'pg';
import { pool } from '../database';

export const executeQuery = async (query: string, params?: any[]) => {
  try {
    const result = await pool.query(query, params);
    return result.rows;
  } catch (error) {
    console.error('Error ejecutando query:');
    throw error;
  }
};

/**
 * Ejecuta `fn` dentro de una transacción de PostgreSQL.
 *
 * Toma un cliente del pool, emite `BEGIN`, ejecuta `fn(client)` y hace `COMMIT`.
 * Si `fn` (o cualquier query) lanza, hace `ROLLBACK` y re-lanza el error. El
 * cliente se libera siempre (también ante error), evitando fugas del pool.
 *
 * @param fn - Callback que recibe el `PoolClient` de la transacción y devuelve un valor.
 * @param db - Pool del que sale el cliente; las pruebas pasan el suyo.
 * @returns El valor devuelto por `fn`.
 *
 * @example
 * await withTransaction(async (client) => {
 *   await client.query('UPDATE ...');
 *   await client.query('DELETE ...');
 * });
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  db: Pick<Pool, 'connect'> = pool
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
