import * as op from '../validation/schemas/operations.schema';
import { validate as checkBody, validateParams as checkParams } from '../middleware/validate';
import express from 'express';
import { NoteController } from '../controllers/noteController';
import { authenticateToken } from '../middleware/auth';
import { requireImageGroupMember } from '../middleware/groupAccess';
import { UserGroupController } from '../controllers/UserGroupController';

const router = express.Router();
const noteController = new NoteController();
const userGroupController = new UserGroupController();

router.use(authenticateToken);

// Rutas específicas primero
router.put('/reorder', checkBody(op.personalReorderBody), noteController.reorderGroups);
router.post('/add-note', checkBody(op.personalAddBody), noteController.addNoteToGroup);

// Rutas básicas de grupos después
router.get('/', noteController.getGroups);
router.post('/', checkBody(op.personalCreateBody), noteController.createGroup);
router.put(
  '/:id',
  checkParams(op.personalIdParams),
  checkBody(op.personalUpdateBody),
  noteController.updateGroup
);
router.delete(
  '/:id',
  checkParams(op.personalIdParams),
  checkBody(op.emptyBody),
  noteController.deleteGroup
);
router.delete(
  '/notes/:noteId/images/:imageIndex',
  checkParams(op.imageParams),
  checkBody(op.emptyBody),
  requireImageGroupMember,
  userGroupController.deleteGroupNoteImage
);

// Rutas para gestionar notas dentro de grupos
router.delete(
  '/:groupId/notes/:noteId',
  checkParams(op.personalNoteParams),
  checkBody(op.emptyBody),
  noteController.removeNoteFromGroup
);

export default router;
