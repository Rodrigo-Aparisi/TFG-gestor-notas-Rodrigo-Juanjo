import { trashNotice } from '../utils/noteLifecycle';
import { NoteSharingController } from '../controllers/note/NoteSharingController';
import { ownNoteHistory } from '../controllers/note/NoteHistoryController';
import * as op from '../validation/schemas/operations.schema';
import {
  validate as checkBody,
  validateParams as checkParams,
  validateQuery as checkQuery,
} from '../middleware/validate';
import express from 'express';
import { NoteController } from '../controllers/noteController';
import { authenticateToken } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createNoteSchema, inboxSchema, updateNoteSchema } from '../validation/schemas/note.schema';
import { asyncHandler } from '../middleware/errorHandler';

const router = express.Router();
const noteController = new NoteController();
const sharing = new NoteSharingController();

router.use(authenticateToken);
router.get('/trash-policy', checkQuery(op.emptyBody), (_req, res) => {
  res.json({ message: trashNotice, restoreIsPrivate: true });
});
router.post(
  '/trash',
  checkBody(op.trashBody),
  asyncHandler(noteController.trashNotes.bind(noteController))
);
router.post(
  '/bulk-delete',
  checkBody(op.bulkDeleteBody),
  asyncHandler(noteController.deleteMultipleNotes.bind(noteController))
);

router.get(
  '/:id/permissions',
  checkParams(op.idParams),
  checkQuery(op.emptyBody),
  asyncHandler(sharing.listPermissions.bind(sharing))
);
router.post(
  '/:id/permissions',
  checkParams(op.idParams),
  checkBody(op.permissionGrantBody),
  asyncHandler(sharing.grantPermission.bind(sharing))
);
router.patch(
  '/:id/permissions/:recipientUserId',
  checkParams(op.permissionParams),
  checkBody(op.permissionPatchBody),
  asyncHandler(sharing.changePermission.bind(sharing))
);
router.delete(
  '/:id/permissions/:recipientUserId',
  checkParams(op.permissionParams),
  checkBody(op.emptyBody),
  asyncHandler(sharing.revokePermission.bind(sharing))
);
router.delete(
  '/shared-notes/:id/permission',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(sharing.leavePermission.bind(sharing))
);

// Historial de una nota propia
router.get(
  '/:id/history',
  checkParams(op.idParams),
  checkQuery(op.emptyBody),
  asyncHandler(ownNoteHistory.list)
);
router.get(
  '/:id/history/:versionId',
  checkParams(op.versionParams),
  checkQuery(op.emptyBody),
  asyncHandler(ownNoteHistory.read)
);
router.post(
  '/:id/history/:versionId/restore',
  checkParams(op.versionParams),
  checkBody(op.restoreVersionBody),
  asyncHandler(ownNoteHistory.restore)
);

// Rutas de notas
router.post(
  '/',
  validate(createNoteSchema),
  asyncHandler(noteController.createNote.bind(noteController))
);
router.get(
  '/',
  checkQuery(op.notesQuery),
  asyncHandler(noteController.getNotes.bind(noteController))
);
router.put(
  '/:id',
  checkParams(op.idParams),
  validate(updateNoteSchema),
  asyncHandler(noteController.updateNote.bind(noteController))
);
router.post(
  '/share',
  checkBody(op.shareBody),
  asyncHandler(noteController.shareNote.bind(noteController))
);
router.get('/shared-notes', asyncHandler(noteController.getSharedNotes.bind(noteController)));
router.delete(
  '/:id',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(noteController.deleteNote.bind(noteController))
);
router.patch(
  '/:id/pin',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(noteController.togglePin.bind(noteController))
);
router.patch(
  '/:id/mark',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(noteController.toggleMark.bind(noteController))
);
router.patch(
  '/:id/inbox',
  checkParams(op.idParams),
  checkBody(inboxSchema),
  asyncHandler(noteController.setInbox.bind(noteController))
);
router.post(
  '/unmark-all',
  checkBody(op.emptyBody),
  asyncHandler(noteController.unmarkAllNotes.bind(noteController))
);
router.get(
  '/users',
  checkQuery(op.searchUsersQuery),
  asyncHandler(noteController.searchUsers.bind(noteController))
);

// Nuevas rutas para permisos de edición
router.put(
  '/:id/share-permissions',
  checkParams(op.idParams),
  checkBody(op.sharePermissionsBody),
  asyncHandler(noteController.updateSharedNotePermissions.bind(noteController))
);
router.put(
  '/shared-notes/:id',
  checkParams(op.idParams),
  checkBody(op.sharedEditBody),
  asyncHandler(noteController.updateSharedNote.bind(noteController))
);

//Rutas de la papelera
router.get('/trash', asyncHandler(noteController.getTrashNotes.bind(noteController)));
router.post(
  '/trash/:id/restore',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(noteController.restoreNote.bind(noteController))
);
router.delete(
  '/trash/empty',
  checkBody(op.emptyBody),
  asyncHandler(noteController.emptyTrash.bind(noteController))
);

// Rutas para preferencias de ordenación
router.get(
  '/sort-preferences',
  asyncHandler(noteController.getUserSortPreferences.bind(noteController))
);
router.post(
  '/sort-preferences',
  checkBody(op.sortBody),
  asyncHandler(noteController.saveUserSortPreferences.bind(noteController))
);

export default router;
