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
  createReminderSchema,
  updateReminderSchema,
  updateReminderStatusSchema,
} from '../validation/schemas/reminder.schema';
import { asyncHandler } from '../middleware/errorHandler';

const router = express.Router();

// Middleware de autenticación
router.use(authenticateToken);

// Rutas para recordatorios
router.get(
  '/',
  checkQuery(op.reminderRangeQuery),
  asyncHandler(reminderController.getReminders.bind(reminderController))
);

router.post(
  '/',
  validate(createReminderSchema),
  asyncHandler(reminderController.createReminder.bind(reminderController))
);

// Ruta de búsqueda declarada ANTES de las rutas con parámetro dinámico /:id
// para que Express no interprete "search" como un id
router.get(
  '/search',
  checkQuery(op.reminderSearchQuery),
  asyncHandler(reminderController.searchReminders.bind(reminderController))
);

router.patch(
  '/:id/status',
  checkParams(op.idParams),
  validate(updateReminderStatusSchema),
  asyncHandler(reminderController.updateReminderStatus.bind(reminderController))
);

router.put(
  '/:id',
  checkParams(op.idParams),
  validate(updateReminderSchema),
  asyncHandler(reminderController.updateReminder.bind(reminderController))
);

router.delete(
  '/:id',
  checkParams(op.idParams),
  checkBody(op.emptyBody),
  asyncHandler(reminderController.deleteReminder.bind(reminderController))
);

export default router;
