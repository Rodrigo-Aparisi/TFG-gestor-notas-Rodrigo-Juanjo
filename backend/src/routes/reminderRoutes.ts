import * as op from '../validation/schemas/operations.schema';
import {
  validate as checkBody,
  validateParams as checkParams,
  validateQuery as checkQuery,
} from '../middleware/validate';
import express from 'express';
import { reminderController } from '../controllers/reminderController';
import { authenticateToken } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  batchRemindersSchema,
  createReminderSchema,
  deleteReminderQuery,
  doneRemindersQuery,
  reminderNoteParams,
  reminderStepParams,
  snoozeReminderSchema,
  updateReminderSchema,
  updateReminderStatusSchema,
  updateReminderStepSchema,
} from '../validation/schemas/reminder.schema';
import { asyncHandler } from '../middleware/errorHandler';

const router = express.Router();

// Middleware de autenticación
router.use(authenticateToken);

// Rutas para recordatorios
router.get('/', checkQuery(op.reminderRangeQuery), asyncHandler(reminderController.getReminders));

router.post('/', validate(createReminderSchema), asyncHandler(reminderController.createReminder));

// Las rutas fijas van ANTES de las que llevan /:id, para que Express no lea "search" como un id
router.get('/pending', asyncHandler(reminderController.getPendingReminders));

router.get(
  '/done',
  checkQuery(doneRemindersQuery),
  asyncHandler(reminderController.getDoneReminders)
);

router.get(
  '/search',
  checkQuery(op.reminderSearchQuery),
  asyncHandler(reminderController.searchReminders)
);

router.get(
  '/note/:noteId',
  checkParams(reminderNoteParams),
  asyncHandler(reminderController.getNoteReminders)
);

router.post(
  '/batch',
  validate(batchRemindersSchema),
  asyncHandler(reminderController.batchReminders)
);

router.get('/:id', checkParams(op.idParams), asyncHandler(reminderController.getReminder));

router.patch(
  '/:id/status',
  checkParams(op.idParams),
  validate(updateReminderStatusSchema),
  asyncHandler(reminderController.updateReminderStatus)
);

router.patch(
  '/:id/snooze',
  checkParams(op.idParams),
  validate(snoozeReminderSchema),
  asyncHandler(reminderController.snoozeReminder)
);

router.patch(
  '/:id/steps/:stepId',
  checkParams(reminderStepParams),
  validate(updateReminderStepSchema),
  asyncHandler(reminderController.updateReminderStep)
);

router.put(
  '/:id',
  checkParams(op.idParams),
  validate(updateReminderSchema),
  asyncHandler(reminderController.updateReminder)
);

router.delete(
  '/:id',
  checkParams(op.idParams),
  checkQuery(deleteReminderQuery),
  checkBody(op.emptyBody),
  asyncHandler(reminderController.deleteReminder)
);

export default router;
