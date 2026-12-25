import express, { RequestHandler } from 'express';
import { attachmentFailure } from '../attachments/failures';
import { uploadPipeline } from '../attachments/pipeline';
import { receiveRawImage } from '../attachments/receive';
import { AttachmentError } from '../attachments/repository';
import { attachmentRepository } from '../attachments/runtime';
import { getUploadsDir } from '../config/uploads';
import { AppError } from '../errors/AppError';
import { placeImage, reserveImage, spotOf, startImage } from '../imports/images';
import { importNotes, listImports, openImport, undoImport } from '../imports/service';
import { authenticateToken } from '../middleware/auth';
import { asyncHandler, codedError } from '../middleware/errorHandler';
import { limitsFor } from '../middleware/rateLimiter';
import { validate, validateParams } from '../middleware/validate';
import {
  importImageParams,
  importNotesSchema,
  openImportSchema,
} from '../validation/schemas/import.schema';
import { emptyBody, idParams } from '../validation/schemas/operations.schema';

const router = express.Router();
// La sesión se comprueba antes de leer un lote, que no cabe en los 100 KiB de los demás.
router.use(authenticateToken, express.json({ limit: '1mb' }));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ imports: await listImports(req.user!.id) });
  })
);
router.post(
  '/',
  validate(openImportSchema),
  asyncHandler(async (req, res) => {
    res.json({ import: await openImport(req.user!.id, req.body) });
  })
);
router.post(
  '/:id/notes',
  validateParams(idParams),
  validate(importNotesSchema),
  asyncHandler(async (req, res) => {
    res.json({ notes: await importNotes(req.user!.id, req.params.id, req.body.notes) });
  })
);
router.post(
  '/:id/undo',
  validateParams(idParams),
  validate(emptyBody),
  asyncHandler(async (req, res) => {
    res.json(await undoImport(req.user!.id, req.params.id));
  })
);

/** El cuerpo es la imagen: pasa por la misma reserva, comprobación y conversión que las demás. */
const putImage: RequestHandler = async (req, res, next) => {
  try {
    const spot = spotOf(req.user!.id, req.params.id, req.params.noteId, req.params.place);
    const start = await startImage(spot);
    if (typeof start === 'string') {
      res.json({ state: start });
      return;
    }
    if (!start.stored) {
      if (!req.is(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])) {
        throw new AttachmentError('ATTACHMENT_FORMAT');
      }
      await limitsFor(res).decode(spot.userId, async () => {
        const place = await reserveImage(spot, start.imageId);
        await uploadPipeline(attachmentRepository(), getUploadsDir(), place, () =>
          receiveRawImage(req)
        );
      });
    }
    res.json({ state: await placeImage(spot, start.imageId) });
  } catch (error) {
    const image = attachmentFailure(error);
    if (res.headersSent || res.destroyed) {
      res.destroy();
    } else {
      next(
        image
          ? new AppError(codedError(image.code).error.message, image.status, true, image.code)
          : error
      );
    }
  }
};
router.put('/:id/notes/:noteId/images/:place', validateParams(importImageParams), putImage);

export default router;
