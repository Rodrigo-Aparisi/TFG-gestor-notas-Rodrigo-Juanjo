import multer from 'multer';
import { BadRequestError } from '../errors';
import path from 'path';
import fs from 'fs';
import { Request, Response, NextFunction } from 'express';
import { safeDeleteFile, isSafeFilename } from '../utils/pathHelpers';
import { isGroupNoteImageUrl, extractGroupNoteImageFilename } from '../utils/urlHelpers';
import { logger } from '../config/logger';
import { getUploadsDir } from '../config/uploads';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RequestWithFile extends Request {
  file?: Express.Multer.File;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

const MAX_FILE_SIZE = 25 * 1024 * 1024;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const imageFileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  if (Object.keys(ALLOWED_MIME_TO_EXT).includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new BadRequestError('Solo se permiten imágenes JPEG, PNG, GIF y WEBP', 'UPLOAD_INVALID'));
  }
};

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// ─── Storage: notes and group notes (routed by request URL) ───────────────────

const noteStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = req.originalUrl.includes('/user-groups')
      ? path.join(getUploadsDir(), 'group-note-images')
      : path.join(getUploadsDir(), 'note-images');
    ensureDir(dir);
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.bin';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

/** Multer instance for note images and group note images. */
export const upload = multer({
  storage: noteStorage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: imageFileFilter,
});

// ─── Storage: profile images ──────────────────────────────────────────────────

const profileStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(getUploadsDir(), 'profile-images');
    ensureDir(dir);
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.bin';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `profile-${uniqueSuffix}${ext}`);
  },
});

/** Multer instance for profile images. */
export const profileImageUpload = multer({
  storage: profileStorage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: imageFileFilter,
});

// ─── Middleware: error handler ────────────────────────────────────────────────

export const handleMulterError = (
  err: Error,
  _req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res
        .status(413)
        .json({
          error: {
            message: 'El archivo es demasiado grande. Máximo 25MB',
            code: 'UPLOAD_TOO_LARGE',
          },
        });
      return;
    }
    res
      .status(400)
      .json({ error: { message: 'Error al subir el archivo', code: 'UPLOAD_INVALID' } });
    return;
  }
  if (err) {
    res.status(400).json({ error: { message: err.message, code: 'UPLOAD_INVALID' } });
    return;
  }
  next();
};

// ─── Utility: safe image deletion ─────────────────────────────────────────────

/**
 * Safely deletes an uploaded image using path traversal prevention.
 * imageUrl is the value stored in the DB, e.g. "/note-images/abc.jpg".
 */
export const deleteImage = async (imageUrl: string): Promise<void> => {
  try {
    let relativePath = imageUrl.startsWith('/') ? imageUrl.slice(1) : imageUrl;
    if (isGroupNoteImageUrl(imageUrl)) {
      const filename = extractGroupNoteImageFilename(imageUrl);
      if (!filename || !isSafeFilename(filename)) {
        return;
      }
      relativePath = `group-note-images/${filename}`;
    }
    const deleted = await safeDeleteFile(relativePath, getUploadsDir());
    if (!deleted) {
      logger.warn('No se pudo eliminar imagen (ruta insegura o archivo no encontrado)');
    }
  } catch (err) {
    logger.error('Error inesperado al eliminar imagen');
  }
};
