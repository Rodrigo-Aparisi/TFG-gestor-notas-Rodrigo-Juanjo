import fs, { FileHandle } from 'fs/promises';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';

export interface Segment {
  start: number;
  bytes: number;
}

/** Texto en disco mientras se envía. El archivo no tiene nombre: desaparece aunque el proceso muera. */
export class Spool {
  private bytes = 0;
  private constructor(private readonly file: FileHandle) {}

  static async open(): Promise<Spool> {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'olympus-export-'));
    let file: FileHandle | undefined;
    try {
      file = await fs.open(path.join(folder, 'spool'), 'wx+', 0o600);
      await fs.rm(folder, { recursive: true });
      return new Spool(file);
    } catch (error) {
      await file?.close();
      await fs.rm(folder, { recursive: true, force: true });
      throw error;
    }
  }

  async write(text: string): Promise<Segment> {
    const data = Buffer.from(text);
    const segment = { start: this.bytes, bytes: data.length };
    for (let done = 0; done < data.length; ) {
      done += (await this.file.write(data, done, data.length - done, this.bytes + done))
        .bytesWritten;
    }
    this.bytes += data.length;
    return segment;
  }

  /** Todo lo escrito hasta ahora. */
  all(): Segment {
    return { start: 0, bytes: this.bytes };
  }

  read({ start, bytes }: Segment): Readable {
    const { file } = this;
    async function* pieces() {
      for (let at = 0; at < bytes; ) {
        const size = Math.min(65536, bytes - at);
        const { bytesRead, buffer } = await file.read(Buffer.alloc(size), 0, size, start + at);
        if (!bytesRead) {
          throw new Error('EXPORT_SPOOL_SHORT');
        }
        at += bytesRead;
        yield buffer.subarray(0, bytesRead);
      }
    }
    return Readable.from(pieces(), { objectMode: false });
  }

  close(): Promise<void> {
    return this.file.close();
  }
}
