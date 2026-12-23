import { groupNoteHistory } from '../controllers/note/NoteHistoryController';
import { answerInvitation, listIncoming, listManaged } from '../services/groupInvitations';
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
import { validate } from '../middleware/validate';
import { asyncHandler } from '../middleware/errorHandler';
import {
  createGroupSchema,
  updateGroupSchema,
  renameGroupSchema,
  updateGroupDescriptionSchema,
  addGroupMemberSchema,
  updateMemberRoleSchema,
  invitationParams,
  managedInvitationParams,
  transferOwnershipSchema,
  deleteGroupSchema,
  leaveGroupSchema,
} from '../validation/schemas/group.schema';

const router = express.Router();
const userGroupController = new UserGroupController();

// Middleware para todas las rutas
router.use(authenticateToken);

router.get(
  '/invitations',
  checkQuery(op.emptyBody),
  asyncHandler(async (req, res) => {
    res.json({ invitations: await listIncoming(req.user?.id ?? '') });
  })
);
router.post(
  '/invitations/:invitationId/accept',
  checkParams(invitationParams),
  checkBody(op.emptyBody),
  asyncHandler(async (req, res) => {
    res.json({
      invitation: await answerInvitation(req.user?.id ?? '', req.params.invitationId, 'accept'),
    });
  })
);
router.post(
  '/invitations/:invitationId/reject',
  checkParams(invitationParams),
  checkBody(op.emptyBody),
  asyncHandler(async (req, res) => {
    res.json({
      invitation: await answerInvitation(req.user?.id ?? '', req.params.invitationId, 'reject'),
    });
  })
);
router.get(
  '/:id/invitations',
  checkParams(op.idParams),
  checkQuery(op.emptyBody),
  requireGroupMember,
  asyncHandler(async (req, res) => {
    res.json({ invitations: await listManaged(req.user?.id ?? '', req.params.id) });
  })
);
router.post(
  '/:id/invitations/:invitationId/revoke',
  checkParams(managedInvitationParams),
  checkBody(op.emptyBody),
  requireGroupMember,
  asyncHandler(async (req, res) => {
    res.json({
      invitation: await answerInvitation(
        req.user?.id ?? '',
        req.params.invitationId,
        'revoke',
        req.params.id
      ),
    });
  })
);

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
  requireGroupMember,
  asyncHandler(userGroupController.getUserGroup.bind(userGroupController))
);
router.put(
  '/:id',
  checkParams(op.idParams),
  validate(updateGroupSchema),
  requireGroupMember,
  asyncHandler(userGroupController.updateUserGroup.bind(userGroupController))
);
router.delete(
  '/:id',
  checkParams(op.idParams),
  checkBody(deleteGroupSchema),
  requireGroupMember,
  asyncHandler(userGroupController.deleteUserGroup.bind(userGroupController))
);
router.put(
  '/:id/rename',
  checkParams(op.idParams),
  validate(renameGroupSchema),
  requireGroupMember,
  asyncHandler(userGroupController.renameUserGroup.bind(userGroupController))
);
router.put(
  '/:id/description',
  checkParams(op.idParams),
  validate(updateGroupDescriptionSchema),
  requireGroupMember,
  asyncHandler(userGroupController.updateGroupDescription.bind(userGroupController))
);

// Rutas para miembros de grupos
router.get(
  '/:id/members',
  checkParams(op.idParams),
  requireGroupMember,
  asyncHandler(userGroupController.getGroupMembers.bind(userGroupController))
);
router.post(
  '/:id/members',
  checkParams(op.idParams),
  validate(addGroupMemberSchema),
  requireGroupMember,
  asyncHandler(userGroupController.addGroupMember.bind(userGroupController))
);
router.delete(
  '/:id/members/:userId',
  checkParams(op.memberParams),
  checkBody(op.emptyBody),
  requireGroupMember,
  preventOwnerExit,
  asyncHandler(userGroupController.removeGroupMember.bind(userGroupController))
);
router.put(
  '/:id/members/:userId/role',
  checkParams(op.memberParams),
  validate(updateMemberRoleSchema),
  requireGroupMember,
  asyncHandler(userGroupController.updateMemberRole.bind(userGroupController))
);

// Rutas para notas de grupo
router.get(
  '/:id/notes',
  checkParams(op.idParams),
  requireGroupMember,
  asyncHandler(userGroupController.getGroupNotes.bind(userGroupController))
);
router.post(
  '/:id/notes',
  checkParams(op.idParams),
  checkBody(op.groupNoteCreateBody),
  requireGroupMember,
  asyncHandler(userGroupController.createGroupNote.bind(userGroupController))
);
router.get(
  '/:id/notes/:noteId',
  checkParams(op.groupNoteParams),
  requireGroupMember,
  asyncHandler(userGroupController.getGroupNote.bind(userGroupController))
);
router.put(
  '/:id/notes/:noteId',
  checkParams(op.groupNoteParams),
  checkBody(op.groupNoteUpdateBody),
  requireGroupMember,
  asyncHandler(userGroupController.updateGroupNote.bind(userGroupController))
);
router.delete(
  '/:id/notes/:noteId',
  checkParams(op.groupNoteParams),
  checkBody(op.emptyBody),
  requireGroupMember,
  asyncHandler(userGroupController.deleteGroupNote.bind(userGroupController))
);
router.get(
  '/:id/notes/:noteId/history',
  checkParams(op.groupNoteParams),
  requireGroupMember,
  asyncHandler(groupNoteHistory.list)
);
router.get(
  '/:id/notes/:noteId/history/:versionId',
  checkParams(op.groupVersionParams),
  requireGroupMember,
  asyncHandler(groupNoteHistory.read)
);
router.post(
  '/:id/notes/:noteId/history/:versionId/restore',
  checkParams(op.groupVersionParams),
  checkBody(op.restoreVersionBody),
  requireGroupMember,
  asyncHandler(groupNoteHistory.restore)
);
router.patch(
  '/:id/notes/:noteId/pin',
  checkParams(op.groupNoteParams),
  checkBody(op.emptyBody),
  requireGroupMember,
  asyncHandler(userGroupController.togglePinGroupNote.bind(userGroupController))
);

// Ruta para subir imágenes - usando el mismo middleware que en notesRoutes

// Rutas adicionales
router.get(
  '/:id/search-users',
  checkParams(op.idParams),
  checkQuery(op.searchGroupUsersQuery),
  requireGroupMember,
  asyncHandler(userGroupController.searchUsers.bind(userGroupController))
);
router.post(
  '/:id/leave',
  checkParams(op.idParams),
  checkBody(leaveGroupSchema),
  requireGroupMember,
  asyncHandler(userGroupController.leaveGroup.bind(userGroupController))
);
router.post(
  '/:id/transfer-ownership',
  checkParams(op.idParams),
  validate(transferOwnershipSchema),
  requireGroupMember,
  asyncHandler(userGroupController.transferOwnership.bind(userGroupController))
);

// Los alias con contexto también comprueban membresía antes de terminar en 404.
router.use(
  '/:id([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})',
  checkParams(op.idParams),
  requireGroupMember
);

export default router;
