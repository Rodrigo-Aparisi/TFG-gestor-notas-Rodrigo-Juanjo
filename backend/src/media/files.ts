import { constants } from 'fs';
import fs, { FileHandle } from 'fs/promises';
import { uuid } from './registry';
export async function openCanonical(root: string, key: string): Promise<FileHandle> {
  if (!uuid.test(key)) {
    throw new Error('MEDIA_NOT_FOUND');
  }
  const directory = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
  const base = await fs.open(root, directory);
  let objects: FileHandle | undefined, file: FileHandle | undefined;
  try {
    objects = await fs.open(`/proc/self/fd/${base.fd}/objects`, directory);
    file = await fs.open(
      `/proc/self/fd/${objects.fd}/${key}`,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 10485760) {
      throw new Error('MEDIA_NOT_FOUND');
    }
    return file;
  } catch (error) {
    await file?.close();
    // Un disco que falla o la falta de descriptores no significan que la imagen no exista.
    const code = (error as NodeJS.ErrnoException).code;
    throw code && !['ENOENT', 'ELOOP', 'ENOTDIR'].includes(code)
      ? error
      : new Error('MEDIA_NOT_FOUND');
  } finally {
    await objects?.close();
    await base.close();
  }
}
