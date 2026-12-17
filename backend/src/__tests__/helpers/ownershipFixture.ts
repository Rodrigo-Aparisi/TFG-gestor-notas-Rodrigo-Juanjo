import bcrypt from 'bcrypt';
import { storageFixture } from './storageFixture';
export const ownershipPassword = 'Clave-B13-1A';
export async function ownershipFixture() {
  const f = await storageFixture();
  await f.db.pool.query('UPDATE users SET password=$1', [await bcrypt.hash(ownershipPassword, 4)]);
  await f.db.pool.query(
    `INSERT INTO group_members(group_id,user_id,role)
    VALUES($1,$2,'admin'),($1,$3,'admin')`,
    [f.group, f.ids.Editor, f.ids.Revoked]
  );
  return { ...f, base: '/api/user-groups/' + f.group };
}
