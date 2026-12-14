import { PoolClient } from 'pg';
export async function lockNote(client: PoolClient, id: string): Promise<void> {
  await client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE /* b6-note */', [id]);
}
