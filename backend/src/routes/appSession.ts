import express, { Router } from 'express';
import { appLogin, appLogout, appRefresh, appSecondStep } from '../controllers/appSession';
import { requireAppOrigin, requireXRequestedWith } from '../middleware/csrf';
import { asyncHandler, errorHandler, notFoundHandler } from '../middleware/errorHandler';
import { ipLimiter, loginLimiter, secondStepLimiter } from '../middleware/rateLimiter';
import { validate } from '../middleware/validate';
import { secondStepEnterBody } from '../validation/schemas/secondStep.schema';
import { loginSchema } from '../validation/schemas/user.schema';

/**
 * `/api/auth/app`. Se monta antes de CORS y termina aquí: quien llama es la parte nativa de la app,
 * que no necesita esas cabeceras, y sin ellas ninguna página puede leer una llave.
 */
const router = Router();
router.use(ipLimiter, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(requireXRequestedWith, requireAppOrigin, express.json());
router.post('/login', loginLimiter, validate(loginSchema), appLogin);
router.post(
  '/second-step',
  secondStepLimiter,
  validate(secondStepEnterBody),
  asyncHandler(appSecondStep)
);
router.post('/refresh', appRefresh);
router.post('/logout', asyncHandler(appLogout));
router.use(notFoundHandler);
router.use(errorHandler);

export default router;
