import { uploadsLimiter } from '../middleware/rateLimiter';
import { pipeline } from 'stream/promises';
import { pool } from '../database';
import { sessionClock } from '../services/sessionCredentials';
import { getUploadsDir } from '../config/uploads';
import { mediaFailure } from '../media/session';
import { MediaKind, uuid, visibleAttachments } from '../media/registry';
import { openCanonical } from '../media/files';
import { Router } from 'express';
import exportRoutes from '../export/route';
import { checkAppMediaSession, checkMediaSession } from '../media/session';
const router = Router();
// Exportar pide la cookie: el token de la app solo abre imágenes sueltas.
router.use('/export', checkMediaSession(), uploadsLimiter, exportRoutes);
router.use(checkAppMediaSession());
router.use(uploadsLimiter);
router.get('/session', (_req, res) => {
  res.status(204).end();
});
for (const kind of ['notes', 'group-notes', 'profiles', 'pending'] as MediaKind[]) {
  router.get(`/${kind}/:contextId/attachments/:attachmentId`, async (req, res) => {
    let file: Awaited<ReturnType<typeof openCanonical>> | undefined;
    try {
      if (!uuid.test(req.params.contextId) || !uuid.test(req.params.attachmentId)) {
        mediaFailure(res, 404, 'MEDIA_NOT_FOUND');
        return;
      }
      const rows = await visibleAttachments(
        pool,
        res.locals.media.id,
        kind,
        req.params.contextId,
        sessionClock.now()
      );
      const a = rows.find(row => row.id === req.params.attachmentId);
      if (!a) {
        mediaFailure(res, 404, 'MEDIA_NOT_FOUND');
        return;
      }
      if (req.headers.range !== undefined) {
        mediaFailure(res, 416, 'MEDIA_RANGE');
        return;
      }
      try {
        file = await openCanonical(getUploadsDir(), a.object_key);
      } catch {
        mediaFailure(res, 404, 'MEDIA_NOT_FOUND');
        return;
      }
      if ((await file.stat()).size !== Number(a.bytes)) {
        mediaFailure(res, 404, 'MEDIA_NOT_FOUND');
        return;
      }
      res.status(200).set({ 'Content-Type': 'image/' + a.format, 'Content-Length': a.bytes });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      // writeHead evita la conversión automática a 304 de res.send.
      res.writeHead(200);
      await pipeline(file.createReadStream({ autoClose: false }), res);
    } catch {
      if (res.headersSent) {
        res.destroy();
      } else {
        mediaFailure(res, 503, 'MEDIA_UNAVAILABLE');
      }
    } finally {
      await file?.close().catch(() => undefined);
    }
  });
}

router.use((_req, res) => {
  mediaFailure(res, 404, 'MEDIA_NOT_FOUND');
});
export default router;
