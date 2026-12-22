import { asyncHandler } from '../middleware/errorHandler';
import * as op from '../validation/schemas/operations.schema';
import { validate as checkBody, validateParams as checkParams } from '../middleware/validate';
import express from 'express';
import { NoteController } from '../controllers/noteController';
import { authenticateToken } from '../middleware/auth';

const router = express.Router();
const noteController = new NoteController();

router.use(authenticateToken);

// Rutas específicas primero
router.put(
  '/reorder',
  checkBody(op.personalReorderBody),
  asyncHandler(noteController.reorderGroups)
);
router.post(
  '/add-note',
  checkBody(op.personalAddBody),
  asyncHandler(noteController.addNoteToGroup)
);

// Rutas básicas de grupos después
router.get('/', asyncHandler(noteController.getGroups));
router.post('/', checkBody(op.personalCreateBody), asyncHandler(noteController.createGroup));
router.put(
  '/:id',
  checkParams(op.personalIdParams),
  checkBody(op.personalUpdateBody),
  asyncHandler(noteController.updateGroup)
);
router.delete(
  '/:id',
  checkParams(op.personalIdParams),
  checkBody(op.emptyBody),
  asyncHandler(noteController.deleteGroup)
);

// Rutas para gestionar notas dentro de grupos
router.delete(
  '/:groupId/notes/:noteId',
  checkParams(op.personalNoteParams),
  checkBody(op.emptyBody),
  asyncHandler(noteController.removeNoteFromGroup)
);

export default router;
