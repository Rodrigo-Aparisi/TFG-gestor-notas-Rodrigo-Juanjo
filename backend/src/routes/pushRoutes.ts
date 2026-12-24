import express from 'express';
import { pushController } from '../controllers/pushController';
import { authenticateToken } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import { generalApiLimiter } from '../middleware/rateLimiter';
import { validate, validateParams } from '../middleware/validate';
import { idParams } from '../validation/schemas/operations.schema';
import {
  pushActSchema,
  pushDeviceSchema,
  pushSettingsSchema,
  pushTestSchema,
} from '../validation/schemas/push.schema';

const router = express.Router();

// Antes de pedir sesión: lo llama el service worker con la aplicación cerrada y la sesión caducada.
router.post('/act', generalApiLimiter, validate(pushActSchema), asyncHandler(pushController.act));

router.use(authenticateToken);
router.get('/', asyncHandler(pushController.getState));
router.post('/devices', validate(pushDeviceSchema), asyncHandler(pushController.register));
router.delete('/devices/:id', validateParams(idParams), asyncHandler(pushController.remove));
router.put('/settings', validate(pushSettingsSchema), asyncHandler(pushController.configure));
router.post('/test', validate(pushTestSchema), asyncHandler(pushController.test));

export default router;
