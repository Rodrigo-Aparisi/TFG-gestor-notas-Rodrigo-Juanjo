import { PoolClient } from 'pg';
export async function lockPrincipals(c: PoolClient, users: string[], groups: string[] = []) {
  const u = await c.query<{ id: string; password: string }>(
    'SELECT id,password FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    [[...new Set(users)].sort()]
  );
  const g = await c.query<{ id: string; owner_id: string }>(
    'SELECT id,owner_id FROM user_groups WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
    [[...new Set(groups)].sort()]
  );
  return { users: u.rows, groups: g.rows };
}
export async function lockAccountGroups(c: PoolClient, user: string) {
  const principals = await lockPrincipals(c, [user]);
  const ids = (
    await c.query<{ id: string }>(
      `SELECT id FROM user_groups WHERE owner_id=$1
    UNION SELECT group_id FROM group_members WHERE user_id=$1
    UNION SELECT group_id FROM group_notes WHERE user_id=$1
    UNION SELECT group_id FROM group_invitations WHERE inviter_id=$1 OR recipient_id=$1
    ORDER BY id`,
      [user]
    )
  ).rows.map(r => r.id);
  const groups = (await lockPrincipals(c, [], ids)).groups;
  return { users: principals.users, groups };
}
