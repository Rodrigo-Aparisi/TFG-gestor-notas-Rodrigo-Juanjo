import { buffer } from 'stream/consumers';
import { fromBufferPromise } from 'yauzl';

/** El contenido de un ZIP por ruta. Falla si está cortado o alguna ruta no es segura. */
export async function unzip(data: Buffer): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  const zip = await fromBufferPromise(data, { strictFileNames: true });
  for await (const entry of zip.eachEntry()) {
    files.set(entry.fileName, await buffer(await zip.openReadStreamPromise(entry)));
  }
  return files;
}
