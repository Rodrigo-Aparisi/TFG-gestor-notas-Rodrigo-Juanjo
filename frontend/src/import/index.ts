import { readEvernote } from './evernote';
import { ofType, ZipFiles } from './files';
import { finish } from './finish';
import { readKeep } from './keep';
import { readNotion } from './notion';
import { ImportFileError, ReadFile } from './types';
import { openZip } from './zip';

const MAX_FILE = 200 * 1024 * 1024;

/**
 * Lee en este aparato lo que ha exportado Google Keep, Notion o Evernote y dice qué notas trae y
 * qué se queda fuera. Nada sale de aquí.
 */
export async function readImportFile(file: Blob): Promise<ReadFile> {
  if (file.size > MAX_FILE)
    throw new ImportFileError('El archivo pesa más de 200 MB. Exporta tus notas en varias partes.');
  const start = await file.slice(0, 4096).text();
  if (start.includes('<en-export')) {
    const { drafts, leftOut } = await readEvernote(file);
    return finish('evernote', drafts, leftOut);
  }
  if (!start.startsWith('PK'))
    throw new ImportFileError(
      'No reconozco este archivo. Elige el .zip de Google Keep o de Notion, o el .enex de Evernote.'
    );

  const { entries, leftOut } = await openZip(file);
  const keep = await readKeep(new ZipFiles(entries));
  if (keep.drafts.length) return finish('keep', keep.drafts, [...leftOut, ...keep.leftOut]);
  if (ofType(entries, 'md').length) {
    const notion = await readNotion(new ZipFiles(entries));
    return finish('notion', notion.drafts, [...leftOut, ...notion.leftOut]);
  }
  if (entries.some(({ path }) => /[0-9a-f]{32}\.html$/i.test(path)))
    throw new ImportFileError(
      'Esta exportación de Notion está en HTML. Vuelve a exportarla eligiendo «Markdown y CSV».'
    );
  throw new ImportFileError('En este zip no hay notas de Google Keep ni de Notion.');
}
