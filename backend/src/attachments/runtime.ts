import fs from 'fs/promises';
import { pool } from '../database';
import { getUploadsDir } from '../config/uploads';
import { sessionClock } from '../services/sessionCredentials';
import { AttachmentRepository } from './repository';
export const attachmentRepository = () =>
  new AttachmentRepository(
    pool,
    process.env,
    () => sessionClock.now(),
    async () => {
      const s = await fs.statfs(getUploadsDir(), { bigint: true });
      return s.bavail * s.bsize;
    }
  );
