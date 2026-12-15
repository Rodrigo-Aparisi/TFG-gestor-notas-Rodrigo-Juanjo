import fs from 'fs';
import path from 'path';

/** Subdirectorios de la raíz de ficheros subidos: perfil, notas y notas de grupo. */
export const UPLOAD_SUBDIRS = ['profile-images', 'note-images', 'group-note-images'] as const;

/**
 * Raíz única de los ficheros subidos (spec A 3.1, K-10): multer escribe ahí, el servidor de
 * estáticos sirve desde ahí y el borrado borra ahí. Es `UPLOADS_DIR` (en la imagen,
 * `/app/uploads`, el volumen) o, si falta, `uploads` bajo el directorio de trabajo (en
 * desarrollo, `backend/uploads`, ignorado por Git).
 */
export function getUploadsDir(): string {
  return path.resolve(process.env.UPLOADS_DIR || 'uploads');
}

export function ensureUploadDirs(root: string = getUploadsDir()): void {
  for (const dir of UPLOAD_SUBDIRS) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
}
