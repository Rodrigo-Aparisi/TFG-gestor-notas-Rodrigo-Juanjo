import multer from 'multer';
import { z } from 'zod';
import { LimitError } from '../middleware/rateLimiter';
import { AttachmentImageError } from './imageInspection';
import { AttachmentError } from './repository';
import { StorageError } from './storage';

/** Cómo se cuenta un fallo al recibir o guardar una imagen. Nada si el fallo no es de eso. */
export function attachmentFailure(e: unknown): { status: number; code: string } | undefined {
  if (e instanceof LimitError) {
    return { status: 429, code: 'RATE_LIMITED' };
  }
  if (e instanceof z.ZodError) {
    return { status: 400, code: 'ATTACHMENT_INVALID' };
  }
  if (e instanceof AttachmentError) {
    return { status: e.status, code: e.code };
  }
  if (e instanceof AttachmentImageError) {
    const status = e.code === 'ATTACHMENT_FORMAT' ? 400 : e.code === 'ATTACHMENT_LIMIT' ? 413 : 503;
    return { status, code: e.code };
  }
  if (e instanceof multer.MulterError) {
    return { status: 413, code: 'ATTACHMENT_LIMIT' };
  }
  if (e instanceof StorageError) {
    return { status: 503, code: 'ATTACHMENT_TEMPORARY' };
  }
  return undefined;
}
