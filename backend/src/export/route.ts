import { Router } from 'express';
import { logger } from '../config/logger';
import { getUploadsDir } from '../config/uploads';
import { pool } from '../database';
import { openCanonical } from '../media/files';
import { visibleAttachments } from '../media/registry';
import { mediaFailure, mediaSessionOpen } from '../media/session';
import { exportLimiter } from '../middleware/rateLimiter';
import { MediaClaims, sessionClock } from '../services/sessionCredentials';
import { sendArchive } from './archive';
import { collect, ExportImage, Snapshot, summarize } from './collect';

// Va con las rutas de medios porque una descarga del navegador solo lleva la cookie de medios.
const router = Router();
const MAX_AT_ONCE = 2;
const IDLE_MS = 60_000;
const TOTAL_MS = 3_600_000;
const running = new Set<string>();
const busy = (user: string) => running.has(user) || running.size >= MAX_AT_ONCE;

async function checkSession(claims: MediaClaims) {
  if (!(await mediaSessionOpen(pool, claims, sessionClock.now()))) {
    throw new Error('MEDIA_CLOSED');
  }
}

/** Se vuelve a mirar el permiso justo antes de enviar cada imagen. */
async function openImage(claims: MediaClaims, image: ExportImage) {
  const now = sessionClock.now();
  const visible = await visibleAttachments(pool, claims.id, image.kind, image.noteId, now);
  const row = visible.find(a => a.id === image.attachmentId);
  if (!row) {
    return null;
  }
  const file = await openCanonical(getUploadsDir(), row.object_key).catch((error: Error) => {
    if (error.message !== 'MEDIA_NOT_FOUND') {
      throw error;
    }
    return null;
  });
  if (!file) {
    return null;
  }
  let intact = false;
  try {
    intact = (await file.stat()).size === Number(row.bytes);
  } finally {
    if (!intact) {
      await file.close();
    }
  }
  return intact ? file : null;
}

router.use(exportLimiter);

router.get('/summary', async (_req, res) => {
  const { id } = res.locals.media as MediaClaims;
  if (busy(id)) {
    mediaFailure(res, 409, 'EXPORT_BUSY');
    return;
  }
  try {
    res.json(await summarize(pool, id, sessionClock.now()));
  } catch {
    mediaFailure(res, 503, 'EXPORT_UNAVAILABLE');
  }
});

router.get('/', async (_req, res) => {
  const claims = res.locals.media as MediaClaims;
  if (busy(claims.id)) {
    mediaFailure(res, 409, 'EXPORT_BUSY');
    return;
  }
  running.add(claims.id);
  // Quien se va mientras se recogen las notas tampoco sigue ocupando el sitio.
  const gone = new AbortController();
  res.once('close', () => {
    if (!res.writableFinished) {
      gone.abort();
    }
  });
  const limit = AbortSignal.any([gone.signal, AbortSignal.timeout(TOTAL_MS)]);
  let snapshot: Snapshot | undefined;
  try {
    const now = sessionClock.now();
    snapshot = await collect(pool, claims.id, now, limit);
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now);
    // Un navegador que deja de leer no puede ocupar el sitio de los demás.
    res.setTimeout(IDLE_MS, () => res.destroy());
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="Olympus ${day}.zip"`,
    });
    await sendArchive(
      res,
      day,
      snapshot,
      () => checkSession(claims),
      image => openImage(claims, image),
      limit
    );
  } catch {
    logger.warn('Una copia de las notas no se ha terminado de enviar');
    if (res.headersSent) {
      res.destroy();
    } else if (!res.destroyed) {
      res.removeHeader('Content-Disposition');
      res.removeHeader('Content-Type');
      mediaFailure(res, 503, 'EXPORT_UNAVAILABLE');
    }
  } finally {
    running.delete(claims.id);
    await Promise.all([snapshot?.text.close(), snapshot?.json.close()]);
  }
});

export default router;
