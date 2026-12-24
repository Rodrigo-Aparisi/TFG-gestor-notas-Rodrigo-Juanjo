import { FileHandle } from 'fs/promises';
import { Readable, Writable } from 'stream';
import { finished, pipeline } from 'stream/promises';
import { ZipFile } from 'yazl';
import { ExportImage, Snapshot } from './collect';

const readme = (
  day: string,
  snapshot: Snapshot,
  missing: string[]
) => `# Tus notas de Olympus Scribe

Copia del ${day}. Notas: ${snapshot.notes.length}. Imágenes: ${snapshot.images.length - missing.length}.

Descomprime el archivo y abre esta carpeta con Obsidian («Abrir carpeta como bóveda») o cada nota con
cualquier editor de texto.

- \`Notas\`: las tuyas, cada una en su primera carpeta. Las demás salen en \`folders\`, dentro de la nota.
- \`Compartidas conmigo\` y \`Grupos\`: las de otras personas que puedes leer hoy.
- \`Papelera\`: las que borraste y aún se pueden recuperar.
- \`Plantillas\`: las que has guardado para empezar notas.
- \`Recordatorios.md\`: tus recordatorios, con la hora de Madrid.
- \`olympus.json\`: lo mismo, para programas. Conserva los enlaces como los guarda Olympus.

No están el historial de cada nota, las fotos de perfil ni ningún dato de acceso.
${
  missing.length
    ? `\n## Imágenes que faltan\n\nNo se pudieron incluir porque ya no están disponibles:\n\n${missing
        .map(path => `- \`${path}\``)
        .join('\n')}\n`
    : ''
}`;

/**
 * Envía la copia según la va haciendo: en memoria nunca hay más de un trozo. `checkSession` falla si
 * la sesión se ha cerrado y se mira antes de cada archivo. `openImage` devuelve null si esa imagen ya
 * no está o ya no se puede ver. Con cualquier otro fallo corta `output`, para que un ZIP a medias no
 * parezca bueno.
 */
export async function sendArchive(
  output: Writable,
  day: string,
  snapshot: Snapshot,
  checkSession: () => Promise<void>,
  openImage: (image: ExportImage) => Promise<FileHandle | null>,
  limit: AbortSignal
): Promise<void> {
  const zip = new ZipFile();
  const failed = new AbortController();
  const signal = AbortSignal.any([limit, failed.signal]);
  zip.on('error', error => failed.abort(error));
  const sent = pipeline(zip.outputStream, output, { signal });
  sent.catch(error => failed.abort(error));

  const add = async (path: string, stream: Readable, modified: Date, size?: number) => {
    try {
      await checkSession();
      zip.addReadStream(stream, `Olympus ${day}/${path}`, {
        mtime: modified,
        compress: size === undefined,
        ...(size === undefined ? {} : { size }),
      });
      await finished(stream, { signal });
    } finally {
      stream.destroy();
    }
  };

  const now = new Date();
  try {
    for (const note of [...snapshot.notes, ...snapshot.templates]) {
      await add(note.path, snapshot.text.read(note.text), note.modified);
    }
    await add('Recordatorios.md', snapshot.text.read(snapshot.reminders), now);
    await add('olympus.json', snapshot.json.read(snapshot.manifest), now);
    const missing: string[] = [];
    for (const image of snapshot.images) {
      signal.throwIfAborted();
      const file = await openImage(image);
      if (!file) {
        missing.push(image.path);
        continue;
      }
      try {
        const { size, mtime } = await file.stat();
        await add(image.path, file.createReadStream({ autoClose: false }), mtime, size);
      } finally {
        await file.close();
      }
    }
    await add('LÉEME.md', Readable.from([Buffer.from(readme(day, snapshot, missing))]), now);
    await checkSession();
    zip.end();
  } catch (error) {
    failed.abort(error);
  }
  await sent;
}
