import * as op from '../validation/schemas/operations.schema';
import {
  validate as checkBody,
  validateParams as checkParams,
  validateQuery as checkQuery,
} from '../middleware/validate';
import express from 'express';
import { UserGroupController } from '../controllers/UserGroupController';
import { authenticateToken } from '../middleware/auth';
import { requireGroupMember } from '../middleware/groupAccess';
import { preventOwnerExit } from '../middleware/ownerExit';
import { upload } from '../middleware/upload';
import { handleMulterError } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { asyncHandler } from '../middleware/errorHandler';
import {
  createGroupSchema,
  updateGroupSchema,
  renameGroupSchema,
  updateGroupDescriptionSchema,
  addGroupMemberSchema,
  updateMemberRoleSchema,
  inviteByEmailSchema,
  transferOwnershipSchema,
} from '../validation/schemas/group.schema';

const router = express.Router();
const userGroupController = new UserGroupController();

// Middleware para todas las rutas
router.use(authenticateToken);

// Rutas para grupos de usuarios
router.get('/', asyncHandler(userGroupController.getUserGroups.bind(userGroupController)));
router.post(
  '/',
  validate(createGroupSchema),
  asyncHandler(userGroupController.createUserGroup.bind(userGroupController))
);
router.get(
  '/:id',
  checkParams(op.idParams),
  asyncHandler(userGroupController.getUserGroup.bind(userGroupController))
);
router.put(
  '/:id',
  checkParams(op.idParams),
  validate(updateGroupSchema),
  asyncHandler(userGroupController.updateUserGroup.bind(userGroupController))
);
router.delete(
  '/:id',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(userGroupController.deleteUserGroup.bind(userGroupController))
);
router.put(
  '/:id/rename',
  checkParams(op.idParams),
  validate(renameGroupSchema),
  asyncHandler(userGroupController.renameUserGroup.bind(userGroupController))
);
router.put(
  '/:id/description',
  checkParams(op.idParams),
  validate(updateGroupDescriptionSchema),
  asyncHandler(userGroupController.updateGroupDescription.bind(userGroupController))
);

// Rutas para miembros de grupos
router.get(
  '/:id/members',
  checkParams(op.idParams),
  asyncHandler(userGroupController.getGroupMembers.bind(userGroupController))
);
router.post(
  '/:id/members',
  checkParams(op.idParams),
  validate(addGroupMemberSchema),
  asyncHandler(userGroupController.addGroupMember.bind(userGroupController))
);
router.delete(
  '/:id/members/:userId',
  checkParams(op.memberParams),
  checkBody(op.emptyBody),
  preventOwnerExit,
  asyncHandler(userGroupController.removeGroupMember.bind(userGroupController))
);
router.put(
  '/:id/members/:userId/role',
  checkParams(op.memberParams),
  validate(updateMemberRoleSchema),
  asyncHandler(userGroupController.updateMemberRole.bind(userGroupController))
);

router.use('/:id/notes', checkParams(op.idParams), requireGroupMember);

// Rutas para notas de grupo
router.get(
  '/:id/notes',
  checkParams(op.idParams),
  asyncHandler(userGroupController.getGroupNotes.bind(userGroupController))
);
router.post(
  '/:id/notes',
  checkParams(op.idParams),
  checkBody(op.groupNoteCreateBody),
  asyncHandler(userGroupController.createGroupNote.bind(userGroupController))
);
router.get(
  '/:id/notes/:noteId',
  checkParams(op.groupNoteParams),
  asyncHandler(userGroupController.getGroupNote.bind(userGroupController))
);
router.put(
  '/:id/notes/:noteId',
  checkParams(op.groupNoteParams),
  checkBody(op.groupNoteUpdateBody),
  asyncHandler(userGroupController.updateGroupNote.bind(userGroupController))
);
router.delete(
  '/:id/notes/:noteId',
  checkParams(op.groupNoteParams),
  checkBody(op.emptyBody),
  asyncHandler(userGroupController.deleteGroupNote.bind(userGroupController))
);
router.patch(
  '/:id/notes/:noteId/pin',
  checkParams(op.groupNoteParams),
  checkBody(op.emptyBody),
  asyncHandler(userGroupController.togglePinGroupNote.bind(userGroupController))
);

// Ruta para subir imágenes - usando el mismo middleware que en notesRoutes
router.post(
  '/:id/notes/upload-image',
  checkParams(op.idParams),
  upload.single('image'),
  handleMulterError,
  checkBody(op.emptyBody),
  asyncHandler(userGroupController.uploadGroupNoteImage.bind(userGroupController))
);

// Rutas adicionales
router.post(
  '/:id/invite',
  checkParams(op.idParams),
  validate(inviteByEmailSchema),
  asyncHandler(userGroupController.inviteUserByEmail.bind(userGroupController))
);
router.get(
  '/:id/search-users',
  checkParams(op.idParams),
  checkQuery(op.searchGroupUsersQuery),
  asyncHandler(userGroupController.searchUsers.bind(userGroupController))
);
router.post(
  '/:id/leave',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  preventOwnerExit,
  asyncHandler(userGroupController.leaveGroup.bind(userGroupController))
);
router.post(
  '/:id/transfer-ownership',
  checkParams(op.idParams),
  validate(transferOwnershipSchema),
  asyncHandler(userGroupController.transferOwnership.bind(userGroupController))
);

export default router;
