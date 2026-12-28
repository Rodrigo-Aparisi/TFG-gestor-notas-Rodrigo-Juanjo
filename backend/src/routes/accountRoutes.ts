import { previewAccountDeletion } from '../services/accountDeletion';
import * as op from '../validation/schemas/operations.schema';
import { validate as checkBody } from '../middleware/validate';
import { Router } from 'express';
import { accountController } from '../controllers/accountController';
import { authenticateToken } from '../middleware/auth';
import { Request, Response, NextFunction } from 'express';
import { validate } from '../middleware/validate';
import { updateUserSchema } from '../validation/schemas/user.schema';
import { asyncHandler } from '../middleware/errorHandler';
import { accountPasskeys } from '../passkeys/route';
import readKeyRoutes from '../readKeys/route';
import { accountSecondStep } from '../secondStep/route';

const router = Router();

// Todas las rutas requieren autenticación
router.use(authenticateToken);
router.use('/read-keys', readKeyRoutes);
router.use('/passkeys', accountPasskeys);
router.use('/second-step', accountSecondStep);
router.post(
  '/deletion-preview',
  checkBody(op.deleteAccountBody),
  asyncHandler(async (req, res) => {
    const pendingGroups = await previewAccountDeletion(req.user?.id ?? '', req.body.password);
    res.json({ pendingGroups });
  })
);

// Rutas de perfil y cuenta
router.put(
  '/update',
  validate(updateUserSchema),
  asyncHandler((req: Request, res: Response, next: NextFunction) => {
    return accountController.updateUser(req, res, next);
  })
);

router.get(
  '/profile',
  asyncHandler((req: Request, res: Response, next: NextFunction) => {
    return accountController.getProfile(req, res, next);
  })
);

router.delete(
  '/delete',
  checkBody(op.deleteAccountBody),
  asyncHandler((req: Request, res: Response, next: NextFunction) => {
    return accountController.deleteAccount(req, res, next);
  })
);

// Rutas de configuración
router.get(
  '/settings',
  asyncHandler((req: Request, res: Response, next: NextFunction) => {
    return accountController.getUserSettings(req, res, next);
  })
);

router.put(
  '/settings',
  checkBody(op.settingsBody),
  asyncHandler((req: Request, res: Response, next: NextFunction) => {
    return accountController.updateUserSettings(req, res, next);
  })
);

// Ruta para subir imagen de perfil

export default router;
