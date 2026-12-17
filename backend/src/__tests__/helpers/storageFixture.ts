import { mediaFixture } from './mediaFixture';
import { AttachmentRepository } from '../../attachments/repository';
export const storageEnv = {
  ATTACHMENTS_BUDGET_BYTES: '10737418240',
  ATTACHMENTS_FREE_RESERVE_BYTES: '1048576',
  ATTACHMENTS_BACKUP_SAME_DEVICE: 'false',
};
export async function storageFixture() {
  const f = await mediaFixture();
  const repo = new AttachmentRepository(f.db.pool, storageEnv, f.now, async () => 10737418240n);
  return {
    ...f,
    repo,
    personalTarget: { kind: 'personal' as const, id: f.note },
    groupTarget: { kind: 'group' as const, id: f.groupNote, groupId: f.group },
  };
}
