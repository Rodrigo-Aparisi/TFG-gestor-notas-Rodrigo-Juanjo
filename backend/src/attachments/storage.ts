import fs, { FileHandle } from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { uuid } from '../media/registry';
type Slot = 'input' | 'output' | 'final';
export class StorageError extends Error {
  constructor(public category: 'permisos' | 'disco' | 'inseguro') {
    super('ATTACHMENT_STORAGE');
  }
}
async function disk<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    const errno = e as NodeJS.ErrnoException;
    if (
      typeof errno?.errno !== 'number' ||
      typeof errno.code !== 'string' ||
      typeof errno.syscall !== 'string'
    ) {
      throw e;
    }
    throw new StorageError(
      errno.code === 'EACCES' || errno.code === 'EPERM'
        ? 'permisos'
        : ['ELOOP', 'ENOTDIR', 'EEXIST'].includes(errno.code)
          ? 'inseguro'
          : 'disco'
    );
  }
}
export async function storage<T>(
  root: string,
  key: string,
  work: (s: {
    write(slot: 'input' | 'output', b: Buffer): Promise<void>;
    read(slot: Slot): Promise<Buffer>;
    remove(slot: Slot): Promise<void>;
    publish(): Promise<void>;
  }) => Promise<T>
): Promise<T> {
  const handles: FileHandle[] = [];
  const directory = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
  let result: T;
  let closeError: unknown;
  try {
    if (!uuid.test(key) || !path.isAbsolute(root)) {
      throw new StorageError('inseguro');
    }
    const dirs = await disk(async () => {
      let parent = await fs.open('/', directory);
      handles.push(parent);
      for (const part of root.split('/').filter(Boolean)) {
        if (part === '.' || part === '..') {
          throw new StorageError('inseguro');
        }
        parent = await fs.open(`/proc/self/fd/${parent.fd}/${part}`, directory);
        handles.push(parent);
      }
      const result: Record<string, FileHandle> = {};
      for (const name of ['tmp', 'objects']) {
        const p = `/proc/self/fd/${parent.fd}/${name}`;
        try {
          await fs.mkdir(p, { mode: 0o700 });
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw e;
          }
        }
        result[name] = await fs.open(p, directory);
        handles.push(result[name]);
      }
      return result;
    });
    const location = (slot: Slot) =>
      `/proc/self/fd/${dirs[slot === 'final' ? 'objects' : 'tmp'].fd}/${key}${slot === 'final' ? '' : '.' + slot}`;
    const regular = async (slot: Slot) => {
      const h = await fs.open(
        location(slot),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      );
      try {
        const st = await h.stat();
        if (!st.isFile() || st.nlink !== 1) {
          throw new StorageError('inseguro');
        }
        return h;
      } catch (e) {
        await h.close();
        throw e;
      }
    };
    result = await work({
      write: (slot, b) =>
        disk(async () => {
          if (b.length > 10485760) {
            throw new StorageError('inseguro');
          }
          const h = await fs.open(
            location(slot),
            constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
            0o600
          );
          try {
            await h.writeFile(b);
            await h.sync();
          } finally {
            await h.close();
          }
        }),
      read: slot =>
        disk(async () => {
          const h = await regular(slot);
          try {
            if ((await h.stat()).size > 10485760) {
              throw new StorageError('inseguro');
            }
            return await h.readFile();
          } finally {
            await h.close();
          }
        }),
      remove: slot =>
        disk(async () => {
          let h: FileHandle;
          try {
            h = await regular(slot);
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
              return;
            }
            throw e;
          }
          try {
            const before = await h.stat(),
              current = await fs.lstat(location(slot));
            if (!current.isFile() || current.ino !== before.ino || current.dev !== before.dev) {
              throw new StorageError('inseguro');
            }
            await fs.unlink(location(slot));
            await dirs[slot === 'final' ? 'objects' : 'tmp'].sync();
          } finally {
            await h.close();
          }
        }),
      publish: () =>
        disk(async () => {
          const h = await regular('output');
          await h.close();
          try {
            await fs.lstat(location('final'));
            throw new StorageError('inseguro');
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
              throw e;
            }
          }
          await fs.rename(location('output'), location('final'));
          await dirs.objects.sync();
          await dirs.tmp.sync();
        }),
    });
  } finally {
    for (const h of handles.reverse()) {
      try {
        await disk(() => h.close());
      } catch (e) {
        closeError ??= e;
      }
    }
  }
  if (closeError) {
    throw closeError;
  }
  return result;
}
