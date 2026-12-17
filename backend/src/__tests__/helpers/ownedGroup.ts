// backend/src/__tests__/helpers/ownedGroup.ts
import { Pool } from 'pg';
export const ownedGroupSql = `WITH g AS (
 INSERT INTO user_groups(name,owner_id) VALUES($1,$2) RETURNING id,owner_id
), m AS (
 INSERT INTO group_members(group_id,user_id,role) SELECT id,owner_id,'owner' FROM g
) SELECT id FROM g`;
export async function createOwnedGroup(
  db: Pool,
  owner: string,
  name = 'Grupo sintético'
): Promise<string> {
  return (await db.query(ownedGroupSql, [name, owner])).rows[0].id;
}
